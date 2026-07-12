import { test } from "node:test";
import assert from "node:assert/strict";
import { plan } from "../src/orchestrator/planner.js";

const hasKey = !!process.env.OPENROUTER_API_KEY;

test("planner produces a minimal, consolidated plan for a video goal", { skip: !hasKey ? "set OPENROUTER_API_KEY to run" : false }, async () => {
  const p = await plan("Create a 20-second cinematic short with a character speaking a line of dialogue", { model: process.env.AUTO_MODEL || "anthropic/claude-opus-4.8" });
  assert.ok(p.steps.length >= 2 && p.steps.length <= 7, "step count in range");
  // Consolidation expectation: should NOT have separate voice + lipsync steps split out
  const caps = p.steps.map(s => s.capability);
  const splitVoice = caps.includes("voice") && caps.includes("video");
  assert.ok(!splitVoice, "voice should be consolidated into video, not a separate step");
  assert.ok(typeof p.rationale === "string" && p.rationale.length > 0, "has rationale");
});
