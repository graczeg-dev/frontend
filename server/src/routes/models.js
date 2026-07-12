import { Router } from "express";
import { safeFetch } from "../providers/http.js";
import { classifyHttp, ProviderError, FRIENDLY } from "../providers/errors.js";

const router = Router();

/**
 * Live model catalog, proxied from OpenRouter so the app is NEVER hardwired to a
 * model list. OpenRouter adds models constantly; this endpoint reflects them.
 * Cached for 10 minutes to be kind to their API and fast for the UI.
 */
let cache = { at: 0, data: null };
const TTL = 10 * 60 * 1000;

router.get("/models", async (_req, res) => {
  try {
    if (cache.data && Date.now() - cache.at < TTL) return res.json(cache.data);
    const r = await safeFetch("https://openrouter.ai/api/v1/models", {
      headers: process.env.OPENROUTER_API_KEY ? { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` } : {},
    }, { provider: "openrouter", timeoutMs: 30000 });
    if (!r.ok) throw classifyHttp(r.status, await r.text(), "openrouter");
    const raw = await r.json();
    const models = (raw.data || []).map(m => ({
      id: m.id,
      name: m.name || m.id,
      context: m.context_length || null,
      pricing: m.pricing ? { prompt: m.pricing.prompt, completion: m.pricing.completion } : null,
      modality: m.architecture?.modality || null,
    }));
    cache = { at: Date.now(), data: { models, fetched_at: new Date().toISOString() } };
    res.json(cache.data);
  } catch (e) {
    const pe = e instanceof ProviderError ? e : new ProviderError("unknown", String(e?.message || e));
    // Graceful degradation: if the live list is unreachable, return a minimal set
    // so the UI still works; clearly marked stale.
    res.json({
      models: [{ id: "anthropic/claude-opus-4.8", name: "Claude Opus 4.8 (fallback)", context: null, pricing: null }],
      stale: true,
      error: { kind: pe.kind, friendly: FRIENDLY[pe.kind] || FRIENDLY.unknown, technical: pe.message },
    });
  }
});

export default router;
