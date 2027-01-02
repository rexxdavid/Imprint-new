import test from "node:test";
import assert from "node:assert/strict";
import {estimateUsage,summarizeUsage,usageFetch,withUsageContext,withUsageSink,type UsageEvent} from "../src/lib/ai-usage";
import {registryRdap} from "../src/lib/naming-engine/research";

const bootstrap="https://data.iana.org/rdap/dns.json";
const base="https://rdap.verisign.com/com/v1/";
const signal=()=>new AbortController().signal;
const services=()=>Response.json({services:[[["com"],[base]]]});

test("Pinned free RDAP calls have known zero cost, and a valid not-found result is a completed lookup",async()=>{
  const events=new Map<string,UsageEvent>(),urls:string[]=[];
  const lookup=registryRdap(async input=>{
    urls.push(String(input));return String(input)===bootstrap?services():Response.json({errorCode:404},{status:404});
  });
  const result=await withUsageSink(async event=>{events.set(event.id,event);},()=>withUsageContext({engine:"naming",sessionId:"session-rdap",runId:"run-rdap"},
    ()=>lookup("fictional-test-name.com",signal())));
  assert.deepEqual(result,{status:"not_found",url:base+"domain/fictional-test-name.com"});
  assert.deepEqual(urls,[bootstrap,base+"domain/fictional-test-name.com"]);
  const rows=[...events.values()];assert.equal(rows.length,2);
  assert.deepEqual(rows.map(e=>[e.step,e.provider,e.model,e.status,e.usageKnown]),[
    ["domain-bootstrap","iana","rdap","succeeded",true],["domain-registration-check","registry","rdap","succeeded",true],
  ]);
  assert.ok(rows.every(e=>estimateUsage(e,[]).usd===0&&e.durationMs>=0&&Object.keys(e.units).length===0));
  const total=summarizeUsage(rows,[]).sessions[0];
  assert.equal(total.calls,2);assert.equal(total.failures,0);assert.equal(total.unpricedCalls,0);assert.equal(total.estimatedUsd,0);
  assert.doesNotMatch(JSON.stringify(rows),/fictional-test-name|verisign|data\.iana/);
});

test("Failed free RDAP lookups remain failures and unknown availability, without unpriced bills",async()=>{
  for(const mode of ["network","http"] as const){
    const events=new Map<string,UsageEvent>();
    const lookup=registryRdap(async input=>{
      if(String(input)===bootstrap)return services();
      if(mode==="network")throw Error("private upstream details");
      return Response.json({error:"private upstream details"},{status:503});
    });
    const result=await withUsageSink(async event=>{events.set(event.id,event);},()=>lookup("fictional-test-name.com",signal()));
    assert.deepEqual(result,{status:"unknown",url:null});
    const rows=[...events.values()],last=rows.at(-1)!;
    assert.equal(rows.length,2);assert.equal(last.status,"failed");assert.equal(last.usageKnown,true);
    assert.equal(estimateUsage(last,[]).usd,0);assert.ok(last.durationMs>=0);
    assert.doesNotMatch(JSON.stringify(rows),/private upstream details/);
  }
});

test("An empty bare RDAP 404 is an available domain and a successful lookup",async()=>{
  const events=new Map<string,UsageEvent>();
  const lookup=registryRdap(async input=>String(input)===bootstrap?services():new Response(null,{status:404}));
  const result=await withUsageSink(async event=>{events.set(event.id,event);},()=>lookup("fictional-test-name.com",signal()));
  assert.equal(result.status,"not_found");
  const last=[...events.values()].at(-1)!;
  assert.equal(last.status,"succeeded");assert.equal(last.usageKnown,true);
});

test("HTML and non-JSON RDAP 404 bodies stay unconfirmed and are logged as warnings",async()=>{
  for(const response of [
    new Response("<html>not found</html>",{status:404,headers:{"content-type":"text/html"}}),
    new Response("not found",{status:404,headers:{"content-type":"text/plain"}}),
  ]){
    const events=new Map<string,UsageEvent>();
    const lookup=registryRdap(async input=>String(input)===bootstrap?services():response.clone());
    const result=await withUsageSink(async event=>{events.set(event.id,event);},()=>lookup("fictional-test-name.com",signal()));
    assert.equal(result.status,"unknown");
    const last=[...events.values()].at(-1)!;
    assert.equal(last.status,"succeeded");
    assert.equal(last.errorCode,"rdap_unconfirmed");
  }
});

test("Malformed, oversized, and unreadable RDAP 404 bodies stay unconfirmed and are logged as warnings",async()=>{
  const cases:Array<()=>Response>=[
    ()=>new Response("{not-json",{status:404}),
    ()=>new Response("x".repeat(270000),{status:404,headers:{"content-length":"270000"}}),
    ()=>new Response(new ReadableStream({start(controller){controller.error(Error("read failed"));}}),{status:404}),
  ];
  for(const response of cases){
    const events=new Map<string,UsageEvent>();
    const lookup=registryRdap(async input=>String(input)===bootstrap?services():response());
    const result=await withUsageSink(async event=>{events.set(event.id,event);},()=>lookup("fictional-test-name.com",signal()));
    assert.equal(result.status,"unknown");
    const last=[...events.values()].at(-1)!;
    assert.equal(last.status,"succeeded");
    assert.equal(last.errorCode,"rdap_unconfirmed");
    assert.equal(summarizeUsage([...events.values()],[]).sessions[0]?.status,"warning");
  }
});

test("A JSON RDAP 404 without errorCode 404 stays unknown and the lookup is still logged as successful",async()=>{
  const events=new Map<string,UsageEvent>();
  const lookup=registryRdap(async input=>String(input)===bootstrap?services():Response.json({title:"missing"},{status:404}));
  const result=await withUsageSink(async event=>{events.set(event.id,event);},()=>lookup("fictional-test-name.com",signal()));
  assert.equal(result.status,"unknown");
  const last=[...events.values()].at(-1)!;
  assert.equal(last.status,"succeeded");assert.equal(last.usageKnown,true);
});

test("Only the pinned RDAP usage contracts may be labelled non-billable or accept not-found responses",async()=>{
  const cases=[
    {provider:"openai",model:"gpt-4.1",step:"name-generation",nonBillable:true as const},
    {provider:"firecrawl",model:"search",step:"research",nonBillable:true as const},
    {provider:"registry",model:"gpt-4.1",step:"domain-registration-check",nonBillable:true as const},
    {provider:"iana",model:"rdap",step:"domain-bootstrap",nonBillable:true as const,acceptedStatuses:[404]},
    {provider:"registry",model:"rdap",step:"domain-registration-check",nonBillable:true as const,acceptedStatuses:[503]},
    {provider:"openai",model:"gpt-4.1",step:"name-generation",acceptedStatuses:[404]},
  ];
  let calls=0;
  for(const meta of cases)await assert.rejects(withUsageSink(async()=>{},async()=>{
    await usageFetch(meta,async()=>{calls++;return Response.json({});})("https://example.invalid");
  }),/invalid_usage_metadata/);
  assert.equal(calls,0);

  const events=new Map<string,UsageEvent>();
  await withUsageSink(async event=>{events.set(event.id,event);},()=>usageFetch({provider:"openai",model:"gpt-4.1",step:"name-generation"},
    async()=>Response.json({error:"upstream failure"},{status:503}))("https://example.invalid"));
  const [paid]=[...events.values()];assert.equal(paid.status,"failed");assert.equal(paid.usageKnown,false);
  assert.equal(estimateUsage(paid,[]).usd,null);
});
