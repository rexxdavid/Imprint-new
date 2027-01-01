import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import assert from "node:assert/strict";
import test from "node:test";
import { loginAdmin, signAdminSession } from "../src/lib/auth";
import { proofSvg } from "../src/lib/identity-engine/production-formats";
import { randomUUID } from "node:crypto";
import { handleIdentityApi } from "../src/lib/identity-engine/identity-api";
import { handleClientLogo } from "../src/lib/identity-engine/logo-test-api";
import {clientTestingEnv} from "./helpers/client-testing";
import { testingLogo, remainingLogoCents, reserveLogoCall, settleLogoCall, unsettledLogoCents } from "../src/lib/identity-engine/logo-meter";
import type { LogoBrief, SymbolInput, SymbolStudy } from "../src/lib/identity-engine/logo-contract";
import { ensureState, setGrant } from "../src/lib/ava-store";
import { resetLocalDbForTests, sql, transaction } from "../src/lib/db";
import { sha256 } from "../src/lib/http";
import { buildSharedIdentityContext } from "../src/lib/identity-engine/context";
import { LogoError } from "../src/lib/identity-engine/logo-engine";
import { loadLogoProject } from "../src/lib/identity-engine/logo-project";
import { createIdentityStore, freshIdentityState } from "../src/lib/identity-engine/store";
import { blank, changeNaming, fresh, namingInputs } from "../src/lib/naming-state";
import { createLink, createSession, setSemanticConsent } from "../src/lib/sessions";
import { add, fixture } from "./naming-fixtures";

const rejected = (code:string) => (error:unknown) => error instanceof LogoError && error.code === code;

test("loadLogoProject reads a completed interview and current finalist in PGlite and rejects withdrawn consent", async t => {
  // Same isolation as logo-signed.test.ts. Refuse persistent or remote storage.
  assert.equal(process.env.NODE_ENV,"production");
  await resetLocalDbForTests();
  await sql("select 1");
  t.after(async()=>{ await resetLocalDbForTests(); });

  // The database was already initialized in memory. These synthetic markers
  // qualify only E441 fictional sessions for Ava's existing eligibility check.
  const markers:Record<string,string|undefined> = {
    IMPRINT_ADMIN_KEY:randomUUID(), IMPRINT_AVA_CLIENT:undefined, IMPRINT_AVA_CLIENT_KEY:undefined, IMPRINT_AVA_QA:"1",
    IMPRINT_ACCEPTANCE_SYNTHETIC:"1", GITHUB_ACTIONS:"true",
    IMPRINT_OPENROUTER_API_KEY:"e441-fixture-only", IMPRINT_ENABLE_CLIENT_AI:"0",
    DATABASE_URL:"postgresql://127.0.0.1/ava_qa", DATABASE_URL_UNPOOLED:"postgresql://127.0.0.1/ava_qa",
  };
  function apply(values:Record<string,string|undefined>) {
    for (const [k,v] of Object.entries(values)) {
      if (v===undefined) delete process.env[k];
      else process.env[k]=v;
    }
  }
  const saved = Object.fromEntries(Object.keys(markers).map(k=>[k,process.env[k]]));
  t.after(()=>apply(saved));
  apply(markers);
  const network = t.mock.method(globalThis,"fetch",async()=>{ throw new Error("Project loading must be local"); });

  const link = await createLink("E441 fictional coffee");
  const session = await createSession({
    name:"Fictional Coffee",email:"coffee@example.invalid",mode:"write",linkCode:link.code,
  });
  assert.ok(session);
  const [{id}] = await sql<{id:string}>("select id from sessions where resume_token_hash=$1",[sha256(session.token)]);
  const {memory} = fixture();
  memory.coverage.find(r=>r.field==="offer")!.status="confirmed";
  await ensureState(id,memory);
  const naming = fresh();
  naming.rounds.open = {
    mode:"open",language:"",run:"coffee-review",scope:{...blank(),subcategory:"Coffee",market:"Ilorin",
      channels:"Canteen managers",character:"Friendly"},
    evidence:namingInputs(memory).evidence,sources:[],
    plan:{groups:[],insight:"Look for quiet forms",crossover:"",
      hero:{subject:"",title:"",emphasis:"",scenario:"",art:"",palette:"clay"}},
    saved:[],ratings:{},ideas:["Fold","Daybreak","Lamp","Counter","Shift"].map(name=>({
      name,say:name,meaning:"Morning light",story:"A break between shifts",why:"A pause before work",line:"",quote:"",risk:"",
    })),
  };
  changeNaming(naming,{action:"confirm",mode:"open",index:1},memory,1,1,false);
  naming.revision++;
  await sql("insert into discovery_assessment_groups (session_id,evidence_key,group_no,payload) "+
    "values ($1,'naming:v1:studio',3,$2::jsonb)",[id,JSON.stringify(naming)]);

  await assert.rejects(loadLogoProject(id),rejected("consent_required"));
  await sql("update sessions set semantic_consent=true,semantic_consent_revision=1 where id=$1",[id]);
  await setGrant(id,1,false,true,null,true,(await runtimeAvaConsentScopes()).providerScope);
  delete process.env.IMPRINT_AVA_QA;
  await assert.rejects(loadLogoProject(id),rejected("project_unavailable"));
  process.env.IMPRINT_AVA_QA="1";

  const initial = await loadLogoProject(id);
  assert.equal(initial.sessionId,id);
  assert.equal(initial.nameSource,"naming");
  assert.equal(initial.brief.name,"Daybreak");
  assert.match(initial.brief.business,/blend coffee/);
  assert.match(initial.brief.audience,/Night workers/);
  assert.match(initial.brief.meaning,/break between shifts/);
  assert.equal(initial.brief.use,"");
  assert.match(initial.sourceRevision,/^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(initial),/example\.invalid|Fictional Coffee|prototype|recording/);

  const store = createIdentityStore(id,{sql,transaction});
  const identity = buildSharedIdentityContext({session_id:id,naming,dna:{applications:["Sachet seal"]}});
  await store.writeState(0,{...freshIdentityState(),...identity});
  const updated = await loadLogoProject(id);
  assert.equal(updated.brief.use,"Sachet seal");
  assert.notEqual(updated.sourceRevision,initial.sourceRevision);
  assert.deepEqual(await loadLogoProject(id),updated);
  assert.equal((await store.readState()).revision,1);

  // Real credentials, consent, storage and meter. Only transports are replaced.
  const env={IMPRINT_ENABLE_IDENTITY_SYSTEM:"1",IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_REALTIME_SEMANTIC:"1",
    IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention"};
  const endpoint="https://example.invalid/api/identity/logo/client";
  const request=(token:string,body?:unknown,query="",site="same-origin",cookie="")=>{
    const headers=new Headers({"sec-fetch-site":site,"content-type":"application/json",cookie});
    if(token)headers.set("authorization","Bearer "+token);
    return new Request(endpoint+query,{headers,...(body?{method:"POST",body:JSON.stringify(body)}:{})});
  };
  const oldBrowser=(req:Request,source:"origin"|"referer"="origin")=>{
    req.headers.delete("sec-fetch-site");
    req.headers.set(source,source==="origin"?new URL(req.url).origin:new URL("/logo",req.url).href);
    return req;
  };
  const draws:string[]=[],finishes:string[]=[];
  const references=[{source:1,digest:"a".repeat(64),observation:"Three dark arcs repeat along the pack.",
    avoid:"Avoid a row of identical arcs on the seal."}];
  const sample="data:image/png;base64,"+Buffer.from("selected drawing fixture").toString("base64");
  const roughReceipt={rough:"fixture",chosen:"left" as const,observation:"The wider gap is visible on the left.",
    revision:"Widen the central opening a little more.",costUSD:0.04};
  const finalReceipt={image:"fixture",model:"fixture",costUSD:0.04,
    verdict:"ready" as const,fidelity:"pass" as const,creative:"pass" as const,
    critique:"The opening is clear and keeps the shift silhouette.",feature:"A single open gap."};
  type Next={sample:string;revision:string;feedback:string};
  const verifySample=(next:Next)=>{
    assert.equal(next.sample,sample);
    assert.equal(next.revision,roughReceipt.revision);
  };
  let checks=0,studies=0;
  const strategy=(feature:string)=>({form:"pictorial" as const,technique:"direct" as const,
    presentation:"symbol" as const,insight:"Leave the seal open instead of repeating arcs.",
    why:"A visible reference for night workers.",feature});
  const api={
    ready:()=>true,imageCheck:async()=>{checks++;return "";},meter:async()=>true,
    research:async(brief:LogoBrief,_topic:string,mode?:string)=>{
      studies++;
      assert.equal(mode,"visual");
      assert.deepEqual(brief,updated.brief);
      return {references,sources:[{title:"Coffee",url:"https://example.org"}],findings:["Roast"],explored:3,costUSD:0.09,
        directions:["Dawn","Steam","Shift"].map(title=>({title,source:1,strategy:strategy(title+" silhouette"),idea:"Start with "+title,
          construction:"Cut the edge for "+title,rationale:"Shows "+title}))};
    },
    draw:async()=>{throw Error("The one-shot path cannot serve this study");},
    rough:async(brief:LogoBrief,idea:{title:string})=>{
      draws.push(idea.title);
      assert.deepEqual(brief,updated.brief);
      return {...roughReceipt,sample};
    },
    finish:async(brief:LogoBrief,idea:{title:string},next:Next)=>{
      assert.deepEqual(brief,updated.brief);
      verifySample(next);
      finishes.push(idea.title+next.feedback);
      return finalReceipt;
    },
  };
  const call=(body?:unknown,query="",token=session.token)=>handleClientLogo(request(token,body,query),env,api);
  const unlock="?archive=unlock";
  assert.equal((await handleIdentityApi(request(session.token),["logo","client"],{})).status,404);
  assert.equal((await handleIdentityApi(request(""),["logo","client"],env)).status,401);
  assert.equal((await call(undefined,"","invalid")).status,401);
  assert.equal((await call(undefined,"?sessionId="+id)).status,400);
  for(const site of ["same-site","cross-site","none"]){
    assert.equal((await handleClientLogo(request(session.token,undefined,"",site),env,api)).status,403);
    assert.equal((await handleClientLogo(request(session.token,undefined,unlock,site),env,api)).status,403);
  }
  const oldRead=await handleClientLogo(oldBrowser(request(session.token),"referer"),env,api);
  assert.equal(oldRead.status,200);
  const imported=await call();
  assert.equal(imported.status,200);
  assert.match(imported.headers.get("cache-control")??"",/private, no-store/);
  const view=await imported.json();
  assert.equal(view.ready,true);
  assert.deepEqual(view.project.brief,updated.brief);
  assert.equal(view.project.sourceRevision,updated.sourceRevision);
  assert.match(view.archiveScope,/^[0-9a-f]{64}$/);
  assert.doesNotMatch(JSON.stringify(view),/sessionId|remainingCents|heldCents|admin|example\.invalid|"key"/i);
  const archive=await (await call(undefined,unlock)).json();
  assert.equal(archive.archiveScope,view.archiveScope);
  const oldUnlock=oldBrowser(request(session.token,undefined,unlock),"referer");
  assert.deepEqual(await (await handleClientLogo(oldUnlock,env,api)).json(),archive);
  oldUnlock.headers.set("origin","https://elsewhere.invalid");
  assert.equal((await handleClientLogo(oldUnlock,env,api)).status,403);
  assert.match(archive.key,/^[a-f0-9]{64}$/);
  const fromCookie=await handleIdentityApi(request("",undefined,unlock,"same-origin","imprint_resume="+session.token),
    ["logo","client"],env);
  assert.deepEqual(await fromCookie.json(),archive);
  assert.notEqual(archive.key,session.token);
  const retainedLink=await createLink("E441 fictional coffee three");
  const kept=await createSession({name:"Fictional Kept",email:"kept@example.invalid",mode:"write",linkCode:retainedLink.code});
  assert.ok(kept);
  const [{id:keptId}]=await sql<{id:string}>("select id from sessions where resume_token_hash=$1",[sha256(kept.token)]);
  const keptMemory=structuredClone(memory);
  keptMemory.range={heroes:["small sachet"],proposals:[]};
  add(keptMemory,"naming","confirmed","We are keeping the name Harbour Oats.");
  await ensureState(keptId,keptMemory);
  await sql("update sessions set semantic_consent=true,semantic_consent_revision=1 where id=$1",[keptId]);
  await setGrant(keptId,1,false,true,null,true,(await runtimeAvaConsentScopes()).providerScope);
  const [{revision}]=await sql<{revision:number}>("select (payload->>'revision')::int as revision from discovery_assessment_groups where session_id=$1 and evidence_key='ava:v1:state'",[keptId]);
  const confirmName=(name:string,flags:Record<string,string> = env)=>
    handleIdentityApi(request(kept.token,{action:"keep",name,approval:true,revision}),["confirm-name"],flags);
  assert.equal((await confirmName("Harbour Oats",{})).status,404);
  assert.equal((await confirmName("https://example.invalid")).status,400);
  assert.equal((await confirmName("secret")).status,409);
  await assert.rejects(loadLogoProject(keptId),rejected("name_required"));
  const confirmRequest=()=>oldBrowser(request(kept.token,{action:"keep",name:"Harbour Oats",approval:true,revision}));
  for(const [header,value] of [["origin","null"],["sec-fetch-site","cross-site"],["sec-fetch-site","none"],["content-type","text/plain"]]){
    const denied=confirmRequest();
    denied.headers.set(header,value);
    assert.equal((await handleIdentityApi(denied,["confirm-name"],env)).status,403);
  }
  assert.deepEqual(await (await handleIdentityApi(confirmRequest(),["confirm-name"],env)).json(),{confirmed:true});
  assert.equal((await loadLogoProject(keptId)).brief.name,"Harbour Oats");
  assert.equal((await confirmName("Other name")).status,409);
  const otherLink=await createLink("E441 fictional coffee two");
  const other=await createSession({name:"Fictional Other",email:"other@example.invalid",mode:"write",linkCode:otherLink.code});
  assert.ok(other);
  const [{id:otherId}]=await sql<{id:string}>("select id from sessions where resume_token_hash=$1",[sha256(other.token)]);
  await ensureState(otherId,memory);
  await sql("update sessions set semantic_consent=true,semantic_consent_revision=1 where id=$1",[otherId]);
  await setGrant(otherId,1,false,true,null,true,(await runtimeAvaConsentScopes()).providerScope);
  assert.equal((await (await call(undefined,"",other.token)).json()).error,"name_required");
  await sql("insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload) "+
    "values ($1,'naming:v1:studio',3,$2::jsonb)",[otherId,JSON.stringify(naming)]);
  const otherArchive=await (await call(undefined,unlock,other.token)).json();
  assert.match(otherArchive.key,/^[0-9a-f]{64}$/);
  assert.notEqual(archive.key,otherArchive.key);
  assert.notEqual(archive.archiveScope,otherArchive.archiveScope);
  // A client can send one selected, private draft without approving it or
  // opening any paid jobs. The customer endpoint returns only a receipt.
  const submit=(data?:unknown,token=session.token,site="same-origin")=>
    handleIdentityApi(request(token,data,"",site),["submission"],env);
  const viewSubmitted=(cookie="")=>
    handleIdentityApi(request("",undefined,"","same-origin",cookie),["admin",id,"submission"],env);
  const admin=await loginAdmin(markers.IMPRINT_ADMIN_KEY!);
  assert.ok(admin.ok);
  const adminCookie="imprint_admin="+signAdminSession(admin.token);
  const triangle="M2 2L17 2L9 16Z";
  const draft={
    revision:0,sourceRevision:updated.sourceRevision,proof:"a".repeat(64),
    logo:proofSvg({width:20,height:20,paths:[triangle.repeat(4001)]},"#3B1713"),
    mark:proofSvg({width:20,height:20,paths:[triangle]},"#3B1713"),
    display:"Newsreader",weight:600,body:"DM Sans",paper:"#FFFFFF",
    colours:[{role:"canvas",name:"Chalk",hex:"#FFFFFF",proportion:75},{role:"ink",name:"Brown",hex:"#3B1713",proportion:25}]
  };
  assert.deepEqual(await (await submit()).json(),{revision:0});
  assert.equal((await submit(draft,"")).status,401);
  assert.equal((await submit(draft,session.token,"cross-site")).status,403);
  assert.equal((await submit({...draft,sourceRevision:initial.sourceRevision})).status,409);
  assert.equal((await submit({...draft,logo:draft.logo.replace("<svg ",'<svg class="changed" ')})).status,400);
  assert.equal((await submit({...draft,sessionId:otherId})).status,400);
  assert.equal((await submit(draft,other.token)).status,409);
  assert.equal((await viewSubmitted()).status,401);
  // A receipt confirms the upload, even when the unusually dense logo needs review.
  const blocked={revision:1,proof:draft.proof,proofCheck:{status:"blocked",assets:["logo"],protected:false}};
  const legacySubmit=()=>oldBrowser(request(session.token,draft),"referer");
  const wrongSource=legacySubmit();
  wrongSource.headers.set("origin","https://elsewhere.invalid");
  assert.equal((await handleIdentityApi(wrongSource,["submission"],env)).status,403);
  const accepted=await handleIdentityApi(legacySubmit(),["submission"],env);
  assert.equal(accepted.status,200);
  const queued=await accepted.json();
  assert.equal(queued.status,"queued");
  assert.ok(Date.parse(queued.nextUpdateAt)>Date.parse(queued.submittedAt));
  assert.deepEqual(queued,{...blocked,status:"queued",submittedAt:queued.submittedAt,nextUpdateAt:queued.nextUpdateAt});
  assert.deepEqual(await (await submit()).json(),queued);
  assert.deepEqual(await (await submit(undefined,other.token)).json(),{revision:0});
  assert.deepEqual(await (await submit(draft)).json(),queued);
  const decide=(data:unknown,cookie=adminCookie)=>handleIdentityApi(request("",data,"","same-origin",cookie),["admin",id,"submission"],env);
  const requestChanges={action:"changes",actor:"Reviewer",reviewRevision:1,revision:1,proof:draft.proof,feedback:"Please simplify the paths."};
  assert.equal((await decide(requestChanges,"")).status,401);
  assert.equal((await decide({...requestChanges,reviewRevision:2})).status,409);
  assert.equal((await decide(requestChanges)).status,200);
  const changes=await (await submit()).json();
  assert.equal(changes.status,"changes_requested");
  assert.equal(changes.feedback,requestChanges.feedback);
  assert.equal((await submit({...draft,revision:1})).status,409);
  assert.equal((await submit({...draft,revision:1,proof:"c".repeat(64)})).status,409);
  const inbox=await (await viewSubmitted(adminCookie)).json();
  assert.equal(inbox.revision,1);
  assert.equal(inbox.draft.logo,draft.logo);
  assert.equal(inbox.draft.mark,draft.mark);
  assert.equal(inbox.draft.name,updated.brief.name);
  const edit={...draft,revision:1,logo:draft.mark,mark:undefined,proof:"b".repeat(64)};
  const updatedReview=await (await submit(edit)).json();
  assert.equal(updatedReview.revision,2);
  assert.equal(updatedReview.proof,edit.proof);
  assert.equal(updatedReview.status,"queued");
  assert.ok(!updatedReview.feedback);
  assert.deepEqual(await (await submit()).json(),updatedReview);
  assert.deepEqual(await (await submit(edit)).json(),updatedReview);
  assert.equal((await decide(requestChanges)).status,409);
  assert.equal((await (await viewSubmitted(adminCookie)).json()).draft.mark,undefined);
  const parts=await sql("select evidence_key from discovery_assessment_groups where session_id=$1 and evidence_key like 'identity:v1:client-review:part:2:%'",[id]);
  assert.equal(parts.length,1);
  const registrations=await sql("select evidence_key from discovery_assessment_groups where session_id=$1 and evidence_key like 'identity:v1:client-review:registered:%'",[id]);
  assert.equal(registrations.length,2);
  const followUp={action:"follow_up",revision:2,proof:edit.proof};
  assert.equal((await submit(followUp)).status,409);
  const clock=t.mock.method(Date,"now",()=>Date.parse(updatedReview.nextUpdateAt)+1000);
  try{
    const follow=await (await submit(followUp)).json();
    assert.ok(follow.followUpAt);
    assert.deepEqual(await (await submit(followUp)).json(),follow);
    assert.equal((await (await viewSubmitted(adminCookie)).json()).receipt.followUpAt,follow.followUpAt);
  }finally{clock.mock.restore();}
  // Exercise the real reviewer routes in a rollback so the provider-isolation
  // checks below can continue from the existing, unapproved study.
  const end=new Error("rollback inspection fixture");
  await assert.rejects(transaction(async()=>{
    const approval={action:"register",revision:1,reviewRevision:2,proof:edit.proof,actor:"Reviewer",
      lettering:updated.brief.name,inspected:true,fontsChecked:true,research:"A brief pause at shift change.",
      notes:"The outline suggests sunrise on a night shift."};
    assert.equal((await decide({...approval,inspected:false})).status,409);
    const signed=await decide(approval);
    assert.equal(signed.status,200,await signed.clone().text());
    assert.equal((await decide(approval)).status,200);
    const state=await store.readState();
    assert.equal(state.revision,2);
    assert.equal(state.registration?.reviewRevision,2);
    assert.equal(state.reconstruction?.human_inspection?.approved,true);
    assert.equal(state.approvals?.customer.length??0,0);
    const signedReceipt=await (await submit()).json();
    assert.equal(signedReceipt.status,"approved");
    assert.equal(signedReceipt.revision,2);
    assert.doesNotMatch(JSON.stringify(signedReceipt),/Reviewer|sunrise/);
    assert.equal((await submit({...draft,revision:2})).status,409);
    throw end;
  }),err=>err===end);
  assert.equal((await store.readState()).revision,1);
  assert.deepEqual(await loadLogoProject(id),updated);
  assert.equal(network.mock.callCount(),0);
  const body={providerScope:"ai:openai:r0",action:"research",visualConsent:true,confirmed:true,requestId:randomUUID(),brief:updated.brief,
    publicTopic:"coffee Ilorin",sourceRevision:updated.sourceRevision,designEvidence:view.project.designEvidence};
  assert.ok(body.designEvidence.length);
  for(const visualConsent of [false,undefined]){
    assert.equal((await call({...body,visualConsent})).status,403);
  }
  // Check headroom for all six image stages and visual calls before starting.
  const tight=await reserveLogoCall({requestId:randomUUID(),run:randomUUID(),action:"research",cents:1000-295});
  assert.equal((await (await call()).json()).ready,false);
  assert.equal((await call({...body,requestId:randomUUID()})).status,402);
  assert.equal(studies,0);
  // The same authenticated session can use free testing without borrowing
  // from a depleted trial. A higher full receipt still settles exactly once.
  const testBody={...body,requestId:randomUUID()};
  const testCall=()=>handleClientLogo(request(session.token,testBody),clientTestingEnv(env),{
    ...api,imageCheck:async()=>"",research:async(...args)=>{
      assert.equal(testingLogo(),true);
      const result=await api.research(args[0],args[1],args[2]);
      return {...result,costUSD:12.3401};
    }});
  const tested=await testCall();
  assert.equal(tested.status,200,await tested.clone().text());
  assert((await tested.json()).ticket);
  assert.equal(testingLogo(),false);
  assert.equal((await testCall()).status,409);
  assert.equal(await remainingLogoCents(),295);
  assert.equal(await unsettledLogoCents(),tight.cents);
  const costs=await sql("select 1 from request_limits where bucket like 'identity:paid-logo:1:hold:%' and hits=-1235");
  assert.equal(costs.length,1);
  assert.equal(studies,1);studies=0;
  await settleLogoCall(tight,0);
  assert.equal((await call({...body,designEvidence:["Invented story"]})).status,409);
  for(const key of ["IMPRINT_ENABLE_IDENTITY_LIVE_SKETCHES","IMPRINT_ENABLE_CLIENT_AI","IMPRINT_ENABLE_ADMIN_LOGO_TEST"]){
    const disabled={...env,[key]:"0"};
    assert.equal((await (await handleClientLogo(request(session.token),disabled,api)).json()).ready,false);
    assert.equal((await handleClientLogo(request(session.token,body),disabled,api)).status,403);
  }
  assert.equal((await call({...body,confirmed:false})).status,403);
  assert.equal((await call({...body,project:{sessionId:id}})).status,400);
  assert.equal((await call({...body,sessionId:otherId})).status,400);
  assert.equal((await call({...body,sourceRevision:undefined})).status,400);
  assert.equal((await call({...body,sourceRevision:initial.sourceRevision})).status,409);
  assert.equal((await call({...body,brief:{...updated.brief,name:"Changed"}})).status,409);
  assert.equal((await call(body,"",other.token)).status,409);
  assert.equal(checks,0);
  const fail=await handleClientLogo(request(session.token,body),env,{...api,imageCheck:async()=>"sensitive detail"});
  assert.equal(fail.status,503);
  assert.doesNotMatch(await fail.text(),/sensitive detail|remainingCents|heldCents/);
  assert.equal(studies,0);
  assert.equal(await remainingLogoCents(),1000);
  const result=await handleClientLogo(oldBrowser(request(session.token,body)),env,api);
  assert.equal(result.status,200,await result.clone().text());
  const reply=await result.json();
  assert.ok(reply.ticket);
  assert.deepEqual(reply.study.references,references);
  assert.equal(reply.study.directions[0].strategy.presentation,"symbol");
  const payload=Buffer.from(reply.ticket.split(".")[0],"base64url").toString("utf8");
  assert.doesNotMatch(payload,/sessionId|remainingCents|heldCents|admin/i);
  assert.deepEqual(Object.keys(reply).sort(),["study","ticket"]);
  assert.ok(!payload.includes(id) && !payload.includes(session.token));
  assert.equal((await call(body)).status,409);
  assert.equal(studies,1);
  const draw={action:"draw",ticket:reply.ticket,index:0,confirmed:true,requestId:randomUUID()};
  assert.equal((await call(draw,"",other.token)).status,403);
  assert.equal((await call({...draw,ticket:"x"+draw.ticket})).status,403);
  assert.equal((await call({...draw,index:3})).status,400);
  assert.equal((await call({...draw,project:{sessionId:otherId}})).status,400);
  assert.equal(await remainingLogoCents(),991);
  const continueDrawing=async(photo:Response,index:number)=>{
    assert.equal(photo.status,200,await photo.clone().text());
    const {continuation,...publicRough}=await photo.json();
    assert.deepEqual(publicRough,roughReceipt);
    assert.equal(typeof continuation,"string");
    assert.ok(continuation && continuation!==reply.ticket);
    return {action:"develop",ticket:continuation,index,confirmed:true,requestId:randomUUID()};
  };
  const rejectedStage=async(input:unknown)=>{
    const response=await call(input);
    assert.ok([400,403,409].includes(response.status),"wrong stage must fail before dispatch: "+response.status);
  };
  await rejectedStage({...draw,action:"develop",requestId:randomUUID()});
  const first={...draw,requestId:randomUUID()};
  const recoverFirst={...first,recoverOnly:true};
  assert.equal((await call(recoverFirst)).status,409);
  assert.equal(draws.length,0);
  for(const index of [0,1,2]){
    const photo:Response=index===0?await handleClientLogo(request(session.token,first),env,{...api,
      rough:async(brief,idea)=>{
        const pending=await call(recoverFirst);
        assert.equal(pending.status,409);
        assert.equal((await pending.json()).error,"redraw_pending");
        return api.rough(brief,idea);
      }}):await call({...draw,index,requestId:randomUUID()});
    // Losing the HTTP response cannot authorize a second charge or commission
    // an ink drawing. A separate confirmed continuation is still required.
    const recovered:Response=index===0?await call(recoverFirst):photo;
    if(index===0){
      assert.equal(recovered.status,200);
      assert.deepEqual(await recovered.clone().json(),await photo.json());
      assert.equal((await call(first)).status,409);
      assert.equal((await call({...recoverFirst,index:1})).status,409);
      assert.equal((await call({...recoverFirst,requestId:randomUUID()})).status,409);
      assert.equal((await call({...recoverFirst,confirmed:false})).status,403);
      assert.equal((await call(recoverFirst,"",other.token)).status,403);
      assert.equal(await unsettledLogoCents(),0);
      assert.equal(finishes.length,0);
      assert.equal(draws.length,1);
    }
    const next=await continueDrawing(recovered,index);
    assert.equal(await remainingLogoCents(),991-index*8-4);
    if(index===0){
      assert.equal((await call(next,"",other.token)).status,403);
      assert.equal((await call({...next,confirmed:false})).status,403);
      assert.equal((await call({...next,ticket:"x"+next.ticket})).status,403);
      await rejectedStage({...next,index:1});
      await rejectedStage({...next,action:"draw"});
      await rejectedStage({...next,action:"refine",feedback:"Move the cut"});
      assert.equal(await remainingLogoCents(),987);
      assert.equal(finishes.length,0);
      assert.equal(draws.length,1);
    }
    const image=await call(next);
    assert.equal(image.status,200,await image.clone().text());
    assert.deepEqual(await image.json(),finalReceipt);
    // A new request ID cannot purchase the same continuation a second time.
    assert.equal((await call({...next,requestId:randomUUID()})).status,409);
    assert.equal(await remainingLogoCents(),991-(index+1)*8);
  }
  assert.equal((await call(draw)).status,409);
  assert.deepEqual(draws,["Dawn","Steam","Shift"]);
  assert.deepEqual(finishes,draws);
  assert.equal(await remainingLogoCents(),967);
  // The rejected pair is still paid once and returned intact. Even a buggy
  // reviewer returning sample bytes must not mint an ink permission.
  const stopped=await handleClientLogo(request(session.token,{...draw,action:"refine",feedback:"Change the silhouette",requestId:randomUUID()}),env,{
    ...api,rough:async()=>({...roughReceipt,chosen:"neither" as const,sample}),
  });
  assert.equal(stopped.status,200);
  assert.deepEqual(await stopped.json(),{...roughReceipt,chosen:"neither"});
  assert.equal(await remainingLogoCents(),963);
  await rejectedStage({...draw,action:"develop",requestId:randomUUID()});
  assert.equal(finishes.length,3);
  // Every companion permits a brand-led main logo. Even if a
  // research adapter includes old companion data, it cannot reach the ticket,
  // original drawings, or a later redraw of the main logo.
  for(const [secondary,format,expectedFormat] of [
    ["monogram","symbol","open"],["symbol","stacked","open"],["surprise","open","open"]
  ] as const){
    const primary={...updated.brief,format:expectedFormat};
    const selection={secondary,...(secondary==="monogram"?{initials:"DB"}:{})};
    const requested={...updated.brief,...selection,format};
    const drawingBrief={...primary,...selection,...(secondary==="surprise"?{initials:"D"}:{})};
    const legacy={kind:"symbol" as const,story:"Legacy story",construction:"Legacy gesture",art:{paths:["M1 1H60V60Z"]}};
    const sent:string[]=[],developed:string[]=[];
    const deferred={
      ...api,
      research:async(brief:LogoBrief,topic:string,mode?:string,context?:string[])=>{
        assert.deepEqual(brief,drawingBrief);
        assert.equal(topic,body.publicTopic);
        assert.equal(mode,"visual");
        assert.deepEqual(context,body.designEvidence);
        return {references,costUSD:0.09,findings:["Roast"],sources:[{title:"Coffee",url:"https://example.org"}],explored:3,
          directions:["Dawn","Steam","Shift"].map(title=>({title,source:1,strategy:strategy(title+" silhouette"),idea:"Start with "+title,
            construction:"Cut the edge for "+title,rationale:"Shows "+title,mark:legacy}))};
      },
      rough:async(brief:LogoBrief,direction:{title:string;mark?:unknown;strategy?:{form:string}},feedback="")=>{
        assert.deepEqual(brief,drawingBrief);
        assert.ok(!("mark" in direction));
        assert.equal(direction.strategy?.form,"pictorial");
        sent.push(direction.title+feedback);
        return {...roughReceipt,sample};
      },
      finish:async(brief:LogoBrief,direction:{title:string;mark?:unknown;strategy?:{presentation?:string}},next:Next)=>{
        assert.deepEqual(brief,drawingBrief);
        assert.ok(!("mark" in direction));
        assert.equal(direction.strategy?.presentation,"symbol");
        verifySample(next);
        developed.push(direction.title+next.feedback);
        return finalReceipt;
      },
    };
    const dispatch=(input:unknown):Promise<Response>=>handleClientLogo(request(session.token,input),env,deferred);
    const study=await dispatch({...body,brief:requested,requestId:randomUUID()});
    assert.equal(study.status,200,await study.clone().text());
    const result=await study.json();
    const signed=JSON.parse(Buffer.from(result.ticket.split(".")[0],"base64url").toString("utf8"));
    assert.deepEqual(signed.brief,drawingBrief);
    assert.deepEqual(signed.directions,result.study.directions);
    assert.doesNotMatch(JSON.stringify(result.study),/"mark"|Legacy gesture|Legacy story|M1 1H60/);
    for(const index of [0,1,2]){
      const response=await dispatch({...draw,ticket:result.ticket,index,requestId:randomUUID(),mark:legacy});
      const ink=await dispatch(await continueDrawing(response,index));
      assert.equal(ink.status,200,await ink.clone().text());
    }
    const changed=await dispatch({...draw,action:"refine",ticket:result.ticket,index:1,
      feedback:"Open the counter",requestId:randomUUID(),mark:legacy});
    const refined=await dispatch(await continueDrawing(changed,1));
    assert.equal(refined.status,200,await refined.clone().text());
    assert.deepEqual(sent,["Dawn","Steam","Shift","SteamOpen the counter"]);
    assert.deepEqual(developed,sent);
  }
  const beforeSymbols=963-3*(9+4*8);
  assert.equal(await remainingLogoCents(),beforeSymbols);

  // A symbol gets its own review after wordmark selection. The owner sees the
  // same Ava evidence and selected lettering that would go to the researcher.
  const symbolBrief={
    action:"symbolBrief",brief:{...updated.brief,secondary:"symbol"},
    publicTopic:body.publicTopic,sourceRevision:updated.sourceRevision,
    wordmark:{index:0,version:0,title:"Tapered cut",idea:"A narrow cut opens into a broad terminal.",
      construction:"Taper the stroke at the end of each letter.",feedback:"",
      primary:{form:"pictorial",technique:"direct",feature:"Two arcs meet"},
      optics:{ink:0.32,aspect:2.81,edgeVariation:0.7}},
  };
  const symbolStudy:SymbolStudy={
    costUSD:0.067,explored:3,findings:["A shared kettle marks a break on the night shift."],
    sources:[{title:"Shift breaks",url:"https://example.org/shifts"}],
    directions:["Shift change","Shared kettle","Sachet tear"].map((title,i)=>({
      title,source:1,anchors:["Night workers","Sachet seal"],story:"Explore "+title+" at the staff canteen.",
      construction:"Turn the tapered terminal into an open counter.",distinction:"Use the rhythm of the break.",
      art:{paths:["M10 10H90V90L"+(40+i*10)+" 74Z"]},
    })),
  };
  const sentSymbols:{input:SymbolInput;focus:string}[]=[];
  const meterChecks:number[]=[];
  const symbolApi={...api,
    meter:async(cents=0)=>{meterChecks.push(cents);return true;},
    symbols:async(input:SymbolInput,focus:string)=>{
      sentSymbols.push({input,focus});
      return symbolStudy;
    },
  };
  const symbolCall=(data:unknown,owner=session.token)=>handleClientLogo(request(owner,data),env,symbolApi);
  const imageChecks=checks;
  const previewReply=await symbolCall(symbolBrief);
  assert.equal(previewReply.status,200,await previewReply.clone().text());
  assert.match(previewReply.headers.get("cache-control")??"",/private, no-store/);
  const preview=await previewReply.json();
  assert.equal(preview.ready,true);
  assert.ok(preview.preview);
  assert.deepEqual(preview.input.wordmark,symbolBrief.wordmark);
  assert.equal(preview.input.topic,body.publicTopic);
  assert.match(preview.input.brief.meaning,/break between shifts/);
  assert.match(JSON.stringify(preview.input),/Night workers/);
  assert.match(JSON.stringify(preview.input),/Sachet seal/);
  assert.ok(preview.input.facts.length>0);
  assert.doesNotMatch(JSON.stringify(preview),/example\.invalid|sessionId|remainingCents|heldCents|Fictional Coffee/i);
  assert.equal((await symbolCall({...symbolBrief,sessionId:otherId})).status,400);
  assert.equal((await symbolCall({...symbolBrief,sourceRevision:initial.sourceRevision})).status,409);
  assert.equal((await handleClientLogo(request(session.token,symbolBrief,"","cross-site"),env,symbolApi)).status,403);
  const symbol={providerScope:"ai:openai:r0",...symbolBrief,action:"symbol",preview:preview.preview,confirmed:true,requestId:randomUUID(),
    focus:"Show the shared break between shifts."};
  const paused={...env,IMPRINT_ENABLE_CLIENT_AI:"0"};
  assert.equal((await (await handleClientLogo(request(session.token,symbolBrief),paused,symbolApi)).json()).ready,false);
  assert.equal((await handleClientLogo(request(session.token,symbol),paused,symbolApi)).status,403);
  assert.equal((await symbolCall({...symbol,confirmed:false})).status,403);
  assert.equal((await symbolCall({...symbol,sourceRevision:initial.sourceRevision})).status,409);
  assert.equal((await symbolCall({...symbol,wordmark:{...symbol.wordmark,version:1}})).status,409);
  assert.equal((await symbolCall({...symbol,wordmark:{...symbol.wordmark,optics:{...symbol.wordmark.optics,ink:0.5}}})).status,409);
  assert.equal((await symbolCall({...symbol,wordmark:{...symbol.wordmark,optics:{...symbol.wordmark.optics,ink:8}}})).status,400);
  assert.equal((await symbolCall({...symbol,brief:{...symbol.brief,positioning:"A different story"}})).status,409);
  assert.equal((await symbolCall(symbol,other.token)).status,409);
  assert.deepEqual(sentSymbols,[]);
  assert.deepEqual(meterChecks,[]);
  assert.equal(await remainingLogoCents(),beforeSymbols);

  const symbolReply=await symbolCall(symbol);
  assert.equal(symbolReply.status,200,await symbolReply.clone().text());
  assert.deepEqual(await symbolReply.json(),{study:symbolStudy});
  assert.deepEqual(meterChecks,[16]);
  assert.equal((await symbolCall(symbol)).status,409);
  assert.deepEqual(sentSymbols,[{input:preview.input,focus:symbol.focus}]);
  assert.equal(checks,imageChecks);
  assert.equal(studies,1);
  const balance=beforeSymbols-7;
  assert.equal(await remainingLogoCents(),balance);
  assert.equal(await unsettledLogoCents(),0);

  // Leave 15 cents in the shared trial. A new symbol must reserve the full
  // 16 cents even when the previous receipt was smaller.
  const held=await reserveLogoCall({requestId:randomUUID(),run:randomUUID(),action:"research",cents:balance-15});
  const another={...symbol,requestId:randomUUID()};
  assert.equal((await (await symbolCall(symbolBrief)).json()).ready,false);
  assert.equal((await symbolCall(another)).status,402);
  assert.equal(sentSymbols.length,1);
  assert.equal(await remainingLogoCents(),15);
  await settleLogoCall(held,0);
  assert.equal(await remainingLogoCents(),balance);
  const refine={...draw,action:"refine",feedback:"Move the cut",requestId:randomUUID()};
  const revoked=await handleClientLogo(request(session.token,refine),env,{
    ...api,imageCheck:async()=>{await setSemanticConsent(session.token,false,"ava");return "";},
  });
  assert.equal((await revoked.json()).error,"consent_required");
  assert.equal((await submit()).status,403);
  assert.equal((await submit({...edit,revision:2})).status,403);
  assert.equal((await viewSubmitted(adminCookie)).status,403);
  await assert.rejects(loadLogoProject(id),rejected("consent_required"));
  assert.equal((await call(undefined,unlock)).status,403);
  assert.equal((await call(refine)).status,403);
  assert.equal((await call(recoverFirst)).status,403);
  assert.equal((await symbolCall(symbolBrief)).status,403);
  assert.equal((await symbolCall(another)).status,403);
  assert.equal(sentSymbols.length,1);
  assert.equal(await remainingLogoCents(),balance);
  assert.equal(await unsettledLogoCents(),0);
  assert.equal(draws.length,3);

  // The second owner withdraws while the simulated provider is working.
  // The verified cost must settle, without returning the study or its ticket.
  const second=await loadLogoProject(otherId);
  const inFlight={...body,requestId:randomUUID(),sourceRevision:second.sourceRevision,
    brief:{...second.brief,use:"Sachet seal"},designEvidence:undefined};
  const withdrawnReply=await handleClientLogo(request(other.token,inFlight),env,{
    ...api,research:async()=>{
      await setSemanticConsent(other.token,false,"ava");
      return api.research(updated.brief,"coffee Ilorin","visual");
    },
  });
  assert.equal(withdrawnReply.status,403,await withdrawnReply.clone().text());
  const blockedReply=await withdrawnReply.json();
  assert.equal(blockedReply.error,"consent_required");
  assert.equal(blockedReply.ticket,undefined);
  assert.equal(blockedReply.study,undefined);
  assert.equal(await remainingLogoCents(),balance-9);
  assert.equal(await unsettledLogoCents(),0);
  assert.equal(network.mock.callCount(),0);
});
