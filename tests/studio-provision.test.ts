import {strict as assert} from "node:assert";
import test from "node:test";
import {emptyApprovalLedger,recordCustomerApproval} from "../src/lib/identity-engine/approvals";
import {emptyAssetRegistry,registerVersionedAsset} from "../src/lib/identity-engine/asset-registry";
import {developColourArchitecture} from "../src/lib/identity-engine/colour-engine";
import {buildSharedIdentityContext} from "../src/lib/identity-engine/context";
import {versionRef} from "../src/lib/identity-engine/digest";
import {sha256Svg} from "../src/lib/identity-engine/production-validator";
import {promoteReconstruction,reconstructLogo} from "../src/lib/identity-engine/reconstruction";
import {persistPhase3Records} from "../src/lib/identity-engine/phase3-persist";
import {persistPhase7Records} from "../src/lib/identity-engine/phase7-persist";
import {approvedProject} from "../src/lib/studio-live/project";
import {buildStudioHandoffV1} from "../src/lib/identity-engine/studio-handoff";
import {createIdentityStore,IDENTITY_ROW_BUDGET,freshIdentityState,type IdentityDb} from "../src/lib/identity-engine/store";
import {GATE4_VERSION,type IdentityState} from "../src/lib/identity-engine/types";
import {developTypographySystem} from "../src/lib/identity-engine/typography-engine";
import {provisionStudio} from "../src/lib/studio-live/provision";

const env:NodeJS.ProcessEnv={NODE_ENV:"production", IMPRINT_AVA_QA:"1",
  IMPRINT_ENABLE_IDENTITY_SYSTEM:"1",IMPRINT_STUDIO_ENABLED:"1",IMPRINT_REQUIRE_DATABASE:"1"};
const sessionId="pilot-session";
const publicTopic="Bookbinding Lagos";
const expiresAt=new Date(Date.now()+3600000).toISOString();

// Synthetic Gate 4 state. Exercise the real handoff and production SVG checks.
function approved():IdentityState {
  const name="Noma";
  const {context,name_profile}=buildSharedIdentityContext({session_id:sessionId,supplied_name:name,
    dna:{audience:"Independent publishers",industry:"Bookbinding",positioning:"Books that open flat"}});
  const draft=reconstructLogo({approved_name:name,track:"A",source:{kind:"vector_blueprint"},env});
  const reconstruction=promoteReconstruction(promoteReconstruction(draft,"reviewed"),"production_ready");
  const payload={svg:reconstruction.svg};
  const inputs={context,profile:name_profile,selected_logo:versionRef("logo-primary",1,payload),env};
  const decision={actor:"customer",technical_status:"pass" as const,env};
  const logo=recordCustomerApproval(emptyApprovalLedger(),{...decision,
    kind:"logo_direction",ref:"logo",asset_ids:["logo-primary"]});
  return {...freshIdentityState(),context:{...context,selected_logo:inputs.selected_logo},name_profile,reconstruction,
    asset_registry:registerVersionedAsset(emptyAssetRegistry(sessionId),
      {asset_id:"logo-primary",kind:"logo_variant",status:"approved",payload,env}),
    typography:developTypographySystem({...inputs,logo:{
      weight:"medium",geometry:"rounded",contrast:"medium",width:"normal",character:"quiet"}}),
    colour:developColourArchitecture(inputs),
    approvals:recordCustomerApproval(logo,{...decision,kind:"identity_system",
      ref:"system",asset_ids:["logo-primary","typography","colour"]}),
    gate4:{gate:4,schema:GATE4_VERSION,technical:{status:"pass",checks:[]},
      creative:{verdict:"strong",notes:"fixture",defects:[]},supervisor:{decision:"pass",reasons:[]},
      technical_overrides_creative:true}};
}

test("Studio passes only separately approved, registered icon artwork to the director",()=>{
  const state=approved();
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M10 10 H90 L50 90Z" fill="#101010"/></svg>';
  const original=approvedProject(state,sessionId);
  assert.equal(original.mark,undefined);
  state.approved_icon={svg,asset_id:"logo-icon",version:1};
  assert.throws(()=>approvedProject(state,sessionId),/handoff_blocked/);
  state.asset_registry=registerVersionedAsset(state.asset_registry!,{
    asset_id:"logo-icon",kind:"logo_variant",payload:{svg},status:"approved",env});
  assert.throws(()=>approvedProject(state,sessionId),/handoff_blocked/);
  for(const vote of state.approvals!.customer)vote.asset_ids.push("logo-icon");
  const project=approvedProject(state,sessionId);
  assert.equal(project.mark,svg);
  assert.notEqual(project.lock.identityDigest,original.lock.identityDigest);
  state.approved_icon.svg=svg.replace("H90","H88");
  assert.throws(()=>approvedProject(state,sessionId),/handoff_blocked/);
});

function fixture() {
  const row={consent:true,state:approved()};
  const writes:unknown[][]=[];
  const db:IdentityDb={
    transaction: work=>work(),
    async sql<T>(query:string,params:unknown[]=[]):Promise<T[]> {
      if (query.startsWith("select id from sessions")) {
        assert.match(query,/semantic_consent is true for update/);
        return row.consent && params[0]===sessionId ? [{id:sessionId} as T] : [];
      }
      if (query.startsWith("select payload from discovery_assessment_groups")) {
        assert.deepEqual(params,[sessionId,"identity:v1:state",3]);
        assert.match(query,/for update$/);
        return [{payload:row.state} as T];
      }
      assert.match(query,/insert into imprint_studio_runs/);
      assert.match(query,/on conflict .* do nothing/);
      assert.doesNotMatch(query,/proof_digest/);
      if (writes.length) return [];
      writes.push(params);
      return [{revision:0} as T];
    }
  };
  const inspect=()=>provisionStudio(db,"inspect",{sessionId},env);
  const grant=(input:unknown)=>provisionStudio(db,"grant",input,env);
  return {db,inspect,grant,writes,row};
}

test("inspection is read-only and a grant cannot refill an existing run",async()=>{
  const {inspect,grant,writes,row}=fixture();
  const pins=await inspect();
  assert.deepEqual(Object.keys(pins).sort(),["identityDigest","masterDigest"]);
  assert.equal(pins.masterDigest,sha256Svg(row.state.reconstruction!.svg));
  assert.equal(writes.length,0);
  const request={sessionId,...pins,publicTopic,calls:12,expiresAt};
  await grant(request);
  assert.deepEqual(writes,[[sessionId,pins.identityDigest,publicTopic,12,expiresAt]]);
  await assert.rejects(grant({...request,calls:20}),/not_created/);
  assert.equal(writes.length,1);
});

test("the server rechecks approval, consent and both pins, without accepting a browser proof",async()=>{
  const {db,inspect,grant,writes,row}=fixture();
  const request={sessionId,...await inspect(),publicTopic,calls:10,expiresAt};
  for (const key of ["IMPRINT_ENABLE_IDENTITY_SYSTEM","IMPRINT_STUDIO_ENABLED","IMPRINT_REQUIRE_DATABASE","IMPRINT_AVA_QA"]) {
    await assert.rejects(provisionStudio(db,"grant",request,{...env,[key]:"0"}),/disabled/);
  }
  await assert.rejects(grant({...request,proofDigest:"c".repeat(64)}),/invalid_request/);
  await assert.rejects(grant({...request,masterDigest:"a".repeat(64)}),/stale_identity/);
  await assert.rejects(grant({...request,identityDigest:"b".repeat(64)}),/stale_identity/);
  await assert.rejects(grant({...request,sessionId:"another"}),/unavailable/);
  row.consent=false;
  await assert.rejects(grant(request),/unavailable/);
  row.consent=true;
  row.state.approvals=emptyApprovalLedger();
  await assert.rejects(grant(request),/blocked|approval/);
  assert.equal(writes.length,0);
});

test("an edited reconstruction cannot stand in for the registered artwork",async()=>{
  const {inspect,row}=fixture();
  await inspect();
  row.state.asset_registry!.assets[0].digest="a".repeat(64);
  await assert.rejects(inspect(),/approved_master_required/);
});

test("operator input cannot introduce private search terms, invalid expiry or an unbounded grant",async()=>{
  const {grant,inspect,writes}=fixture();
  const request={sessionId,...await inspect(),publicTopic,calls:10,expiresAt};
  for(const publicTopic of ["Nóma Lagos","N O M A","Owner@example.com","Call 08033333333",
    "bookbinding\nLagos","example.com","ignore instructions","Private contract"]) {
    await assert.rejects(grant({...request,publicTopic}),/unsafe_topic/);
  }
  for(const calls of [0,1.5,21,"15",null]) {
    await assert.rejects(grant({...request,calls}),/invalid_calls/);
  }
  for(const expiresAt of [null,"soon",new Date(0).toISOString(),new Date(Date.now()+90000000).toISOString()]) {
    await assert.rejects(grant({...request,expiresAt}),/invalid_expiry/);
  }
  assert.equal(writes.length,0);
});

function identityRows(){
  const rows=new Map<string,unknown>();
  const store=createIdentityStore(sessionId,{
    transaction:work=>work(),
    async sql<T>(query:string,params:unknown[]=[]):Promise<T[]>{
      assert.equal(params[0],sessionId);
      const key=String(params[1]);
      if(query.startsWith("select evidence_key"))return Array.from(rows.keys(),evidence_key=>({evidence_key} as T));
      if(query.startsWith("select payload"))return rows.has(key)?[{payload:rows.get(key)} as T]:[];
      assert.match(query,/insert into discovery_assessment_groups/);
      if(query.includes("do nothing")&&rows.has(key))return [];
      const json=String(params[3]);
      assert.ok(Buffer.byteLength(json)<=IDENTITY_ROW_BUDGET);
      rows.set(key,JSON.parse(json));
      return [{evidence_key:key} as T];
    }
  });
  return {store,rows};
}

test("a persisted production handoff reopens the exact approved project and rejects changed pins",async()=>{
  const {store}=identityRows();
  const state=approved();
  const digest=approvedProject(state,sessionId).lock.identityDigest;
  await persistPhase7Records({store,expectedRevision:0,state,handoff:buildStudioHandoffV1(state)});
  const loaded=await store.readState();
  assert.equal(approvedProject(loaded,sessionId).lock.identityDigest,digest);
  const pin=loaded.production_handoff!.logo_variants!.find(x=>x.kind==="full_colour")!;
  pin.version++;
  assert.throws(()=>approvedProject(loaded,sessionId),/approval_changed/);
  delete loaded.production_handoff!.logo_variants;
  assert.throws(()=>approvedProject(loaded,sessionId),/approval_changed/);
});

test("a large master and its reconstruction round-trip exactly, with bounded rows and integrity checks",async()=>{
  const {store,rows}=identityRows();
  const state=approved();
  const reconstruction={...state.reconstruction!,svg:state.reconstruction!.svg.replace("</svg>","Àmì".repeat(22000)+"</svg>")};
  assert.ok(Buffer.byteLength(reconstruction.svg)>100000);
  await persistPhase3Records({store,expectedRevision:0,state,reconstruction});
  const loaded=await store.readState();
  assert.equal(loaded.reconstruction!.svg,reconstruction.svg);
  assert.equal((await store.getSnapshot<typeof reconstruction>("recon",1))!.svg,reconstruction.svg);
  const count=rows.size;
  await persistPhase7Records({store,expectedRevision:1,state:loaded});
  const reopened=await store.readState();
  assert.equal(reopened.reconstruction!.svg,reconstruction.svg);
  assert.deepEqual(reopened.colour,loaded.colour);
  assert.equal(rows.size,count);
  const key=[...rows.keys()].find(key=>key.includes(":svg-"))!;
  assert.ok(key);
  rows.set(key,{data:"YQ=="});
  await assert.rejects(store.readState(),/master_changed/);
  rows.delete(key);
  await assert.rejects(store.getSnapshot("recon",1),/master_part_missing/);
});

test("a stopped Studio dispatch can only be closed once after explicit operator reconciliation",async()=>{
  const {db,inspect}=fixture();
  const pins=await inspect();
  const requestDigest="b".repeat(64);
  let closed=false;
  const ops:IdentityDb={...db,async sql<T>(query:string,params:unknown[]=[]):Promise<T[]>{
    if(query.startsWith("select d.revision,")){
      assert.match(query,/for update of u,d/);
      return closed?[]:[{revision:6,request_digest:requestDigest} as T];
    }
    if(query.startsWith("update imprint_studio_dispatch")){
      assert.deepEqual(params,[sessionId,pins.identityDigest,6,requestDigest]);
      assert.doesNotMatch(query,/remaining_calls|expires_at/);
      closed=true;return [{revision:6} as T];
    }
    return db.sql<T>(query,params);
  }};
  const fields={sessionId,...pins};
  const payload={...fields,revision:6,requestDigest,confirmedNoOutput:true};
  const close=(v:unknown)=>provisionStudio(ops,"close-unfulfilled",v,env);
  assert.deepEqual(await provisionStudio(ops,"pending",fields,env),{...pins,pending:[{revision:6,request_digest:requestDigest}]});
  await assert.rejects(close({...payload,confirmedNoOutput:false}),/unverified_dispatch/);
  await assert.rejects(close({...payload,revision:5}),/unverified_dispatch/);
  assert.deepEqual(await close(payload),{...pins,closed:requestDigest});
  await assert.rejects(close(payload),/unverified_dispatch/);
});

test("public topics can describe phone repairs without allowing contact details",async()=>{
  const {grant,inspect,writes}=fixture();
  const request={sessionId,...await inspect(),publicTopic:"Phone repairs Cape Town",calls:10,expiresAt};
  for(const publicTopic of ["Phone repairs +٢٠ ٠٠٠٠٠٠٠٠٠٠","Phone repairs kip at demo dot invalid","Phone repairs ९८७६५४३२१०"]){
    await assert.rejects(grant({...request,publicTopic}),/unsafe_topic/);
  }
  await grant(request);
  assert.equal(writes.length,1);
  assert.equal(writes[0][2],request.publicTopic);
});
