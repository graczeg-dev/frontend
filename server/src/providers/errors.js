/**
 * A provider failure with a stable, machine-readable `kind` so the API and UI
 * can show a plain-English message AND a precise technical reason.
 */
export class ProviderError extends Error {
  /**
   * @param {string} kind  one of: no_credits | auth | rate_limit | bad_request |
   *                        not_configured | upstream | network | timeout | unknown
   * @param {string} message human-readable technical detail
   * @param {object} [meta]  { provider, status, raw }
   */
  constructor(kind, message, meta = {}) {
    super(message);
    this.name = "ProviderError";
    this.kind = kind;
    this.provider = meta.provider || null;
    this.status = meta.status ?? null;
    this.raw = meta.raw ?? null;
  }

  toJSON() {
    return {
      kind: this.kind,
      message: this.message,
      provider: this.provider,
      status: this.status,
    };
  }
}

/** Plain-English copy per error kind, for the friendly popup. */
export const FRIENDLY = {
  no_credits:
    "The connected provider key is out of credits, so this request couldn't run. Add credits and try again — nothing was lost.",
  auth:
    "The provider rejected the API key. Double-check it's correct and still active.",
  rate_limit:
    "The provider is rate-limiting requests right now. Wait a few seconds and try again.",
  bad_request:
    "The provider couldn't process that request. The model name or input may be invalid.",
  not_configured:
    "That step needs a provider key that isn't set on the server. Add it to the server's .env and restart.",
  upstream:
    "The provider had a server-side error. This is on their end — try again shortly.",
  network:
    "Couldn't reach the provider over the network. Check the server's internet connection.",
  timeout:
    "The provider took too long to respond and the request timed out.",
  unknown:
    "Something went wrong talking to the provider.",
};

/** Map an HTTP status + body into a ProviderError kind. */
export function classifyHttp(status, bodyText, provider) {
  const t = (bodyText || "").toLowerCase();
  let kind = "unknown";
  if (status === 402 || /insufficient|no remaining credit|out of credit|negative balance|add (more )?credit|insufficient_quota/.test(t)) kind = "no_credits";
  else if (status === 401 || status === 403) kind = "auth";
  else if (status === 429) kind = "rate_limit";
  else if (status >= 400 && status < 500) kind = "bad_request";
  else if (status >= 500) kind = "upstream";
  return new ProviderError(kind, `${provider} HTTP ${status}: ${(bodyText || "").slice(0, 240)}`, {
    provider, status, raw: bodyText,
  });
}
