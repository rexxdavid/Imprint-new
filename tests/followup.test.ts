import { test } from "node:test";
import assert from "node:assert/strict";
import { followupEvidence, validateAssessment, nextFollowup, TOPICS, type Gap } from "../src/lib/followup";
const evidence=followupEvidence([{questionId:6,subKey:"",answer:"Everyone matters",source:"typed",presentedLead:"",presentedAsk:"Who buys?"},{questionId:7,subKey:"",answer:"",source:"deferred",presentedLead:"",presentedAsk:"Need?",rawTranscript:"private"}]);
function assessment():Gap[]{return Object.entries(TOPICS).map(([field,questionId])=>({field,questionId,status:"not_applicable",evidenceIds:[],reason:"Synthetic fixture",owner:"none",priority:3,blocking:false,question:null}));}
function sample(){const rows=assessment();Object.assign(rows.find(x=>x.field==="audience")!,{status:"partial",evidenceIds:["6:"],owner:"client",priority:1,blocking:true,question:"Who has purchased most often?"});Object.assign(rows.find(x=>x.field==="competitors")!,{status:"researchable",owner:"research"});return rows;}
test("only submitted text enters assessment; deferrals and raw transcript excluded",()=>{assert.equal(evidence.length,1);assert.equal(evidence[0].text,"Everyone matters");assert.equal("rawTranscript" in evidence[0],false);});
test("valid proposal routes blocker and research separately",()=>{const rows=validateAssessment({fields:sample()},evidence)!;assert.ok(rows);const result=nextFollowup(rows,[]);assert.equal(result.next?.field,"audience");assert.equal(result.research[0].field,"competitors");assert.equal(result.approved,false);});
test("reject invented evidence and missing/duplicate topic",()=>{const rows=sample();rows[0].evidenceIds=["invented"];assert.ok(!validateAssessment({fields:rows},evidence)?.some(row=>row.evidenceIds.includes("invented")));assert.ok(validateAssessment({fields:sample().slice(1)},evidence)?.length);const duplicate=sample();duplicate[1]=duplicate[0];assert.ok(validateAssessment({fields:duplicate},evidence)?.length);});
test("defer and attempt limits stop questioning but retain blockers",()=>{const rows=sample();for(const attempts of [[{field:"audience",answer:"",deferred:true}],[{field:"audience",answer:"unsure",deferred:false},{field:"audience",answer:"unsure",deferred:false}]]){const result=nextFollowup(rows,attempts);assert.equal(result.next,null);assert.equal(result.needsConsultant,true);assert.equal(result.approved,false);}});
test("session budget and research never become client questions",()=>{const rows=sample();assert.equal(nextFollowup(rows,[{field:"offer",answer:"x",deferred:false}],{turns:1,perField:2}).next,null);const invalid=sample();Object.assign(invalid.find(x=>x.field==="competitors")!,{status:"partial",owner:"client",question:"Name a competitor"});assert.ok(!validateAssessment({fields:invalid},evidence)?.some(row=>row.field==="competitors"&&row.owner==="client"));});

test("E330 a contradiction requires at least two distinct evidence references",()=>{
 const rows=sample();Object.assign(rows.find(x=>x.field==="audience")!,{status:"contradictory"});
 assert.ok(!validateAssessment({fields:rows},evidence)?.some(row=>row.status==="contradictory"));
});

test("E346 scoped negative naming evidence is accepted but uncertainty and unrelated negation are rejected",()=>{
 const e=[{id:"18:",questionId:18,subKey:"",text:"No personal or cultural reference is required.",source:"typed"},{id:"6:",questionId:6,subKey:"",text:"Not sure yet",source:"typed"}];
 const row:Gap={field:"heritage",questionId:18,status:"sufficient",evidenceIds:["18:"],reason:"Optional reference",owner:"none",priority:3,blocking:false,question:null,claims:[{evidenceId:"18:",quote:e[0].text,subject:"required reference",temporal:"unspecified",polarity:"negated"}]};
 assert.ok(validateAssessment({fields:[row]},e,true,["heritage"]));
 assert.equal(validateAssessment({fields:[{...row,claims:[{...row.claims![0],polarity:"uncertain"}]}]},e,true,["heritage"]),null);
 assert.equal(validateAssessment({fields:[{...row,evidenceIds:["6:"],claims:[{...row.claims![0],evidenceId:"6:",quote:e[1].text}]}]},e,true,["heritage"]),null);
 assert.equal(validateAssessment({fields:[{...row,field:"audience",questionId:6}]},e,true,["audience"]),null);
});
test("E346 subset validation rejects invented quotes and unexpected topics with safe diagnostics",()=>{
 const e=[{id:"6:",questionId:6,subKey:"",text:"Adults aged 25 to 40",source:"typed"}];
 const row:Gap={field:"audience",questionId:6,status:"sufficient",evidenceIds:["6:"],reason:"Intended buyers",owner:"none",priority:3,blocking:false,question:null,claims:[{evidenceId:"6:",quote:e[0].text,subject:"intended buyers",temporal:"planned",polarity:"affirmed"}]};
 assert.ok(validateAssessment({fields:[row]},e,true,["audience"]));
 const issues:string[]=[];
 assert.equal(validateAssessment({fields:[{...row,claims:[{...row.claims![0],quote:"Existing paying customers"}]}]},e,true,["audience"],(f,r)=>issues.push(f+":"+r)),null);
 assert.ok(issues.includes("audience:claim_spans"));
 assert.equal(validateAssessment({fields:[row]},e,true,["price"]),null);
});

test("E348 identical conflict evidence shares followup budget without erasing blockers",()=>{
 const claims:NonNullable<Gap["claims"]>=[{evidenceId:"1:",quote:"Not open",subject:"opening",temporal:"current",polarity:"negated"},{evidenceId:"14:",quote:"Already selling",subject:"sales",temporal:"current",polarity:"affirmed"}];
 const base:Gap={field:"offer",questionId:1,status:"contradictory",evidenceIds:["1:","14:"],reason:"Conflict",owner:"client",priority:1,blocking:true,question:"Are you selling?",claims};
 const other:Gap={...base,field:"channels",questionId:10,question:"Where can people buy?"};
 assert.equal(nextFollowup([other,base],[]).next?.field,"offer");
 const r=nextFollowup([other,base],[{field:"offer",answer:"unsure",deferred:true}]);
 assert.equal(r.next,null);assert.equal(r.unresolved.length,2);assert.equal(r.needsConsultant,true);
 const distinct:Gap={...other,claims:[claims[0],{...claims[1],evidenceId:"10:channel",quote:"Online only"}]};
 assert.equal(nextFollowup([distinct,base],[{field:"offer",answer:"",deferred:true}]).next?.field,"channels");
});
