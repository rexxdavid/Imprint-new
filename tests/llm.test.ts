import assert from "node:assert/strict";
import test from "node:test";
import { extractDetailed, extractWithLlm, parseModelJson } from "../src/lib/llm";

const saved = {
  key: process.env.IMPRINT_LLM_API_KEY,
  gemini: process.env.IMPRINT_GEMINI_API_KEY,
  openrouter: process.env.IMPRINT_OPENROUTER_API_KEY,
  base: process.env.IMPRINT_LLM_BASE_URL,
  model: process.env.IMPRINT_LLM_MODEL,
  routerModels: process.env.IMPRINT_OPENROUTER_MODELS,
};

test.afterEach(() => {
  for (const [name, value] of [
    ["IMPRINT_LLM_API_KEY", saved.key],
    ["IMPRINT_GEMINI_API_KEY", saved.gemini],
    ["IMPRINT_OPENROUTER_API_KEY", saved.openrouter],
    ["IMPRINT_LLM_BASE_URL", saved.base],
    ["IMPRINT_LLM_MODEL", saved.model],
    ["IMPRINT_OPENROUTER_MODELS", saved.routerModels],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

test("strips json code fences and surrounding prose", () => {
  const fenced = parseModelJson('```json\n{"fields":[{"key":"audience","confidence":0.9,"value":"young professionals"}]}\n```');
  assert.equal((fenced as { fields: { key: string }[] }).fields[0].key, "audience");
  const prose = parseModelJson('Here you go:\n{"fields":[{"key":"offer","confidence":0.8,"value":"shirts"}]}\nThanks');
  assert.equal((prose as { fields: { key: string }[] }).fields[0].key, "offer");
});

function fakeFetch(handler: (body: { model?: string }) => { status: number; body: unknown }) {
  return async (_url: string, init: { body: string }) => {
    const result = handler(JSON.parse(init.body) as { model?: string });
    return {
      ok: result.status >= 200 && result.status < 300,
      status: result.status,
      json: async () => result.body,
      text: async () => (typeof result.body === "string" ? result.body : JSON.stringify(result.body)),
    };
  };
}

test("uses Gemini by default and falls back when the first model errors", async () => {
  delete process.env.IMPRINT_LLM_BASE_URL;
  delete process.env.IMPRINT_LLM_MODEL;
  delete process.env.IMPRINT_GEMINI_API_KEY;
  delete process.env.IMPRINT_OPENROUTER_API_KEY;
  process.env.IMPRINT_LLM_API_KEY = "test-key";
  const seen: { url: string; model: string }[] = [];
  const fetcher = async (url: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as { model: string; temperature?: number };
    assert.equal("temperature" in body, false);
    seen.push({ url, model: body.model });
    if (body.model === "gemini-3.5-flash-lite") {
      return { ok: false, status: 404, json: async () => ({}), text: async () => "model not found" };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: '```json\n{"fields":[{"key":"audience","confidence":0.91,"value":"first apartments"}]}\n```' } }],
      }),
      text: async () => "",
    };
  };
  const coverage = await extractWithLlm("People furnishing a first apartment.", 6, fetcher);
  assert.equal(seen[0]?.model, "gemini-3.5-flash-lite");
  assert.match(seen[0]?.url ?? "", /generativelanguage\.googleapis\.com\/v1beta\/openai\/chat\/completions$/);
  assert.equal(seen[1]?.model, "gemini-3.1-flash-lite");
  assert.equal(coverage?.audience?.confidence, 0.91);
});

test("a custom model is not replaced, and any failure returns no extraction", async () => {
  delete process.env.IMPRINT_OPENROUTER_API_KEY;
  delete process.env.IMPRINT_GEMINI_API_KEY;
  process.env.IMPRINT_LLM_API_KEY = "test-key";
  process.env.IMPRINT_LLM_MODEL = "gemini-2.5-pro";
  process.env.IMPRINT_LLM_BASE_URL = "https://example.test/v1";
  const models: string[] = [];
  const coverage = await extractWithLlm(
    "A calm tableware brand.",
    1,
    fakeFetch((body) => {
      models.push(body.model ?? "");
      return { status: 500, body: "nope" };
    }),
  );
  assert.deepEqual(models, ["gemini-2.5-pro"]);
  assert.equal(coverage, null);
});

test("OpenRouter takes precedence and falls back only within the gateway", async () => {
  delete process.env.IMPRINT_LLM_BASE_URL;
  delete process.env.IMPRINT_LLM_MODEL;
  delete process.env.IMPRINT_GEMINI_API_KEY;
  process.env.IMPRINT_LLM_API_KEY = "gemini-key";
  process.env.IMPRINT_OPENROUTER_API_KEY = "or-key";
  process.env.IMPRINT_OPENROUTER_MODELS = "openai/gpt-6.2-sol,google/gemini-3.8-flash";
  const seen: { url: string; model: string; referer?: string; title?: string }[] = [];
  const result = await extractDetailed("A small honey company.", 1, async (url, init) => {
    const body = JSON.parse(init.body) as { model: string };
    seen.push({ url, model: body.model, referer: init.headers["HTTP-Referer"], title: init.headers["X-Title"] });
    if (url.includes("generativelanguage.googleapis.com")) {
      return { ok: false, status: 400, json: async () => ({}), text: async () => "API_KEY_INVALID" };
    }
    const policy = JSON.parse(init.body);
    assert.deepEqual(policy.provider, { data_collection: "deny", zdr: true });
    assert.equal(policy.max_tokens, 4096);
    assert.equal(init.headers.authorization, "Bearer or-key");
    if (body.model === "google/gemini-3.8-flash") {
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: '{"fields":[{"key":"brand","confidence":0.9,"value":"honey company"}]}' } }] }),
        text: async () => "",
      };
    }
    return { ok: false, status: 500, json: async () => ({}), text: async () => "should not be called" };
  });
  assert.equal(result.provider, "openrouter");
  assert.equal(result.coverage?.brand?.confidence, 0.9);
  assert.equal(seen.filter((call) => call.url.includes("generativelanguage")).length, 0);
  assert.deepEqual(seen.map(call => call.model), ["openai/gpt-6.2-sol", "google/gemini-3.8-flash"]);
  assert.equal(seen.at(-1)?.referer, "https://brand-discovery.apps.grok.bot");
  assert.equal(seen.at(-1)?.title, "IMPRINT Discovery");
});

test("missing key does not call the provider", async () => {
  delete process.env.IMPRINT_LLM_API_KEY;
  delete process.env.IMPRINT_GEMINI_API_KEY;
  delete process.env.IMPRINT_OPENROUTER_API_KEY;
  let called = false;
  const coverage = await extractWithLlm("Hello", 1, async () => {
    called = true;
    return { ok: true, status: 200, json: async () => ({}), text: async () => "" };
  });
  assert.equal(called, false);
  assert.equal(coverage, null);
});
