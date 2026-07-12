import { safeFetch } from "./http.js";
import { classifyHttp, ProviderError } from "./errors.js";

const BASE = "https://openrouter.ai/api/v1/chat/completions";

function key() {
  const k = process.env.OPENROUTER_API_KEY;
  if (!k) throw new ProviderError("not_configured", "OPENROUTER_API_KEY is not set", { provider: "openrouter" });
  return k;
}

function headers() {
  return {
    "Content-Type": "application/json",
    "Authorization": `Bearer ${key()}`,
    // OpenRouter asks for these for attribution; harmless if generic.
    "HTTP-Referer": "https://ai-execution-engine.local",
    "X-Title": "AI Execution Engine",
  };
}

/**
 * One-shot completion. If `json` is true, asks for a JSON object and parses it.
 * @returns {Promise<string|object>}
 */
export async function complete(messages, { model, json = false, maxTokens = 1200, temperature = 0.7 } = {}) {
  const body = {
    model,
    messages,
    max_tokens: maxTokens,
    temperature,
    ...(json ? { response_format: { type: "json_object" } } : {}),
  };
  const res = await safeFetch(BASE, { method: "POST", headers: headers(), body: JSON.stringify(body) },
    { provider: "openrouter", timeoutMs: 120000 });
  if (!res.ok) {
    const text = await res.text();
    throw classifyHttp(res.status, text, "openrouter");
  }
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content ?? "";
  if (!content.trim()) throw new ProviderError("upstream", "OpenRouter returned an empty completion", { provider: "openrouter" });
  const usage = data?.usage ? {
    prompt_tokens: data.usage.prompt_tokens ?? null,
    completion_tokens: data.usage.completion_tokens ?? null,
    total_tokens: data.usage.total_tokens ?? null,
  } : null;
  const usedModel = data?.model || model;
  if (!json) return { text: content, usage, model: usedModel };
  return { json: parseJsonLoose(content), usage, model: usedModel };
}

/**
 * Streaming completion. Calls onDelta(accumulatedText) as tokens arrive.
 * Returns the full text.
 */
export async function stream(messages, { model, maxTokens = 1500, temperature = 0.7 } = {}, onDelta = () => {}) {
  const res = await safeFetch(BASE, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature, stream: true, usage: { include: true } }),
  }, { provider: "openrouter", timeoutMs: 180000 });
  if (!res.ok) {
    const text = await res.text();
    throw classifyHttp(res.status, text, "openrouter");
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "", acc = "", lastUsage = null, lastModel = null;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop();
    for (const line of lines) {
      const l = line.trim();
      if (!l.startsWith("data:")) continue;
      const d = l.slice(5).trim();
      if (d === "[DONE]") continue;
      try {
        const j = JSON.parse(d);
        const t = j?.choices?.[0]?.delta?.content || "";
        if (t) { acc += t; onDelta(acc); }
        if (j?.usage) lastUsage = { prompt_tokens: j.usage.prompt_tokens ?? null, completion_tokens: j.usage.completion_tokens ?? null, total_tokens: j.usage.total_tokens ?? null };
        if (j?.model) lastModel = j.model;
      } catch { /* keep-alive line, ignore */ }
    }
  }
  if (!acc.trim()) throw new ProviderError("upstream", "OpenRouter stream produced no content", { provider: "openrouter" });
  return { text: acc, usage: lastUsage, model: lastModel || model };
}

/** Tolerant JSON parse for model output that may include fences or prose. */
export function parseJsonLoose(text) {
  let s = String(text).trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a > 0 || (b !== -1 && b < s.length - 1)) s = s.slice(a, b + 1);
  return JSON.parse(s);
}
