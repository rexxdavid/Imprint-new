import assert from "node:assert/strict";
import test from "node:test";
import {extractDetailed} from "../src/lib/llm";
import {defaultAISettings} from "../src/lib/ai-settings";
import {resolveAIProvider,providerImageRequest,parseProviderImageReply} from "../src/lib/ai-provider";
import {withUsageSink,type UsageEvent} from "../src/lib/ai-usage";
import {avaConsentScopes} from "../src/lib/ava-provider-consent";
import {mockProviderSettings} from "./provider-fixture";
test("discovery uses the selected provider once, logs actual model, and never falls back after failure",async t=>{
 const env=process.env;t.after(()=>{process.env=env;});process.env={...env,OPENAI_API_KEY:"mock-openai",IMPRINT_OPENROUTER_API_KEY:"mock-router"};
 await mockProviderSettings("openai",false);const calls:string[]=[];const events:UsageEvent[]=[];
 const send=(async(url:unknown,init:RequestInit)=>{calls.push(String(url));const body=JSON.parse(String(init.body));assert.equal(body.model,"gpt-4.1");return Response.json({usage:{prompt_tokens:100,completion_tokens:20},choices:[{message:{content:JSON.stringify({fields:[{key:"audience",confidence:.9,value:"Neighbours"}]})}}]});}) as typeof fetch;
 const success=await withUsageSink(async e=>{events.push(e);},()=>extractDetailed("Neighbours",6,send));
 assert.equal(success.provider,"openai");assert.equal(success.coverage?.audience.value,"Neighbours");assert.equal(calls.length,1);
 assert.ok(events.some(e=>e.provider==="openai"&&e.model==="gpt-4.1"&&e.status==="succeeded"));
 const failure=await withUsageSink(async e=>{events.push(e);},()=>extractDetailed("Neighbours",6,(async(url)=>{calls.push(String(url));return new Response("unavailable",{status:503});}) as typeof fetch));
 assert.equal(calls.length,2);assert.ok(calls.every(url=>url.startsWith("https://api.openai.com/")));assert.match(failure.error,/openai gpt-4.1.*503/);
 delete process.env.OPENAI_API_KEY;await assert.rejects(extractDetailed("Neighbours",6,send),/ai_provider_key_missing/);assert.equal(calls.length,2);
});
test("image request routing keeps each provider's request format and inline approved references",async()=>{
 const settings=defaultAISettings();const env={OPENAI_API_KEY:"mock-openai",IMPRINT_OPENROUTER_API_KEY:"mock-router"};
 for(const provider of ["openai","openrouter"] as const){settings.activeProvider=provider;const selected=await resolveAIProvider("image",{settings,env});const req=providerImageRequest(selected,{prompt:"Original product scene",size:"1024x1024",images:["data:image/png;base64,YQ=="]});const body=JSON.parse(String(req.init.body));assert.equal(body.model,settings.models[provider].image);assert.ok(req.url.startsWith(selected.baseUrl));if(provider==="openrouter"){assert.equal(req.url,selected.baseUrl+"/images");assert.equal(body.provider.allow_fallbacks,false);assert.equal(body.input_references.length,1);}else{assert.equal(req.url,selected.baseUrl+"/images/edits");assert.equal(body.images.length,1);}
  assert.throws(()=>parseProviderImageReply(selected,{data:[{url:"https://external.invalid/image.png"}]}),/ai_provider_unavailable/);
 }
});
test("changing provider or model revision requires a new Ava permission scope",()=>{
 const one=defaultAISettings(),a=avaConsentScopes(one);one.activeProvider="openrouter";one.revision=1;const b=avaConsentScopes(one);
 assert.notEqual(a.providerScope,b.providerScope);assert.notEqual(a.audioScope,b.audioScope);assert.notEqual(a.reviewScope,b.reviewScope);
 one.revision=2;assert.notEqual(avaConsentScopes(one).providerScope,b.providerScope);
});
