import test from "node:test";
import assert from "node:assert/strict";
import {createSession,setSemanticConsent} from "../src/lib/sessions";
import {sql,resetLocalDbForTests} from "../src/lib/db";
import {saveLiveInterviewProposal,readInterviewState} from "../src/lib/interview-state";
import type {SavedAnswer} from "../src/lib/adapt";
test("E332 stale consent revision rejects model result even after renewed consent",async()=>{
 await resetLocalDbForTests();
 const keys=["IMPRINT_REALTIME_SEMANTIC","IMPRINT_ENABLE_CLIENT_AI","IMPRINT_SEMANTIC_PROVIDER_CLEARED"];
 const old=keys.map(k=>process.env[k]);keys.forEach(k=>process.env[k]="1");
 try{
 const c=await createSession({name:"Synthetic consent",email:"",mode:"write"});assert.ok(c?.view);
 const id=c.view.id;
 await setSemanticConsent(c.token,true);
 const [first]=await sql<{semantic_consent_revision:number}>("select semantic_consent_revision from sessions where id=$1",[id]);
 await setSemanticConsent(c.token,false);await setSemanticConsent(c.token,true);
 const [next]=await sql<{semantic_consent_revision:number}>("select semantic_consent_revision from sessions where id=$1",[id]);
 assert.equal(next.semantic_consent_revision,first.semantic_consent_revision+2);
 const a:SavedAnswer={questionId:6,subKey:"",answer:"Everyone",source:"typed",presentedAsk:"Who buys?",presentedLead:""};
 assert.equal(await saveLiveInterviewProposal(id,0,[a],[],a,{gap:null},"answer:6:",first.semantic_consent_revision),false);
 assert.equal(await readInterviewState(id),null);
 assert.equal(await saveLiveInterviewProposal(id,0,[a],[],a,{gap:null},"answer:6:",next.semantic_consent_revision),true);
 await setSemanticConsent(c.token,false);
 const state=await readInterviewState(id);assert.equal(state?.pending,null);assert.equal(state?.revision,2);
 }finally{keys.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i]});await resetLocalDbForTests();}
});
