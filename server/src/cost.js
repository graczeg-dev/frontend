import { safeFetch } from "./providers/http.js";

/**
 * Real cost tracking. OpenRouter's /models endpoint returns per-token pricing
 * (USD per token) for each model. We cache it and convert token usage into actual
 * dollar estimates, so the activity log and totals show money, not just tokens.
 *
 * Honest note: this is an ESTIMATE from list pricing. Media (image/video) pricing
 * is often per-generation, not per-token, and isn't always in the token fields —
 * those are marked as "not metered here" rather than guessed.
 */
let priceCache = { at: 0, map: null };
const TTL = 30 * 60 * 1000;

async function pricing() {
  if (priceCache.map && Date.now() - priceCache.at < TTL) return priceCache.map;
  try {
    const r = await safeFetch("https://openrouter.ai/api/v1/models", {
      headers: process.env.OPENROUTER_API_KEY ? { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` } : {},
    }, { provider: "openrouter", timeoutMs: 30000 });
    if (!r.ok) return priceCache.map || {};
    const raw = await r.json();
    const map = {};
    for (const m of raw.data || []) {
      if (m.pricing) map[m.id] = { prompt: Number(m.pricing.prompt) || 0, completion: Number(m.pricing.completion) || 0 };
    }
    priceCache = { at: Date.now(), map };
    return map;
  } catch {
    return priceCache.map || {};
  }
}

/**
 * Estimate USD for one usage record. Returns { usd, metered } — metered=false
 * when we can't price it (e.g. media steps), so the UI can say "not metered".
 */
export async function estimateCost(model, usage) {
  if (!usage || (usage.prompt_tokens == null && usage.total_tokens == null)) return { usd: 0, metered: false };
  const map = await pricing();
  const p = map[model];
  if (!p) return { usd: 0, metered: false };
  const inTok = usage.prompt_tokens || 0;
  const outTok = usage.completion_tokens || 0;
  const usd = inTok * p.prompt + outTok * p.completion;
  return { usd: Number(usd.toFixed(6)), metered: true };
}

/** Sum a list of {model, usage} entries into a total USD estimate. */
export async function sumCost(entries) {
  let total = 0, anyMetered = false;
  for (const e of entries) {
    const { usd, metered } = await estimateCost(e.model, e.usage);
    total += usd;
    if (metered) anyMetered = true;
  }
  return { usd: Number(total.toFixed(4)), metered: anyMetered };
}
