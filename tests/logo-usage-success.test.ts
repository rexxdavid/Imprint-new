import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {loginAdmin,signAdminSession} from "../src/lib/auth";
import {resetLocalDbForTests} from "../src/lib/db";
import {handlePaidLogo} from "../src/lib/identity-engine/logo-test-api";
import {initialBrief} from "../src/lib/identity-engine/logo-engine";
import {summarizeUsage,usageFetch,withUsageSink,type UsageEvent} from "../src/lib/ai-usage";
import type {LogoBrief} from "../src/lib/identity-engine/logo-contract";

const env={IMPRINT_ENABLE_IDENTITY_SYSTEM:"1",IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_REALTIME_SEMANTIC:"1",
  IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention"};

test("Three successful pencil sketches record no failures and the runs succeed",async t=>{
  const prior=process.env.IMPRINT_ADMIN_KEY;
  process.env.IMPRINT_ADMIN_KEY=randomUUID();
  t.after(async()=>{if(prior===undefined)delete process.env.IMPRINT_ADMIN_KEY;else process.env.IMPRINT_ADMIN_KEY=prior;await resetLocalDbForTests();});
  await resetLocalDbForTests();
  Object.assign(process.env,env,{OPENAI_API_KEY:"fixture-only"});
  t.mock.method(globalThis,"fetch",async()=>{throw Error("unexpected network access");});
  const directions=[
    {source:1,title:"Pressure",idea:"The binding thread becomes a single stroke between letters.",
      construction:"Pull the lower arm of the E through the bowl of the o.",rationale:"A single join shows readers how the book is sewn.",
      notes:{origin:"Sewing two pages",revision:"Counter might fill",meaning:"A join suggests thread",test:"Try on the cover"}},
    {source:2,title:"Lost edge",idea:"The trimmed edges of a book give the name a crisp silhouette.",
      construction:"Crop each outside terminal flush with a shared vertical edge.",rationale:"The square ends recall the finish of a trimmed edition.",
      notes:{origin:"Trimming the pages",revision:"Leave the accent clear",meaning:"A clean cut frames the type",test:"Proof on a book spine"}},
    {source:1,title:"Hinge",idea:"The opening motion of the cover creates space inside the last letter.",
      construction:"Cut a wedge in the o and pivot its outer curve around the foot.",rationale:"The opening invites the reader to turn a page.",
      notes:{origin:"A swinging cover",revision:"Keep both curves aligned",meaning:"The foot acts as hinge",test:"Check the gap in ink"}},
  ];
  const api={
    ready:()=>true,imageCheck:async()=>"",meter:async()=>true,
    research:async(_brief:LogoBrief)=>{
      await usageFetch({step:"research-search",provider:"openai",model:"gpt-4.1"},async()=>Response.json({usage:{prompt_tokens:8,completion_tokens:4}}))("https://example.invalid");
      return {costUSD:0.01,findings:["one"],sources:[{title:"Binding",url:"https://example.org"}],explored:3,directions};
    },
    draw:async()=>{
      await usageFetch({step:"logo_generation",provider:"openai",model:"gpt-image-1"},async()=>Response.json({usage:{prompt_tokens:8,completion_tokens:4}}))("https://example.invalid");
      return {rough:"pencil-sketch",chosen:"left" as const,costUSD:0.01,model:"fake"};
    },
  };
  const login=await loginAdmin(process.env.IMPRINT_ADMIN_KEY!);
  assert.ok(login.ok);if(!login.ok)return;
  const cookie="imprint_admin="+signAdminSession(login.token);
  const call=(body:unknown)=>handlePaidLogo(new Request("https://example.invalid/api/identity/logo/test",{
    method:"POST",headers:{cookie,"sec-fetch-site":"same-origin","content-type":"application/json"},body:JSON.stringify(body),
  }),env,api as never);
  const events:UsageEvent[]=[];
  await withUsageSink(async event=>{events.push(structuredClone(event));},async()=>{
    const research=await call({action:"research",providerScope:"ai:openai:r0",confirmed:true,enableForTest:true,requestId:randomUUID(),
      brief:{...initialBrief(),name:"Folio",business:"books",personality:"quiet",audience:"readers",use:"cover",secondary:"monogram",initials:"Fo"},publicTopic:"bookbinding London"});
    const researchBody=await research.clone().text();
    assert.equal(research.status,200,researchBody);
    const {ticket}=JSON.parse(researchBody);
    assert.equal(typeof ticket,"string",researchBody);
    for(const index of [0,1,2]){
      const drawn=await call({action:"draw",providerScope:"ai:openai:r0",confirmed:true,enableForTest:true,requestId:randomUUID(),ticket,index});
      assert.equal(drawn.status,200,await drawn.clone().text());
    }
  });
  const done=events.filter(event=>event.status!=="running");
  assert.equal(done.filter(event=>event.status==="failed").length,0);
  const runs=summarizeUsage(done,[]).runs;
  assert.ok(runs.length>=1);
  assert.ok(runs.every(run=>run.status==="succeeded"&&run.failures===0));
});
