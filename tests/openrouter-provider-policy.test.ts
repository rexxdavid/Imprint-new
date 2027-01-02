import { test } from "node:test";
import assert from "node:assert/strict";
import { openRouterProviderPolicy, extractDetailed } from "../src/lib/llm";
import { mockProviderSettings } from "./provider-fixture";

test("OpenRouter retention policy and actual request routing", async () => {
  await mockProviderSettings("openrouter");
  const keys = ["IMPRINT_OPENROUTER_RETENTION", "IMPRINT_SEMANTIC_PROVIDER_CLEARED", "IMPRINT_OPENROUTER_API_KEY", "IMPRINT_OPENROUTER_MODELS", "IMPRINT_AVA_CLIENT_KEY"];
  const previous = keys.map(k => process.env[k]);
  try {
    delete process.env.IMPRINT_OPENROUTER_RETENTION;
    delete process.env.IMPRINT_SEMANTIC_PROVIDER_CLEARED;
    delete process.env.IMPRINT_AVA_CLIENT_KEY;
    const strict = { data_collection: "deny", zdr: true, allow_fallbacks: false };
    assert.deepEqual(openRouterProviderPolicy(), strict);
    process.env.IMPRINT_OPENROUTER_RETENTION = "approved_safety_retention";
    assert.deepEqual(openRouterProviderPolicy(), strict);
    process.env.IMPRINT_SEMANTIC_PROVIDER_CLEARED = "1";
    const approved = { data_collection: "deny", zdr: false, only: ["OpenAI"], allow_fallbacks: false };
    assert.deepEqual(openRouterProviderPolicy(), approved);
    process.env.IMPRINT_OPENROUTER_API_KEY = "synthetic-test-key";
    process.env.IMPRINT_OPENROUTER_MODELS = "google/gemini-3.8-flash,openai/gpt-6.2-sol";
    const requests: unknown[] = [];
    const result = await extractDetailed("Synthetic test answer", 1, async (url, init) => {
      assert.equal(url,"https://openrouter.ai/api/v1/chat/completions");
      requests.push(JSON.parse(init.body));
      return { ok: false, status: 404, json: async () => ({}), text: async () => "unavailable" };
    });
    assert.equal(requests.length, 1);
    const request = requests[0] as { model: string; provider: unknown };
    assert.equal(request.model, "openai/gpt-6.2-sol");
    assert.deepEqual(request.provider, approved);
    assert.equal(result.coverage, null);
    assert.equal(result.provider, "rules");
    process.env.IMPRINT_OPENROUTER_RETENTION = "unknown";
    assert.deepEqual(openRouterProviderPolicy(), strict);
  } finally {
    keys.forEach((k,i) => { const v = previous[i]; if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  }
});
