import assert from "node:assert/strict";
import test from "node:test";
import { extractDetailed, extractWithLlm, parseModelJson } from "../src/lib/llm";
import { AIProviderError } from "../src/lib/ai-provider";
import { sql } from "../src/lib/db";
import { mockProviderSettings } from "./provider-fixture";

const envNames = ["OPENAI_API_KEY", "IMPRINT_AVA_CLIENT_KEY", "IMPRINT_LLM_API_KEY", "IMPRINT_GEMINI_API_KEY", "IMPRINT_OPENROUTER_API_KEY", "IMPRINT_LLM_BASE_URL", "IMPRINT_LLM_MODEL", "IMPRINT_OPENROUTER_MODELS", "IMPRINT_OPENROUTER_RETENTION", "IMPRINT_SEMANTIC_PROVIDER_CLEARED"] as const;
const saved = envNames.map(name => process.env[name]);
test.beforeEach(() => { for (const name of envNames) delete process.env[name]; });
test.afterEach(() => { envNames.forEach((name, i) => { if (saved[i] === undefined) delete process.env[name]; else process.env[name] = saved[i]; }); });

test("strips json code fences and surrounding prose", () => {
  const fenced = parseModelJson('```json\n{"fields":[{"key":"audience","confidence":0.9,"value":"young professionals"}]}\n```');
  assert.equal((fenced as { fields: { key: string }[] }).fields[0].key, "audience");
  const prose = parseModelJson('Here you go:\n{"fields":[{"key":"offer","confidence":0.8,"value":"shirts"}]}\nThanks');
  assert.equal((prose as { fields: { key: string }[] }).fields[0].key, "offer");
});

test("OpenAI is the default, even when legacy and alternative provider keys exist", async () => {
  await mockProviderSettings("openai", false);
  process.env.OPENAI_API_KEY = "openai-test-key";
  process.env.IMPRINT_OPENROUTER_API_KEY = "alternative-test-key";
  process.env.IMPRINT_GEMINI_API_KEY = "legacy-test-key";
  process.env.IMPRINT_LLM_API_KEY = "legacy-test-key";
  const seen: { url: string; model: string }[] = [];
  const coverage = await extractWithLlm("People furnishing a first apartment.", 6, async (url, init) => {
    const body = JSON.parse(init.body);
    seen.push({ url, model: body.model });
    assert.equal(init.headers.authorization, "Bearer openai-test-key");
    assert.equal(body.store, false);
    assert.equal(body.max_tokens, 4096);
    assert.equal("provider" in body, false);
    return new Response(JSON.stringify({ choices: [{ message: { content: '```json\n{"fields":[{"key":"audience","confidence":0.91,"value":"first apartments"}]}\n```' } }] }));
  });
  assert.deepEqual(seen, [{ url: "https://api.openai.com/v1/chat/completions", model: "gpt-4.1" }]);
  assert.equal(coverage?.audience?.confidence, 0.91);
  assert.equal(coverage?.audience?.fromQuestion, 6);
});

test("the admin-selected model is not replaced on failure, regardless of legacy env mappings", async () => {
  const settings = await mockProviderSettings("openai", false);
  settings.models.openai.ava = "gpt-5.4";
  await sql("update imprint_ai_settings set models=$1::jsonb where id=1", [JSON.stringify(settings.models)]);
  process.env.OPENAI_API_KEY = "openai-test-key";
  process.env.IMPRINT_OPENROUTER_API_KEY = "alternative-test-key";
  process.env.IMPRINT_LLM_MODEL = "legacy-custom-model";
  process.env.IMPRINT_LLM_BASE_URL = "https://example.test/v1";
  const seen: { url: string; model: string }[] = [];
  const result = await extractDetailed("A calm tableware brand.", 1, async (url, init) => {
    const body = JSON.parse(init.body);
    seen.push({ url, model: body.model });
    assert.equal(body.max_completion_tokens, 4096);
    assert.equal("temperature" in body, false);
    return new Response("selected model unavailable", { status: 500 });
  });
  assert.deepEqual(seen, [{ url: "https://api.openai.com/v1/chat/completions", model: "gpt-5.4" }]);
  assert.equal(result.coverage, null);
  assert.match(result.error, /openai gpt-5\.4: HTTP 500/);
});

test("an explicit OpenRouter selection uses its configured model and privacy policy", async () => {
  await mockProviderSettings("openrouter");
  process.env.OPENAI_API_KEY = "available-but-unselected";
  process.env.IMPRINT_OPENROUTER_API_KEY = "or-key";
  process.env.IMPRINT_OPENROUTER_MODELS = "ignored-primary,ignored-secondary";
  const seen: { url: string; model: string }[] = [];
  const result = await extractDetailed("A small honey company.", 1, async (url, init) => {
    const body = JSON.parse(init.body);
    seen.push({ url, model: body.model });
    assert.deepEqual(body.provider, { data_collection: "deny", zdr: true, allow_fallbacks: false });
    assert.equal(body.max_tokens, 4096);
    assert.equal(init.headers.authorization, "Bearer or-key");
    assert.equal(init.headers["HTTP-Referer"], "https://imprint.studio");
    assert.equal(init.headers["X-Title"], "IMPRINT");
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"fields":[{"key":"brand","confidence":0.9,"value":"honey company"}]}' } }] }));
  });
  assert.equal(result.provider, "openrouter");
  assert.equal(result.coverage?.brand?.confidence, 0.9);
  assert.deepEqual(seen, [{ url: "https://openrouter.ai/api/v1/chat/completions", model: "openai/gpt-6.2-sol" }]);
});

test("a selected OpenRouter failure does not call another model or OpenAI", async () => {
  await mockProviderSettings("openrouter");
  process.env.OPENAI_API_KEY = "available-but-unselected";
  process.env.IMPRINT_OPENROUTER_API_KEY = "or-key";
  process.env.IMPRINT_OPENROUTER_MODELS = "ignored-primary,ignored-secondary";
  const seen: { url: string; model: string }[] = [];
  const result = await extractDetailed("A small honey company.", 1, async (url, init) => {
    const body = JSON.parse(init.body);
    seen.push({ url, model: body.model });
    assert.equal(body.provider.allow_fallbacks, false);
    return new Response("model not found", { status: 404 });
  });
  assert.deepEqual(seen, [{ url: "https://openrouter.ai/api/v1/chat/completions", model: "openai/gpt-6.2-sol" }]);
  assert.equal(result.coverage, null);
  assert.match(result.error, /openrouter openai\/gpt-6\.2-sol: HTTP 404 model not found/);
});

for (const provider of ["openai", "openrouter"] as const) {
  test(`a missing selected ${provider} key is a named error and never uses another key`, async () => {
    await mockProviderSettings(provider, false);
    if (provider === "openai") process.env.IMPRINT_OPENROUTER_API_KEY = "available-but-unselected";
    else process.env.OPENAI_API_KEY = "available-but-unselected";
    process.env.IMPRINT_GEMINI_API_KEY = "legacy-key";
    process.env.IMPRINT_LLM_API_KEY = "legacy-key";
    let called = false;
    await assert.rejects(extractWithLlm("Hello", 1, async () => {
      called = true;
      return new Response("{}");
    }), error => error instanceof AIProviderError && error.code === "ai_provider_key_missing" && error.provider === provider);
    assert.equal(called, false);
  });
}
