import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {handleClientLogo} from "../src/lib/identity-engine/logo-test-api";
import {clientTestingEnv} from "./helpers/client-testing";
import type {LogoBrief} from "../src/lib/identity-engine/logo-contract";
import {ensureState,setGrant} from "../src/lib/ava-store";
import {resetLocalDbForTests,sql,transaction} from "../src/lib/db";
import {sha256} from "../src/lib/http";
import {buildSharedIdentityContext} from "../src/lib/identity-engine/context";
import {loadLogoProject} from "../src/lib/identity-engine/logo-project";
import {createIdentityStore,freshIdentityState} from "../src/lib/identity-engine/store";
import {blank,changeNaming,fresh,namingInputs} from "../src/lib/naming-state";
import {createLink,createSession} from "../src/lib/sessions";
import {fixture} from "./naming-fixtures";
import {PHASE_CENTS,ReviewError} from "../src/lib/identity-engine/logo-review";
import {unsettledLogoCents} from "../src/lib/identity-engine/logo-meter";

test("Only a founder-confirmed retry can replace a terminal sketch or ink failure, once",async t=>{
  assert.equal(process.env.NODE_ENV,"production");
  await resetLocalDbForTests();
  t.after(async()=>{await resetLocalDbForTests();});
  const markers:Record<string,string|undefined>={
    IMPRINT_ADMIN_KEY:"logo-recovery-local-test-key-long",IMPRINT_AVA_CLIENT:undefined,IMPRINT_AVA_CLIENT_KEY:undefined,IMPRINT_AVA_QA:"1",
    IMPRINT_ACCEPTANCE_SYNTHETIC:"1",GITHUB_ACTIONS:"true",IMPRINT_OPENROUTER_API_KEY:"e441-fixture-only",IMPRINT_ENABLE_CLIENT_AI:"0",
    DATABASE_URL:"postgresql://127.0.0.1/ava_qa",DATABASE_URL_UNPOOLED:"postgresql://127.0.0.1/ava_qa",
  };
  const saved=Object.fromEntries(Object.keys(markers).map(k=>[k,process.env[k]]));
  t.after(()=>{for(const [k,v] of Object.entries(saved)){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
  for(const [k,v] of Object.entries(markers)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
  t.mock.method(globalThis,"fetch",async()=>{throw new Error("Logo recovery must stay local");});

  const link=await createLink("E441 fictional coffee");
  const session=await createSession({name:"Fictional Coffee",email:"coffee@example.invalid",mode:"write",linkCode:link.code});
  assert.ok(session);
  const [{id}]=await sql<{id:string}>("select id from sessions where resume_token_hash=$1",[sha256(session.token)]);
  const {memory}=fixture();
  memory.coverage.find(r=>r.field==="offer")!.status="confirmed";
  await ensureState(id,memory);
  const naming=fresh();
  naming.rounds.open={
    mode:"open",language:"",run:"coffee-review",scope:{...blank(),subcategory:"Coffee",market:"Ilorin",channels:"Canteen managers",character:"Friendly"},
    evidence:namingInputs(memory).evidence,sources:[],
    plan:{groups:[],insight:"Look for quiet forms",crossover:"",hero:{subject:"",title:"",emphasis:"",scenario:"",art:"",palette:"clay"}},
    saved:[],ratings:{},ideas:["Fold","Daybreak","Lamp","Counter","Shift"].map(name=>({name,say:name,meaning:"Morning light",story:"A break between shifts",why:"A pause before work",line:"",quote:"",risk:""})),
  };
  changeNaming(naming,{action:"confirm",mode:"open",index:1},memory,1,1,false);
  naming.revision++;
  await sql("insert into discovery_assessment_groups (session_id,evidence_key,group_no,payload) values ($1,'naming:v1:studio',3,$2::jsonb)",[id,JSON.stringify(naming)]);
  await sql("update sessions set semantic_consent=true,semantic_consent_revision=1 where id=$1",[id]);
  await setGrant(id,1,false,true,null,true,(await runtimeAvaConsentScopes()).providerScope);
  const store=createIdentityStore(id,{sql,transaction});
  await store.writeState(0,{...freshIdentityState(),...buildSharedIdentityContext({session_id:id,naming,dna:{applications:["Sachet seal"]}})});
  const project=await loadLogoProject(id);

  const env=clientTestingEnv({IMPRINT_ENABLE_IDENTITY_SYSTEM:"1",IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention",IMPRINT_ADMIN_KEY:process.env.IMPRINT_ADMIN_KEY});
  const request=(body?:unknown)=>new Request("https://example.invalid/api/identity/logo/client",{method:body?"POST":"GET",headers:{authorization:"Bearer "+session.token,"sec-fetch-site":"same-origin","content-type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
  const sample="data:image/png;base64,"+Buffer.from("selected drawing fixture").toString("base64");
  const roughReceipt={rough:"fixture",chosen:"left" as const,observation:"The wider gap is visible on the left.",revision:"Widen the central opening a little more.",costUSD:0.04};
  const finalReceipt={image:"fixture",model:"fixture",costUSD:0.04,verdict:"ready" as const,fidelity:"pass" as const,creative:"pass" as const,critique:"The opening is clear.",feature:"A single open gap."};
  const strategy=(feature:string)=>({form:"pictorial" as const,technique:"direct" as const,presentation:"symbol" as const,insight:"Leave the seal open.",why:"A visible reference.",feature});
  let draws=0,inks=0;
  let roughError:Error|undefined=new Error("sketch_provider_503");
  let inkError:Error|undefined=new ReviewError(0.04);
  const api={
    ready:()=>true,imageCheck:async()=>"",meter:async()=>true,
    research:async(brief:LogoBrief)=>{
      assert.equal(brief.name,project.brief.name);
      return {references:[{source:1,digest:"a".repeat(64),observation:"Three dark arcs.",avoid:"Avoid repeated arcs."}],sources:[{title:"Coffee",url:"https://example.org"}],findings:["Roast"],explored:3,costUSD:0.09,
        directions:["Dawn","Steam","Shift"].map(title=>({title,source:1,strategy:strategy(title+" silhouette"),idea:"Start with "+title,construction:"Cut the edge for "+title,rationale:"Shows "+title}))};
    },
    draw:async()=>{throw new Error("one-shot path");},
    rough:async()=>{
      draws++;
      if(roughError)throw roughError;
      return {...roughReceipt,sample};
    },
    finish:async()=>{
      inks++;
      if(inkError)throw inkError;
      return finalReceipt;
    },
  };
  const call=(body:unknown)=>handleClientLogo(request(body),env,api);
  const opened=await handleClientLogo(request(),env,api);
  assert.equal(opened.status,200);
  const view=await opened.json();
  assert.equal(view.testing,true);
  assert.equal(view.ready,true);
  const research=await call({providerScope:view.providerScope,action:"research",visualConsent:true,confirmed:true,requestId:randomUUID(),brief:project.brief,publicTopic:"coffee Ilorin",sourceRevision:project.sourceRevision,designEvidence:view.project.designEvidence});
  assert.equal(research.status,200,await research.clone().text());
  const studied=await research.json();
  assert.equal(typeof studied.ticket,"string",JSON.stringify(studied).slice(0,500));

  const lookup=(body:object)=>call({...body,recoverOnly:true});
  const retry=(body:{requestId:string})=>({...body,retryOf:body.requestId,requestId:randomUUID()});
  const draw={action:"draw",ticket:studied.ticket,index:0,confirmed:true,requestId:randomUUID()};
  const first=await call(draw);
  assert.equal(first.status,502);
  assert.equal((await first.json()).error,"redraw_retry_available");
  assert.equal((await (await lookup(draw)).json()).error,"redraw_retry_available");
  assert.equal(await unsettledLogoCents(),PHASE_CENTS);
  assert.equal((await call({...draw,requestId:randomUUID()})).status,409);
  assert.equal((await call({...retry(draw),confirmed:false})).status,403);
  assert.equal((await call({...retry(draw),index:1})).status,409);
  assert.equal((await call({...retry(draw),action:"refine",feedback:"Move left"})).status,409);
  assert.equal((await lookup(retry(draw))).status,400);
  assert.equal(draws,1);
  assert.equal(inks,0);

  // A double tap cannot spend twice. A successful replacement still supports
  // read-only recovery using its own ID, even after the browser loses the reply.
  roughError=undefined;
  const attempts=[retry(draw),retry(draw)];
  const replies=await Promise.all(attempts.map(call));
  assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
  const winner=replies.findIndex(r=>r.ok);
  const rough=await replies[winner].json();
  const savedDraw={...draw,requestId:attempts[winner].requestId};
  assert.deepEqual(await (await lookup(savedDraw)).json(),rough);
  assert.equal((await call(retry(savedDraw))).status,409);
  assert.equal((await call(retry(draw))).status,409);
  assert.equal(await unsettledLogoCents(),PHASE_CENTS);
  assert.equal(draws,2);
  assert.equal(inks,0);

  const ink={action:"develop",ticket:rough.continuation,index:0,confirmed:true,requestId:randomUUID()};
  const failure=await call(ink);
  assert.equal(failure.status,502);
  assert.equal((await failure.json()).error,"redraw_retry_available");
  assert.equal((await (await lookup(ink)).json()).error,"redraw_retry_available");
  assert.equal((await call({...ink,requestId:randomUUID()})).status,409);
  assert.equal(inks,1);
  assert.equal(await unsettledLogoCents(),PHASE_CENTS,"settled review must not add another hold");
  inkError=undefined;
  const replacement=retry(ink);
  const art=await call(replacement);
  assert.equal(art.status,200);
  assert.deepEqual(await art.json(),finalReceipt);
  assert.equal((await call(retry(ink))).status,409);
  assert.deepEqual(await (await lookup({...ink,requestId:replacement.requestId})).json(),finalReceipt);
  assert.equal(draws,2);
  assert.equal(inks,2);

  // The provider may still have produced an image after a timeout. Reject
  // replacements with no terminal receipt, including a forged retryOf.
  roughError=new Error("sketch_provider_timeout");
  const uncertain={...draw,requestId:randomUUID(),index:1};
  assert.equal((await call(uncertain)).status,502);
  assert.equal((await (await lookup(uncertain)).json()).error,"redraw_pending");
  assert.equal((await call(retry(uncertain))).status,409);
  assert.equal((await call({...uncertain,requestId:randomUUID()})).status,409);
  assert.equal(await unsettledLogoCents(),2*PHASE_CENTS);
  assert.equal(draws,3);
  roughError=undefined;
  assert.equal((await call({...draw,requestId:randomUUID(),index:2})).status,200);
  assert.equal(draws,4);
});
