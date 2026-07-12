import { complete } from "../providers/openrouter.js";

const CRITIC_SYSTEM = `You are the QA CRITIC in an autonomous execution engine.

Given the user's original goal, the plan, and a summary of what each step actually
produced, judge whether the result genuinely satisfies the goal. Be skeptical: an
API returning output does not mean the goal was met. Check completeness, prompt
adherence, and whether any step errored or was blocked.

Respond JSON only:
{
  "passed": boolean,
  "score": number,            // 0-100
  "summary": string,          // 1-2 sentences, plain language
  "gaps": string,             // what's missing or weak; empty string if none
  "retry_steps": string[]     // ids of steps worth regenerating, if any
}`;

export async function critique(goal, plan, outputs, { model }) {
  const stepSummaries = plan.steps.map(s => {
    const o = outputs[s.id] || {};
    const status = o.error ? `ERROR: ${o.error.message}` : (s.blocked ? `BLOCKED: ${s.blocked_reason}` : "ok");
    const sample = (o.text || "").slice(0, 300);
    return `- [${s.id}] ${s.label} (${s.capability} via ${s.provider}) — ${status}\n  output: ${sample}`;
  }).join("\n");

  try {
    const res = await complete([
      { role: "system", content: CRITIC_SYSTEM },
      { role: "user", content: `GOAL:\n${goal}\n\nPLAN TITLE: ${plan.title}\n\nSTEP RESULTS:\n${stepSummaries}` },
    ], { model, json: true, maxTokens: 600, temperature: 0.2 });
    const json = res.json;
    return {
      _usage: { task: "qa", model: res.model, usage: res.usage, at: new Date().toISOString() },
      passed: !!json.passed,
      score: typeof json.score === "number" ? json.score : 0,
      summary: json.summary || "",
      gaps: json.gaps || "",
      retry_steps: Array.isArray(json.retry_steps) ? json.retry_steps : [],
    };
  } catch (e) {
    // QA failure is itself reported honestly, not silently passed.
    return { passed: false, score: 0, summary: `QA could not run: ${e.message}`, gaps: "", retry_steps: [], qaError: e.kind || "unknown" };
  }
}
