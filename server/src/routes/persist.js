import { Router } from "express";
import * as store from "../db.js";
import { estimateCost, sumCost } from "../cost.js";
import { buildZip } from "../zip.js";
import { getArtifact, artifactFilePath } from "../artifacts.js";
import { readFileSync, existsSync } from "node:fs";

const router = Router();

/** Load all chats (single-user). */
router.get("/chats", (_req, res) => {
  res.json({ chats: store.listChats() });
});

/** Create or update a chat's metadata + items in one shot. */
router.put("/chats/:id", (req, res) => {
  const { title, project, items } = req.body || {};
  store.upsertChat({ id: req.params.id, title: title || "Untitled", project: project ?? null });
  if (Array.isArray(items)) store.replaceItems(req.params.id, items);
  res.json({ ok: true });
});

router.post("/chats/:id/rename", (req, res) => {
  store.renameChat(req.params.id, req.body?.title || "Untitled");
  res.json({ ok: true });
});
router.post("/chats/:id/project", (req, res) => {
  store.setChatProject(req.params.id, req.body?.project ?? null);
  res.json({ ok: true });
});
router.delete("/chats/:id", (req, res) => {
  store.deleteChat(req.params.id);
  res.json({ ok: true });
});

/** Append a log entry. */
router.post("/chats/:id/log", (req, res) => {
  if (req.body?.entry) store.addLog(req.params.id, req.body.entry);
  res.json({ ok: true });
});

/** Cost for a set of usage entries (real dollars from live pricing). */
router.post("/cost", async (req, res) => {
  const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
  res.json(await sumCost(entries));
});

/** Export a whole chat: transcript, activity report, and text artifacts as a zip. */
router.get("/chats/:id/export", async (req, res) => {
  const chat = store.listChats().find(c => c.id === req.params.id);
  if (!chat) return res.status(404).json({ error: { kind: "bad_request", friendly: "That chat doesn't exist.", technical: "not found" } });

  const lines = [`# ${chat.title}`, ""];
  const artifactIds = [];
  for (const it of chat.items) {
    if (it.kind === "user") lines.push(`**You:** ${it.text}`, "");
    else if (it.kind === "ai") lines.push(`**Engine:** ${it.text}`, "");
    else if (it.kind === "exec" && it.run) {
      lines.push(`**Engine ran:** ${it.run.plan?.title || "an execution"}`, "");
      for (const a of it.run.artifacts || []) artifactIds.push(a.id);
    }
  }

  const report = ["# Activity report", ""];
  let totTok = 0;
  for (const e of chat.log) {
    const t = e.usage?.total_tokens;
    if (t) totTok += t;
    report.push(`- ${e.at || ""} — ${e.task || ""}${e.model ? ` — ${e.model}` : ""}${t != null ? ` — ${t} tokens` : ""}${e.cost?.usd ? ` — ~$${e.cost.usd}` : ""}${e.note ? ` — ${e.note}` : ""}`);
  }
  report.push("", `Total tokens: ${totTok}`);

  const files = [
    { name: "transcript.md", data: lines.join("\n") },
    { name: "activity-report.md", data: report.join("\n") },
  ];
  const links = [];
  for (const id of artifactIds) {
    const a = await getArtifact(id);
    if (!a) continue;
    if (a.file) {
      const p = artifactFilePath(a.file);
      if (existsSync(p)) files.push({ name: `artifacts/${a.name.replace(/[^a-zA-Z0-9._ -]/g, "_")}-${a.id}.${a.file.split(".").pop()}`, data: readFileSync(p) });
    } else if (a.url && !a.url.startsWith("data:")) {
      links.push(`${a.name}: ${a.url}`);
    }
  }
  if (links.length) files.push({ name: "artifacts/media-links.txt", data: "External media (download from these links):\n\n" + links.join("\n") });

  const zip = buildZip(files);
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", `attachment; filename="${chat.title.replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 50)}.zip"`);
  res.end(zip);
});

/** Interrupted runs available to resume. */
router.get("/runs/interrupted", (_req, res) => {
  res.json({ runs: store.interruptedRuns() });
});

export default router;
