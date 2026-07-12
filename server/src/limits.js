/**
 * Budget & safety limits. DEFAULT IS AUTO: the AI decides what it needs and no
 * artificial cap is applied — the user's prepaid OpenRouter balance (with
 * auto-top-up off) is the true backstop. Users can dial limits DOWN whenever
 * they want, and anything they set is enforced SERVER-SIDE so a buggy client
 * can't exceed it.
 *
 * A limit value of null/undefined/"auto"/0 means "Auto — no cap".
 */
export function resolveLimits(clientLimits = {}) {
  const val = (v) => {
    if (v === null || v === undefined || v === "auto" || v === "" || Number(v) <= 0) return null; // auto
    const x = Number(v);
    return Number.isFinite(x) ? Math.floor(x) : null;
  };
  return {
    maxTokensPerMessage: val(clientLimits.maxTokensPerMessage),   // null = AI decides
    maxStepsPerExecution: val(clientLimits.maxStepsPerExecution), // null = AI decides
    maxVideoPerExecution: val(clientLimits.maxVideoPerExecution), // null = AI decides
    allowVideo: clientLimits.allowVideo !== false,
    allowImage: clientLimits.allowImage !== false,
  };
}
