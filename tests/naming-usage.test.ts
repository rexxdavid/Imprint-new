import test from "node:test";
import assert from "node:assert/strict";
import {withUsageContext,withUsageSink,type UsageEvent} from "../src/lib/ai-usage";
import {firecrawlSearch} from "../src/lib/naming-engine/research";
import {namingModel} from "../src/lib/naming-engine/model";
import {providerFixture,priceFixture} from "./naming-provider-fixture";

test("A 60-second Firecrawl limit waits on the injected clock and records both attempts",async()=>{
  const events=new Map<string,UsageEvent>();const waits:number[]=[],urls:string[]=[];let now=0;
  const search=firecrawlSearch("fixture",async url=>{
    urls.push(String(url));return urls.length===1?Response.json({error:"rate limit"},{status:429,headers:{"retry-after":"60"}}):
      Response.json({success:true,creditsUsed:2,data:{web:[]}});
  },{now:()=>now,sleep:async ms=>{waits.push(ms);now+=ms;}});
  const result=await withUsageSink(async event=>{events.set(event.id,event);},()=>withUsageContext({engine:"naming",sessionId:"fictional-session",runId:"fictional-run"},
    ()=>search('"Ìlérí" skincare Lagos',new AbortController().signal)));
  assert.equal(result.status,"completed");assert.deepEqual(waits,[60_000]);
  assert.deepEqual(urls,["https://api.firecrawl.dev/v2/search","https://api.firecrawl.dev/v2/search"]);
  const steps=[...events.values()];assert.equal(steps.length,2);
  assert.deepEqual(steps.map(e=>[e.status,e.attempt]),[["failed",1],["succeeded",2]]);
  assert.equal(steps[1].units.searchCredits,2);
  assert.ok(steps.every(e=>e.engine==="naming"&&e.sessionId==="fictional-session"&&e.runId==="fictional-run"));
  assert.doesNotMatch(JSON.stringify(steps),/Ìlérí|skincare|fixture"|rate limit/);
});

test("A naming critic records actual provider, model and tokens without storing private copy",async t=>{
  const flags={IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_REALTIME_SEMANTIC:"1",IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1"};
  const previous=Object.entries(flags).map(([k])=>[k,process.env[k]] as const);Object.assign(process.env,flags);
  t.after(()=>previous.forEach(([k,v])=>{if(v===undefined)delete process.env[k];else process.env[k]=v;}));
  const events=new Map<string,UsageEvent>();
  const model=namingModel({resolve:providerFixture("openai","gpt-5.4","model-key"),prices:priceFixture,
    send:async()=>Response.json({model:"gpt-5.4",usage:{prompt_tokens:123,completion_tokens:45},choices:[{finish_reason:"stop",message:{content:'{"reviews":[]}'}}]})});
  await withUsageSink(async event=>{events.set(event.id,event);},()=>withUsageContext({engine:"naming",runId:"critic-run"},
    ()=>model({role:"director",system:"Private prompt",data:{secret:"Private founder words"}},new AbortController().signal)));
  const [event]=[...events.values()];assert.equal(events.size,1);
  assert.deepEqual([event.step,event.provider,event.model],["critic-pass","openai","gpt-5.4"]);
  assert.deepEqual(event.units,{inputTokens:123,outputTokens:45});
  assert.doesNotMatch(JSON.stringify(event),/Private|model-key|reviews/);
});
