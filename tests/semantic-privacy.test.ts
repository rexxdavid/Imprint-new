import {mockProviderSettings} from "./provider-fixture";
import test from "node:test";
import assert from "node:assert/strict";
import { createSession, saveStatus, saveAnswer, setSemanticConsent } from "../src/lib/sessions";
import { resetLocalDbForTests } from "../src/lib/db";

test("semantic requests require all permissions; legacy path cannot send; withdrawal works while disabled", async () => {
  const keys = ["OPENAI_API_KEY","IMPRINT_REALTIME_SEMANTIC","IMPRINT_ENABLE_CLIENT_AI","IMPRINT_SEMANTIC_PROVIDER_CLEARED","IMPRINT_REALTIME_LOCAL","IMPRINT_GEMINI_API_KEY","IMPRINT_LLM_API_KEY","IMPRINT_OPENROUTER_API_KEY","IMPRINT_LLM_BASE_URL","IMPRINT_LLM_MODEL"];
  const previous = keys.map(k=>process.env[k]);
  const originalFetch = globalThis.fetch;
  let calls = 0;
  try {
    process.env.OPENAI_API_KEY = "synthetic-not-a-real-key";
    await mockProviderSettings("openai",false);
    process.env.IMPRINT_GEMINI_API_KEY = "synthetic-not-a-real-key";
    delete process.env.IMPRINT_LLM_API_KEY;
    delete process.env.IMPRINT_OPENROUTER_API_KEY;
    delete process.env.IMPRINT_LLM_BASE_URL;
    delete process.env.IMPRINT_LLM_MODEL;
    process.env.IMPRINT_REALTIME_LOCAL = "0";
    globalThis.fetch = async (_input, init) => {
      calls++;
      assert.ok(init?.body);
      return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({fields:[]})}}]}),{status:200,headers:{"content-type":"application/json"}});
    };
    const configure = (semantic:boolean, enabled:boolean, cleared:boolean) => {
      process.env.IMPRINT_REALTIME_SEMANTIC = semantic?"1":"0";
      process.env.IMPRINT_ENABLE_CLIENT_AI = enabled?"1":"0";
      process.env.IMPRINT_SEMANTIC_PROVIDER_CLEARED = cleared?"1":"0";
    };
    for (const mode of ["write","voice"] as const) {
      for (const semantic of [false,true]) for (const enabled of [false,true]) for (const cleared of [false,true]) for (const consent of [false,true]) {
        // Establish consent while available, then vary deployment flags.
        configure(true,true,true);
        const visitor = "privacy-"+mode+semantic+enabled+cleared+consent;
        const session = await createSession({name:"Synthetic",email:"synthetic@example.invalid",mode},visitor);
        assert.ok(session);
        if(consent) assert.ok(await setSemanticConsent(session.token,true));
        configure(semantic,enabled,cleared);
        const view = await saveStatus(session.token,{startingFromScratch:true},true);
        assert.ok(view?.prompt);
        const before = calls;
        const result = await saveAnswer(session.token,{questionId:view.prompt.questionId,subKey:view.prompt.subKey,text:"We are developing a skincare brand for adults.",source:mode==="voice"?"voice":"typed"},visitor);
        assert.ok(result);
        if(semantic&&enabled&&cleared&&consent) assert.ok(calls>before,"authorized provider request expected");
        else assert.equal(calls,before,"unauthorized provider request");
        configure(false,false,false);
        const withdrawn=await setSemanticConsent(session.token,false);
        assert.equal(withdrawn?.semanticConsent,false);
        assert.equal(await setSemanticConsent(session.token,true),null);
      }
    }
  } finally {
    globalThis.fetch = originalFetch;
    keys.forEach((k,i)=>{if(previous[i]===undefined)delete process.env[k];else process.env[k]=previous[i];});
    await resetLocalDbForTests();
  }
});
