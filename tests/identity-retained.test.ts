import assert from "node:assert/strict";
import test from "node:test";
import type {LogoProject} from "../src/lib/identity-engine/logo-contract";
import {proofPdf,proofSvg} from "../src/lib/identity-engine/production-formats";
import {retainedChoices,retainedMaster,retainedDraft} from "../src/lib/identity-engine/retained-master";
import {reviewSelection,writeReview} from "../src/lib/identity-engine/review-submission";
import {applyCustomerDecision} from "../src/lib/identity-engine/customer-decision";
import {prepareRegistration} from "../src/lib/identity-engine/register-submission";
import {freshIdentityState,type IdentityDb} from "../src/lib/identity-engine/store";
import {evaluateStudioHandoffReadiness} from "../src/lib/identity-engine/studio-handoff";

const shape={width:30,height:22,paths:["M2 3L27 3L16 18Z"]};
const ink="#001122",pdf=Buffer.from(proofPdf(shape,ink)),logo=proofSvg(shape,ink);
const master=retainedMaster(pdf,"owner-file");
const project:LogoProject={sessionId:"edition",sourceRevision:"a".repeat(64),nameSource:"kept",publicTopic:"",sources:[],
  brief:{name:"Market Press",meaning:"Local news",use:"Print",business:"Press",audience:"Readers",research:"",
    positioning:"Local",personality:"Quiet",avoid:"",preference:"open",format:"open"},keptMaster:master};
const env={IMPRINT_ENABLE_IDENTITY_SYSTEM:"1"};
const input={revision:0,source:project.sourceRevision,type:0,colour:0};

test("JT02 / IN03 retain an exact vector source through style selection, review and both approvals",()=>{
  assert.equal(master?.svg,logo);
  assert.equal(retainedMaster(Buffer.concat([pdf,Buffer.from("changed")]),"owner-file"),undefined);
  assert.equal(retainedDraft(project,{...input,source:"old"}),undefined);
  const options=retainedChoices(project)!;
  assert.ok(options.types.length>1&&options.colours.length>1);
  const data=retainedDraft(project,input)!;
  assert.throws(()=>reviewSelection(project,{...data,logo:proofSvg(shape,"#000000")}),/original_master_changed/);
  const draft=reviewSelection(project,data);
  const registered=prepareRegistration(project,freshIdentityState(),{revision:1,draft},{
    revision:0,action:"register",reviewRevision:1,proof:data.proof,actor:"Reviewer",lettering:"Market Press",
    inspected:true,fontsChecked:true,research:"The masthead leads",notes:"The supplied outline matches the original."
  },env).next;
  assert.equal(registered.registration?.originalDigest,master?.digest);
  assert.equal(registered.reconstruction?.svg,logo);
  assert.equal(registered.context?.asset_locks.find(l=>l.asset==="logo")?.disposition,"keep");
  const first=applyCustomerDecision(registered,"logo_direction",env);
  assert.ok(!evaluateStudioHandoffReadiness(first).ok);
  const approved=applyCustomerDecision(first,"identity_system",env);
  assert.ok(evaluateStudioHandoffReadiness(approved).ok);
  assert.equal(approved.reconstruction?.svg,logo);
});

test("JT03 require the original mark and prevent substitution on a replacement draft",async()=>{
  const preserved:LogoProject={...project,keptMaster:undefined,scope:{
    decision:"refine",resolve:[],instruction:"Keep the icon",missingDetail:false,keepMark:true}};
  const data=retainedDraft(project,input)!;
  assert.throws(()=>reviewSelection(preserved,data),/original_mark_required/);
  const mark=proofSvg({width:20,height:20,paths:["M1 1L19 1L19 19L1 19Z"]},ink);
  const rows=new Map<string,unknown>();
  const db:IdentityDb={async transaction(work){return work();},
    async sql<T>(query:string,args:unknown[]=[]):Promise<T[]>{
      if(query.includes("jsonb_to_recordset")){
        for(const {k,v} of JSON.parse(String(args[2])))rows.set(k,v);
        return [];
      }
      if(query.startsWith("delete"))return [];
      if(query.includes("evidence_key like"))return [...rows].filter(([k])=>k.startsWith(String(args[1]).slice(0,-1)))
        .map(([evidence_key,payload])=>({evidence_key,payload})) as T[];
      return rows.has(String(args[1]))?[{payload:rows.get(String(args[1]))}] as T[]:[];
    }};
  await writeReview(db,preserved,{...data,mark});
  await assert.rejects(writeReview(db,preserved,{...data,revision:1,mark:logo}),/original_mark_changed/);
});
