import assert from "node:assert/strict";
import {test} from "node:test";
import {fixture} from "./naming-fixtures";
import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import {ensureState,setGrant} from "../src/lib/ava-store";
import {createSession} from "../src/lib/sessions";
import {blank,changeNaming,fresh,namingInputs} from "../src/lib/naming-state";
import {saveName} from "../src/lib/shared-brief";
import {sha256} from "../src/lib/http";
import {handleIdentityApi} from "../src/lib/identity-engine/identity-api";
import {loadClientLogoProject} from "../src/lib/identity-engine/logo-project";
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

for(const route of ["kept","open"] as const)test("Public "+route+" name with no launch market goes through actual identity routes and opens Studio",async t=>{
  await resetLocalDbForTests();
  const previous=process.env;
  t.after(async()=>{process.env=previous;await resetLocalDbForTests();});
  const fetches=t.mock.method(globalThis,"fetch",async()=>{throw Error("No network in the identity route fixture");});
  process.env=clientTestingEnv({...env,OPENAI_API_KEY:"synthetic-local-key"});
  const session=await createSession({publicAva:true,mode:"write",name:"Fictional Tester",email:"test@example.invalid"});
  assert.ok(session);
  const [{id:owner}]=await sql<{id:string}>("select id from sessions where resume_token_hash=$1",[sha256(session.token)]);
  const {memory}=fixture();
  memory.coverage.find(row=>row.field==="offer")!.status="confirmed";
  memory.range={heroes:["small sachet"],proposals:[]};
  const launch=memory.coverage.find(row=>row.field==="launch")!;
  launch.status="declined";launch.evidence=[];
  const turn=memory.turns.find(t=>t.focus==="launch")!;
  turn.answer="I prefer not to give a location.";
  turn.assessment=[structuredClone(launch)];
  memory.topUp=[];
  await ensureState(owner,memory);
  await sql("update sessions set semantic_consent=true,semantic_consent_revision=1 where id=$1",[owner]);
  await setGrant(owner,1,false,true,null,true,(await runtimeAvaConsentScopes()).providerScope);
  const call=async(path:string,post?:object)=>{
    const url="https://test.invalid/api/identity/"+path;
    const response=await handleIdentityApi(new Request(url,{method:post?"POST":"GET",
      headers:{"sec-fetch-site":"same-origin","content-type":"application/json",authorization:"Bearer "+session.token},
      body:post?JSON.stringify(post):undefined}),[path],process.env);
    const result=await response.json();
    assert.equal(response.status,200,path+": "+result.error);
    return result;
  };
  if(route==="kept"){
    await call("confirm-name",{action:"keep",revision:1,name:"Daybreak",approval:true});
  }else{
    const naming=fresh();
    naming.rounds.open={mode:"open",language:"",run:"test-selection",scope:{...blank(),subcategory:"Coffee",character:"Friendly"},
      evidence:namingInputs(memory).evidence,sources:[],plan:{groups:[],insight:"Quiet forms",crossover:"",
        hero:{subject:"",title:"",emphasis:"",scenario:"",art:"",palette:"clay"}},
      saved:[],ratings:{},ideas:["Fold","Daybreak","Lamp","Counter","Shift"].map(name=>({
        name,say:name,meaning:"Morning light",story:"A break between shifts",why:"A pause before work",line:"",quote:"",risk:""}))};
    changeNaming(naming,{action:"confirm",mode:"open",index:1},memory,1,1,false);
    await saveName(sql,owner,memory,1,1,naming);
    await sql("insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload) values($1,'naming:v1:studio',3,$2::jsonb)",
      [owner,JSON.stringify(naming)]);
  }
  const visible=await loadClientLogoProject(session.token);
  assert.equal(visible.sharedSource,undefined);
  assert.equal(visible.buying,undefined);
  if(route==="open")assert.equal(visible.publicTopic,"Coffee");
  const submission=await call("submission",{...body,sourceRevision:visible.sourceRevision});
  assert.equal(submission.status,"test_proof");
  assert.equal(submission.sharedSource,undefined);
  assert.equal(submission.buying,undefined);
  const draft=await call("workspace");
  assert.ok(draft.testProof);
  const logo=await call("approve",{kind:"logo_direction",revision:draft.revision});
  await call("approve",{kind:"identity_system",revision:logo.revision});
  const state=await createIdentityStore(owner,db).readState();
  const saved=await studioBrief(sql,owner,state);
  assert.equal(saved?.identity?.stage,"approved");
  assert.equal(saved?.naming?.route,route);
  assert.equal(state.context?.launch,undefined);
  const studio=approvedProject(state,owner,saved);
  assert.equal(await ensureStudioAccess(sql,studio,state,""),true);
  const [grant]=await sql<{public_topic:string}>("select public_topic from imprint_studio_runs where session_id=$1",[owner]);
  assert.equal(grant.public_topic,route==="open"?"Coffee":"small sachet");
  assert.equal(fetches.mock.callCount(),0);
});
