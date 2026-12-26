import assert from "node:assert/strict";
import { test,type TestContext } from "node:test";
import { namingModel,NamingModelError } from "../src/lib/naming-engine/model";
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
  const model=namingModel({key,send:async (url,init)=>{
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
  const model=namingModel({key,send});
  for(const [name,value] of Object.entries(flags)){
    delete process.env[name];
    await assert.rejects(model(job,signal),/provider_disabled/);
    process.env[name]=value;
  }
  await assert.rejects(namingModel({key:"",send})(job,signal),/provider_disabled/);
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
    const model=namingModel({key,send:async()=>{sent++;return result();}});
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
  const model=namingModel({key,send:async()=>{controller.abort();return Response.json(valid);}});
  await assert.rejects(model(job,controller.signal),(error:unknown)=>error instanceof NamingModelError &&
    error.code==="cancelled" && error.usage?.costUSD===usage.cost);
});

const openaiKey="mock-only-openai-naming-credential";
const openaiValid={
  model:"gpt-6.2-sol",
  usage:{prompt_tokens:123,completion_tokens:456},
  choices:[{finish_reason:"stop",message:{content:'{"scores":[7,8]}'}}],
};

test("OpenRouter 402, 429, 5xx and network failures fall back to direct OpenAI without leaking bodies or keys",async (t:TestContext)=>{
  cleared(t);
  process.env.OPENAI_API_KEY=openaiKey;
  for(const fail of [
    ()=>new Response("private diagnostics "+openaiKey,{status:402}),
    ()=>new Response("private diagnostics "+openaiKey,{status:429}),
    ()=>new Response("private diagnostics "+openaiKey,{status:503}),
    ()=>{throw Error("offline "+openaiKey);},
  ]){
    const urls:string[]=[];
    const model=namingModel({key,send:async(url,init)=>{
      urls.push(String(url));
      if(String(url)==="https://openrouter.ai/api/v1/chat/completions")return fail();
      assert.equal(String(url),"https://api.openai.com/v1/chat/completions");
      assert.equal(new Headers(init?.headers).get("Authorization"),"Bearer "+openaiKey);
      const body=JSON.parse(String(init?.body));
      assert.equal(body.model,"gpt-6.2-sol");
      assert.equal(body.response_format.type,"json_object");
      assert.equal(body.max_tokens,4096);
      assert.equal(body.provider,undefined);
      return Response.json(openaiValid);
    }});
    const result=await model(job,signal);
    assert.deepEqual(result.value,{scores:[7,8]});
    assert.equal(result.costUSD,(2*123+10*456)/1_000_000);
    assert.deepEqual(urls,["https://openrouter.ai/api/v1/chat/completions","https://api.openai.com/v1/chat/completions"]);
  }
});

test("Missing OpenRouter key uses OpenAI when OPENAI_API_KEY is set, and IMPRINT_OPENAI_NAMING_MODEL can override the stripped id",async (t:TestContext)=>{
  cleared(t);
  process.env.OPENAI_API_KEY=openaiKey;
  process.env.IMPRINT_OPENAI_NAMING_MODEL="gpt-6.2-sol";
  const urls:string[]=[];
  const model=namingModel({key:"",send:async(url,init)=>{
    urls.push(String(url));
    assert.equal(JSON.parse(String(init?.body)).model,"gpt-6.2-sol");
    return Response.json(openaiValid);
  }});
  assert.deepEqual(await model(job,signal),{value:{scores:[7,8]},costUSD:(2*123+10*456)/1_000_000});
  assert.deepEqual(urls,["https://api.openai.com/v1/chat/completions"]);
});

test("OpenAI backup records HTTP status in the error code and never stores the response body",async (t:TestContext)=>{
  cleared(t);
  process.env.OPENAI_API_KEY=openaiKey;
  const model=namingModel({key,send:async url=>{
    if(String(url)==="https://openrouter.ai/api/v1/chat/completions")
      return new Response("secret openrouter body",{status:402});
    return new Response("secret openai body "+openaiKey,{status:429});
  }});
  await assert.rejects(model(job,signal),(error:unknown)=>{
    if(!(error instanceof NamingModelError))return false;
    assert.equal(error.code,"naming_openai_error_429");
    assert.ok(!JSON.stringify(error).includes(openaiKey)&&!JSON.stringify(error).includes("secret"));
    return true;
  });
});
