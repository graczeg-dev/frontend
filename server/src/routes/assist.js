import { Router } from "express";
import { complete } from "../providers/openrouter.js";
import { ProviderError, FRIENDLY } from "../providers/errors.js";

const router = Router();
const AUTO = () => process.env.AUTO_MODEL || "anthropic/claude-opus-4.8";
// Small assist tasks intentionally use a fast, cheap default; override with env.
const ASSIST_MODEL = () => process.env.ASSIST_MODEL || "google/gemini-2.5-flash";

function fail(res, e) {
  const pe = e instanceof ProviderError ? e : new ProviderError("unknown", String(e?.message || e));
  res.status(502).json({ error: { kind: pe.kind, friendly: FRIENDLY[pe.kind] || FRIENDLY.unknown, technical: pe.message } });
}

/** Smart chat title from the first exchange. */
router.post("/title", async (req, res) => {
  const { userText, replyText } = req.body || {};
  if (!userText) return res.status(400).json({ error: { kind: "bad_request", friendly: "Nothing to title.", technical: "userText required" } });
  try {
    const r = await complete([
      { role: "system", content: "Write a short, specific chat title (3-6 words) for this conversation. Plain text only, no quotes, no punctuation at the end, no emojis." },
      { role: "user", content: `User said: ${userText.slice(0, 400)}\n\nAssistant replied: ${(replyText || "").slice(0, 400)}` },
    ], { model: ASSIST_MODEL(), maxTokens: 30, temperature: 0.4 });
    res.json({ title: r.text.trim().replace(/^["']|["']$/g, "").slice(0, 60) });
  } catch (e) { fail(res, e); }
});

/** Prompt polish: rewrite a vague ask into a strong one, teach by example. */
router.post("/polish", async (req, res) => {
  const { text } = req.body || {};
  if (!text) return res.status(400).json({ error: { kind: "bad_request", friendly: "Nothing to improve.", technical: "text required" } });
  try {
    const r = await complete([
      { role: "system", content:
        "You improve requests to an AI execution engine. Rewrite the user's ask to be clearer and more specific while keeping their intent and voice. Add the missing details a great result needs (audience, tone, length, format) as sensible choices, not questions. Return ONLY the improved request text — no preamble, no explanation, no emojis." },
      { role: "user", content: text.slice(0, 1500) },
    ], { model: ASSIST_MODEL(), maxTokens: 400, temperature: 0.5 });
    res.json({ improved: r.text.trim() });
  } catch (e) { fail(res, e); }
});

/** Suggested next steps after a completed result. */
router.post("/suggest", async (req, res) => {
  const { goal, summary } = req.body || {};
  if (!goal) return res.status(400).json({ error: { kind: "bad_request", friendly: "Nothing to suggest from.", technical: "goal required" } });
  try {
    const r = await complete([
      { role: "system", content:
        "Given what was just made, suggest exactly 3 natural next steps the user might want. Each is a short imperative phrase (4-8 words) they could click to continue, e.g. \"Make it twice as long\" or \"Turn this into a website\". Respond as JSON only: {\"suggestions\": [string, string, string]}. No emojis." },
      { role: "user", content: `Goal: ${goal.slice(0, 400)}\n\nWhat was produced: ${(summary || "").slice(0, 600)}` },
    ], { model: ASSIST_MODEL(), json: true, maxTokens: 150, temperature: 0.6 });
    const list = Array.isArray(r.json?.suggestions) ? r.json.suggestions.slice(0, 3).map(s => String(s).slice(0, 60)) : [];
    res.json({ suggestions: list });
  } catch (e) { fail(res, e); }
});

/**
 * Intent router. Replaces brittle keyword matching. The AI reads the recent
 * conversation (so follow-ups and typos work) and decides whether the user wants
 * something MADE (execution) or is just talking/asking (chat). It is told exactly
 * what the engine can produce, so it never under-claims.
 */
router.post("/intent", async (req, res) => {
  const { text, history } = req.body || {};
  if (!text) return res.status(400).json({ error: { kind: "bad_request", friendly: "Nothing to route.", technical: "text required" } });
  const recent = (Array.isArray(history) ? history : []).slice(-6)
    .map(m => `${m.role === "user" ? "User" : "Engine"}: ${String(m.content || "").slice(0, 300)}`).join("\n");
  try {
    const r = await complete([
      { role: "system", content:
        "You route requests inside an AI execution engine that CAN genuinely produce: written work (stories, books, articles, scripts), images, video (with or without audio), code, websites, and multi-step projects combining these.\n\n" +
        "Decide the user's intent for their LATEST message, using the conversation for context (follow-ups like \"make the book\" or \"add images too\" refer to earlier turns; tolerate typos).\n\n" +
        "\"execute\" = they want an artifact MADE or BUILT (even a small one, even a follow-up building on something earlier).\n" +
        "\"chat\" = they are asking a question, discussing, or making conversation.\n\n" +
        "If they are asking for something to be produced, ALWAYS choose execute — the engine really can make it. When in doubt between the two, choose execute.\n\n" +
        "Also return \"goal\": a single self-contained sentence describing what to make, resolving any references to earlier turns (e.g. \"make the book\" -> \"Make an illustrated book from the rainy morning poem, with images for each page\").\n\n" +
        "Respond as JSON only: {\"intent\": \"execute\"|\"chat\", \"goal\": string}" },
      { role: "user", content: `Conversation so far:\n${recent || "(none)"}\n\nLatest message: ${text.slice(0, 800)}` },
    ], { model: ASSIST_MODEL(), json: true, maxTokens: 200, temperature: 0.1 });
    const intent = r.json?.intent === "execute" ? "execute" : "chat";
    res.json({ intent, goal: String(r.json?.goal || text).slice(0, 600) });
  } catch (e) {
    // If routing fails, fall back to a permissive keyword check rather than
    // silently sending a build request to plain chat.
    const t = String(text).toLowerCase();
    const verbs = ["build", "create", "make", "design", "generate", "produce", "write", "draw", "film", "add image", "illustrate", "book", "website", "app", "video", "song"];
    res.json({ intent: verbs.some(v => t.includes(v)) ? "execute" : "chat", goal: text, fallback: true });
  }
});

export default router;
