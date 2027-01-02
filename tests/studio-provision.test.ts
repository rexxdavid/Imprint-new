import {clientTestingEnv} from "./helpers/client-testing";
import {briefPointer,commitBrief,readSharedBrief,studioBrief} from "../src/lib/shared-brief-store";
import {produce,type JobIO} from "../src/lib/studio-live/jobs";
import type {Inspection} from "../src/lib/studio-live/delivery-policy";
import {readFile} from "node:fs/promises";
import {randomUUID,createHash} from "node:crypto";
import sharp from "sharp";
import {restoreDispatch,studioAllowance} from "../src/lib/studio-live/allowance";
import {apply,handleStudio,localAssembly} from "../src/lib/studio-live/service";
import {campaignProject,editionDigest} from "../src/lib/studio-live/campaign";
import {editorialVersion,validateEditorial} from "../src/lib/studio-live/editorial";
import {photoEvidence} from "../src/lib/studio-live/editorial-job";
import {photoBinding} from "../src/lib/studio-live/photography";
import {handleIdentityApi} from "../src/lib/identity-engine/identity-api";
import {loginAdmin,signAdminSession} from "../src/lib/auth";
import {sha256} from "../src/lib/http";
import {resetLocalDbForTests,sql,transaction} from "../src/lib/db";

import {strict as assert} from "node:assert";
import test,{before,after} from "node:test";
import {approvalReference,emptyApprovalLedger,recordCustomerApproval} from "../src/lib/identity-engine/approvals";
import {emptyAssetRegistry,registerVersionedAsset} from "../src/lib/identity-engine/asset-registry";
import {developColourArchitecture} from "../src/lib/identity-engine/colour-engine";
import {buildSharedIdentityContext} from "../src/lib/identity-engine/context";
import {versionRef} from "../src/lib/identity-engine/digest";
import {sha256Svg} from "../src/lib/identity-engine/production-validator";
import {promoteReconstruction,reconstructLogo} from "../src/lib/identity-engine/reconstruction";
import {persistPhase3Records} from "../src/lib/identity-engine/phase3-persist";
import {persistPhase7Records} from "../src/lib/identity-engine/phase7-persist";
import {approvedProject,projectScreen} from "../src/lib/studio-live/project";
import {buildStudioHandoffV1} from "../src/lib/identity-engine/studio-handoff";
import {createIdentityStore,IDENTITY_ROW_BUDGET,freshIdentityState,type IdentityDb} from "../src/lib/identity-engine/store";
import {GATE4_VERSION,type IdentityState} from "../src/lib/identity-engine/types";
import {developTypographySystem} from "../src/lib/identity-engine/typography-engine";
import {provisionStudio} from "../src/lib/studio-live/provision";
import {checkedArtwork} from "./helpers/artwork-inspection";

const env:NodeJS.ProcessEnv={NODE_ENV:"production", IMPRINT_AVA_QA:"1",
  IMPRINT_ENABLE_IDENTITY_SYSTEM:"1",IMPRINT_STUDIO_ENABLED:"1",IMPRINT_REQUIRE_DATABASE:"1"};
const sessionId="pilot-session";
const publicTopic="Bookbinding Lagos";
const expiresAt=new Date(Date.now()+3600000).toISOString();

// Synthetic Gate 4 state. Exercise the real handoff and production SVG checks.
function approved(proposed_families?:{display:string;body:string}):IdentityState {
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
    typography:developTypographySystem({...inputs,proposed_families,logo:{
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
  const row={consent:true,paid:true,state:approved()};
  const writes:unknown[][]=[];
  const db:IdentityDb={
    transaction: work=>work(),
    async sql<T>(query:string,params:unknown[]=[]):Promise<T[]> {
      if(query.includes("from imprint_studio_payments"))return row.paid?[{confirmed:true} as T]:[];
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

test("A real approved identity and unused allowance still require confirmed payment",async()=>{
 const {inspect,grant,writes,row}=fixture();const pins=await inspect();row.paid=false;
 await assert.rejects(grant({sessionId,...pins,publicTopic,calls:12,expiresAt}),/studio_provision_payment_required/);
 assert.equal(writes.length,0);
 row.paid=true;await grant({sessionId,...pins,publicTopic,calls:12,expiresAt});assert.equal(writes.length,1);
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
      return [{revision:6} as T];
    }
    if(query.startsWith("with restored as")){
      assert.deepEqual(params,[sessionId,pins.identityDigest,6,"dispatch:6:"+requestDigest,"unfulfilled","operator"]);
      assert.match(query,/remaining_calls=remaining_calls\+1/);
      closed=true;return [{balance:1} as T];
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

// Keep one in-memory Postgres instance for the paired HTTP fixtures.
before(resetLocalDbForTests);
after(resetLocalDbForTests);
test("A campaign snapshots only recent selected presentation hashes from this approved identity",async t=>{
  const other="other-session",db={sql,transaction};
  t.after(async()=>{await sql("delete from sessions where id in ($1,$2)",[sessionId,other]);});
  for(const owner of [sessionId,other]){
    await sql("insert into sessions(id,resume_token_hash,semantic_consent,semantic_consent_revision) values($1,$2,true,1)",
      [owner,sha256(randomUUID())]);
    await sql("insert into imprint_studio_payments(session_id,status,reference,confirmed_by) values($1,'confirmed',$2,'test-admin')",[owner,"receipt-"+owner]);
  }
  const state=await createIdentityStore(sessionId,db).writeState(0,approved());
  const pins=await provisionStudio(db,"inspect",{sessionId},env);
  const parent=pins.identityDigest;
  const grant=(campaignId:string)=>provisionStudio(db,"campaign",{sessionId,...pins,campaignId,
    publicTopic,calls:8,expiresAt,title:"Opening spread",brief:"Follow how a reader opens the book."},env);
  const habits=(n:number)=>({placement:sha256("place"+n),arrangement:sha256("arrange"+n),
    gesture:sha256("move"+n),typography:sha256("type"+n),social:sha256("social"+n)});
  const snapshot=async(id:string)=>(await sql("select payload from imprint_studio_runs where session_id=$1 and campaign_id=$2",
    [sessionId,id]))[0].payload;
  async function edition(n:number,campaign?:string,chosen:unknown=habits(n),owner=sessionId,root=parent,stage="revealed"){
    const payload={files:{},state:{stage,selectedBoardId:"chosen",boards:[
      {id:"unselected",boardCampaign:{habits:habits(0)}},
      {id:"chosen",direction:"Never inherit this sentence.",boardCampaign:{habits:chosen}}]},
      deliveryApproval:{checkedAt:new Date(1700000000000+n*1000).toISOString()}};
    await sql(`insert into imprint_studio_runs(session_id,identity_digest,public_topic,expires_at,
      parent_digest,campaign_id,campaign_title,campaign_brief,payload)
      values($1,$2,$3,now()+interval '1 hour',$4,$5,$6,$7,$8)`,
      [owner,editionDigest(root,campaign),publicTopic,campaign?root:null,campaign??null,
       campaign?"Old title":null,campaign?"Unrelated message":null,JSON.stringify(payload)]);
  }
  await assert.rejects(grant("missing-parent"),/not_created/);
  await edition(1,undefined,null);
  await grant("no-history");
  assert.deepEqual(await snapshot("no-history"),{});
  await sql(`update imprint_studio_runs set payload=jsonb_set(payload,'{state,boards,1,boardCampaign,habits}',$3::jsonb)
    where session_id=$1 and identity_digest=$2`,[sessionId,parent,JSON.stringify({...habits(1),copy:"Do not inherit"})]);
  await edition(9,undefined,habits(9),other);
  await edition(10,undefined,habits(10),sessionId,sha256("different identity"));
  await edition(11,"unfinished",habits(11),sessionId,parent,"review");
  await edition(12,"invalid",{...habits(12),social:"draft words"});
  await edition(13,"legacy",null);
  await grant("first");
  assert.deepEqual(await snapshot("first"),{boardHistory:[habits(1)]});
  for(let i=2;i<=8;i++)await edition(i,"edition-"+i);
  await grant("latest");
  const latest=await snapshot("latest");
  assert.deepEqual(latest,{boardHistory:[8,7,6,5,4,3].map(habits)});
  const screen=projectScreen(approvedProject(state,sessionId),{revision:0,worker_id:null,proof_digest:null,
    stopped:false,expired:false,public_topic:publicTopic,payload:latest});
  assert.ok(!JSON.stringify(screen).includes(habits(8).gesture));
  assert.equal(Object.hasOwn(screen,"boardHistory"),false);
  await assert.rejects(grant("first"),/not_created/);
  assert.deepEqual(await snapshot("first"),{boardHistory:[habits(1)]});
});

test("Client testing · uncapped Studio requests keep receipts and usage without paid grants or credits",async t=>{
  const saved=process.env,token=randomUUID();
  process.env=clientTestingEnv({IMPRINT_ENABLE_IDENTITY_SYSTEM:"1",IMPRINT_STUDIO_ENABLED:"1",
    OPENAI_API_KEY:"sk-"+"x".repeat(32),FIRECRAWL_API_KEY:"test-firecrawl"});
  t.after(()=>{process.env=saved;});
  t.after(async()=>{await sql("delete from sessions where id=$1 and resume_token_hash=$2",[sessionId,sha256(token)]);});
  let calls=0,lose=false;
  t.mock.method(globalThis,"fetch",async(url:Parameters<typeof fetch>[0])=>{
    calls++;
    if(lose)throw Error("connection lost");
    assert.match(String(url),/firecrawl\.dev/);
    return Response.json({success:false});
  });
  const db={sql,transaction};
  await sql("insert into sessions(id,resume_token_hash,semantic_consent,semantic_consent_revision) values($1,$2,true,1)",[sessionId,sha256(token)]);
  await sql("insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload) values($1,'ava:v1:state',1,$2)",
    [sessionId,JSON.stringify({consent_revision:1})]);
  await createIdentityStore(sessionId,db).writeState(0,approved());
  // Seed an edition with no credit or active grant to exercise the existing-run path.
  const pins=await provisionStudio(db,"inspect",{sessionId}),version=pins.identityDigest;
  assert.deepEqual(await provisionStudio(db,"grant",{sessionId,...pins,publicTopic}),{...pins,unlimited:true});
  await sql("update imprint_studio_runs set expires_at=now()-interval '5 days',payload=$2::jsonb where session_id=$1",
    [sessionId,JSON.stringify({coreLead:"colour"})]);
  const jobs:Array<()=>Promise<void>>=[];
  const studio=(revision?:number,auth=token)=>{
    const body=JSON.stringify({version,revision,event:{type:revision===0?"start":"retry"}});
    return handleStudio(new Request("https://example.invalid/api/studio",{method:revision===undefined?"GET":"POST",
      headers:{authorization:"Bearer "+auth,"sec-fetch-site":"same-origin","content-type":"application/json","content-length":String(body.length)},
      body:revision===undefined?undefined:body}),job=>jobs.push(job));
  };
  assert.equal((await studio(undefined,randomUUID())).status,401);
  for(let i=0;i<15;i++){
    const view=await (await studio()).json();
    assert.equal(view.stage,i===0?"ready":"paused");
    for(const k of ["remainingCalls","exhausted","topUp","restored","pendingReceipt"])assert.equal(view[k],undefined);
    assert.equal((await studio(view.revision)).status,202);
    assert.equal((await studio(view.revision)).status,409,"stale revisions cannot double-dispatch");
    assert.equal(jobs.length,1);
    lose=i===14;
    await jobs.shift()!();
    assert.equal(calls,i+1);
  }
  const pending=await (await studio()).json();
  assert.equal(pending.pendingReceipt,true);
  assert.equal((await studio(pending.revision)).status,409);
  const run=(await studioAllowance(sql,sessionId,version)).runs![0];
  assert.equal(run.unlimited,true);
  assert.equal(run.eligible,false);
  assert.equal(run.balance,0);
  assert.equal(run.stages.length,1);
  assert.equal(run.stages[0].attempts,15);
  assert.doesNotMatch(run.stages[0].stage,/pending|closed|client-testing/);
  await assert.rejects(studioAllowance(sql,sessionId,version,{body:{version,revision:pending.revision,requestId:randomUUID(),amount:5},actor:"test"}));
  assert.equal((await sql("select 1 from imprint_studio_dispatch where received_at is not null and provider_usage is not null")).length,14);
  assert.deepEqual(await sql("select 1 from imprint_studio_payments"),[]);
  assert.deepEqual(await sql("select 1 from imprint_studio_adjustments"),[]);
  process.env.IMPRINT_CLIENT_TESTING="0";
  assert.equal((await studio()).status,402);
  const [last]=await sql<{revision:number;key:string}>("select revision,split_part(operation,':',2) as key from imprint_studio_dispatch where received_at is null");
  assert.equal(await transaction(()=>restoreDispatch(sql,[sessionId,version],last.revision,last.key,"unfulfilled")),true);
  assert.deepEqual(await sql("select 1 from imprint_studio_adjustments"),[],"late reconciliation must not mint credit");
  process.env.IMPRINT_CLIENT_TESTING="1";
  await sql("update sessions set semantic_consent=false where id=$1",[sessionId]);
  assert.equal((await studio()).status,401);
  assert.equal(jobs.length,0);
});

for(const [stage,revision,amount] of [["boards:direction",1,2],["case:search",8,1]] as const){
  test(`Studio · a received invalid ${stage}/${revision} restores one call and preserves approved work`,async t=>{
    assert.equal(process.env.NODE_ENV,"production");
    await sql("select 1");
    const settings={...env,IMPRINT_ADMIN_KEY:randomUUID(),OPENAI_API_KEY:"sk-"+"x".repeat(32),FIRECRAWL_API_KEY:"test-firecrawl"};
    const saved=Object.keys(settings).map(k=>[k,process.env[k]] as const);
    Object.assign(process.env,settings);
    t.after(()=>{for(const [k,v] of saved){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
    const token=randomUUID();
    t.after(async()=>{await sql("delete from sessions where id=$1 and resume_token_hash=$2",[sessionId,sha256(token)]);});
    await sql("insert into sessions(id,resume_token_hash,semantic_consent,semantic_consent_revision) values($1,$2,true,1)",[sessionId,sha256(token)]);
    await sql("insert into imprint_studio_payments(session_id,status,reference,confirmed_by) values($1,'confirmed',$2,'test-admin')",[sessionId,"receipt-"+sessionId]);
    await sql("insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload) values($1,'ava:v1:state',1,$2)",
      [sessionId,JSON.stringify({consent_revision:1})]);
    const state=await createIdentityStore(sessionId,{sql,transaction}).writeState(0,approved());
    const {lock}=approvedProject(state,sessionId),version=lock.identityDigest,pair=[sessionId,version];
    const caseStudy=stage==="case:search";
    const png=await sharp({create:{width:16,height:16,channels:3,background:"#345678"}}).png().toBuffer();
    const digest=createHash("sha256").update(png).digest("hex"),asset={id:digest,digest};
    const source={lock,boardId:"chosen",boardDigest:digest};
    const payload=caseStudy?{logo:asset,state:{lock,stage:"building",revision:5,approvalRevision:5,changes:[],
      boards:[{id:"chosen",asset,lock,title:"Chosen",story:"A customer reads.",pixelDigest:digest}],
      selectedBoardId:"chosen",plan:{...source,research:asset,media:[]},
      applications:[1,2,3].map(i=>({...source,id:"art"+i,title:"Work "+i,purpose:"Customer use "+i,asset}))}}:{coreLead:"colour"};
    await sql(`insert into imprint_studio_runs(session_id,identity_digest,public_topic,remaining_calls,expires_at,revision,stopped,payload)
      values($1,$2,$3,$4,now()+interval '1 hour',$5,$6,$7)`,[...pair,publicTopic,amount,revision-1,caseStudy,JSON.stringify(payload)]);
    if(caseStudy)await sql("insert into imprint_studio_blobs(session_id,identity_digest,digest,kind,body) values($1,$2,$3,'logo',$4)",[...pair,digest,png]);
    const jobs:Array<()=>Promise<void>>=[];
    const studio=(rev?:number)=>{const body=JSON.stringify({version,revision:rev,event:rev===0?{type:"start"}:{type:"retry"}});
      return handleStudio(new Request("https://example.invalid/api/studio",{method:rev===undefined?"GET":"POST",
        headers:{authorization:"Bearer "+token,"sec-fetch-site":"same-origin","content-type":"application/json","content-length":String(body.length)},
        body:rev===undefined?undefined:body}),job=>jobs.push(job));};
    let calls=0,loseResponse=false;
    t.mock.method(globalThis,"fetch",async(url:Parameters<typeof fetch>[0])=>{
      calls++;
      if(loseResponse)throw Error("connection lost");
      if(String(url).includes("firecrawl.dev"))return Response.json(caseStudy?{success:false}:{success:true,data:{web:["alpha","beta"].map(site=>({
        title:"Lagos bookbinding",url:"https://"+site+".example/art",description:"A bookbinding studio combines material texture with expressive type."}))}});
      assert.equal(String(url),"https://api.openai.com/v1/responses");
      return Response.json({status:"completed",usage:{input_tokens:100,output_tokens:20,cost:0.02},output:[]});
    });
    assert.equal((await studio(revision-1)).status,202);
    await jobs.shift()!();
    const initialCalls=caseStudy?1:3;
    assert.equal(calls,initialCalls);
    const [run]=await sql<{remaining_calls:number;stopped:boolean;payload:Record<string,unknown>&{operationIssue?:{code:string}}}>("select remaining_calls,stopped,payload from imprint_studio_runs");
    assert.deepEqual({...run.payload,operationIssue:undefined},{...payload,operationIssue:undefined});
    if(caseStudy)assert.equal(run.payload.operationIssue?.code,"studio_firecrawl_unavailable");
    const [last]=await sql<{operation:string}>("select operation from imprint_studio_dispatch where revision=$1 and operation like $2",[revision,"%:"+stage]);
    assert.ok(last);
    const paused=await (await studio()).json();
    assert.deepEqual([run.remaining_calls,run.stopped,paused.pendingReceipt],[1,true,undefined]);
    assert.equal(paused.restored,true);
    assert.equal(paused.remainingCalls,1);
    assert.match(last.operation,/^closed-invalid:/);
    const requestDigest=last.operation.split(":")[2];
    assert.equal(await transaction(()=>restoreDispatch(sql,pair,revision,requestDigest,"invalid")),false);
    const [cost]=await sql("select provider_usage,provider_cost_usd::text as cost from imprint_studio_dispatch where operation=$1",[last.operation]);
    assert.deepEqual(cost,caseStudy?{provider_usage:{provider:"firecrawl",model:"search",searches:1},cost:null}:
      {provider_usage:{provider:"openai",model:"gpt-5.4",inputTokens:100,outputTokens:20,searches:0},cost:"0.02"});
    assert.deepEqual(await sql("select amount,balance,kind from imprint_studio_adjustments"),[{amount:1,balance:1,kind:"invalid"}]);
    assert.equal((await studio(paused.revision)).status,202);
    assert.equal((await studio(paused.revision)).status,409);
    loseResponse=true;
    await jobs.shift()!();
    const waiting=await (await studio()).json();
    assert.equal(waiting.pendingReceipt,true);
    assert.equal(waiting.remainingCalls,0);
    assert.equal((await studio(waiting.revision)).status,409);
    assert.equal(calls,initialCalls+1);
    assert.equal((await sql("select 1 from imprint_studio_adjustments")).length,1);
    assert.equal((await sql("select 1 from imprint_studio_receipts")).length,amount-1);

    const admin=await loginAdmin(settings.IMPRINT_ADMIN_KEY);
    assert.ok(admin.ok);
    const route=(body?:object,signed=true,site="same-origin")=>handleIdentityApi(
      new Request("https://example.invalid/api/identity/admin/"+sessionId+"/allowance",{
        method:body?"POST":"GET",headers:{"content-type":"application/json","sec-fetch-site":site,
          cookie:signed?"imprint_admin="+signAdminSession(admin.token):"imprint_resume="+token},
        body:body?JSON.stringify(body):undefined}),["admin",sessionId,"allowance"]);
    const view=async()=>{
      const response=await route();
      assert.equal(response.status,200);
      return (await response.json()).runs[0];
    };
    const pending=await view();
    assert.equal(pending.eligible,false);
    const attempt={version,revision:waiting.revision,amount:4,requestId:randomUUID()};
    assert.equal((await route(attempt)).status,409);
    assert.deepEqual(pending.stages.find((i:{stage:string})=>i.stage===stage),{stage,attempts:2,reportedUsd:caseStudy?null:"0.02",unpriced:caseStudy?2:1});

    // Separate exhausted fixture with the same approved master. A genuine
    // provider receipt, never an allowance adjustment, clears a held result.
    const [held]=await sql<{revision:number;key:string}>(
      "select revision,split_part(operation,':',2) as key from imprint_studio_dispatch where received_at is null");
    const prior=Buffer.from("reviewed result");
    await sql("insert into imprint_studio_blobs(session_id,identity_digest,digest,kind,body) values($1,$2,$3,'research',$4)",
      [...pair,sha256(prior.toString()),prior]);
    await sql("update imprint_studio_dispatch set output_digest=$1 where revision=$2",[sha256(prior.toString()),held.revision]);
    await provisionStudio({sql,transaction},"reconcile",{sessionId,identityDigest:version,
      masterDigest:sha256Svg(state.reconstruction!.svg),revision:held.revision,requestDigest:held.key},env);
    assert.deepEqual([(await view()).eligible,(await view()).balance],[true,0]);
    assert.equal((await route(attempt,false)).status,401);
    assert.equal((await route(attempt,true,"cross-site")).status,403);
    assert.equal((await route({...attempt,version:"f".repeat(64)})).status,409);
    assert.equal((await route({...attempt,revision:waiting.revision-1})).status,409);
    for(const bad of [0,-1,1.5,21,"1"])assert.equal((await route({...attempt,amount:bad})).status,400);
    const [a,b]=await Promise.all([route(attempt),route(attempt)]);
    assert.deepEqual([a.status,b.status],[200,200]);
    assert.deepEqual(await a.json(),await b.json());
    assert.equal((await route({...attempt,amount:3})).status,409);
    assert.equal((await route({...attempt,requestId:randomUUID()})).status,409);
    const credited=await (await studio()).json();
    assert.deepEqual([credited.remainingCalls,credited.topUp,credited.revision],[4,4,waiting.revision]);
    assert.deepEqual((await view()).latest,{kind:"topup",amount:4,balance:4,revision:waiting.revision});
    const migration=await readFile("migrations/20261231_studio_allowance.sql","utf8");
    const {dbLocal}=globalThis as unknown as {dbLocal:Promise<{exec:(s:string)=>Promise<void>}>};
    await (await dbLocal).exec(migration);
    assert.equal((await sql("select 1 from imprint_studio_adjustments")).length,2);
    assert.equal((await view()).balance,4);
    assert.equal(calls,initialCalls+1);
    assert.equal(jobs.length,0);
    await sql("update sessions set semantic_consent=false where id=$1",[sessionId]);
    assert.equal((await route(attempt)).status,403);
  });
}

test("Studio · signed delivery review releases one exact local kit, with no retry or top-up while held",async t=>{
  assert.equal(process.env.NODE_ENV,"production");
  const settings={...env,IMPRINT_ADMIN_KEY:randomUUID()};
  const saved=Object.keys(settings).map(k=>[k,process.env[k]] as const);
  Object.assign(process.env,settings);
  t.after(()=>{for(const [k,v] of saved){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
  const token=randomUUID(),hero="Bookbinding",hash=(b:Uint8Array)=>createHash("sha256").update(b).digest("hex");
  let sends=0,scheduled=0;
  t.mock.method(globalThis,"fetch",async()=>{sends++;throw Error("unexpected provider request");});
  await sql("insert into sessions(id,resume_token_hash,semantic_consent,semantic_consent_revision) values($1,$2,true,1)",[sessionId,sha256(token)]);
  await sql("insert into imprint_studio_payments(session_id,status,reference,confirmed_by) values($1,'confirmed',$2,'test-admin')",[sessionId,"receipt-"+sessionId]);
  await sql("insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload) values($1,'ava:v1:state',1,$2)",
    [sessionId,JSON.stringify({consent_revision:1})]);
  const brief=await commitBrief(sql,{sessionId,version:1,revision:0,epoch:1,interview:1,
    foundation:{evidence:[hero],fields:["offer"],refs:[],language:"",unanswered:[]},
    provenance:[{field:"offer",original:hero,value:hero,status:"confirmed"}],
    naming:{name:"Noma",route:"kept",culture:null,review:{},selection:[0]},range:{heroes:[hero],proposals:[]}});
  const identity=approved({display:"Instrument Sans",body:"Source Sans 3"});
  identity.registration={brief:briefPointer(brief),at:new Date().toISOString(),by:"Reviewer",notes:"Proof checked",
    research:"Publisher interviews",proof:sha256("approved"),paper:"#ffffff",sourceRevision:"1",reviewRevision:1,
    selectionDigest:sha256("Noma"),lettering:"Noma",inspected:true,fontsChecked:true};
  const decision={actor:"customer",technical_status:"pass" as const,env};
  const logo=recordCustomerApproval(emptyApprovalLedger(),{...decision,kind:"logo_direction",
    ref:approvalReference(identity,"logo_direction"),asset_ids:["logo-primary"]});
  identity.approvals=recordCustomerApproval(logo,{...decision,kind:"identity_system",
    ref:approvalReference(identity,"identity_system"),asset_ids:["logo-primary","typography","colour"]});
  const state=await createIdentityStore(sessionId,{sql,transaction}).writeState(0,identity);
  const project=approvedProject(state,sessionId,await studioBrief(sql,sessionId,state)),{lock}=project;
  assert.equal(Object.keys(project.planning!.nameIntelligence.dimensions).length,12);
  assert.ok(project.planning!.nameIntelligence.gaps.length);
  assert.doesNotMatch(JSON.stringify(project.planning),/Publisher interviews|Proof checked|@|https?:/);
  const version=lock.identityDigest,pair=[sessionId,version];
  await sql(`insert into imprint_studio_runs(session_id,identity_digest,public_topic,remaining_calls,expires_at,revision)
    values($1,$2,$3,0,now()+interval '1 hour',12)`,[...pair,publicTopic]);
  const storage=(pair:string[]):JobIO=>({
    ...checkedArtwork,
    async save(kind,bytes){
      const digest=hash(bytes);
      await sql("insert into imprint_studio_blobs(session_id,identity_digest,digest,kind,body) values($1,$2,$3,$4,$5) on conflict do nothing",
        [...pair,digest,kind,Buffer.from(bytes)]);
      return {id:digest,digest};
    },
    async read(ref){
      const [row]=await sql<{body:Uint8Array}>("select body from imprint_studio_blobs where session_id=$1 and identity_digest=$2 and digest=$3",[...pair,ref.digest]);
      return row.body;
    },
    async reserve(){throw Error("no generation");}
  });
  const io=storage(pair);
  const swatch=(background:string)=>sharp({create:{width:288,height:192,channels:3,background}}).png().toBuffer();
  const board=await io.save("board",await swatch("#202a40"));
  const source={lock,boardId:"chosen",boardDigest:board.digest};
  const applications=await Promise.all(["#987321","#ba87c5","#44b243"].map(async(colour,i)=>({
    ...source,id:"art"+i,title:["A bound volume","The counter","A reader"][i],
    purpose:["Open a new book","Choose a cover","Read the story"][i],asset:await io.save("application",await swatch(colour))})));
  const cfg={enabled:false,apiKey:"",textModel:"",imageModel:"",quality:"high" as const};
  const story="Books that open flat.";
  const built=await produce(project,{reviewedStory:story,
    logo:await io.save("logo",await sharp(Buffer.from(project.svg)).png().toBuffer()),
    edition:{research:board,applicationOrder:[0,1,2],mediaOrder:[],story,approvalRevision:5,boardDigest:board.digest},
    state:{lock,revision:6,stage:"building",changes:[],selectedBoardId:"chosen",approvalRevision:5,applications,
      plan:{...source,research:board,media:[]},
      boards:[{id:"chosen",asset:board,lock,title:"The bindery",story:"A customer reads.",pixelDigest:board.digest}]}},
    publicTopic,cfg,io);
  const review=await produce(project,built,publicTopic,cfg,io);
  assert.equal(review.state?.failure?.reason,"delivery_review",JSON.stringify(review.deliveryIssues));
  const savedEnv=process.env;
  process.env=clientTestingEnv();
  try{
    const run={payload:review,repairOnly:localAssembly(review),revision:12,stopped:false,expired:false,
      worker_id:null,proof_digest:null,public_topic:publicTopic};
    const ctx={run,project,identityRevision:state.revision};
    assert.equal(run.repairOnly,true);
    assert.equal(projectScreen(project,run).deliveryReview,undefined);
    assert.equal(apply(ctx,{type:"retry"}).state?.stage,"verifying");
    assert.throws(()=>apply({...ctx,run:{...run,payload:{...review,deliveryIssues:["blocked"]}}},{type:"retry"}));
    process.env.IMPRINT_CLIENT_TESTING="0";
    assert.equal(projectScreen(project,run).deliveryReview,"pending");
    assert.throws(()=>apply(ctx,{type:"retry"}));
  }finally{process.env=savedEnv;}
  const admin=await loginAdmin(settings.IMPRINT_ADMIN_KEY);
  assert.ok(admin.ok);
  const route=(action:string,body?:object,signed=true,query="")=>handleIdentityApi(
    new Request("https://example.invalid/api/identity/admin/"+sessionId+"/"+action+query,{
      method:body?"POST":"GET",headers:{"content-type":"application/json","sec-fetch-site":"same-origin",
        cookie:signed?"imprint_admin="+signAdminSession(admin.token):"imprint_resume="+token},
      body:body?JSON.stringify(body):undefined}),["admin",sessionId,action]);
  const studio=(retry=false)=>{
    const body=JSON.stringify({version,revision:12,event:{type:"retry"}});
    return handleStudio(new Request("https://example.invalid/api/studio",{method:retry?"POST":"GET",
      headers:{authorization:"Bearer "+token,"sec-fetch-site":"same-origin","content-type":"application/json","content-length":String(body.length)},
      body:retry?body:undefined}),()=>{scheduled++;});
  };
  for(const [reason,status] of [["photo_review_required","blocked"],["delivery_hold","blocked"],["delivery_review","pending"]]){
    const photoHold=reason==="photo_review_required";
    await sql("update imprint_studio_runs set payload=$3 where session_id=$1 and identity_digest=$2",
      [...pair,JSON.stringify({...review,files:photoHold?undefined:review.files,state:{...review.state,
        pdf:photoHold?undefined:review.state?.pdf,failure:{reason,resume:photoHold?"building":"verifying"}}})]);
    if(photoHold){
      const response=await route("delivery");
      assert.equal(response.status,409);
      const hold=await response.json();
      assert.equal(hold.status,"blocked");
      assert.deepEqual(hold.assets,[]);
      assert.match(hold.issues[0],/photography review/);
    }
    const client=await (await studio()).json();
    assert.equal(client.deliveryReview,status);
    assert.equal(client.delivery,undefined);
    assert.equal((await studio(true)).status,409);
    assert.equal((await (await route("allowance")).json()).runs[0].eligible,false);
    assert.equal((await route("allowance",{amount:5,requestId:randomUUID(),revision:12,version})).status,409);
  }
  assert.equal((await route("delivery",undefined,false)).status,401);
  assert.equal((await route("delivery",{version},false)).status,401);
  const proof=await (await route("delivery")).json() as Inspection&{status:string};
  assert.equal(proof.status,"pending",JSON.stringify(proof.issues));
  assert.equal((await route("delivery",{version:"stale"})).status,409);
  const query="?asset="+proof.assets[0].id+"&version="+proof.version;
  assert.equal((await route("delivery",undefined,false,query)).status,401);
  assert.equal((await route("delivery",undefined,true,query)).status,200);
  for(const item of proof.assets){
    const reply=await route("delivery",undefined,true,"?asset="+item.id+"&version="+proof.version);
    assert.equal(reply.status,200,item.path);
    assert.ok((await reply.arrayBuffer()).byteLength>0);
  }
  t.diagnostic(JSON.stringify({archiveFiles:proof.paths.length,previewed:proof.assets.length,fonts:proof.fonts}));
  assert.equal((await route("delivery",undefined,true,query.replace(proof.version,"expired"))).status,409);
  assert.equal((await route("delivery",undefined,true,query.replace(proof.assets[0].id,"x"))).status,404);
  function creativeDecision(proof:Inspection){
    assert.ok(proof.creative);
    assert.ok(proof.creative.moodboard);
    assert.ok(proof.assets.some(a=>a.role==="reveal"&&a.id===proof.creative!.moodboard!.id));
    return {moodboard:{id:proof.creative.moodboard.id,continuity:"The curved binding detail carries from the moodboard to the cover and counter."},
      pages:proof.creative.pages,applications:proof.creative.applications.map(a=>a.id),
      recognition:"A thread traces the same curve across the pieces.",craft:true,pacing:true,colour:true,verdict:"approve",
      social:{kind:"omitted",reason:"The scope covers the physical store only."}};
  }
  const signOff={creative:creativeDecision(proof),reviewer:"Reviewer",version:proof.version,promised:[...proof.paths].reverse(),facts:true,clean:true,master:true,
    checkedAssets:proof.assets.map(a=>a.id),
    typography:true,concepts:true,scenes:proof.assets.filter(a=>a.kind==="image").map(({id})=>({id,lead:hero,shown:[hero]}))};
  const wrongList={...signOff,promised:Array.from({length:51},(_,i)=>"promised-file-"+i)};
  assert.equal((await route("delivery",wrongList)).status,409);
  const unsigned=await route("delivery",{...signOff,creative:undefined});
  assert.equal(unsigned.status,409);
  assert.match((await unsigned.json()).issues.join(" "),/full sequence/);
  const uncheckedKit={...signOff,checkedAssets:proof.assets.filter(a=>a.kind!=="kit").map(a=>a.id)};
  const blocked=await route("delivery",uncheckedKit);
  assert.equal(blocked.status,409);
  assert.ok((await blocked.json()).issues.includes("Inspect each image, PDF and ZIP for this edition."));
  assert.equal((await (await studio()).json()).delivery,undefined);
  const responses=await Promise.all([route("delivery",signOff),route("delivery",signOff)]);
  for(const response of responses)assert.deepEqual(await response.json(),{status:"approved"});
  const client=await (await studio()).json();
  assert.equal(client.delivery.kit,built.files!.kit.digest);
  assert.equal(client.delivery.kitFileCount,proof.paths.length);
  assert.ok(!JSON.stringify(client).includes(signOff.creative.recognition));
  assert.ok(!proof.paths.some(path=>JSON.stringify(client).includes(path)),"private kit paths leaked");
  assert.equal(client.revision,13);
  assert.equal((await readSharedBrief(sql,sessionId))?.studio?.revision,13);
  assert.equal(client.remainingCalls,0);
  await t.test("a signed campaign review verifies the same private brief used to build the photographs",async()=>{
    const campaign="autumn",digest=editionDigest(version,campaign);
    const copy={campaign_title:"Autumn books",campaign_brief:"Show the autumn binding in use."};
    const p=campaignProject(project,digest,copy),{lock}=p;
    const ids=[sessionId,digest],store=storage(ids);
    await sql(`insert into imprint_studio_runs(session_id,identity_digest,public_topic,expires_at,revision,
      parent_digest,campaign_id,campaign_title,campaign_brief) values($1,$2,$3,now()+interval '1 hour',12,$4,$5,$6,$7)`,
      [...ids,publicTopic,version,campaign,copy.campaign_title,copy.campaign_brief]);
    await sql(`insert into imprint_studio_blobs select session_id,$2,digest,kind,body from imprint_studio_blobs
      where session_id=$1 and identity_digest=$3 and kind in ('board','application','logo')`,[...ids,version]);
    const s={lock,revision:6,stage:"building" as const,changes:[],selectedBoardId:"chosen",approvalRevision:5,
      applications:applications.map(a=>({...a,lock})),plan:{...source,lock,research:board,media:[]},
      boards:built.state!.boards.map(b=>({...b,lock}))};
    const evidence=photoEvidence(p)!,applicationOrder=[2,0,1],mediaOrder=[0,1,2,3,4],logo=built.logo!;
    const editorial=validateEditorial({lighting:"Side light",setting:"Reading desk",palette:"Warm",lens:"85 mm",
      benchmarks:[{source:0,lesson:"Show the binding",avoid:"Glare"},{source:1,lesson:"Show use",avoid:"Clutter"}],
      shots:[2,1,...applicationOrder].map((application,i)=>({role:i===0?"cover":i===1?"detail":"application",
        application,lead:hero,shown:[hero],purpose:"The binding",composition:"Binding view "+i,lettering:[],benchmark:i%2}))},
      s,applicationOrder,evidence,2);
    const result={editorial,applicationOrder,mediaOrder,story};
    const binding=photoBinding({...p,publicTopic,logo,photoEvidence:evidence},s,result);
    const receipt=(value:unknown)=>store.save("research",Buffer.from(JSON.stringify(value)));
    const research=await receipt({version:editorialVersion,scope:"case",binding,approvalRevision:s.approvalRevision,
      lock,result,research:{sources:["Book design","Binderies"]}});
    const media=await Promise.all(mediaOrder.map(async i=>store.save("application",await swatch("#00440"+i))));
    const frames=media.map(({digest:output},index)=>({index,output,method:"reconstructed" as const,attempts:1,
      source:applications[editorial.shots[index].application].asset.digest}));
    const inspection=await receipt({binding,outputs:frames.map(f=>f.output),report:{frames:mediaOrder.map(index=>({
      index,lead:hero,shown:[hero],identity:true,packaging:true,lettering:true,colour:true,camera:true,realism:true,
      composition:true,claims:true,correction:""}))}});
    const assembled=await produce(p,{state:s,logo,media,reviewedStory:story,photography:{binding,frames,inspection},
      edition:{...result,binding,research,approvalRevision:s.approvalRevision,boardDigest:board.digest}},publicTopic,cfg,store);
    const pending=await produce(p,assembled,publicTopic,cfg,store);
    assert.equal(pending.state?.failure?.reason,"delivery_review",JSON.stringify(pending.deliveryIssues));
    await sql("update imprint_studio_runs set payload=$3 where session_id=$1 and identity_digest=$2",[...ids,JSON.stringify(pending)]);
    const review=(body?:object)=>route("delivery",body,true,"?campaign="+campaign);
    const proof=await (await review()).json() as Inspection&{status:string};
    assert.equal(proof.status,"pending",JSON.stringify(proof.issues));
    assert.ok(!JSON.stringify(proof).includes(copy.campaign_brief));
    const approval={...signOff,creative:creativeDecision(proof),version:proof.version,promised:proof.paths,checkedAssets:proof.assets.map(a=>a.id),
      scenes:proof.assets.filter(a=>a.kind==="image").map(({id})=>({id,lead:hero,shown:[hero]}))};
    const changeBrief=(text:string)=>sql("update imprint_studio_runs set campaign_brief=$3 where session_id=$1 and identity_digest=$2",[...ids,text]);
    await changeBrief("A different collection.");
    assert.equal((await review()).status,409);
    assert.equal((await review(approval)).status,409);
    await changeBrief(copy.campaign_brief);
    assert.deepEqual(await (await review(approval)).json(),{status:"approved"});
  });
  assert.deepEqual([scheduled,sends],[0,0]);
  assert.equal((await sql("select 1 from imprint_studio_dispatch")).length,0);
  assert.equal((await sql("select 1 from imprint_studio_adjustments")).length,0);
});
