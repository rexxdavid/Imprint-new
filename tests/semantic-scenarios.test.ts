import test from "node:test";
import assert from "node:assert/strict";
import { derive, type SavedAnswer } from "../src/lib/adapt";
import { TOPICS, type Gap } from "../src/lib/followup";
import { interviewEvidence, selectInterviewGap, interviewPrompt } from "../src/lib/interview-intelligence";

const scenarios = [
  {industry:"skincare",id:6,field:"audience",text:"Everyone",ask:"Who do you picture trying your products first?"},
  {industry:"restaurant",id:8,field:"differentiation",text:"Our food is different",ask:"What would people notice about your food?"},
  {industry:"fashion",id:14,field:"vision",text:"Grow",ask:"What would a really good year look like?"},
  {industry:"professional services",id:7,field:"customerNeed",text:"We help small businesses",ask:"What do those businesses struggle with most?"},
  {industry:"technology",id:1,field:"offer",text:"A tool for teams",ask:"What would a team use your tool for?"}
] as const;

for(const scenario of scenarios) test("synthetic semantic proposal: "+scenario.industry,()=>{
  for(const mode of ["write","voice"] as const){
    const current:SavedAnswer={questionId:scenario.id,subKey:"",answer:scenario.text,source:mode==="voice"?"voice":"typed",presentedLead:"",presentedAsk:"Tell me more about your business."};
    const evidence=interviewEvidence([current],[]);
    const fields:Gap[]=Object.entries(TOPICS).map(([field,questionId])=>({field,questionId,status:"not_applicable",evidenceIds:[],reason:"Synthetic fixture, unrelated topic",owner:"none",priority:3,blocking:false,question:null}));
    const gap=fields.find(g=>g.field===scenario.field)!;
    Object.assign(gap,{status:"partial",evidenceIds:[evidence[0].id],reason:"Synthetic unresolved detail",owner:"client",priority:1,blocking:true,question:scenario.ask});
    const selected=selectInterviewGap({fields},evidence,current,[]);
    assert.equal(selected?.field,scenario.field);
    const base=derive({answers:[],followups:[],freedom:"",mode}).prompt;
    const prompt=interviewPrompt(base,selected!,"");
    assert.equal(prompt.ask,scenario.ask);
    assert.equal(prompt.spoken,prompt.ask);
    assert.deepEqual(prompt.steps,[{say:scenario.ask}]);
    assert.equal(prompt.phase,"followup");
    assert.equal(selectInterviewGap({fields},evidence,{...current,answer:"Prefer not to answer"},[]),null);
    assert.equal(selectInterviewGap({fields},evidence,{...current,presentedAsk:scenario.ask.toUpperCase()},[]),null);
    assert.equal(selectInterviewGap({fields:fields.map(g=>g.field===scenario.field?{...g,evidenceIds:["missing"]}:g)},evidence,current,[]),null);
    const resolved=fields.map(g=>g.field===scenario.field?{...g,status:"sufficient",owner:"none",blocking:false,question:null}:g);
    assert.equal(selectInterviewGap({fields:resolved},evidence,current,[]),null);
  }
});
