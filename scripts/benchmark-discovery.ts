import { readFileSync } from "node:fs";
import { assessDiscoveryFollowups } from "../src/lib/llm";
import { interviewEvidence, selectInterviewGap } from "../src/lib/interview-intelligence";
import type { SavedAnswer } from "../src/lib/adapt";

const fixtures: {name:string; answers:[number,string][]; field:string|null; contradiction?:boolean}[] = [
 {name:"prelaunch broad audience",answers:[[1,"We are developing gentle affordable skincare. We have not launched."],[6,"Everyone"]],field:"audience"},
 {name:"cross-answer memory",answers:[[1,"We sell handmade candles exclusively to boutique hotels."],[6,"Hotel owners and purchasing managers"]],field:null},
 {name:"conflicting launch facts",answers:[[1,"Our restaurant opened last year and serves customers daily."],[4,"We have never opened or served a customer."]],field:"motive",contradiction:true},
 {name:"service distinction",answers:[[1,"We provide bookkeeping for small shops."],[8,"Quality"]],field:"differentiation"},
 {name:"refusal",answers:[[1,"We make clothes."],[6,"Prefer not to answer"]],field:null},
 {name:"competitors research",answers:[[1,"We sell handmade pottery."],[9,"Not sure yet"]],field:null},
];
async function main(){
 if(process.argv[2]!=="--live-synthetic") throw Error("Explicit --live-synthetic required");
 const key=readFileSync("/etc/imprint/openrouter.key","utf8").trim();
 if(!key.startsWith("sk-or-")) throw Error("Missing valid key format");
 const headers={Authorization:"Bearer "+key};
 const response=await fetch("https://openrouter.ai/api/v1/key",{headers,signal:AbortSignal.timeout(20000)});
 if(!response.ok) throw Error("Key check failed: "+response.status);
 const info=(await response.json()).data;
 if(typeof info.limit!=="number"||info.limit>5||info.limit<=0) throw Error("Set API key spending limit to at most $5 first");
 process.env.IMPRINT_OPENROUTER_API_KEY=key;
 for(const model of ["openai/gpt-6.2-sol","google/gemini-3.8-flash"]){
   process.env.IMPRINT_OPENROUTER_MODELS=model;
   for(const fixture of fixtures){
     const answers:SavedAnswer[]=fixture.answers.map(([questionId,answer])=>({questionId,subKey:"",answer,source:"typed",presentedLead:"",presentedAsk:"Tell me more."}));
     const evidence=interviewEvidence(answers,[]);
     const current=answers[answers.length-1];
     const start=Date.now();
     let usage:unknown=null;let httpStatus=0;
     const result=await assessDiscoveryFollowups(evidence,async(input,init)=>{
       const r=await fetch(input,init);httpStatus=r.status;
       if(r.ok){const payload=await r.clone().json();usage=payload.usage??null;}
       return r;
     });
     const selected=result.gaps?selectInterviewGap({fields:result.gaps},evidence,current,[]):null;
     const relevant=result.gaps?.filter(g=>g.questionId===current.questionId||g.status==="contradictory")??[];
     const matches=!!result.gaps&&(fixture.contradiction?relevant.some(g=>g.status==="contradictory"&&g.evidenceIds.length>=2):((selected?.field??null)===fixture.field));
     console.log(JSON.stringify({model,scenario:fixture.name,valid:!!result.gaps,matches,selected: selected?.question??null,relevant,seconds:(Date.now()-start)/1000,httpStatus,usage}));
   }
 }
}
main().catch(e=>{console.error(e instanceof Error?e.message:"Benchmark failed");process.exitCode=1;});
