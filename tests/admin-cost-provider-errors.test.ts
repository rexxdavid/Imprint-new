import test from "node:test";
import assert from "node:assert/strict";
import {estimateUsage,usageFetch,withUsageSink,type UsageEvent} from "../src/lib/ai-usage";

async function measured(raw:unknown,provider="openai",status=200){
  const events=new Map<string,UsageEvent>();
  await withUsageSink(async event=>{events.set(event.id,event);},()=>usageFetch({engine:"naming",step:"name-generation",provider,model:"gpt-4.1"},
    async()=>Response.json(raw,{status}))("https://example.invalid"));
  assert.equal(events.size,1);
  return [...events.values()][0];
}

test("HTTP-200 AI error envelopes count as failed calls while keeping their measured cost",async()=>{
  for(const provider of ["openai","openrouter"]){
    const event=await measured({error:{message:"private upstream detail",type:"provider_error",code:"upstream_failure"},
      usage:{prompt_tokens:1000,completion_tokens:100}},provider);
    assert.equal(event.status,"failed");assert.equal(event.errorCode,"provider_error");
    assert.equal(event.usageKnown,true);assert.deepEqual(event.units,{inputTokens:1000,outputTokens:100});
    assert.equal(estimateUsage(event,[
      {provider,model:"gpt-4.1",unit:"inputTokens",variant:"",per:1_000_000,usd:2},
      {provider,model:"gpt-4.1",unit:"outputTokens",variant:"",per:1_000_000,usd:8},
    ]).usd,.0028);
    assert.doesNotMatch(JSON.stringify(event),/private upstream|upstream_failure|example\.invalid/);
  }
  const bare=await measured({error:"private upstream detail"});
  assert.equal(bare.status,"failed");assert.equal(bare.usageKnown,false);assert.equal(estimateUsage(bare,[]).usd,null);
  const imageEvents=new Map<string,UsageEvent>();
  await withUsageSink(async event=>{imageEvents.set(event.id,event);},()=>usageFetch({engine:"logo",step:"logo_generation",provider:"openai",model:"gpt-image-2.6-flare",units:{images:1}},
    async()=>Response.json({error:{message:"Image was not created."},usage:{input_tokens:10,output_tokens:0}}))("https://example.invalid"));
  const [image]=[...imageEvents.values()];
  assert.equal(image.status,"failed");assert.equal(image.units.images,undefined);
  assert.equal(image.units.inputTokens,10);assert.equal(image.usageKnown,true);
});

test("An explicit failed Responses envelope is a failure even without an error message",async()=>{
  const event=await measured({id:"resp_fixture",object:"response",status:"failed",error:null,
    usage:{input_tokens:12,output_tokens:3}});
  assert.equal(event.status,"failed");assert.equal(event.errorCode,"provider_error");
  assert.deepEqual(event.units,{inputTokens:12,outputTokens:3});
  const http=await measured({error:{message:"upstream rejection"}},"openai",429);
  assert.equal(http.status,"failed");assert.equal(http.errorCode,"http_429");
});

test("Generated creative fields and successful envelopes are not mistaken for provider failures",async()=>{
  const payloads=[
    {choices:[{message:{content:'{"status":"failed","error":"The first attempt became a story."}'}}],usage:{prompt_tokens:12,completion_tokens:3}},
    {object:"response",status:"completed",output:[{type:"message",content:[{type:"output_text",text:'{"error":"Make room for mistakes."}'}]}],usage:{input_tokens:12,output_tokens:3}},
    {headline:"Make room for mistakes.",status:"failed",error:{message:"Part of the founder story."}},
    {headline:"Fresh start.",error:"The field belongs to a creative draft."},
    {object:"response",status:"completed",error:null,output:[]},
  ];
  for(const raw of payloads){const event=await measured(raw);assert.equal(event.status,"succeeded");assert.equal(event.errorCode,null);}
  const other=await measured({error:{message:"A non-AI schema field."}},"other-service");
  assert.equal(other.status,"succeeded");
});
