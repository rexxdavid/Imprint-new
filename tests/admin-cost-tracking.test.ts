import test from "node:test";
import assert from "node:assert/strict";
import {estimateUsage,providerUsage,usageFetch,withUsageContext,withUsageSink,summarizeUsage,usageCsv,usageStepsCsv,recordUsageFailure,pricedModelId,type UsageEvent} from "../src/lib/ai-usage";

test("Every provider attempt records metadata, tokens, duration, failure and retry without interview content",async()=>{
  const events:UsageEvent[]=[];
  await withUsageSink(async event=>{events.push(structuredClone(event));},()=>withUsageContext({sessionId:"session-one",runId:"run-one",brandName:"Folio",engine:"ava"},async()=>{
    const failed=usageFetch({step:"interview-turn",provider:"openai",model:"gpt-4.1",attempt:1},async()=>new Response('{"error":{"message":"private content"}}',{status:429}));
    assert.equal((await failed("https://example.invalid",{body:"private interview answer"})).status,429);
    const retry=usageFetch({step:"interview-turn",provider:"openai",model:"gpt-4.1",attempt:2},async()=>Response.json({choices:[{message:{content:"private reply"}}],usage:{prompt_tokens:200,completion_tokens:50}}));
    await retry("https://example.invalid",{body:"private interview answer"});
  }));
  const final=events.filter(e=>e.status!=="running");
  assert.equal(final.length,2);assert.equal(final[0].status,"failed");assert.equal(final[1].attempt,2);
  assert.equal(final[1].units.inputTokens,200);assert.equal(final[1].units.outputTokens,50);
  assert.ok(final.every(e=>e.durationMs>=0&&e.sessionId==="session-one"&&e.provider==="openai"));
  assert.doesNotMatch(JSON.stringify(events),/private content|private reply|private interview answer|example.invalid/);
});

test("A usage-log failure prevents an unrecorded provider dispatch; transport failures still have a record",async()=>{
  let calls=0;
  await assert.rejects(withUsageSink(async()=>{throw Error("store offline");},()=>usageFetch({engine:"naming",step:"critic",provider:"openai",model:"gpt-5.4"},async()=>{calls++;return Response.json({});})("https://example.invalid")),/usage_log_unavailable/);
  assert.equal(calls,0);
  const events:UsageEvent[]=[];
  await assert.rejects(withUsageSink(async e=>{events.push(structuredClone(e));},()=>usageFetch({engine:"naming",step:"critic",provider:"openai",model:"gpt-5.4"},async()=>{throw Error("secret upstream body");})("https://example.invalid")),/secret upstream body/);
  assert.equal(events.at(-1)?.status,"failed");assert.doesNotMatch(JSON.stringify(events),/secret upstream/);
});

test("Editable unit prices produce labelled estimates and missing usage or rates never becomes free",()=>{
  const rules=[{provider:"openai",model:"gpt-4.1",unit:"inputTokens" as const,variant:"",per:1000000,usd:2},
    {provider:"openai",model:"gpt-4.1",unit:"outputTokens" as const,variant:"",per:1000000,usd:8}];
  const event={provider:"openai",model:"gpt-4.1",units:{inputTokens:1000,outputTokens:100},usageKnown:true,imageSize:""};
  assert.equal(estimateUsage(event,rules).usd,.0028);
  assert.equal(estimateUsage(event,[{...rules[0],usd:4},rules[1]]).usd,.0048);
  assert.equal(estimateUsage(event,[]).usd,null);
  assert.equal(estimateUsage({...event,units:{},usageKnown:false},rules).usd,null);
  assert.equal(estimateUsage({...event,provider:"local",model:"publication",units:{},usageKnown:true},[]).usd,0);
});

test("Session, engine and daily/monthly summaries retain failed and retried calls and safe CSV",()=>{
  const base={id:"call",sessionId:"session",runId:"run",brandName:"=Folio",engine:"naming" as const,step:"research",provider:"firecrawl",model:"search",status:"succeeded" as const,startedAt:"2027-01-01T12:00:00.000Z",endedAt:"2027-01-01T12:00:01.000Z",durationMs:1000,attempt:1,units:{searchCredits:1},imageSize:"",usageKnown:true,errorCode:null};
  const events=[base,{...base,id:"call2",attempt:2,status:"failed" as const}];
  const rules=[{provider:"firecrawl",model:"search",unit:"searchCredits" as const,variant:"",per:1,usd:.01}];
  const result=summarizeUsage(events,rules);
  assert.equal(result.sessions[0].calls,2);assert.equal(result.sessions[0].failures,1);assert.equal(result.sessions[0].retries,1);
  assert.equal(result.sessions[0].estimatedUsd,.02);assert.equal(result.engines[0].estimatedUsd,.02);
  assert.deepEqual(result.sessions[0].engines,["naming"]);assert.deepEqual(result.runs[0].engines,["naming"]);
  assert.equal(result.days[0].key,"2027-01-01");assert.equal(result.months[0].key,"2027-01");
  assert.match(usageCsv(events,rules),/estimated_usd/);assert.match(usageCsv(events,rules),/'=Folio/);
  assert.doesNotMatch(usageCsv(events,rules),/unpriced_calls/);
  assert.match(usageStepsCsv(events,rules),/unpriced_calls/);
});

test("Voice modalities have separate rates and image count is never charged on top of token costs",()=>{
 const measured=providerUsage({usage:{input_tokens:120,output_tokens:80,input_token_details:{text_tokens:20,audio_tokens:100},output_token_details:{text_tokens:10,audio_tokens:70}}},"gpt-realtime");
 assert.deepEqual(measured.units,{inputTokens:20,outputTokens:10,inputAudioTokens:100,outputAudioTokens:70});
 const event={provider:"openai",model:"gpt-image-2.6-flare",units:{inputTokens:100,outputImageTokens:1000,images:1},imageSize:"1536x1024:high",usageKnown:true};
 const rules=[{provider:event.provider,model:event.model,unit:"inputTokens" as const,variant:"",per:1000000,usd:5},{provider:event.provider,model:event.model,unit:"outputImageTokens" as const,variant:"",per:1000000,usd:30}];
 assert.equal(estimateUsage(event,rules).usd,.0305);
 assert.equal(estimateUsage(event,[...rules,{provider:event.provider,model:event.model,unit:"images" as const,variant:event.imageSize,per:1,usd:.2}]).usd,.2);
 assert.equal(estimateUsage({...event,units:{images:1}},rules).usd,null);
});

test("Budget and recorded cost resolve the same snapshot model and snapshot-specific rate",async()=>{
  const rules=[
    {provider:"openai",model:"gpt-4.1",unit:"inputTokens" as const,variant:"",per:1000000,usd:2},
    {provider:"openai",model:"gpt-4.1",unit:"outputTokens" as const,variant:"",per:1000000,usd:8},
    {provider:"openai",model:"gpt-4.1-2025-04-14",unit:"inputTokens" as const,variant:"",per:1000000,usd:4},
    {provider:"openai",model:"gpt-4.1-2025-04-14",unit:"outputTokens" as const,variant:"",per:1000000,usd:16},
  ];
  const model=pricedModelId("gpt-4.1","gpt-4.1-2025-04-14");
  assert.equal(model,"gpt-4.1-2025-04-14");
  const events:UsageEvent[]=[];
  await withUsageSink(async event=>{events.push(structuredClone(event));},()=>usageFetch({step:"research",provider:"openai",model:"gpt-4.1"},
    async()=>Response.json({model:"gpt-4.1-2025-04-14",usage:{prompt_tokens:1000,completion_tokens:100}}))("https://example.invalid"));
  const recorded=events.find(event=>event.status==="succeeded")!;
  assert.equal(recorded.model,model);
  assert.equal(estimateUsage(recorded,rules).usd,estimateUsage({provider:"openai",model,units:{inputTokens:1000,outputTokens:100},usageKnown:true,imageSize:""},rules).usd);
  assert.equal(estimateUsage(recorded,rules).usd,.0056);
});

test("An incomplete snapshot price falls back per unit to the base model rate",()=>{
  const rules=[
    {provider:"openai",model:"gpt-4.1",unit:"inputTokens" as const,variant:"",per:1000000,usd:2},
    {provider:"openai",model:"gpt-4.1",unit:"outputTokens" as const,variant:"",per:1000000,usd:8},
    {provider:"openai",model:"gpt-4.1-2025-04-14",unit:"inputTokens" as const,variant:"",per:1000000,usd:4},
  ];
  const snapshot={provider:"openai",model:"gpt-4.1-2025-04-14",units:{inputTokens:1000,outputTokens:100},usageKnown:true,imageSize:""};
  assert.equal(estimateUsage(snapshot,rules).usd,.0048);
  assert.equal(estimateUsage(snapshot,rules).missing.length,0);
});

test("Dated OpenAI snapshots use the base model price unless an exact snapshot rate exists",()=>{
  const base=[{provider:"openai",model:"gpt-4.1",unit:"inputTokens" as const,variant:"",per:1000000,usd:2},
    {provider:"openai",model:"gpt-4.1",unit:"outputTokens" as const,variant:"",per:1000000,usd:8}];
  const snapshot={provider:"openai",model:"gpt-4.1-2025-04-14",units:{inputTokens:1000,outputTokens:100},usageKnown:true,imageSize:""};
  assert.equal(estimateUsage(snapshot,base).usd,.0028);
  assert.equal(estimateUsage({...snapshot,model:"gpt-5.4-2026-01-15"},[...base,
    {provider:"openai",model:"gpt-5.4",unit:"inputTokens" as const,variant:"",per:1000000,usd:2.5},
    {provider:"openai",model:"gpt-5.4",unit:"outputTokens" as const,variant:"",per:1000000,usd:15}]).usd,.004);
  assert.equal(estimateUsage(snapshot,[...base,
    {provider:"openai",model:"gpt-4.1-2025-04-14",unit:"inputTokens" as const,variant:"",per:1000000,usd:4},
    {provider:"openai",model:"gpt-4.1-2025-04-14",unit:"outputTokens" as const,variant:"",per:1000000,usd:16}]).usd,.0056);
  assert.equal(estimateUsage({...snapshot,model:"gpt-unknown-2025-04-14"},base).usd,null);
});

test("A later successful local step does not hide a failed generation call",()=>{
  const failed:UsageEvent={id:"gen",sessionId:"s",runId:"r",brandName:"Folio",engine:"logo",step:"research",provider:"openai",model:"gpt-4.1",status:"failed",startedAt:"2027-01-01T12:00:00.000Z",endedAt:"2027-01-01T12:00:01.000Z",durationMs:1000,attempt:1,units:{},usageKnown:false,imageSize:"",errorCode:"http_502"};
  const later:UsageEvent={...failed,id:"local",step:"publication_checks",provider:"local",model:"publication",status:"succeeded",startedAt:"2027-01-01T12:01:00.000Z",endedAt:"2027-01-01T12:01:01.000Z",usageKnown:true,errorCode:null};
  const groups=summarizeUsage([failed,later],[]);
  assert.equal(groups.sessions[0].status,"failed");assert.equal(groups.runs[0].status,"failed");
  assert.equal(groups.steps.find(row=>row.key==="logo · research")?.failures,1);
});

test("A successful retry updates run status while failed attempts remain counted",()=>{
 const base:UsageEvent={id:"old",sessionId:"s",runId:"r",brandName:"Folio",engine:"studio",step:"copy",provider:"openai",model:"gpt-4.1",status:"failed",startedAt:"2027-01-01T12:00:00.000Z",endedAt:"2027-01-01T12:00:01.000Z",durationMs:1000,attempt:1,units:{},usageKnown:false,imageSize:"",errorCode:"http_429"};
 const next:UsageEvent={...base,id:"new",attempt:2,status:"succeeded",startedAt:"2027-01-01T12:01:00.000Z",endedAt:"2027-01-01T12:01:01.000Z",errorCode:null};
 for(const events of [[base,next],[next,base]]){const run=summarizeUsage(events,[]).runs[0];assert.equal(run.status,"succeeded");assert.equal(run.failures,1);assert.equal(run.retries,1);}
});

test("A failed generation after a successful provider call marks the run failed",async()=>{
  const events:UsageEvent[]=[];
  await withUsageSink(async event=>{events.push(structuredClone(event));},()=>withUsageContext({sessionId:"s",runId:"r",brandName:"Folio",engine:"logo"},async()=>{
    await usageFetch({step:"research",provider:"openai",model:"gpt-4.1"},async()=>Response.json({usage:{prompt_tokens:10,completion_tokens:4}}))("https://example.invalid");
    await recordUsageFailure({step:"research-search",provider:"local",model:"logo-policy",errorCode:"logo_research_cost_unverified"});
  }));
  const done=events.filter(event=>event.status!=="running");
  assert.equal(done.at(-1)?.status,"failed");
  assert.equal(done.at(-1)?.errorCode,"logo_research_cost_unverified");
  const groups=summarizeUsage(done,[]);
  assert.equal(groups.runs[0].status,"failed");
  assert.equal(groups.sessions[0].status,"failed");
});

test("An incomplete logo research run is failed, and a later successful retry makes the session partial",()=>{
  const failed:UsageEvent={id:"short",sessionId:"s",runId:"run-1",brandName:"Folio",engine:"logo",step:"research-search",provider:"local",model:"logo-policy",status:"failed",startedAt:"2027-01-01T12:00:00.000Z",endedAt:"2027-01-01T12:00:01.000Z",durationMs:1000,attempt:1,units:{},usageKnown:true,imageSize:"",errorCode:"logo_concepts_incomplete"};
  const later:UsageEvent={...failed,id:"full",runId:"run-2",provider:"firecrawl",model:"search",status:"succeeded",startedAt:"2027-01-01T12:02:00.000Z",endedAt:"2027-01-01T12:02:01.000Z",errorCode:null};
  assert.equal(summarizeUsage([failed],[]).runs[0].status,"failed");
  assert.equal(summarizeUsage([failed,later],[]).sessions[0].status,"partial");
});

test("A retry that fails once and then succeeds leaves the session partial",()=>{
  const failed:UsageEvent={id:"fail-once",sessionId:"s",runId:"run-fail",brandName:"Folio",engine:"logo",step:"research-search",provider:"local",model:"logo-policy",status:"failed",startedAt:"2027-01-01T12:00:00.000Z",endedAt:"2027-01-01T12:00:01.000Z",durationMs:1000,attempt:1,units:{},usageKnown:true,imageSize:"",errorCode:"generation_failed"};
  const succeeded:UsageEvent={...failed,id:"retry-ok",runId:"run-ok",status:"succeeded",startedAt:"2027-01-01T12:03:00.000Z",endedAt:"2027-01-01T12:03:01.000Z",errorCode:null};
  const session=summarizeUsage([failed,succeeded],[]).sessions[0];
  assert.equal(session.status,"partial");
  assert.notEqual(session.status,"failed");
});

test("Failed logo research then a successful logo research run leaves the session partial",()=>{
  const failed:UsageEvent={id:"fail",sessionId:"s",runId:"run-1",brandName:"Folio",engine:"logo",step:"research-search",provider:"local",model:"logo-policy",status:"failed",startedAt:"2027-01-01T12:00:00.000Z",endedAt:"2027-01-01T12:00:01.000Z",durationMs:1000,attempt:1,units:{},usageKnown:true,imageSize:"",errorCode:"logo_research_cost_unverified"};
  const later:UsageEvent={...failed,id:"ok",runId:"run-2",provider:"firecrawl",model:"search",status:"succeeded",startedAt:"2027-01-01T12:02:00.000Z",endedAt:"2027-01-01T12:02:01.000Z",errorCode:null};
  assert.equal(summarizeUsage([failed],[]).sessions[0].status,"failed");
  const groups=summarizeUsage([failed,later],[]);
  assert.equal(groups.sessions[0].status,"partial");
  assert.equal(groups.runs.find(row=>row.key==="run-1")?.status,"failed");
  assert.equal(groups.runs.find(row=>row.key==="run-2")?.status,"succeeded");
});

test("Independent searches that share a step do not recover one another",()=>{
  const base:UsageEvent={id:"a",sessionId:"s",runId:"run",brandName:"Folio",engine:"naming",step:"name-category",provider:"firecrawl",model:"search",status:"failed",startedAt:"2027-01-01T12:00:00.000Z",endedAt:"2027-01-01T12:00:01.000Z",durationMs:1000,attempt:1,units:{searchCredits:1},usageKnown:true,imageSize:"",operation:"aaaaaaaaaaaaaaaa",errorCode:"http_503"};
  const other:UsageEvent={...base,id:"b",status:"succeeded",startedAt:"2027-01-01T12:00:02.000Z",endedAt:"2027-01-01T12:00:03.000Z",operation:"bbbbbbbbbbbbbbbb",errorCode:null};
  const third:UsageEvent={...other,id:"c",startedAt:"2027-01-01T12:00:04.000Z",endedAt:"2027-01-01T12:00:05.000Z",operation:"cccccccccccccccc"};
  const run=summarizeUsage([base,other,third],[]).runs[0];
  assert.notEqual(run.status,"succeeded");
  assert.equal(run.failures,1);
});

test("A later successful run does not hide an earlier failed run",()=>{
  const failed:UsageEvent={id:"fail",sessionId:"s",runId:"run-1",brandName:"Folio",engine:"logo",step:"generation",provider:"local",model:"logo-policy",status:"failed",startedAt:"2027-01-01T12:00:00.000Z",endedAt:"2027-01-01T12:00:01.000Z",durationMs:1000,attempt:1,units:{},usageKnown:true,imageSize:"",errorCode:"generation_failed"};
  const later:UsageEvent={...failed,id:"ok",runId:"run-2",status:"succeeded",startedAt:"2027-01-01T12:02:00.000Z",endedAt:"2027-01-01T12:02:01.000Z",errorCode:null};
  const groups=summarizeUsage([failed,later],[]);
  assert.equal(groups.sessions[0].status,"partial");
  assert.equal(groups.sessions[0].failures,1);
  assert.equal(groups.runs.find(row=>row.key==="run-1")?.status,"failed");
  assert.equal(groups.runs.find(row=>row.key==="run-2")?.status,"succeeded");
  assert.equal(groups.days[0].failures,1);
  assert.equal(groups.engines[0].failures,1);
  assert.equal(groups.months[0].failures,1);
  assert.notEqual(groups.days[0].status,"succeeded");
});

test("A single failed registry lookup is a warning, not a failed session",()=>{
  const ok:UsageEvent={id:"gen",sessionId:"s",runId:"r",brandName:"Folio",engine:"naming",step:"research",provider:"openai",model:"gpt-4.1",status:"succeeded",startedAt:"2027-01-01T12:00:00.000Z",endedAt:"2027-01-01T12:00:01.000Z",durationMs:1000,attempt:1,units:{},usageKnown:true,imageSize:"",errorCode:null};
  const lookup:UsageEvent={...ok,id:"rdap",step:"domain-registration-check",provider:"registry",model:"rdap",status:"failed",startedAt:"2027-01-01T12:00:02.000Z",endedAt:"2027-01-01T12:00:03.000Z",errorCode:"transport_error"};
  const groups=summarizeUsage([ok,lookup],[]);
  assert.equal(groups.sessions[0].status,"warning");
  assert.equal(groups.runs[0].status,"warning");
  assert.equal(groups.sessions[0].failures,1);
});

test("An older pending call keeps every usage group running after a newer call succeeds, independent of event order",()=>{
 const pending:UsageEvent={id:"pending",sessionId:"s",runId:"r",brandName:"Folio",engine:"studio",step:"image",provider:"openai",model:"gpt-image-2.6-flare",status:"running",startedAt:"2027-01-01T12:00:00.000Z",endedAt:null,durationMs:0,attempt:1,units:{},usageKnown:false,imageSize:"1024x1024:high",errorCode:null};
 const complete:UsageEvent={...pending,id:"complete",step:"copy",model:"gpt-4.1",status:"succeeded",startedAt:"2027-01-01T12:01:00.000Z",endedAt:"2027-01-01T12:01:01.000Z",durationMs:1000,usageKnown:true,imageSize:""};
 for(const events of [[pending,complete],[complete,pending]]){
   const groups=summarizeUsage(events,[]);
   for(const kind of ["sessions","runs","engines","days","months"] as const){
     assert.equal(groups[kind].length,1);
     assert.equal(groups[kind][0].status,"running",kind);
     assert.equal(groups[kind][0].calls,2);
   }
 }
});
