import { readFileSync } from "node:fs";
import { assessLiveDecision, assessDiscoveryFollowups } from "../src/lib/llm";
import { interviewEvidence, liveDecisionGap } from "../src/lib/interview-intelligence";
import { QUESTIONS } from "../src/lib/questions";
import type { SavedAnswer, Followup } from "../src/lib/adapt";

const responses = [
 "We are planning a home fragrance business selling candles. We have not opened yet.",
 "We plan to sell soy candles and reed diffusers with reusable glass vessels.",
 "I worked in retail and learned how customers choose gifts.",
 "I wanted affordable ways for people to make their homes feel welcoming.",
 "We will start in Lagos and eventually sell across Nigeria.",
 "Everyone",
 "They need scents that are not overpowering and clear information about how long candles last.",
 "Quality",
 "Not sure yet",
 "Mid-range prices; customers will order through our website and Instagram.",
 "Honest descriptions, safe products, and avoiding waste matter most.",
 "Warm, calm, thoughtful and quietly playful.",
 "Comfortable and ready to relax after work.",
 "We already operate three shops and have been selling for two years.",
 "We need a new business name.",
 "No ideas yet.",
 "I like names that sound familiar, easy to say and memorable.",
 "No personal or cultural reference is required.",
 "Short everyday words, not made-up words.",
 "Avoid difficult spellings and words that sound like a perfume ingredient."
];
const expected:Record<number,string>={6:"audience",8:"differentiation",14:"offer"};
const replies:Record<number,string>={6:"People aged 25 to 40 who buy affordable candles for their own homes, especially after work.",8:"We test burn times and print them on each label, and customers can bring empty jars back.",14:"Sorry, I meant that owning three shops is my five-year goal. We have not launched or sold anything yet."};

async function main(){
 if(process.argv[2]!=="--live-synthetic")throw Error("Explicit --live-synthetic required");
 const key=readFileSync("/etc/imprint/openrouter.key","utf8").trim();
 if(!key.startsWith("sk-or-"))throw Error("Missing key");
 const headers={Authorization:"Bearer "+key};
 async function budget(){
  const r=await fetch("https://openrouter.ai/api/v1/key",{headers,signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error("Budget check failed");
  const {data}=await r.json();
  if(typeof data.limit!=="number"||data.limit>5||data.limit<=0||typeof data.limit_remaining!=="number"||data.limit_remaining<0.25)throw Error("Require existing cap <=5 and remaining >=0.25");
  return {limit:data.limit,usage:data.usage,remaining:data.limit_remaining};
 }
 console.log(JSON.stringify({budgetBefore:await budget()}));
 process.env.IMPRINT_OPENROUTER_API_KEY=key;
 process.env.IMPRINT_OPENROUTER_MODELS="openai/gpt-6.2-sol";
 const answers:SavedAnswer[]=[],history:Followup[]=[];
 let valid=0,total=0,withinTarget=0,matched=0;
 const times:number[]=[];
 async function decide(current:SavedAnswer,currentId:string,expect:string|null){
  const evidence=interviewEvidence(answers,history);
  const start=performance.now();
  let usage:unknown=null;
  const attempts:unknown[]=[];
  const result=await assessLiveDecision(evidence,currentId,[...answers.map(a=>a.presentedAsk),...history.map(h=>h.prompt)],async(input,init)=>{
   const r=await fetch(input,init); attempts.push({status:r.status,retryAfter:r.headers.get("retry-after")}); if(r.ok){const p=await r.clone().json();usage=p.usage??null;}return r;
  });
  const seconds=(performance.now()-start)/1000;
  const gap=liveDecisionGap(result.decision,evidence,current,history,currentId);
  const noGap=!!result.decision&&typeof result.decision==="object"&&(result.decision as {gap?:unknown}).gap===null;
  const ok=noGap||!!gap;
  const match=ok&&(gap?.field??null)===expect&&(expect!=="offer"||gap?.status==="contradictory");
  total++;valid+=Number(ok);matched+=Number(match);withinTarget+=Number(ok&&seconds<=4);times.push(seconds);
  console.log(JSON.stringify({phase:"live",currentId,evidenceCount:evidence.length,valid:ok,matches:match,expected:expect,selected:gap?.question??null,field:gap?.field??null,status:gap?.status??null,seconds,usage,attempts}));
  return gap;
 }
 const tailOnly=process.argv.includes("--tail-only");
 for(const [i,answer] of responses.entries()){
  const q=QUESTIONS.find(q=>q.id===i+1)!;
  const current:SavedAnswer={questionId:q.id,subKey:"",answer,source:"typed",presentedLead:"",presentedAsk:q.ask};
  answers.push(current);
  if(tailOnly&&q.id<18){if(replies[q.id])history.push({questionId:q.id,subKey:"",prompt:q.id===6?"Who in Lagos would buy first?":q.id===8?"What makes the quality noticeable?":"Are the shops part of this business?",answer:replies[q.id],source:"typed"});continue;}
  const gap=await decide(current,"answer:"+q.id+":",expected[q.id]??null);
  // Answer only the intended, matching synthetic follow-up; never invent a reply for an unexpected question.
  if(gap&&gap.field===expected[q.id]&&replies[q.id]&&(q.id!==14||gap.status==="contradictory")){
   history.push({questionId:q.id,subKey:"",prompt:gap.question!,answer:replies[q.id],source:"typed"});
   await decide(current,"follow:"+(history.length-1),null);
  }
 }
 console.log(JSON.stringify({liveSummary:{total,valid,matched,withinTarget,meanSeconds:times.reduce((a,b)=>a+b,0)/times.length,maxSeconds:Math.max(...times),mainAnswers:answers.length,followups:history.length}}));
 const start=performance.now();
 let usage:unknown=null;
 const attempts:unknown[]=[];
 const evidence=interviewEvidence(answers,history);
 const full=await assessDiscoveryFollowups(evidence,async(input,init)=>{
  const r=await fetch(input,init);if(r.ok){const p=await r.clone().json();usage=p.usage??null;}return r;
 });
 console.log(JSON.stringify({phase:"full",valid:!!full.gaps,fieldCount:full.gaps?.length??0,evidenceCount:evidence.length,seconds:(performance.now()-start)/1000,usage,attempts,gaps:full.gaps}));
 console.log(JSON.stringify({budgetAfter:await budget()}));
}
main().catch(e=>{console.error(e instanceof Error?e.message:"Benchmark failed");process.exitCode=1;});
