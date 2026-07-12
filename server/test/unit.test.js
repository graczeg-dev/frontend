import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyHttp, ProviderError, FRIENDLY } from "../src/providers/errors.js";
import { parseJsonLoose } from "../src/providers/openrouter.js";
import { capabilityCatalog, catalogForPrompt } from "../src/providers/registry.js";

test("classifyHttp: 402 is no_credits", () => {
  const e = classifyHttp(402, "insufficient credits", "openrouter");
  assert.equal(e.kind, "no_credits");
  assert.ok(FRIENDLY[e.kind]);
});

test("classifyHttp: 401 is auth, 429 is rate_limit, 500 is upstream", () => {
  assert.equal(classifyHttp(401, "", "x").kind, "auth");
  assert.equal(classifyHttp(429, "", "x").kind, "rate_limit");
  assert.equal(classifyHttp(503, "", "x").kind, "upstream");
});

test("classifyHttp: credit phrases in body trigger no_credits even on 400", () => {
  assert.equal(classifyHttp(400, "please add more credits", "x").kind, "no_credits");
});

test("ProviderError.toJSON exposes kind/message/provider/status", () => {
  const e = new ProviderError("auth", "bad key", { provider: "openrouter", status: 401 });
  assert.deepEqual(e.toJSON(), { kind: "auth", message: "bad key", provider: "openrouter", status: 401 });
});

test("parseJsonLoose handles fenced and prose-wrapped JSON", () => {
  assert.deepEqual(parseJsonLoose('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJsonLoose('Sure! {"a":2} done'), { a: 2 });
});

test("catalog marks veo as consolidating voice+lipsync", () => {
  const veo = capabilityCatalog().find(c => c.id === "openrouter:video");
  assert.ok(veo.consolidates.includes("voice"));
  assert.ok(veo.consolidates.includes("lipsync"));
});

test("catalogForPrompt mentions consolidation guidance", () => {
  assert.match(catalogForPrompt(), /consolidates/);
});
