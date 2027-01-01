import assert from "node:assert/strict";
import {test} from "node:test";
import {clientTestingEnv} from "./helpers/client-testing";
import {resetLocalDbForTests,sql,transaction} from "../src/lib/db";
import {briefPointer,commitBrief,studioBrief,type SharedBrief} from "../src/lib/shared-brief-store";
import {applyCustomerDecision} from "../src/lib/identity-engine/customer-decision";
import {persistPhase7Records} from "../src/lib/identity-engine/phase7-persist";
import {buildCustomerWorkspaceView} from "../src/lib/identity-engine/identity-view";
import {proofSvg} from "../src/lib/identity-engine/production-formats";
import {readReview,reviewStatus} from "../src/lib/identity-engine/review-submission";
import {submitSelection} from "../src/lib/identity-engine/register-submission";
import {createIdentityStore} from "../src/lib/identity-engine/store";
import {buildStudioHandoffV1,testProofReady,validateStudioHandoffV1} from "../src/lib/identity-engine/studio-handoff";
import {ensureStudioAccess} from "../src/lib/studio-live/access";
import {approvedProject} from "../src/lib/studio-live/project";
import type {LogoProject} from "../src/lib/identity-engine/logo-contract";

const id="test-client-artwork",env={IMPRINT_ENABLE_IDENTITY_SYSTEM:"1"};
const project:LogoProject={sessionId:id,sourceRevision:"c".repeat(64),nameSource:"kept",sources:[],
  publicTopic:"sewing",brief:{name:"iVe",business:"Repair",positioning:"Heirlooms",audience:"Tailors",personality:"quiet",
    meaning:"Sewing",research:"",avoid:"",use:"Labels",format:"open",preference:"open"},
  styleEvidence:{typeSignals:[],colourSignals:[],typeLock:"open",colourLock:"open",research:[]}};
const shape=(path:string)=>proofSvg({width:14,height:14,paths:[path]},"#001122");
const clipped=shape("M0 0L14 0L14 14L0 14ZM3 3L11 3L11 11L3 11Z");
const body={revision:0,proof:"b".repeat(64),sourceRevision:project.sourceRevision,
  logo:shape("M2 2L12 2L7 12Z"),mark:shape("M2 2L12 2L12 12L2 12Z"),
  display:"Lora",body:"Figtree",weight:700,bodyWeight:400,paper:"#FFFFFF",
  colours:[{role:"canvas",name:"White",hex:"#FFFFFF",proportion:65},{role:"ink",name:"Navy",hex:"#001122",proportion:35}]};
const db={sql,transaction};
async function setup(){
  await resetLocalDbForTests();
  const previous=process.env;
  process.env=clientTestingEnv(env);
  await sql("insert into sessions(id,resume_token_hash,semantic_consent,semantic_consent_revision) values($1,'local',true,1)",[id]);
  return async()=>{process.env=previous;await resetLocalDbForTests();};
}

test("Client test proof opens Studio after both real votes with no production promotion, manual inspection or payment",async t=>{
  t.after(await setup());
  const b=await commitBrief(sql,{sessionId:id,revision:0,version:1,epoch:1,interview:2,
    foundation:{fields:[],evidence:[],refs:[],language:"",unanswered:[]},
    provenance:[{field:"offer",value:"Tailoring services",original:"Tailoring services",status:"confirmed"}],
    range:{heroes:["Tailoring services"],proposals:[]},
    naming:{name:project.brief.name,route:"kept",culture:null,selection:[0],review:{},search:{market:"Lagos",category:"Tailoring",price:null,job:"Sewing"}}} as SharedBrief);
  const selected={...project,sharedSource:briefPointer(b)};
  const store=createIdentityStore(id,db);
  const send=()=>transaction(()=>submitSelection(db,selected,body,env));
  assert.equal((await send()).status,"test_proof");
  assert.equal((await send()).status,"test_proof");
  const draft=await store.readState();
  assert.equal(draft.revision,1);
  assert.equal(draft.registration?.testProof,true);
  assert.equal(draft.registration?.inspected,false);
  assert.equal(draft.registration?.fontsChecked,false);
  assert.equal(draft.registration?.lettering,"");
  assert.equal(draft.registration?.by,"");
  assert.equal(draft.reconstruction?.human_inspection,undefined);
  assert.equal(draft.approvals?.customer.length??0,0);
  assert.equal(draft.approvals?.exceptions.length??0,0);
  assert.equal(buildCustomerWorkspaceView(draft,false).logo.production_ready_claimed,false);
  assert.equal(testProofReady(draft),false);
  assert.throws(()=>applyCustomerDecision(draft,"identity_system",env),/logo_direction_approval_required/);
  const logo=await store.writeState(1,applyCustomerDecision(draft,"logo_direction",env));
  assert.equal(testProofReady(logo),false);
  assert.throws(()=>approvedProject(logo,id),/studio_handoff_blocked/);
  await store.writeState(2,applyCustomerDecision(logo,"identity_system",env));
  const state=await store.readState();
  assert.equal(state.approvals?.customer.length,2);
  assert.equal(state.asset_registry?.assets.every(a=>a.status==="reconstructed_draft"),true);
  assert.equal(testProofReady(state),true);
  const handoff=buildStudioHandoffV1(state);
  assert.equal(handoff.testProof,true);
  await assert.rejects(persistPhase7Records({store,state,handoff,expectedRevision:state.revision}),/test_proof_only/);
  assert.equal(handoff.logo_variants.every(v=>v.status==="test_proof"),true);
  assert.equal(validateStudioHandoffV1(handoff).ok,true);
  assert.equal(validateStudioHandoffV1({...handoff,testProof:undefined}).ok,false);
  assert.equal(testProofReady({...state,approved_icon:{...state.approved_icon!,svg:body.logo}}),false);
  assert.equal(testProofReady({...state,registration:{...state.registration!,inspected:true}}),false);
  assert.equal(testProofReady({...state,reconstruction:{...state.reconstruction!,spelling:"different"}}),false);
  const studio=approvedProject(state,id,await studioBrief(sql,id,state));
  assert.equal(await ensureStudioAccess(sql,studio,state,""),true);
  assert.deepEqual(await sql("select remaining_calls,expires_at<=now() as expired from imprint_studio_runs where session_id=$1",[id]),
    [{remaining_calls:0,expired:true}]);
  assert.deepEqual(await sql("select session_id from imprint_studio_payments where session_id=$1",[id]),[]);
  process.env.IMPRINT_CLIENT_TESTING="0";
  assert.equal(testProofReady(state),false);
  assert.equal(validateStudioHandoffV1(handoff).ok,false);
  assert.throws(()=>approvedProject(state,id),/studio_handoff_blocked/);
  assert.throws(()=>applyCustomerDecision(draft,"logo_direction",env),/invalid_test_proof/);
});

test("Protected artwork stays blocked, corrected test drafts are shown first and closed testing keeps the review queue",async t=>{
  t.after(await setup());
  const store=createIdentityStore(id,db);
  const protectedMark={...project,scope:{decision:"new" as const,keepMark:true,resolve:[],instruction:"",missingDetail:false}};
  await assert.rejects(submitSelection(db,protectedMark,{...body,testProof:true},env),/invalid_submission/);
  process.env.IMPRINT_CLIENT_TESTING="0";
  assert.equal((await submitSelection(db,protectedMark,{...body,mark:clipped},env)).status,"queued");
  assert.equal((await store.readState()).revision,0);
  process.env.IMPRINT_CLIENT_TESTING="1";
  assert.equal((await submitSelection(db,protectedMark,{...body,mark:clipped},env)).status,"test_blocked");
  assert.equal((await store.readState()).revision,0);
  assert.equal((await reviewStatus(db,id)).nextUpdateAt,undefined);
  const updated=await transaction(()=>submitSelection(db,project,{...body,revision:1,proof:"e".repeat(64),logo:clipped},env));
  assert.equal(updated.status,"test_proof");
  const saved=await store.readState(),view=buildCustomerWorkspaceView(saved,false);
  assert.equal(view.testProof?.adjusted,true);
  assert.notEqual(view.logo.svg,clipped);
  assert.equal((await readReview(db,id)).draft?.logo,clipped);
  assert.equal(view.approvals.logo_direction,false);
});
