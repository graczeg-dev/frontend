import { safeFetch } from "./http.js";
import { classifyHttp, ProviderError } from "./errors.js";

/**
 * Media generation through OpenRouter's unified API — same key as text.
 *
 * - Images: chat-completions with an image-output model; the returned message
 *   contains image URL(s).
 * - Video: the dedicated async /api/v1/videos endpoint. Submit -> poll -> download.
 *
 * Docs: https://openrouter.ai/docs (Video Generation). Video is asynchronous:
 * submit returns a job; poll until completed; unsigned_urls[] holds the result.
 */

const KEY = () => {
  const k = process.env.OPENROUTER_API_KEY;
  if (!k) throw new ProviderError("not_configured", "OPENROUTER_API_KEY is not set", { provider: "openrouter" });
  return k;
};
const H = () => ({
  "Content-Type": "application/json",
  "Authorization": `Bearer ${KEY()}`,
  "HTTP-Referer": "https://ai-execution-engine.local",
  "X-Title": "AI Execution Engine",
});

/* ---------------- IMAGE ---------------- */
// Default image model; override with OPENROUTER_IMAGE_MODEL.
const IMAGE_MODEL = () => process.env.OPENROUTER_IMAGE_MODEL || "google/gemini-2.5-flash-image-preview";

/**
 * Generate an image. Returns { url } or { dataUrl }.
 * Image-output models return an `images` array on the assistant message.
 */
export async function generateImage(prompt, { model } = {}) {
  const body = {
    model: model || IMAGE_MODEL(),
    messages: [{ role: "user", content: prompt }],
    modalities: ["image", "text"],
  };
  const res = await safeFetch("https://openrouter.ai/api/v1/chat/completions",
    { method: "POST", headers: H(), body: JSON.stringify(body) },
    { provider: "openrouter", timeoutMs: 180000 });
  if (!res.ok) throw classifyHttp(res.status, await res.text(), "openrouter");
  const data = await res.json();
  const msg = data?.choices?.[0]?.message || {};
  // OpenRouter image models return images on message.images[].image_url.url
  const img = msg.images?.[0]?.image_url?.url || msg.images?.[0]?.url;
  if (img) return img.startsWith("data:") ? { dataUrl: img } : { url: img };
  // Some models embed a markdown image in content
  const content = typeof msg.content === "string" ? msg.content : "";
  const m = content.match(/\((https?:\/\/[^)]+)\)/);
  if (m) return { url: m[1] };
  throw new ProviderError("upstream", "No image returned by the image model", { provider: "openrouter" });
}

/* ---------------- VIDEO (async jobs) ---------------- */
// Default video model; override with OPENROUTER_VIDEO_MODEL.
const VIDEO_MODEL = () => process.env.OPENROUTER_VIDEO_MODEL || "google/veo-3.1";

/**
 * Submit a video job and poll until done. Returns { url } to download the clip.
 * `onTick` is called with the latest status string for live UI updates.
 */
export async function generateVideo(prompt, { model, durationSeconds, aspectRatio = "16:9", generateAudio = true, referenceImage = null, onTick = () => {} } = {}) {
  const submitBody = {
    model: model || VIDEO_MODEL(),
    prompt,
    aspect_ratio: aspectRatio,
    generate_audio: generateAudio,
    ...(durationSeconds ? { duration: durationSeconds } : {}),
    // Character/scene anchor: image-to-video keeps the same subject across clips.
    // This REDUCES drift between clips; it does not eliminate model-level variation.
    ...(referenceImage ? { image: referenceImage, image_url: referenceImage } : {}),
  };
  const submit = await safeFetch("https://openrouter.ai/api/v1/videos",
    { method: "POST", headers: H(), body: JSON.stringify(submitBody) },
    { provider: "openrouter", timeoutMs: 60000 });
  if (!submit.ok) throw classifyHttp(submit.status, await submit.text(), "openrouter");
  const job = await submit.json();
  const jobId = job.id || job.job_id || job.data?.id;
  if (!jobId) throw new ProviderError("upstream", "Video submit returned no job id", { provider: "openrouter" });

  // Poll. Video typically takes 30s–several minutes.
  const deadline = Date.now() + 10 * 60 * 1000; // 10 min cap
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 15000)); // 15s interval
    const poll = await safeFetch(`https://openrouter.ai/api/v1/videos/${jobId}`,
      { headers: H() }, { provider: "openrouter", timeoutMs: 60000 });
    if (!poll.ok) throw classifyHttp(poll.status, await poll.text(), "openrouter");
    const status = await poll.json();
    const state = status.status || status.state || status.data?.status;
    onTick(state || "processing");
    if (state === "completed" || state === "succeeded") {
      const urls = status.unsigned_urls || status.data?.unsigned_urls || status.output || [];
      const url = Array.isArray(urls) ? urls[0] : urls;
      if (!url) throw new ProviderError("upstream", "Video completed but no URL returned", { provider: "openrouter" });
      return { url };
    }
    if (state === "failed" || state === "canceled") {
      throw new ProviderError("upstream", `Video job ${state}: ${status.error || "no detail"}`, { provider: "openrouter" });
    }
  }
  throw new ProviderError("timeout", "Video generation exceeded 10 minutes", { provider: "openrouter" });
}

/* ---------------- AUDIO / MUSIC ----------------
 * Veo video includes native synchronized audio, so standalone audio is only for
 * music or voiceover with no video. OpenRouter exposes music models (e.g. Lyria);
 * these also return via chat-completions with an audio modality.
 */
const MUSIC_MODEL = () => process.env.OPENROUTER_MUSIC_MODEL || "";

export function musicConfigured() { return !!process.env.OPENROUTER_MUSIC_MODEL; }

export async function generateAudio(prompt, { model } = {}) {
  const chosen = model || MUSIC_MODEL();
  if (!chosen) throw new ProviderError("not_configured", "Set OPENROUTER_MUSIC_MODEL to enable standalone audio", { provider: "openrouter" });
  const res = await safeFetch("https://openrouter.ai/api/v1/chat/completions",
    { method: "POST", headers: H(), body: JSON.stringify({ model: chosen, messages: [{ role: "user", content: prompt }], modalities: ["audio", "text"] }) },
    { provider: "openrouter", timeoutMs: 180000 });
  if (!res.ok) throw classifyHttp(res.status, await res.text(), "openrouter");
  const data = await res.json();
  const msg = data?.choices?.[0]?.message || {};
  const audio = msg.audio?.[0]?.url || msg.audio?.url || msg.images?.[0]?.url;
  if (audio) return audio.startsWith("data:") ? { dataUrl: audio } : { url: audio };
  throw new ProviderError("upstream", "No audio returned by the music model", { provider: "openrouter" });
}
