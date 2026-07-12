const BASE = import.meta.env.VITE_API_BASE || "";

/** Parse an SSE stream from a POST, invoking onEvent for each JSON message. */
async function sse(path, payload, onEvent, signal) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (e) {
    if (e.name === "AbortError") { onEvent({ type: "aborted" }); return; }
    throw e;
  }
  if (!res.ok && res.headers.get("content-type")?.includes("application/json")) {
    const body = await res.json();
    onEvent({ type: "error", error: body.error });
    return;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  // If aborted, cancel the reader so the connection is fully torn down — this is
  // what prevents the "paused stream won't restart" bug: no half-open reader left.
  const onAbort = () => { reader.cancel().catch(() => {}); };
  if (signal) signal.addEventListener("abort", onAbort, { once: true });
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const parts = buf.split("\n\n");
      buf = parts.pop();
      for (const part of parts) {
        const line = part.split("\n").find(l => l.startsWith("data:"));
        if (!line) continue;
        try { onEvent(JSON.parse(line.slice(5).trim())); } catch { /* ignore */ }
      }
    }
  } catch (e) {
    if (e.name === "AbortError" || signal?.aborted) { onEvent({ type: "aborted" }); return; }
    throw e;
  } finally {
    if (signal) signal.removeEventListener("abort", onAbort);
  }
}

export function chat(messages, model, limits, onEvent, signal) {
  return sse("/api/chat", { messages, model, limits }, onEvent, signal).catch(e =>
    onEvent({ type: "error", error: { kind: "network", friendly: "Your browser couldn't connect to the engine at all. This is a connection/setup issue (usually CORS_ORIGIN on Render not exactly matching this site's address, or VITE_API_BASE pointing to the wrong place) — not your prompt, your key, or your credits.", technical: String(e.message) } }));
}

export function execute(goal, model, limits, chatId, onEvent, signal) {
  return sse("/api/execute", { goal, model, limits, chatId }, onEvent, signal).catch(e =>
    onEvent({ type: "error", error: { kind: "network", friendly: "Couldn't reach the engine server. Is it running?", technical: String(e.message) } }));
}

export async function health() {
  try { const r = await fetch(`${BASE}/api/health`); return await r.json(); }
  catch { return { ok: false, providers: [] }; }
}

export async function getArtifact(id) {
  const r = await fetch(`${BASE}/api/artifacts/${id}`);
  if (!r.ok) return null;
  return r.json();
}

export function artifactRawUrl(id, download = false) {
  return `${BASE}/api/artifacts/${id}/raw${download ? "?download=1" : ""}`;
}

export async function getModels() {
  try { const r = await fetch(`${BASE}/api/models`); return await r.json(); }
  catch { return { models: [], stale: true }; }
}

// ---- persistence ----
export async function loadChats() {
  try { const r = await fetch(`${BASE}/api/chats`); const j = await r.json(); return j.chats || []; }
  catch { return []; }
}
export function saveChat(chat) {
  return fetch(`${BASE}/api/chats/${chat.id}`, {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: chat.title, project: chat.project, items: chat.items }),
  }).catch(() => {});
}
export function renameChatApi(id, title) {
  return fetch(`${BASE}/api/chats/${id}/rename`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) }).catch(() => {});
}
export function projectChatApi(id, project) {
  return fetch(`${BASE}/api/chats/${id}/project`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ project }) }).catch(() => {});
}
export function deleteChatApi(id) {
  return fetch(`${BASE}/api/chats/${id}`, { method: "DELETE" }).catch(() => {});
}
export async function computeCost(entries) {
  try { const r = await fetch(`${BASE}/api/cost`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entries }) }); return await r.json(); }
  catch { return { usd: 0, metered: false }; }
}
export async function interruptedRuns() {
  try { const r = await fetch(`${BASE}/api/runs/interrupted`); const j = await r.json(); return j.runs || []; }
  catch { return []; }
}

// ---- planning / rerun ----
export async function planOnly(goal, model, chatId) {
  const r = await fetch(`${BASE}/api/plan`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ goal, model, chatId }) });
  return r.json();
}
export function executePlan(runId, model, limits, chatId, onEvent, signal) {
  return sse("/api/execute", { runId, model, limits, chatId }, onEvent, signal).catch(e =>
    onEvent({ type: "error", error: { kind: "network", friendly: "Couldn't reach the engine server. Is it running?", technical: String(e.message) } }));
}
export function rerunStep(runId, stepId, instruction, limits, onEvent) {
  return sse("/api/rerun", { runId, stepId, instruction, limits }, onEvent).catch(e =>
    onEvent({ type: "error", error: { kind: "network", friendly: "Couldn't reach the engine server.", technical: String(e.message) } }));
}
// ---- assists ----
export async function smartTitle(userText, replyText) {
  try { const r = await fetch(`${BASE}/api/title`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userText, replyText }) }); const j = await r.json(); return j.title || null; }
  catch { return null; }
}
export async function polishPrompt(text) {
  const r = await fetch(`${BASE}/api/polish`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
  return r.json();
}
export async function suggestNext(goal, summary) {
  try { const r = await fetch(`${BASE}/api/suggest`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ goal, summary }) }); const j = await r.json(); return j.suggestions || []; }
  catch { return []; }
}
export function exportChatUrl(id) { return `${BASE}/api/chats/${id}/export`; }

export async function routeIntent(text, history) {
  try {
    const r = await fetch(`${BASE}/api/intent`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, history }) });
    return await r.json();
  } catch {
    return null; // caller falls back
  }
}
