import test from "node:test";
import assert from "node:assert/strict";
import {liveDecisionGap,interviewEvidence,interviewPrompt} from "../src/lib/interview-intelligence";
import {assessLiveDecision} from "../src/lib/llm";
import type {SavedAnswer} from "../src/lib/adapt";
const answer=(questionId:number,answer:string):SavedAnswer=>({questionId,subKey:"",answer,source:"typed",presentedAsk:"Tell me more.",presentedLead:""});
test("live contradiction returns an actionable question on the current turn",()=>{
 const a=[answer(1,"Our restaurant opened last year."),answer(4,"We have never opened.")];
 const e=interviewEvidence(a,[]);
 const raw={gap:{field:"offer",status:"contradictory",evidenceIds:["answer:1:","answer:4:"],question:"Have you opened the restaurant yet?"}};
 const gap=liveDecisionGap(raw,e,a[1],[],"answer:4:");
 assert.equal(gap?.question,raw.gap.question);
 assert.equal(gap?.questionId,4);
 assert.equal(gap?.field,"offer");
 assert.equal(liveDecisionGap({gap:{...raw.gap,evidenceIds:["answer:4:"]}},e,a[1],[],"answer:4:"),null);
 assert.equal(liveDecisionGap({gap:{...raw.gap,status:"partial"}},e,a[1],[],"answer:4:"),null);
});
test("latest followup evidence is required; refusals, repeats and invented IDs rejected",()=>{
 const a=[answer(6,"Everyone")];
 const h=[{questionId:6,subKey:"",prompt:"Who buys first?",answer:"Prefer not to answer"}];
 const raw={gap:{field:"audience",status:"partial",evidenceIds:["follow:0"],question:"Who is your first buyer?"}};
 assert.equal(liveDecisionGap(raw,interviewEvidence(a,h),a[0],h,"follow:0"),null);
 const h2=[{...h[0],answer:"Young adults"}];
 const e=interviewEvidence(a,h2);
 assert.ok(liveDecisionGap(raw,e,a[0],h2,"follow:0"));
 assert.equal(liveDecisionGap({gap:{...raw.gap,question:h2[0].prompt}},e,a[0],h2,"follow:0"),null);
 assert.equal(liveDecisionGap({gap:{...raw.gap,evidenceIds:["follow:0","invented"]}},e,a[0],h2,"follow:0"),null);
});
test("compact request preserves evidence and privacy routing",async()=>{
 const keys=["IMPRINT_OPENROUTER_API_KEY","IMPRINT_OPENROUTER_MODELS"];
 const old=keys.map(k=>process.env[k]);
 try {
  process.env.IMPRINT_OPENROUTER_API_KEY="test-key";
  process.env.IMPRINT_OPENROUTER_MODELS="openai/gpt-6.2-sol";
  const e=interviewEvidence([answer(1,"We sell candles. Contact test@example.invalid"),answer(6,"Everyone")],[]);
  const result=await assessLiveDecision(e,"answer:6:",[],async(url,init)=>{
   assert.match(url,/openrouter/);
   const body=JSON.parse(init.body);
   assert.equal(body.max_tokens,512);
   assert.equal(body.provider.zdr,true);
   assert.equal(body.provider.data_collection,"deny");
   assert.ok(!init.body.includes("test@example.invalid"));
   assert.ok(init.body.includes("We sell candles"));
   return new Response(JSON.stringify({choices:[{message:{content:'{"gap":null}'}}]}));
  });
  assert.deepEqual(result.decision,{gap:null});
 }finally{keys.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i]})}
});
