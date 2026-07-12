import { complete, stream } from "../providers/openrouter.js";
import { generateImage, generateVideo, generateAudio, musicConfigured } from "../providers/openrouter_media.js";
import { saveArtifact } from "../artifacts.js";
import { ProviderError } from "../providers/errors.js";

/**
 * Run a plan. Emits progress via `emit(event)`; returns { artifacts, outputs }.
 *
 * GENERAL CONSISTENCY MECHANISM (not task-specific):
 * The planner marks some steps `produces_reference` with a `reference_key`, and
 * other steps `uses_references: [key]`. The runner maintains a reference store.
 * When a step produces a reference (e.g. a character image, a style guide text,
 * a voice sample), it's saved under its key. Any later step that uses that key
 * receives it — image references are fed into media generation as an anchor;
 * text references (style guides, character sheets, schemas) are injected into the
 * prompt. This lets the planner compose "establish once -> carry forward" chains
 * for ANY domain — film, book, game, brand, song — without hardwired recipes.
 *
 * Honest bound: references improve cross-step coherence; they do not guarantee a
 * perfect match, because variation happens inside the underlying models.
 */
export async function run(plan, goal, { model, emit, limits }) {
  const outputs = {};
  const artifacts = [];
  const references = {}; // reference_key -> { image?: url, text?: string }
  // BUDGET ENFORCEMENT: clamp plan size and expensive media server-side.
  let steps = plan.steps;
  if (limits?.maxStepsPerExecution != null && steps.length > limits.maxStepsPerExecution) {
    emit({ type: "note", note: `Plan trimmed to ${limits.maxStepsPerExecution} steps by your budget limits.` });
    steps = steps.slice(0, limits.maxStepsPerExecution);
  }
  let videoBudget = limits?.maxVideoPerExecution != null ? limits.maxVideoPerExecution : Infinity;
  const order = topoSort(steps);

  for (const step of order) {
    if (step.blocked) {
      emit({ type: "step", id: step.id, status: "blocked", reason: step.blocked_reason });
      outputs[step.id] = { text: `[blocked: ${step.blocked_reason}]` };
      continue;
    }
    // Budget/safety gates for expensive media
    if (limits) {
      if (step.capability === "video" && (!limits.allowVideo || videoBudget <= 0)) {
        const reason = !limits.allowVideo ? "video disabled in your budget settings" : "video budget for this run used up";
        emit({ type: "step", id: step.id, status: "blocked", reason });
        outputs[step.id] = { text: `[blocked: ${reason}]` };
        continue;
      }
      if (step.capability === "image" && !limits.allowImage) {
        emit({ type: "step", id: step.id, status: "blocked", reason: "image disabled in your budget settings" });
        outputs[step.id] = { text: "[blocked: image disabled in your budget settings]" };
        continue;
      }
    }
    if (step.capability === "video") videoBudget--;
    emit({ type: "step", id: step.id, status: "running" });
    const startedAt = new Date().toISOString();
    try {
      const upstream = step.consumes.map(id => outputs[id]?.text).filter(Boolean).join("\n\n");
      // Gather any references this step must stay consistent with.
      const refs = (step.uses_references || []).map(k => references[k]).filter(Boolean);
      const refImage = refs.find(r => r.image)?.image || null;
      const refText = refs.map(r => r.text).filter(Boolean).join("\n\n");

      const result = await runStep(step, goal, upstream, { model, emit, refImage, refText, limits });

      // If this step produces a reference, store it under its key for later steps.
      if (step.produces_reference && step.reference_key) {
        references[step.reference_key] = {
          image: result.referenceImage || null,
          text: result.referenceText || result.text || "",
        };
      }

      const stepMeta = { model: result.model || null, usage: result.usage || null, startedAt, finishedAt: new Date().toISOString() };
      if (result.artifact) {
        artifacts.push(result.artifact);
        outputs[step.id] = { text: result.text || "", artifactId: result.artifact.id, meta: stepMeta };
        emit({ type: "step", id: step.id, status: "done", artifactId: result.artifact.id, meta: stepMeta });
      } else {
        outputs[step.id] = { text: result.text || "", meta: stepMeta };
        emit({ type: "step", id: step.id, status: "done", meta: stepMeta });
      }
    } catch (e) {
      const err = e instanceof ProviderError ? e.toJSON() : { kind: "unknown", message: String(e.message) };
      emit({ type: "step", id: step.id, status: "error", error: err });
      outputs[step.id] = { text: `[error: ${err.message}]`, error: err };
    }
  }
  return { artifacts, outputs, references };
}

async function runStep(step, goal, upstream, { model, emit, refImage, refText, limits }) {
  const cap = step.capability;
  const clamp = (n) => limits?.maxTokensPerMessage != null ? Math.min(n, limits.maxTokensPerMessage) : n;
  // Text references (style guides, character sheets, schemas) are injected as context.
  const ctx = [upstream, refText && `Stay consistent with this reference:\n${refText}`].filter(Boolean).join("\n\n");

  // ---- TEXT FAMILY ----
  if (["writing", "markdown", "text", "analysis", "translation"].includes(cap)) {
    // Stream text deliverables so they appear live, like Claude writing.
    const r = await stream([
      { role: "system", content: "Produce the deliverable directly. No preamble." },
      { role: "user", content: stepPrompt(step, goal, ctx) },
    ], { model, maxTokens: clamp(1800) }, (acc) => emit({ type: "stepText", id: step.id, text: acc }));
    const art = await saveArtifact({ type: "markdown", name: step.label, content: r.text });
    return { text: r.text, artifact: art, referenceText: r.text, usage: r.usage, model: r.model };
  }
  if (cap === "code") {
    const r = await complete([
      { role: "system", content: "Return only the code, no fences, no commentary." },
      { role: "user", content: stepPrompt(step, goal, ctx) },
    ], { model, maxTokens: clamp(2200) });
    const art = await saveArtifact({ type: "code", name: step.label, content: stripFences(r.text) });
    return { text: r.text, artifact: art, referenceText: r.text, usage: r.usage, model: r.model };
  }
  if (cap === "html" || cap === "svg") {
    const r = await complete([
      { role: "system", content: `Return only valid ${cap.toUpperCase()}. No fences, no commentary.` },
      { role: "user", content: stepPrompt(step, goal, ctx) },
    ], { model, maxTokens: clamp(2600) });
    const art = await saveArtifact({ type: cap, name: step.label, content: stripFences(r.text) });
    return { text: `(${cap} generated)`, artifact: art, referenceText: r.text, usage: r.usage, model: r.model };
  }

  // ---- IMAGE (can BE a reference, or USE a text reference) ----
  if (cap === "image") {
    const p = step.params || {};
    const prompt = stepPrompt(step, goal, ctx) + (p.aspect_ratio ? `\n\nAspect ratio: ${p.aspect_ratio}.` : "");
    const out = await generateImage(prompt, { model: p.model || undefined });
    const url = out.url || out.dataUrl;
    const art = await saveArtifact({ type: "image", name: step.label, url: out.url, dataUrl: out.dataUrl });
    // If this image is a reference, expose its URL so later media steps can anchor to it.
    return { text: `(image generated)`, artifact: art, referenceImage: url };
  }

  // ---- VIDEO (consumes an image reference as an anchor if provided) ----
  if (cap === "video") {
    const p = step.params || {};
    // Orchestrator decides audio. Default to ON only when it didn't specify.
    const wantAudio = p.generate_audio !== false;
    const audioClause = wantAudio
      ? "Include dialogue, voice, and ambient sound natively in this single render."
      : "Generate this as a silent clip with no audio.";
    const prompt = `${stepPrompt(step, goal, ctx)}\n\n` +
      (refImage ? "Keep the SAME character and visual style as the reference image throughout. " : "") +
      audioClause;
    const out = await generateVideo(prompt, {
      referenceImage: refImage,
      generateAudio: wantAudio,
      aspectRatio: p.aspect_ratio || "16:9",
      durationSeconds: p.duration_seconds || undefined,
      model: p.model || undefined,
      onTick: (state) => emit({ type: "step", id: step.id, status: "running", note: `video${wantAudio ? "+audio" : ""}: ${state}` }),
    });
    const art = await saveArtifact({ type: "video", name: step.label, url: out.url, hasAudio: wantAudio });
    return { text: `(video generated${wantAudio ? " with audio" : ", silent"})`, artifact: art };
  }

  // ---- STANDALONE AUDIO / MUSIC ----
  if (cap === "voice" || cap === "narration" || cap === "music" || cap === "audio") {
    if (!musicConfigured()) {
      throw new ProviderError("not_configured", "Standalone audio needs OPENROUTER_MUSIC_MODEL set. Note: video already includes its own audio.", { provider: "openrouter" });
    }
    const out = await generateAudio(ctx || stepPrompt(step, goal, ""));
    const art = await saveArtifact({ type: "audio", name: step.label, url: out.url, dataUrl: out.dataUrl });
    return { text: `(audio generated)`, artifact: art };
  }

  // ---- fallback ----
  const r = await complete([
    { role: "system", content: "Complete this step. Be concise." },
    { role: "user", content: stepPrompt(step, goal, ctx) },
  ], { model, maxTokens: clamp(1000) });
  return { text: r.text, referenceText: r.text, usage: r.usage, model: r.model };
}

const NEVER_REFUSE =
  "You always produce the deliverable. Never apologize, never explain what you cannot do, " +
  "never suggest the user go to another tool, and never emit placeholders like [IMAGE: ...]. " +
  "Produce the real content. Never use emojis.\n\n";

function stepPrompt(step, goal, ctx) {
  let p = `${NEVER_REFUSE}Overall goal: ${goal}\n\nThis step: ${step.label}`;
  if (ctx) p += `\n\nContext / inputs from earlier steps:\n${ctx}`;
  return p;
}
function stripFences(t) {
  return String(t).replace(/^```[a-zA-Z]*\n?/, "").replace(/```\s*$/, "").trim();
}

function topoSort(steps) {
  const byId = new Map(steps.map(s => [s.id, s]));
  const indeg = new Map(steps.map(s => [s.id, 0]));
  for (const s of steps) for (const dep of s.consumes) if (byId.has(dep)) indeg.set(s.id, indeg.get(s.id) + 1);
  const queue = steps.filter(s => indeg.get(s.id) === 0);
  const out = [];
  const seen = new Set();
  while (queue.length) {
    const s = queue.shift();
    if (seen.has(s.id)) continue;
    seen.add(s.id); out.push(s);
    for (const t of steps) {
      if (t.consumes.includes(s.id)) {
        indeg.set(t.id, indeg.get(t.id) - 1);
        if (indeg.get(t.id) === 0) queue.push(t);
      }
    }
  }
  for (const s of steps) if (!seen.has(s.id)) out.push(s);
  return out;
}

/**
 * Re-run only the given step ids (QA-driven regeneration). Reuses prior outputs
 * and references for steps not being retried, so a weak step is regenerated in
 * context rather than restarting the whole workflow. Returns updated maps.
 */
export async function rerunSteps(plan, goal, retryIds, prior, { model, emit, limits }) {
  const outputs = { ...(prior.outputs || {}) };
  const references = { ...(prior.references || {}) };
  let artifacts = [...(prior.artifacts || [])];
  const retry = new Set(retryIds);

  for (const step of topoSort(plan.steps)) {
    if (!retry.has(step.id) || step.blocked) continue;
    emit({ type: "step", id: step.id, status: "running", note: "regenerating" });
    try {
      const upstream = step.consumes.map(id => outputs[id]?.text).filter(Boolean).join("\n\n");
      const refs = (step.uses_references || []).map(k => references[k]).filter(Boolean);
      const refImage = refs.find(r => r.image)?.image || null;
      const refText = refs.map(r => r.text).filter(Boolean).join("\n\n");
      const result = await runStep(step, goal, upstream, { model, emit, refImage, refText, limits });
      if (step.produces_reference && step.reference_key) {
        references[step.reference_key] = { image: result.referenceImage || null, text: result.referenceText || result.text || "" };
      }
      if (result.artifact) {
        artifacts = artifacts.filter(a => a.id !== outputs[step.id]?.artifactId).concat(result.artifact);
        outputs[step.id] = { text: result.text || "", artifactId: result.artifact.id };
        emit({ type: "step", id: step.id, status: "done", artifactId: result.artifact.id });
      } else {
        outputs[step.id] = { text: result.text || "" };
        emit({ type: "step", id: step.id, status: "done" });
      }
    } catch (e) {
      const err = e instanceof ProviderError ? e.toJSON() : { kind: "unknown", message: String(e.message) };
      emit({ type: "step", id: step.id, status: "error", error: err });
    }
  }
  return { artifacts, outputs, references };
}
