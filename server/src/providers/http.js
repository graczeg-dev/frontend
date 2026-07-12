import { ProviderError } from "./errors.js";

/**
 * fetch with a timeout that converts low-level failures into typed ProviderErrors.
 * Distinguishes network failure (DNS/connection) from timeout from HTTP errors.
 */
export async function safeFetch(url, options = {}, { timeoutMs = 120000, provider = "provider" } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    return res;
  } catch (e) {
    if (e.name === "AbortError") {
      throw new ProviderError("timeout", `${provider} request timed out after ${timeoutMs}ms`, { provider });
    }
    // fetch throws TypeError for DNS/connection/CORS-level failures
    throw new ProviderError("network", `${provider} network error: ${e.message}`, { provider });
  } finally {
    clearTimeout(timer);
  }
}
