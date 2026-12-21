import assert from "node:assert/strict";
import test from "node:test";
import { AVA_AUDIO_SCOPE, audioGranted, qaEnabled } from "../src/lib/ava-gate";

const db = "postgresql://fake:synthetic@imprint-qa-db:5432/imprint_qa";
const approved = {
  NODE_ENV: "production" as const, DATABASE_URL: db, DATABASE_URL_UNPOOLED: db,
  IMPRINT_REQUIRE_DATABASE: "1", IMPRINT_ENABLE_CLIENT_AI: "1", IMPRINT_REALTIME_SEMANTIC: "1",
  IMPRINT_SEMANTIC_PROVIDER_CLEARED: "1", IMPRINT_ENABLE_FOLLOWUP: "1",
  IMPRINT_OPENROUTER_RETENTION: "approved_safety_retention", IMPRINT_OPENROUTER_MODELS: "openai/gpt-6.2-sol",
};

test("E439 namespace and policy are sufficient without reconfiguring text", () => {
  assert.ok(qaEnabled(approved));
  for (const key of Object.keys(approved).filter(k=>k!=="NODE_ENV")) {
    assert.equal(qaEnabled({...approved, [key]: undefined}),false,key);
  }
  assert.equal(qaEnabled({...approved, IMPRINT_AVA_QA:"0"}),false);
  assert.equal(qaEnabled({...approved, IMPRINT_REALTIME_LOCAL:"1"}),false);
});

test("wrong client, credentials namespace and URL overrides cannot pass either gate", () => {
  for (const target of ["postgres://imprint-client-db/imprint_client",db+"?host=other",db+"#client",
    db.replace("5432","5433"),db.replace("imprint-qa-db","imprint-qa-db.invalid"),"http://imprint-qa-db/imprint_qa",
    "postgresql://127.0.0.1/ava_qa","not a database",""]) {
    for (const toggle of [undefined,"1"]) {
      const next = {...approved,IMPRINT_AVA_QA:toggle};
      assert.equal(qaEnabled({...next,DATABASE_URL:target}),false);
      assert.equal(qaEnabled({...next,DATABASE_URL_UNPOOLED:target}),false);
    }
  }
  assert.equal(qaEnabled({...approved,IMPRINT_DATABASE_URL:"postgresql://other/client"}),false);
});

test("synthetic CI requires the shared OpenRouter fixture key, exact disposable bindings and explicit gates", () => {
  const url = "postgresql://ava:synthetic@127.0.0.1:5432/ava_qa";
  const ci = {...approved, DATABASE_URL:url, DATABASE_URL_UNPOOLED:url, GITHUB_ACTIONS:"true",
    IMPRINT_AVA_QA:"1", IMPRINT_ACCEPTANCE_SYNTHETIC:"1",
    IMPRINT_OPENROUTER_API_KEY:"e441-fixture-only" };
  assert.ok(qaEnabled(ci));
  for (const key of ["GITHUB_ACTIONS","IMPRINT_AVA_QA","IMPRINT_ACCEPTANCE_SYNTHETIC",
    "IMPRINT_OPENROUTER_API_KEY"]) {
    assert.equal(qaEnabled({...ci,[key]:undefined}),false,key);
  }
  assert.equal(qaEnabled({...ci,DATABASE_URL:db}),false);
  assert.equal(qaEnabled({...ci,IMPRINT_OPENROUTER_API_KEY:"wrong-fixture"}),false);
  assert.equal(qaEnabled({...approved,IMPRINT_OPENROUTER_API_KEY:"e441-fixture-only"}),false);
});

test("audio requires the latest recorded consent to cover this gateway explicitly", () => {
  const old = { semantic:true, audio:true };
  const current = { ...old, audioScope:"openrouter-azure-mai-v2" };
  assert.equal(AVA_AUDIO_SCOPE, current.audioScope);
  assert.ok(audioGranted(true, [old,current]));
  assert.equal(audioGranted(false, [current]),false);
  for (const audit of [null, {}, [], [{ ...current, audioScope:"openrouter-azure-realtime-v1" }], [{ ...current, audioScope:"openrouter-realtime-v1" }], [old], [current,old], [{ ...current, audioScope:"direct" }],
    [current,{ ...current, audio:false }], [current,{ ...current, semantic:false }]]) {
    assert.equal(audioGranted(true,audit),false);
  }
});
