import test from "node:test";
import assert from "node:assert/strict";
import {liveDecisionGap,interviewEvidence,interviewPrompt} from "../src/lib/interview-intelligence";
import {assessLiveDecision} from "../src/lib/llm";
import type {SavedAnswer} from "../src/lib/adapt";
const answer=(questionId:number,answer:string):SavedAnswer=>({questionId,subKey:"",answer,source:"typed",presentedAsk:"Tell me more.",presentedLead:""});
test("live contradiction is actionable immediately but attributed to the earlier target field",()=>{
 const a=[answer(1,"Our restaurant opened last year."),answer(4,"We have never opened.")];
 const e=interviewEvidence(a,[]);
 const raw={gap:{field:"offer",status:"contradictory",evidenceIds:["answer:1:","answer:4:"],question:"Have you opened the restaurant yet?"}};
 const gap=liveDecisionGap(raw,e,a[1],[],"answer:4:");
 assert.equal(gap?.question,raw.gap.question);
 assert.equal(gap?.questionId,1);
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

test("E330 invalid primary decision falls back; valid no-gap stays distinct from unavailable",async()=>{
 const keys=["IMPRINT_OPENROUTER_API_KEY","IMPRINT_OPENROUTER_MODELS"];
 const old=keys.map(k=>process.env[k]);
 try{
 process.env.IMPRINT_OPENROUTER_API_KEY="test-key";
 process.env.IMPRINT_OPENROUTER_MODELS="openai/primary,openai/secondary";
 const e=interviewEvidence([answer(6,"Everyone")],[]);
 const reply=(x:unknown)=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(x)}}]}));
 const valid={gap:{field:"audience",status:"partial",evidenceIds:["answer:6:"],question:"Who is most likely to buy first?"}};
 const invalids=[{gap:42},{gap:{...valid.gap,evidenceIds:["invented"]}},{gap:{...valid.gap,question:"Tell me more?"}},{gap:{...valid.gap,field:"competitors"}}];
 for(const invalid of invalids){
 let calls=0;
 const result=await assessLiveDecision(e,"answer:6:",["Tell me more."],async()=>reply(++calls===1?invalid:valid));
 assert.equal(calls,2);assert.deepEqual(result.decision,valid);
 }
 let calls=0;
 const none=await assessLiveDecision(e,"answer:6:",[],async()=>{calls++;return reply({gap:null})});
 assert.equal(calls,1);assert.deepEqual(none.decision,{gap:null});
 const unavailable=await assessLiveDecision(e,"answer:6:",[],async()=>reply({gap:42}));
 assert.equal(unavailable.decision,null);assert.equal(unavailable.provider,"unavailable");
 let rejected=0;
 const policy=await assessLiveDecision(e,"answer:6:",[],async()=>reply(valid),()=>++rejected>1);
 assert.equal(rejected,2);assert.deepEqual(policy.decision,valid);
 }finally{keys.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i]})}
});
test("E330 pricing response cannot silently substitute for channel clarification",async()=>{
 const keys=["IMPRINT_OPENROUTER_API_KEY","IMPRINT_OPENROUTER_MODELS"];
 const old=keys.map(k=>process.env[k]);
 try{
 process.env.IMPRINT_OPENROUTER_API_KEY="test-key";process.env.IMPRINT_OPENROUTER_MODELS="openai/primary";
 const e=interviewEvidence([{...answer(10,"Mid-range"),subKey:"price"}],[]);
 const result=await assessLiveDecision(e,"answer:10:price",[],async()=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({gap:{field:"channels",status:"partial",evidenceIds:["answer:10:price"],question:"Where will people buy?"}})}}]})));
 assert.equal(result.decision,null);
 }finally{keys.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i]})}
});

test("E335 independent pricing and channel refusals do not block unrelated clarification",()=>{
 const a=[{...answer(10,"Mid-range"),subKey:"price"},{...answer(10,"Online"),subKey:"channel"}];
 const history=[{questionId:10,subKey:"channel",prompt:"Which shop?",answer:"",source:"deferred"}];
 const raw={gap:{field:"price",status:"partial",evidenceIds:["answer:10:price"],question:"What price range do you expect?"}};
 assert.ok(liveDecisionGap(raw,interviewEvidence(a,history),a[0],history,"answer:10:price"));
 assert.equal(liveDecisionGap(raw,interviewEvidence(a,history),a[1],history,"answer:10:price"),null);
 const refusal=[{...a[0],answer:"I would rather not share that."}];
 assert.equal(liveDecisionGap(raw,interviewEvidence(refusal,[]),refusal[0],[],"answer:10:price"),null);
});
test("E335 contradiction must cite correct independent field",()=>{
 const a=[{...answer(10,"Wholesale"),subKey:"channel"},answer(14,"We plan to grow.")];
 const raw={gap:{field:"price",status:"contradictory",evidenceIds:["answer:10:channel","answer:14:"],question:"What is your actual price?"}};
 assert.equal(liveDecisionGap(raw,interviewEvidence(a,[]),a[1],[],"answer:14:"),null);
});
