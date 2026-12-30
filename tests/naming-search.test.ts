import test from "node:test";
import assert from "node:assert/strict";
import {checkNamingResearchBudget,namingSearch} from "../src/lib/naming-api";
import {createBudget} from "../src/lib/naming-engine/budget";
import {runNaming,type RunContext} from "../src/lib/naming-engine/run";
import {firecrawlSearch} from "../src/lib/naming-engine/research";
import {approval,fixture,founders,generatorBuckets,namingSamples,refillSamples} from "./naming-fixtures";
import {fromReport} from "../src/lib/naming-engine/brief";
import {failureLessons} from "../src/lib/naming-engine/techniques";
import type {Ledger} from "../src/lib/naming-engine/ledger";
import type {Job} from "../src/lib/naming-engine/editor";

const signal=new AbortController().signal;
const flags={
  IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_REALTIME_SEMANTIC:"1",
  IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",IMPRINT_OPENROUTER_MODELS:"openai/gpt-6.2-sol",
  IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention",
};

test("naming-api uses firecrawlSearch when FIRECRAWL_API_KEY is set and falls back to routerSearch when unset",async t=>{
  const previous=process.env.FIRECRAWL_API_KEY;
  const oldFlags=Object.fromEntries(Object.keys(flags).map(k=>[k,process.env[k]]));
  t.after(()=>{
    if(previous===undefined)delete process.env.FIRECRAWL_API_KEY;else process.env.FIRECRAWL_API_KEY=previous;
    for(const [k,v] of Object.entries(oldFlags)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
  });
  Object.assign(process.env,flags);
  const urls:string[]=[];
  const budget=createBudget(async(input,init)=>{
    urls.push(String(input));
    if(String(input)==="https://api.firecrawl.dev/v2/search")
      return Response.json({success:true,data:{web:[{url:"https://example.com/mill",title:"Mill Park",description:"A Lagos mill."}]}});
    const body=JSON.parse(String(init?.body));
    assert.equal(body.tools[0].parameters.engine,"exa");
    return Response.json({model:"openai/gpt-6.2-sol",provider:"OpenAI",id:"gen-test",
      usage:{cost:0.008,prompt_tokens:140,completion_tokens:20,
        server_tool_use_details:{web_search_requests:1,tool_calls_requested:1,tool_calls_executed:1}},
      choices:[{finish_reason:"stop",message:{content:"Mill Park",annotations:[{type:"url_citation",
        url_citation:{title:"Mill Park",url:"https://example.com/mill",content:"A Lagos mill."}}]}}]});
  });
  process.env.FIRECRAWL_API_KEY="  firecrawl-fixture  ";
  const firecrawl=namingSearch(budget,"openrouter-fixture");
  assert.ok(await budget.reserve("search",1));
  assert.equal((await firecrawl("packaged snacks Lagos competing brands",signal)).status,"completed");
  assert.deepEqual(urls,["https://api.firecrawl.dev/v2/search"]);
  assert.equal(budget.usage.queries,1);

  delete process.env.FIRECRAWL_API_KEY;
  const openrouter=namingSearch(budget,"openrouter-fixture");
  assert.ok(await budget.reserve("search",1));
  assert.equal((await openrouter("packaged snacks Lagos competing brands",signal)).status,"completed");
  assert.equal(urls.at(-1),"https://openrouter.ai/api/v1/chat/completions");
  assert.equal(budget.usage.queries,2);
});

function openRouterHit(){
  return Response.json({model:"openai/gpt-6.2-sol",provider:"OpenAI",id:"gen-fallback",
    usage:{cost:0.008,prompt_tokens:140,completion_tokens:20,
      server_tool_use_details:{web_search_requests:1,tool_calls_requested:1,tool_calls_executed:1}},
    choices:[{finish_reason:"stop",message:{content:"Mill Park",annotations:[{type:"url_citation",
      url_citation:{title:"Mill Park",url:"https://example.com/mill",content:"A Lagos mill."}}]}}]});
}

test("Firecrawl 429 stays on Firecrawl and retries after the rate-limit window without OpenRouter fallback",async t=>{
  const previous=process.env.FIRECRAWL_API_KEY;
  const oldFlags=Object.fromEntries(Object.keys(flags).map(k=>[k,process.env[k]]));
  t.after(()=>{
    if(previous===undefined)delete process.env.FIRECRAWL_API_KEY;else process.env.FIRECRAWL_API_KEY=previous;
    for(const [k,v] of Object.entries(oldFlags)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
  });
  Object.assign(process.env,flags);
  process.env.FIRECRAWL_API_KEY="firecrawl-fixture";
  const urls:string[]=[];
  let firecrawlCalls=0;
  const budget=createBudget(async(input)=>{
    urls.push(String(input));
    if(String(input)==="https://api.firecrawl.dev/v2/search"){
      firecrawlCalls++;
      if(firecrawlCalls===1)return Response.json({success:false},{status:429,headers:{"retry-after":"0.001"}});
      return Response.json({success:true,data:{web:[{url:"https://example.com/mill",title:"Mill Park",description:"A Lagos mill."}]}});
    }
    return openRouterHit();
  });
  const search=namingSearch(budget,"openrouter-fixture");
  assert.ok(await budget.reserve("search",1));
  const started=Date.now();
  const result=await search("packaged snacks Lagos competing brands",signal);
  assert.ok(Date.now()-started<5_000);
  assert.equal(result.status,"completed");
  assert.deepEqual(result.results,[{url:"https://example.com/mill",title:"Mill Park",description:"A Lagos mill."}]);
  assert.deepEqual(urls,["https://api.firecrawl.dev/v2/search","https://api.firecrawl.dev/v2/search"]);
  assert.equal(budget.usage.queries,1);
  assert.equal(budget.usage.searchUSD,0);
  assert.equal(budget.usage.unverified,0);
});

test("Firecrawl 402 fails fast and does not fall back to routerSearch",async t=>{
  const previous=process.env.FIRECRAWL_API_KEY;
  const oldFlags=Object.fromEntries(Object.keys(flags).map(k=>[k,process.env[k]]));
  t.after(()=>{
    if(previous===undefined)delete process.env.FIRECRAWL_API_KEY;else process.env.FIRECRAWL_API_KEY=previous;
    for(const [k,v] of Object.entries(oldFlags)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
  });
  Object.assign(process.env,flags);
  process.env.FIRECRAWL_API_KEY="firecrawl-fixture";
  const urls:string[]=[];
  const budget=createBudget(async(input)=>{
    urls.push(String(input));
    if(String(input)==="https://api.firecrawl.dev/v2/search")
      return Response.json({success:false},{status:402});
    return openRouterHit();
  });
  const search=namingSearch(budget,"openrouter-fixture");
  assert.ok(await budget.reserve("search",1));
  const result=await search("packaged snacks Lagos competing brands",signal);
  assert.equal(result.status,"failed");
  assert.deepEqual(urls,["https://api.firecrawl.dev/v2/search"]);
  assert.equal(budget.usage.searchUSD,0);
});

test("A Firecrawl network failure stays failed and does not fall back to routerSearch",async t=>{
  const previous=process.env.FIRECRAWL_API_KEY;
  const oldFlags=Object.fromEntries(Object.keys(flags).map(k=>[k,process.env[k]]));
  t.after(()=>{
    if(previous===undefined)delete process.env.FIRECRAWL_API_KEY;else process.env.FIRECRAWL_API_KEY=previous;
    for(const [k,v] of Object.entries(oldFlags)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
  });
  Object.assign(process.env,flags);
  process.env.FIRECRAWL_API_KEY="firecrawl-fixture";
  const urls:string[]=[];
  const budget=createBudget(async(input)=>{
    urls.push(String(input));
    if(String(input)==="https://api.firecrawl.dev/v2/search")throw Error("firecrawl offline");
    return openRouterHit();
  });
  const search=namingSearch(budget,"openrouter-fixture");
  assert.ok(await budget.reserve("search",1));
  const result=await search("packaged snacks Lagos competing brands",signal);
  assert.equal(result.status,"failed");
  assert.deepEqual(urls,["https://api.firecrawl.dev/v2/search"]);
  assert.equal(budget.usage.searchUSD,0);
});

test("Ten-name preflight can start with either approved search route",t=>{
  const previous=process.env.FIRECRAWL_API_KEY;
  t.after(()=>{if(previous===undefined)delete process.env.FIRECRAWL_API_KEY;else process.env.FIRECRAWL_API_KEY=previous});
  process.env.FIRECRAWL_API_KEY="fixture-only";
  assert.doesNotThrow(checkNamingResearchBudget);
  assert.equal(process.env.FIRECRAWL_API_KEY,"fixture-only");
  delete process.env.FIRECRAWL_API_KEY;
  assert.doesNotThrow(checkNamingResearchBudget);
});

test("The metered Firecrawl path reserves writing room and delivers ten names within the cap",async()=>{
  const {report,choices}=fixture(founders[0]);
  const brief=fromReport(report,choices,1);
  const receipt=approval(brief);
  let n=0;
  const budget=createBudget(async(input,init)=>{
    assert.equal(String(input),"https://api.firecrawl.dev/v2/search");
    const query=JSON.parse(String(init?.body)).query as string;
    n++;
    if(query.startsWith('"'))return Response.json({success:true,data:{web:[]}});
    return Response.json({success:true,data:{web:[{
      title:"Amber Field",url:"https://example.com/evidence-"+n,description:"A sourcing example.",
    }]}});
  });
  const jobs:Job[]=[];
  const ledger:Ledger={
    async start(){},async event(){},
    async decision(){throw Error("no automatic rating")},
    async available(names){return names.map(()=>true)},
    async publish(){return true},
    async lessons(ids){return failureLessons.filter(l=>ids.includes(l.id))},
    cache:{get:async()=>null,set:async()=>{}},
  };
  const samples=namingSamples;
  const ctx:RunContext={
    refill:true,
    run:"firecrawl-budget",ledger,signal:new AbortController().signal,
    read:async()=>({report,choices,receipt,revision:1}),
    reserve:budget.reserve,screenCapacity:budget.screenCapacity,
    search:firecrawlSearch("fixture-only",budget.searchSend),
    rdap:async()=>({status:"unknown",url:null}),
    model:async job=>{
      jobs.push(job);
      if(job.role==="generator")return {costUSD:.02,value:{
        opening:"Look for a buying ritual.",analogues:[{source:2,interpretation:"A moment of relief."},{source:3,interpretation:"A practical gesture."}],
        buckets:generatorBuckets(jobs.filter(j=>j.role==="generator").length===1?samples:refillSamples)}};
      const rows=(job.data as {names:{name:string}[]}).names;
      if(job.role==="director")return {costUSD:.01,value:{reviews:rows.map(({name})=>({name,
        scores:[9,8,9,8,8],read:"A light sound",sentence:"I asked for "+name+" today.",
        tradeoff:"Check how listeners spell it."}))}};
      return {costUSD:.03,value:{cards:rows.map(({name})=>({name,pronunciation:name,origin:"Sound",meaning:"An association",
        idea:"A fresh start",story:"Imagine someone mentioning "+name+" to a friend.",why:"Easy to say at the counter.",
        tagline:"Begin here",sentence:"Please bring "+name+".",risk:"Check local meanings."}))}};
    },
  };
  const result=await runNaming(ctx);
  assert.equal(result.status,"ready");
  assert.equal(result.collections.flat().length,10);
  assert.equal(result.stats.screened,13);
  assert.equal(budget.usage.reservedCents,208);
  assert.ok(budget.usage.queries>=4);
  assert.equal(budget.usage.queries,n);
  assert.ok(budget.usage.reservedCents<=216);
  assert.equal(jobs.filter(j=>j.role==="writer").length,2);
});
