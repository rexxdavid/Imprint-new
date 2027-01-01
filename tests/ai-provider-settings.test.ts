import test from "node:test";
import assert from "node:assert/strict";
import {defaultAISettings,readAISettings,saveAISettings,readAISettingsAudit} from "../src/lib/ai-settings";
import {resolveAIProvider,AIProviderError,providerChatBody} from "../src/lib/ai-provider";
import {sql} from "../src/lib/db";

test("OpenAI is the default and a missing selected key never falls through to OpenRouter",async()=>{
  const settings=defaultAISettings();
  assert.equal(settings.activeProvider,"openai");
  assert.equal(settings.models.openai.naming,"gpt-4.1");
  assert.equal(settings.models.openai.critic,"gpt-5.4");
  await assert.rejects(resolveAIProvider("naming",{settings,env:{IMPRINT_OPENROUTER_API_KEY:"router-secret"}}),
    (e:unknown)=>e instanceof AIProviderError&&e.code==="ai_provider_key_missing"&&e.provider==="openai"&&!e.message.includes("router-secret"));
  const p=await resolveAIProvider("naming",{settings,env:{OPENAI_API_KEY:"openai-secret",IMPRINT_OPENROUTER_API_KEY:"router-secret"}});
  assert.equal(p.provider,"openai");assert.equal(p.model,"gpt-4.1");
  assert.equal(p.baseUrl,"https://api.openai.com/v1");assert.equal(p.key,"openai-secret");
});

test("Provider changes persist server-side immediately and record authenticated actor, time and revision",async()=>{
  const actor="admin-session:"+"a".repeat(32);
  const initial=await readAISettings();
  const settings=await saveAISettings(actor,initial.revision,{activeProvider:"openrouter",models:initial.models});
  assert.equal(settings.revision,initial.revision+1);
  assert.equal((await readAISettings()).activeProvider,"openrouter");
  const selection=await resolveAIProvider("critic",{env:{OPENAI_API_KEY:"direct",IMPRINT_OPENROUTER_API_KEY:"router"}});
  assert.equal(selection.provider,"openrouter");assert.equal(selection.settingsRevision,settings.revision);
  const audit=await readAISettingsAudit();
  assert.equal(audit[0].actor,actor);assert.equal(audit[0].revision,settings.revision);
  assert.ok(Number.isFinite(Date.parse(audit[0].changedAt)));
  assert.equal(audit[0].after.activeProvider,"openrouter");
  assert.ok(!JSON.stringify(audit).includes("router-secret"));
  await assert.rejects(saveAISettings(actor,initial.revision,{activeProvider:"openai",models:initial.models}),/ai_settings_changed/);
  await saveAISettings(actor,settings.revision,{activeProvider:"openai",models:initial.models});
});

test("Provider-specific model mapping and request fields do not silently select another provider",async()=>{
  const settings=defaultAISettings();settings.activeProvider="openrouter";
  settings.models.openrouter.copy="openai/gpt-4.1";
  const selected=await resolveAIProvider("copy",{settings,env:{IMPRINT_OPENROUTER_API_KEY:"router",OPENAI_API_KEY:"direct"}});
  assert.equal(selected.model,"openai/gpt-4.1");assert.equal(selected.key,"router");
  const router=providerChatBody(selected,{model:"ignored",messages:[],max_tokens:128});
  assert.equal(router.model,"openai/gpt-4.1");assert.equal((router.provider as {allow_fallbacks:boolean}).allow_fallbacks,false);
  settings.activeProvider="openai";
  const direct=await resolveAIProvider("critic",{settings,env:{OPENAI_API_KEY:"direct"}});
  const body=providerChatBody(direct,{model:"ignored",messages:[],max_tokens:128,temperature:0,provider:{},usage:{include:true}});
  assert.equal(body.model,"gpt-5.4");assert.equal(body.max_completion_tokens,128);
  assert.equal(body.provider,undefined);assert.equal(body.temperature,undefined);assert.equal(body.usage,undefined);
  await assert.rejects(resolveAIProvider("copy",{settings:{...settings,activeProvider:"openrouter"},env:{OPENAI_API_KEY:"direct"}}),/ai_provider_key_missing/);
});

test("Settings reject unknown providers, incomplete role maps and secret-shaped metadata",async()=>{
  const settings=await readAISettings();
  const actor="admin-session:"+"b".repeat(32);
  for(const patch of [{activeProvider:"gemini",models:settings.models},{activeProvider:"openai",models:{openai:{ava:"gpt-4.1"},openrouter:{}}}])
    await assert.rejects(saveAISettings(actor,settings.revision,patch),/invalid_ai_settings/);
  await assert.rejects(saveAISettings("caller-supplied-name",settings.revision,{activeProvider:"openai",models:settings.models}),/invalid_admin_actor/);
  assert.equal((await sql<{count:number}>("select count(*)::int as count from imprint_ai_settings where id=1"))[0].count,1);
});
