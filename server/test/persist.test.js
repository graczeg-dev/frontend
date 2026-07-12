import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveLimits } from "../src/limits.js";

test("resolveLimits: empty/auto means null (no cap)", () => {
  const l = resolveLimits({});
  assert.equal(l.maxTokensPerMessage, null);
  assert.equal(l.maxStepsPerExecution, null);
  assert.equal(l.allowVideo, true);
});

test("resolveLimits: a set number is honored, zero means auto", () => {
  const l = resolveLimits({ maxTokensPerMessage: 800, maxStepsPerExecution: 0 });
  assert.equal(l.maxTokensPerMessage, 800);
  assert.equal(l.maxStepsPerExecution, null);
});

test("resolveLimits: disabling media is respected", () => {
  const l = resolveLimits({ allowVideo: false, allowImage: false });
  assert.equal(l.allowVideo, false);
  assert.equal(l.allowImage, false);
});

import { plan as _plan } from "../src/orchestrator/planner.js";
// Note: full plan() needs a live key; here we only assert the module loads and
// exports correctly so the params path is wired. Live behavior is covered by smoke.
import { test as t2 } from "node:test";
import assert2 from "node:assert/strict";
t2("planner module exposes plan()", () => {
  assert2.equal(typeof _plan, "function");
});
