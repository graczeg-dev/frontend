import { Router } from "express";
import { stream as orStream, complete } from "../providers/openrouter.js";
import { plan as makePlan } from "../orchestrator/planner.js";
import { run as runPlan, rerunSteps } from "../orchestrator/runner.js";
import { critique } from "../orchestrator/critic.js";
import { capabilityCatalog } from "../providers/registry.js";
import { getArtifact, artifactFilePath } from "../artifacts.js";
import { resolveLimits } from "../limits.js";
import * as store from "../db.js";
import { estimateCost } from "../cost.js";
import { nanoid } from "nanoid";
import { ProviderError, FRIENDLY } from "../providers/errors.js";
import { existsSync } from "node:fs";

const router = Router();
const AUTO = () => process.env.AUTO_MODEL || "anthropic/claude-opus-4.8";
const resolveModel = (m) => (!m || m === "auto") ? AUTO() : m;

function sendError(res, e) {
  const pe = e instanceof ProviderError ? e : new ProviderError("unknown", String(e?.message || e));
  res.status(pe.kind === "not_configured" ? 503 : 502).json({
    error: { kind: pe.kind, friendly: FRIENDLY[pe.kind] || FRIENDLY.unknown, technical: pe.message, provider: pe.provider, status: pe.status },
  });
}

/** Health + which providers are live. */
router.get("/health", (_req, res) => {
  res.json({ ok: true, providers: capabilityCatalog().map(c => ({ id: c.id, available: c.available })) });
});

/** Plain chat with token streaming over SSE. */
router.post("/chat", async (req, res) => {
  const { messages, model, limits: clientLimits } = req.body || {};
  const limits = resolveLimits(clientLimits);
  if (!Array.isArray(messages)) return res.status(400).json({ error: { kind: "bad_request", friendly: "No messages provided.", technical: "messages[] required" } });
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "Connection": "keep-alive" });
  const write = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  try {
    const sys = { role: "system", content:
      "You are AI Execution Engine: a calm, capable assistant. Answer directly, concise and warm.\n\n" +
      "IMPORTANT — know what you are. You are the conversational side of a real execution engine that CAN genuinely produce finished artifacts: written work (stories, books, scripts), images, video (with or without audio), code, websites, and multi-step projects combining them. It plans the work, routes each step to the right model, and hands back real downloadable files.\n\n" +
      "So NEVER say you cannot create images, video, files, or books, and never tell the user to go paste prompts into other tools like DALL-E, Midjourney, or Canva. That is false and unhelpful. If the user wants something MADE, tell them plainly that you can make it and invite them to confirm — the engine will run it.\n\n" +
      "Never use emojis." };
    const r = await orStream([sys, ...messages], { model: resolveModel(model), ...(limits.maxTokensPerMessage != null ? { maxTokens: limits.maxTokensPerMessage } : {}) }, (acc) => write({ type: "delta", text: acc }));
    write({ type: "done", text: r.text, model: r.model, usage: r.usage, at: new Date().toISOString() });
  } catch (e) {
    const pe = e instanceof ProviderError ? e : new ProviderError("unknown", String(e?.message || e));
    write({ type: "error", error: { kind: pe.kind, friendly: FRIENDLY[pe.kind] || FRIENDLY.unknown, technical: pe.message, provider: pe.provider, status: pe.status } });
  }
  res.end();
});

/** Plan only: generate + store the plan so the UI can preview cost before running. */
router.post("/plan", async (req, res) => {
  const { goal, model, chatId } = req.body || {};
  if (!goal) return res.status(400).json({ error: { kind: "bad_request", friendly: "No goal provided.", technical: "goal required" } });
  const m = resolveModel(model);
  try {
    const runId = nanoid(12);
    store.createRun({ id: runId, chatId: chatId || "solo", goal, model: m });
    const plan = await makePlan(goal, { model: m });
    store.saveRunPlan(runId, plan);
    store.setRunState(runId, "planned");
    res.json({ runId, plan, planningUsage: plan._usage || [] });
  } catch (e) { return sendError(res, e); }
});

/** Full execution: runs a stored plan (via runId from /plan) or plans fresh from a goal. */
router.post("/execute", async (req, res) => {
  const { goal: rawGoal, model, limits: clientLimits, runId: givenRunId } = req.body || {};
  const limits = resolveLimits(clientLimits);
  let goal = rawGoal;
  let storedPlan = null;
  if (givenRunId) {
    const r = store.getRun(givenRunId);
    if (!r || !r.plan) return res.status(400).json({ error: { kind: "bad_request", friendly: "That plan wasn't found — try asking again.", technical: "unknown runId" } });
    goal = r.goal; storedPlan = r.plan;
  }
  if (!goal) return res.status(400).json({ error: { kind: "bad_request", friendly: "No goal provided.", technical: "goal or runId required" } });
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "Connection": "keep-alive" });
  const write = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  const m = resolveModel(model);

  const runId = givenRunId || nanoid(12);
  const chatId = req.body?.chatId || null;
  if (!givenRunId && chatId) store.createRun({ id: runId, chatId, goal, model: m });
  store.setRunState(runId, "running");
  // Wrap emit so we (a) attach $ cost to step-done events and (b) persist progress
  // for resume. This makes the run recoverable if the server dies mid-execution.
  const progress = { steps: {}, outputs: {}, artifacts: [], references: {} };
  const emit = async (ev) => {
    if (ev.type === "step" && ev.status === "done" && ev.meta?.usage) {
      try { ev.meta.cost = await estimateCost(ev.meta.model, ev.meta.usage); } catch { /* non-fatal */ }
    }
    if (ev.type === "step") progress.steps[ev.id] = { status: ev.status, artifactId: ev.artifactId };
    if (ev.type === "artifacts") progress.artifacts = ev.artifacts;
    try { store.saveRunProgress(runId, progress); } catch { /* non-fatal */ }
    write(ev);
  };

  try {
    write({ type: "run", runId });
    let plan = storedPlan;
    if (!plan) {
      write({ type: "phase", phase: "planning" });
      plan = await makePlan(goal, { model: m });
      store.saveRunPlan(runId, plan);
      write({ type: "plan", plan, planningUsage: plan._usage || [] });
    } else {
      write({ type: "plan", plan, planningUsage: [] });
    }

    write({ type: "phase", phase: "running" });
    let { artifacts, outputs, references } = await runPlan(plan, goal, { model: m, emit, limits });
    write({ type: "artifacts", artifacts });

    write({ type: "phase", phase: "qa" });
    let qa = await critique(goal, plan, outputs, { model: m });
    write({ type: "qa", qa });

    if (qa && !qa.passed && Array.isArray(qa.retry_steps) && qa.retry_steps.length) {
      write({ type: "phase", phase: "revising" });
      const redone = await rerunSteps(plan, goal, qa.retry_steps, { artifacts, outputs, references }, { model: m, emit, limits });
      artifacts = redone.artifacts; outputs = redone.outputs; references = redone.references;
      write({ type: "artifacts", artifacts });
      write({ type: "phase", phase: "qa" });
      qa = await critique(goal, plan, outputs, { model: m });
      write({ type: "qa", qa });
    }

    progress.outputs = outputs; progress.references = references; progress.artifacts = artifacts;
    try { store.saveRunProgress(runId, progress); } catch { /* non-fatal */ }
    store.setRunState(runId, "done");
    write({ type: "done" });
  } catch (e) {
    try { store.setRunState(runId, "failed"); } catch { /* non-fatal */ }
    const pe = e instanceof ProviderError ? e : new ProviderError("unknown", String(e?.message || e));
    write({ type: "error", error: { kind: pe.kind, friendly: FRIENDLY[pe.kind] || FRIENDLY.unknown, technical: pe.message, provider: pe.provider, status: pe.status } });
  }
  res.end();
});

/** Edit & re-run one step of a finished run, with an optional instruction. */
router.post("/rerun", async (req, res) => {
  const { runId, stepId, instruction, model } = req.body || {};
  const r = runId ? store.getRun(runId) : null;
  if (!r || !r.plan) return res.status(400).json({ error: { kind: "bad_request", friendly: "That run wasn't found.", technical: "unknown runId" } });
  const m = resolveModel(model || r.model);
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "Connection": "keep-alive" });
  const write = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  const emit = async (ev) => {
    if (ev.type === "step" && ev.status === "done" && ev.meta?.usage) {
      try { ev.meta.cost = await estimateCost(ev.meta.model, ev.meta.usage); } catch { /* non-fatal */ }
    }
    write(ev);
  };
  try {
    const plan = r.plan;
    const step = plan.steps.find(st => st.id === stepId);
    if (!step) throw new Error("step not found in plan");
    if (instruction) step.label = `${step.label} — revised: ${String(instruction).slice(0, 200)}`;
    const prior = r.progress || { outputs: {}, references: {}, artifacts: [] };
    const redone = await rerunSteps(plan, r.goal, [stepId], prior, { model: m, emit, limits: resolveLimits(req.body?.limits) });
    store.saveRunProgress(runId, { ...prior, outputs: redone.outputs, references: redone.references, artifacts: redone.artifacts });
    write({ type: "artifacts", artifacts: redone.artifacts });
    write({ type: "done" });
  } catch (e) {
    const pe = e instanceof ProviderError ? e : new ProviderError("unknown", String(e?.message || e));
    write({ type: "error", error: { kind: pe.kind, friendly: FRIENDLY[pe.kind] || FRIENDLY.unknown, technical: pe.message } });
  }
  res.end();
});

/** Artifact metadata (inline content for text-like types). */
router.get("/artifacts/:id", async (req, res) => {
  const a = await getArtifact(req.params.id);
  if (!a) return res.status(404).json({ error: { kind: "bad_request", friendly: "That artifact doesn't exist.", technical: "not found" } });
  res.json(a);
});

/** Raw artifact bytes for download/preview (text, svg, audio). */
router.get("/artifacts/:id/raw", async (req, res) => {
  const a = await getArtifact(req.params.id);
  if (!a) return res.status(404).end();
  const wantDownload = !!req.query.download;

  // External provider asset (image/video URL, e.g. Veo output WITH baked-in audio).
  // Proxy-stream it so we can (a) force a real download with a good filename and
  // (b) keep the complete file — including its audio track — intact.
  if (a.url) {
    if (a.url.startsWith("data:")) {
      // inline data URL (base64) — decode and send
      const m = a.url.match(/^data:([^;]+);base64,(.*)$/);
      if (!m) return res.redirect(a.url);
      const buf = Buffer.from(m[2], "base64");
      const ext = m[1].split("/")[1] || "bin";
      res.setHeader("Content-Type", m[1]);
      if (wantDownload) res.setHeader("Content-Disposition", `attachment; filename="${safeName(a.name, ext)}"`);
      return res.end(buf);
    }
    try {
      const upstream = await fetch(a.url);
      if (!upstream.ok || !upstream.body) return res.redirect(a.url);
      const ctype = upstream.headers.get("content-type") || guessMime(a.type);
      res.setHeader("Content-Type", ctype);
      const ext = extFromMime(ctype) || extFromType(a.type);
      if (wantDownload) res.setHeader("Content-Disposition", `attachment; filename="${safeName(a.name, ext)}"`);
      // stream the full body through untouched (audio stays in the video container)
      const reader = upstream.body.getReader();
      res.on("close", () => reader.cancel().catch(() => {}));
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(Buffer.from(value));
      }
      return res.end();
    } catch {
      return res.redirect(a.url);
    }
  }

  if (!a.file) return res.status(404).end();
  const p = artifactFilePath(a.file);
  if (!existsSync(p)) return res.status(404).end();
  res.setHeader("Content-Type", a.mime || "application/octet-stream");
  if (wantDownload) res.setHeader("Content-Disposition", `attachment; filename="${safeName(a.name, extFromType(a.type))}"`);
  res.sendFile(p);
});

function safeName(name, ext) {
  const base = String(name || "artifact").replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 60);
  return /\.\w+$/.test(base) ? base : `${base}.${ext || "bin"}`;
}
function guessMime(type) {
  return { image: "image/png", video: "video/mp4", audio: "audio/mpeg" }[type] || "application/octet-stream";
}
function extFromMime(m) {
  if (!m) return null;
  if (m.includes("mp4")) return "mp4";
  if (m.includes("webm")) return "webm";
  if (m.includes("png")) return "png";
  if (m.includes("jpeg") || m.includes("jpg")) return "jpg";
  if (m.includes("mpeg") || m.includes("mp3")) return "mp3";
  if (m.includes("wav")) return "wav";
  return null;
}
function extFromType(t) {
  return { image: "png", video: "mp4", audio: "mp3", html: "html", svg: "svg", code: "txt", markdown: "md", text: "txt" }[t] || "bin";
}

export default router;
