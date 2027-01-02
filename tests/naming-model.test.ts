import assert from "node:assert/strict";
import { test,type TestContext } from "node:test";
import { namingModel,NamingModelError } from "../src/lib/naming-engine/model";
import {providerFixture,priceFixture} from "./naming-provider-fixture";
import {createBudget} from "../src/lib/naming-engine/budget";
import {estimateUsage,listUsageEvents,priceRules,savePriceRule,withUsageContext} from "../src/lib/ai-usage";
import {sql} from "../src/lib/db";
import type { Job } from "../src/lib/naming-engine/editor";

const key="mock-only-naming-transport-credential";
const flags={
  IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_REALTIME_SEMANTIC:"1",
  IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",IMPRINT_OPENROUTER_MODELS:"openai/gpt-6.2-sol",
  IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention",
};
function cleared(t:TestContext){
  const names=[...Object.keys(flags),"OPENAI_API_KEY","IMPRINT_OPENAI_NAMING_MODEL"];
  const previous=Object.fromEntries(names.map(name=>[name,process.env[name]]));
  t.after(()=>{for(const [name,value] of Object.entries(previous)){
    if(value===undefined)delete process.env[name];else process.env[name]=value;
  }});
  Object.assign(process.env,flags);
  delete process.env.OPENAI_API_KEY;
  delete process.env.IMPRINT_OPENAI_NAMING_MODEL;
}
const job:Job={role:"director",system:"Judge the names. Return JSON.",data:{names:["Cedar","Spruce"]}};
const signal=new AbortController().signal;
const usage={prompt_tokens:123,completion_tokens:456,cost:0.0049};
const valid={
  model:"openai/gpt-6.2-sol",provider:"OpenAI",usage,
  choices:[{finish_reason:"stop",message:{content:'{"scores":[7,8]}'}}],
};

test("Each independent naming role makes one bounded request using only the supplied key and current job",async (t:TestContext)=>{
  cleared(t);
  const calls:{url:string;init:RequestInit}[]=[];
  const model=namingModel({prices:priceFixture,key,resolve:providerFixture("openrouter",valid.model,key),send:async (url,init)=>{
    calls.push({url:String(url),init:init!});return Response.json(valid);
  }});
  for(const role of ["generator","director","writer"] as const){
    const current={role,system:"JSON for "+role,data:{name:"Cedar",task:role}};
    assert.deepEqual(await model(current,signal),{value:{scores:[7,8]},costUSD:usage.cost});
    const {url,init}=calls.at(-1)!;
    assert.equal(url,"https://openrouter.ai/api/v1/chat/completions");
    assert.equal(init.redirect,"error");assert.equal(init.cache,"no-store");assert.equal(init.method,"POST");
    assert.equal(new Headers(init.headers).get("Authorization"),"Bearer "+key);
    const body=JSON.parse(String(init.body));
    assert.equal(body.model,valid.model);assert.equal(body.max_tokens,4096);
    assert.deepEqual(body.messages,[{role:"system",content:current.system},{role:"user",content:JSON.stringify(current.data)}]);
    assert.ok(!String(init.body).includes(key));
    assert.deepEqual(body.provider,{data_collection:"deny",zdr:false,only:["OpenAI"],allow_fallbacks:false,
      max_price:{prompt:2,completion:10,request:0}});
    assert.deepEqual(body.prompt_cache_options,{mode:"explicit"});
    assert.equal(body.usage.include,true);assert.equal(body.response_format.type,"json_object");
    assert.ok((28_000*body.provider.max_price.prompt+body.max_tokens*body.provider.max_price.completion)/1e6<0.10);
  }
  assert.equal(calls.length,3);
});

test("No request before all clearances, no ambient key fallback, no hidden large request or attached key",async (t:TestContext)=>{
  cleared(t);
  let sent=0;
  const send:typeof fetch=async()=>{sent++;return Response.json(valid)};
  const model=namingModel({prices:priceFixture,key,resolve:providerFixture("openrouter",valid.model,key),send});
  for(const [name,value] of Object.entries(flags).filter(([name])=>name!=="IMPRINT_OPENROUTER_MODELS")){
    delete process.env[name];
    await assert.rejects(model(job,signal),/provider_disabled/);
    process.env[name]=value;
  }
  await assert.rejects(namingModel({prices:priceFixture,resolve:providerFixture("openrouter",valid.model,""),send})(job,signal),/ai_provider_key_missing/);
  await assert.rejects(model(job,AbortSignal.abort()),/cancelled/);
  for (const data of [{name:key},undefined,"é".repeat(14000),{bad:BigInt(3)}])
    await assert.rejects(model({...job,data},signal),/invalid_naming_job/);
  await assert.rejects(model({...job,system:key},signal),/invalid_naming_job/);
  assert.equal(sent,0);
});

test("Malformed, misrouted and over-budget completions fail closed with no retry and no raw diagnostics",async (t:TestContext)=>{
  cleared(t);
  const cases:[() => Response,string,boolean?][]=[
    [()=>{throw Error("private diagnostics "+key)},"naming_unavailable"],
    [()=>new Response("private diagnostics",{status:429}),"naming_provider_error_429"],
    [()=>new Response("private diagnostics",{status:402}),"naming_provider_error_402"],
    [()=>new Response("private diagnostics",{status:503}),"naming_provider_error_503"],
    [()=>new Response("x".repeat(131073)),"oversized_naming_result"],
    [()=>Response.json({...valid,model:"other"}),"provider_mismatch"],
    [()=>Response.json({...valid,provider:"other"}),"provider_mismatch"],
    [()=>Response.json({...valid,usage:{}}),"unverified_usage"],
    [()=>Response.json({...valid,usage:{...usage,cost:-1}}),"unverified_usage"],
    [()=>Response.json({...valid,usage:{...usage,prompt_tokens:28001}}),"spend_limit",true],
    [()=>Response.json({...valid,usage:{...usage,completion_tokens:4097}}),"spend_limit",true],
    [()=>Response.json({...valid,usage:{...usage,cost:0.1001}}),"spend_limit",true],
    [()=>Response.json({...valid,choices:[{finish_reason:"length",message:{content:"private diagnostics"}}]}),"incomplete_naming_result",true],
    [()=>Response.json({...valid,choices:[{finish_reason:"stop",message:{content:JSON.stringify({value:key})}}]}),"incomplete_naming_result",true],
    [()=>Response.json({...valid,choices:[{finish_reason:"stop",message:{content:"private diagnostics"}}]}),"invalid_naming_result",true],
  ];
  for(const [result,code,charged] of cases){
    let sent=0;
    const model=namingModel({prices:priceFixture,key,resolve:providerFixture("openrouter",valid.model,key),send:async()=>{sent++;return result();}});
    await assert.rejects(model(job,signal),(error:unknown)=>{
      if(!(error instanceof NamingModelError))return false;
      assert.equal(error.code,code);assert.equal(!!error.usage,!!charged);
      assert.ok(!JSON.stringify(error).includes(key)&&!JSON.stringify(error).includes("private diagnostics"));
      return true;
    });
    assert.equal(sent,1);
  }
});

test("A cancelled response keeps metered usage and discards the output",async (t:TestContext)=>{
  cleared(t);
  const controller=new AbortController();
  const model=namingModel({prices:priceFixture,key,resolve:providerFixture("openrouter",valid.model,key),send:async()=>{controller.abort();return Response.json(valid);}});
  await assert.rejects(model(job,controller.signal),(error:unknown)=>error instanceof NamingModelError &&
    error.code==="cancelled" && error.usage?.costUSD===usage.cost);
});

const openaiKey="mock-only-openai-naming-credential";
const openaiValid={
  model:"gpt-6.2-sol",
  usage:{prompt_tokens:123,completion_tokens:456},
  choices:[{finish_reason:"stop",message:{content:'{"scores":[7,8]}'}}],
};

test("OpenRouter failures never fall back even when a direct OpenAI key exists",async t=>{
  cleared(t);process.env.OPENAI_API_KEY=openaiKey;
  for(const fail of [()=>new Response("private body",{status:402}),()=>new Response("private body",{status:429}),
    ()=>new Response("private body",{status:503}),()=>{throw Error("private network body");}]){
    const urls:string[]=[];
    const model=namingModel({prices:priceFixture,key,resolve:providerFixture("openrouter",valid.model,key),send:async url=>{urls.push(String(url));return fail();}});
    await assert.rejects(model(job,signal),/naming_(?:provider_error_(?:402|429|503)|unavailable)/);
    assert.deepEqual(urls,["https://openrouter.ai/api/v1/chat/completions"]);
  }
});

test("Selecting direct OpenAI uses its configured model without consulting the legacy router key",async t=>{
  cleared(t);
  const urls:string[]=[];
  const model=namingModel({prices:priceFixture,key:"legacy-router-key",resolve:providerFixture("openai",openaiValid.model,openaiKey),send:async(url,init)=>{
    urls.push(String(url));
    const body=JSON.parse(String(init?.body));
    assert.equal(body.model,openaiValid.model);assert.equal(body.provider,undefined);
    assert.equal(new Headers(init?.headers).get("authorization"),"Bearer "+openaiKey);
    return Response.json(openaiValid);
  }});
  assert.deepEqual(await model(job,signal),{value:{scores:[7,8]},costUSD:(2*123+10*456)/1_000_000});
  assert.deepEqual(urls,["https://api.openai.com/v1/chat/completions"]);
});

test("Naming prices cached snapshot usage before rejecting invalid content or over-budget output",async t=>{
  cleared(t);
  const model="gpt-4.1-2025-04-14";
  const rule={provider:"openai",model,variant:"",per:1_000_000};
  t.after(async()=>{await sql("delete from imprint_usage_prices where model=$1",[model]);});
  await savePriceRule({...rule,unit:"inputTokens",usd:4},"test");
  await savePriceRule({...rule,unit:"outputTokens",usd:16},"test");
  for(const [code,expected] of [["invalid_naming_result",0.006016],["spend_limit",0.104416]] as const){
    if(code==="spend_limit")await savePriceRule({...rule,unit:"outputTokens",usd:1000},"test");
    const budget=createBudget(async()=>Response.json({model,
      usage:{prompt_tokens:2000,completion_tokens:100,prompt_tokens_details:{cached_tokens:1024}},
      choices:[{finish_reason:"stop",message:{content:code==="spend_limit"?'{"ok":true}':"invalid private JSON"}}]}));
    assert.ok(await budget.reserve("model",10));
    const run=namingModel({resolve:providerFixture("openai","gpt-4.1",openaiKey),send:budget.modelSend});
    await assert.rejects(withUsageContext({engine:"naming",runId:code},()=>run(job,signal)),(error:unknown)=>{
      assert.ok(error instanceof NamingModelError);
      assert.equal(error.code,code);
      assert.equal(error.usage?.costUSD,expected);
      assert.doesNotMatch(JSON.stringify(error),/private/);
      return true;
    });
    assert.equal(budget.usage.modelUSD,expected);
    const [event]=(await listUsageEvents({engine:"naming"})).filter(e=>e.runId===code);
    assert.equal(estimateUsage(event,await priceRules()).usd,expected);
  }
});

test("The selected OpenAI provider exposes a named status error without storing diagnostics",async t=>{
  cleared(t);
  let requests=0;
  const model=namingModel({prices:priceFixture,resolve:providerFixture("openai",openaiValid.model,openaiKey),send:async()=>{
    requests++;return new Response("secret body "+openaiKey,{status:429});
  }});
  await assert.rejects(model(job,signal),(error:unknown)=>{
    assert.ok(error instanceof NamingModelError);
    assert.equal(error.code,"naming_openai_error_429");
    assert.doesNotMatch(JSON.stringify(error),/secret/);
    return true;
  });
  assert.equal(requests,1);
});
