import assert from "node:assert/strict";
import test from "node:test";
import { createBudget } from "../src/lib/naming-engine/budget";
import { namingModel } from "../src/lib/naming-engine/model";
import { firecrawlSearch } from "../src/lib/naming-engine/research";
import { routerSearch } from "../src/lib/naming-engine/router-search";

const url="https://openrouter.ai/api/v1/chat/completions";
const meta="https://openrouter.ai/api/v1/generation?id=gen-test";
const post={method:"POST"};
const get={method:"GET"};

test("Simultaneous debits share one run maximum across jobs, search and free domains",async()=>{
  const {reserve,approveSearch,usage}=createBudget(async()=>{throw Error("unexpected transport")});
  for(const n of [-1,0,.5,NaN,Infinity,11]){
    assert.equal(await reserve("model",n),false);
    assert.equal(await reserve("search",n),false);
    assert.equal(await reserve("domain",n),false);
  }
  const count=async(f:()=>Promise<boolean>)=>(await Promise.all(Array.from({length:120},f))).filter(Boolean).length;
  const [models,searches,domains]=await Promise.all([count(()=>reserve("model",10)),count(()=>reserve("search",1)),
    count(()=>reserve("domain",1))]);
  assert.equal(models,21);
  assert.equal(searches,2);
  assert.equal(domains,120);
  assert.equal(usage.reservedCents,models*10+searches*3);
  const funded=createBudget(async()=>{throw Error("unexpected transport")});
  for(let i=0;i<8;i++)assert.equal(await funded.reserve("model",10),true);
  for(let i=0;i<45;i++)assert.equal(await funded.reserve("search",1),true);
  assert.equal(await funded.reserve("search",1),false);
  assert.equal(funded.usage.reservedCents,8*10+45*3);
  for(let i=0;i<120;i++)assert.equal(await funded.reserve("domain",1),true);
  for(let i=0;i<45;i++)assert.equal(await funded.approveSearch(.03),true);
  assert.equal(await funded.approveSearch(.03),false);
});

test("Only verified receipt savings release room under $2.16 and the actual charge stays committed",async()=>{
  const b=createBudget(async()=>Response.json({usage:{cost:.0118}}));
  assert.equal(await b.reserve("model",10),true);
  for(let i=0;i<68;i++)assert.equal(await b.reserve("search",1),true);
  assert.equal(b.usage.reservedCents,214);
  assert.equal(await b.reserve("search",1),false);
  assert.equal(await b.reserve("model",10),false);
  assert.ok(await b.approveSearch(.03));
  await b.searchSend(url,post);
  assert.equal(b.usage.searchUSD,.0118);
  assert.equal(b.usage.reservedCents,213);
  assert.equal(await b.reserve("search",1),true);
  assert.equal(b.usage.reservedCents,216);
  assert.equal(await b.reserve("search",1),false);
  assert.equal(b.usage.queries,1);
});

test("Each paid POST needs a single-use reservation of its own kind, including under concurrent dispatch",async()=>{
  let sent=0;
  const b=createBudget(async()=>{sent++;return Response.json({usage:{cost:.01}})});
  for(const dispatch of [b.searchSend,b.modelSend]){
    await assert.rejects(dispatch(url,post),/spend_limit/);
    await assert.rejects(dispatch(meta,get),/spend_limit/);
  }
  assert.equal(await b.approveSearch(.03),false);
  assert.ok(await b.reserve("search",1));
  for(const n of [0,.02,.031,Infinity,NaN])assert.equal(await b.approveSearch(n),false);
  await assert.rejects(b.searchSend(url,post),/spend_limit/);
  assert.ok(await b.approveSearch(.03));
  await assert.rejects(b.modelSend(url,post),/spend_limit/);
  await assert.rejects(b.searchSend("https://example.org/",post),/spend_limit/);
  assert.equal(sent,0);
  const attempts=await Promise.allSettled([b.searchSend(url,post),b.searchSend(url,post)]);
  assert.equal(attempts.filter(a=>a.status==="fulfilled").length,1);
  assert.equal(sent,1);
  assert.deepEqual({...b.usage},{reservedCents:1,modelUSD:0,searchUSD:.01,models:0,queries:1,unverified:0});
});

test("Real model and Exa adapters read original bodies, bill the search total once and verify zero hits for free",async t=>{
  const model="openai/gpt-6.2-sol",key="test-only-meter-key",signal=new AbortController().signal;
  const flags={IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_REALTIME_SEMANTIC:"1",IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",
    IMPRINT_OPENROUTER_MODELS:model,IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention"};
  const old=Object.entries(flags).map(([k])=>[k,process.env[k]] as const);
  t.after(()=>{for(const [k,v] of old){if(v===undefined)delete process.env[k];else process.env[k]=v}});
  Object.assign(process.env,flags);
  const calls:string[]=[];
  const b=createBudget(async(input,init)=>{
    calls.push(String(input));
    if(init?.method==="GET")return Response.json({data:{id:"gen-test",model,provider_name:"OpenAI",
      cancelled:false,finish_reason:"stop",web_search_engine:"exa",num_search_results:0}});
    const search=!!JSON.parse(String(init?.body)).tools;
    return Response.json({model,provider:"OpenAI",id:search?"gen-test":"gen-model",
      usage:{cost:search ? .008 : .0049,prompt_tokens:140,completion_tokens:20,
        server_tool_use_details:{web_search_requests:1,tool_calls_requested:1,tool_calls_executed:1}},
      choices:[{finish_reason:"stop",message:{content:'{"result":"ok"}',annotations:[]}}]});
  });
  const search=routerSearch({key,approvedExa:true,send:b.searchSend,reserve:b.approveSearch});
  const job=namingModel({key,send:b.modelSend});
  assert.ok(await b.reserve("model",10));
  const result=await job({role:"director",system:"Judge a name.",data:{name:"Test"}},signal);
  assert.equal(result.costUSD,.0049);
  assert.deepEqual(result.value,{result:"ok"});
  assert.ok(await b.reserve("search",1));
  assert.deepEqual(await search('"Test" Bristol',signal),{status:"completed",results:[],zeroResults:"exa_receipt"});
  await assert.rejects(b.searchSend(meta,get),/spend_limit/);
  await assert.rejects(b.searchSend(meta.replace("gen-test","gen-model"),get),/spend_limit/);
  assert.deepEqual(calls,[url,url,meta]);
  assert.deepEqual({...b.usage},{reservedCents:2,modelUSD:.0049,searchUSD:.008,models:1,queries:1,unverified:0});
  assert.ok(!JSON.stringify(b.usage).includes(key));
});

test("Missing and invalid receipts remain unverified with no automatic retry, refund or sensitive errors",async()=>{
  const replies=[
    ()=>{throw Error("secret request data")},
    ()=>new Response("malformed"),
    ()=>new Response("",{status:502}),
    ()=>Response.json({usage:{cost:"0.01"}}),
    ()=>Response.json({usage:{cost:-1}}),
    ()=>Response.json({usage:{cost:.01}},{headers:{"content-length":"999999"}}),
  ];
  let count=0;
  const b=createBudget(async()=>replies[count++]());
  for(let i=0;i<6;i++){
    assert.ok(await b.reserve("model",10));
    const sent=b.modelSend(url,post);
    if(i===0)await assert.rejects(sent,{message:"naming_transport_failed"});else await sent;
    await assert.rejects(b.modelSend(url,post),/spend_limit/);
  }
  assert.equal(await b.reserve("model",10),true);
  assert.equal(count,6);
  assert.deepEqual({...b.usage},{reservedCents:70,modelUSD:0,searchUSD:0,models:6,queries:0,unverified:6});
  assert.ok(!JSON.stringify(b.usage).includes("secret"));
});

test("Provider overrun remains visible and locks further dispatch, including already reserved work",async()=>{
  const b=createBudget(async()=>Response.json({usage:{cost:.04}}));
  assert.ok(await b.reserve("model",10));
  assert.ok(await b.reserve("search",1));
  assert.ok(await b.approveSearch(.03));
  await b.searchSend(url,post);
  assert.equal(b.usage.searchUSD,.04);
  assert.equal(b.usage.reservedCents,13);
  assert.equal(await b.reserve("model",10),false);
  await assert.rejects(b.modelSend(url,post),/spend_limit/);
});

test("Firecrawl searchSend accepts the Firecrawl URL after a search reservation and counts the query",async()=>{
  const firecrawl="https://api.firecrawl.dev/v2/search";
  const b=createBudget(async(input,init)=>{
    assert.equal(String(input),firecrawl);
    assert.equal(init?.method,"POST");
    return Response.json({success:true,data:{web:[{url:"https://example.com/quay",title:"Quay",description:"Snack stall."}]}});
  });
  await assert.rejects(b.searchSend(firecrawl,post),/spend_limit/);
  assert.ok(await b.reserve("search",1));
  const search=firecrawlSearch("fixture-only",b.searchSend);
  assert.deepEqual(await search("packaged snacks",new AbortController().signal),{
    status:"completed",results:[{url:"https://example.com/quay",title:"Quay",description:"Snack stall."}],
  });
  assert.equal(b.usage.queries,1);
  assert.equal(b.usage.unverified,0);
  assert.equal(b.usage.searchUSD,0);
  await assert.rejects(b.searchSend(url,post),/spend_limit/);
});

test("OpenAI fallback gets a separate hold and token estimates do not release funds",async t=>{
  const flags={IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_REALTIME_SEMANTIC:"1",IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",
    IMPRINT_OPENROUTER_MODELS:"openai/gpt-6.2-sol",IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention",
    OPENAI_API_KEY:"openai-fixture-key"};
  const old=Object.entries(flags).map(([k])=>[k,process.env[k]] as const);
  t.after(()=>{for(const [k,v] of old){if(v===undefined)delete process.env[k];else process.env[k]=v}});
  Object.assign(process.env,flags);
  const openai="https://api.openai.com/v1/chat/completions";
  const b=createBudget(async(input)=>{
    if(String(input)===url)return new Response("no credit",{status:402});
    assert.equal(String(input),openai);
    return Response.json({model:"gpt-6.2-sol",usage:{prompt_tokens:100,completion_tokens:50},
      choices:[{finish_reason:"stop",message:{content:'{"ok":true}'}}]});
  });
  await assert.rejects(b.modelSend(openai,post),/spend_limit/);
  assert.ok(await b.reserve("model",10));
  const job=namingModel({key:"openrouter-fixture",send:b.modelSend});
  const result=await job({role:"director",system:"Judge a name.",data:{name:"Test"}},new AbortController().signal);
  assert.deepEqual(result.value,{ok:true});
  assert.equal(result.costUSD,(2*100+10*50)/1_000_000);
  assert.equal(b.usage.models,1);
  assert.equal(b.usage.modelUSD,(2*100+10*50)/1_000_000);
  assert.equal(b.usage.reservedCents,20);
  assert.equal(b.usage.unverified,1);
});

test("Unpriced and missing receipts cannot release the allowance for another dispatch",async()=>{
  const b=createBudget(async()=>Response.json({usage:{}}));
  for(let i=0;i<72;i++){
    assert.ok(await b.reserve("search",1));
    assert.ok(await b.approveSearch(.03));
    await b.searchSend(url,post);
  }
  assert.equal(b.usage.reservedCents,216);
  assert.equal(b.usage.unverified,72);
  assert.equal(await b.reserve("search",1),false);
  assert.equal(await b.reserve("model",10),false);
  await assert.rejects(b.searchSend(url,post),/spend_limit/);
});
