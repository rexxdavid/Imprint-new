import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {researchLogo} from "../src/lib/identity-engine/logo-research";
import type {LogoReview} from "../src/lib/identity-engine/logo-diagnostics";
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
import {createSession} from "../src/lib/sessions";
import {fixture} from "./naming-fixtures";
import {loginAdmin,signAdminSession} from "../src/lib/auth";
import {GET} from "../app/api/admin/costs/route";
import {listUsageEvents,usageFetch} from "../src/lib/ai-usage";

test("Public client logo draw, develop and refine leave a successful admin cost session",async t=>{
  assert.equal(process.env.NODE_ENV,"production");
  await resetLocalDbForTests();
  t.after(async()=>{await resetLocalDbForTests();});
  const previousEnv=process.env;
  const env=clientTestingEnv({IMPRINT_ENABLE_IDENTITY_SYSTEM:"1",IMPRINT_ADMIN_KEY:"logo-usage-local-test-key-long",
    IMPRINT_AVA_CLIENT_KEY:"local-logo-fixture",OPENAI_API_KEY:"local-logo-fixture",FIRECRAWL_API_KEY:"local-search-fixture"});
  process.env=env;
  t.after(()=>{process.env=previousEnv;});
  t.mock.method(globalThis,"fetch",async()=>{throw new Error("Logo usage must stay local");});

  const session=await createSession({name:"Fictional Coffee",email:"coffee@example.invalid",mode:"write",publicAva:true});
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

  const request=(body?:unknown)=>new Request("https://example.invalid/api/identity/logo/client",{method:body?"POST":"GET",headers:{authorization:"Bearer "+session.token,"sec-fetch-site":"same-origin","content-type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
  const sample="data:image/png;base64,"+Buffer.from("selected drawing fixture").toString("base64");
  const roughReceipt={rough:"fixture",chosen:"left" as const,observation:"The wider gap is visible on the left.",revision:"Widen the central opening a little more.",costUSD:0.04};
  const finalReceipt={image:"fixture",model:"fixture",costUSD:0.04,verdict:"ready" as const,fidelity:"pass" as const,creative:"pass" as const,critique:"The opening is clear.",feature:"A single open gap."};
  const strategy=(feature:string)=>({form:"pictorial" as const,technique:"direct" as const,presentation:"symbol" as const,insight:"Leave the seal open.",why:"A visible reference.",feature});
  let rejectNext=false;
  async function receipt(step:string,image=true){
    const model=image?"gpt-image-2.6-flare":"gpt-4.1";
    const response=await usageFetch({step,provider:"openai",model},async()=>{
      if(rejectNext){rejectNext=false;return new Response(null,{status:503});}
      return Response.json({model,usage:image?{output_tokens:1000}:{prompt_tokens:1000,completion_tokens:100}});
    })("https://example.invalid/provider");
    if(!response.ok)throw Error("sketch_provider_503");
    return image?0.03:0.0028;
  }
  const api={
    ready:()=>true,imageCheck:async()=>"",meter:async()=>true,
    research:async(brief:LogoBrief)=>{
      assert.equal(brief.name,project.brief.name);
      return {references:[{source:1,digest:"a".repeat(64),observation:"Three dark arcs.",avoid:"Avoid repeated arcs."}],sources:[{title:"Coffee",url:"https://example.org"}],findings:["Roast"],explored:3,costUSD:await receipt("research-search",false),
        directions:["Dawn","Steam","Shift"].map(title=>({title,source:1,strategy:strategy(title+" silhouette"),idea:"Start with "+title,construction:"Cut the edge for "+title,rationale:"Shows "+title}))};
    },
    draw:async()=>{throw new Error("one-shot path");},
    rough:async()=>({...roughReceipt,sample,costUSD:await receipt("logo_generation")}),
    finish:async()=>({...finalReceipt,costUSD:await receipt("logo_refinement")}),
  };
  const call=(body:unknown)=>handleClientLogo(request(body),env,api);
  const opened=await handleClientLogo(request(),env,api);
  assert.equal(opened.status,200);
  const view=await opened.json();
  assert.equal(view.testing,true);
  assert.equal(view.ready,true);
  assert.equal((await call({providerScope:view.providerScope,action:"research",visualConsent:false,confirmed:true,requestId:randomUUID(),brief:project.brief,publicTopic:"coffee Ilorin",sourceRevision:project.sourceRevision,designEvidence:view.project.designEvidence})).status,403);

  const research=await call({providerScope:view.providerScope,action:"research",visualConsent:true,confirmed:true,requestId:randomUUID(),brief:project.brief,publicTopic:"coffee Ilorin",sourceRevision:project.sourceRevision,designEvidence:view.project.designEvidence});
  assert.equal(research.status,200,await research.clone().text());
  const studied=await research.json();
  assert.equal(typeof studied.ticket,"string",JSON.stringify(studied).slice(0,500));
  for(const index of [0,1,2]){
    const drawn=await call({action:"draw",ticket:studied.ticket,index,confirmed:true,requestId:randomUUID()});
    assert.equal(drawn.status,200,await drawn.clone().text());
    const rough=await drawn.json();
    assert.equal(typeof rough.rough,"string");
    assert.equal(typeof rough.continuation,"string");
    assert.equal(rough.image,undefined);
    const developed=await call({action:"develop",ticket:rough.continuation,index,confirmed:true,requestId:randomUUID()});
    assert.equal(developed.status,200,await developed.clone().text());
    assert.equal(typeof (await developed.json()).image,"string");
  }
  const refined=await call({action:"refine",ticket:studied.ticket,index:0,feedback:"Widen the opening",confirmed:true,requestId:randomUUID()});
  assert.equal(refined.status,200,await refined.clone().text());
  const pencil=await refined.json();
  assert.equal(pencil.image,undefined);
  assert.equal(typeof pencil.continuation,"string");
  const finished=await call({action:"develop",ticket:pencil.continuation,index:0,confirmed:true,requestId:randomUUID()});
  assert.equal(finished.status,200,await finished.clone().text());
  const reloaded=await (await handleClientLogo(request(),env,api)).json();
  assert.equal(reloaded.ready,true);

  const login=await loginAdmin(process.env.IMPRINT_ADMIN_KEY!);
  assert.ok(login.ok);if(!login.ok)return;
  const cookie="imprint_admin="+encodeURIComponent(signAdminSession(login.token));
  const costs=async()=> (await GET(new Request("https://imprint.studio/api/admin/costs?session="+id,{headers:{cookie,"sec-fetch-site":"same-origin"}}))).json();
  const report=await costs();
  const events=await listUsageEvents({sessionId:id});
  assert.equal(events.filter(event=>event.errorCode==="logo_output_incomplete").length,0);
  assert.equal(report.sessions[0].calls,9);
  assert.equal(report.sessions[0].estimatedUsd,0.2428);
  assert.equal(report.sessions[0].failures,0);
  assert.equal(report.sessions[0].status,"succeeded");
  console.log(JSON.stringify({status:report.sessions[0].status,failures:report.sessions[0].failures,calls:report.sessions[0].calls,estimatedUsd:report.sessions[0].estimatedUsd}));

  const neither=await handleClientLogo(request({action:"refine",ticket:studied.ticket,index:1,feedback:"Try another cut",confirmed:true,requestId:randomUUID()}),env,{...api,rough:async()=>({...roughReceipt,chosen:"neither" as const,sample})});
  assert.equal(neither.status,200);
  assert.equal((await neither.json()).chosen,"neither");
  assert.ok([403,409].includes((await call({action:"develop",ticket:studied.ticket,index:0,confirmed:true,requestId:randomUUID()})).status));
  rejectNext=true;
  assert.equal((await call({action:"refine",ticket:studied.ticket,index:2,feedback:"Open the gap",confirmed:true,requestId:randomUUID()})).status,502);
  const retried=await call({action:"refine",ticket:studied.ticket,index:2,feedback:"Open the gap",confirmed:true,requestId:randomUUID()});
  assert.equal(retried.status,200,await retried.clone().text());
  const recovered=await costs();
  assert.equal(recovered.sessions[0].failures,1,"one rejected image request should be counted once");
  assert.equal(recovered.sessions[0].status,"partial");
  assert.ok(recovered.runs.every((r:{status:string})=>r.status==="succeeded"),"the same refinement recovered");

  // A different drawing is independent even when both use the same provider step.
  const again=await call({providerScope:view.providerScope,action:"research",visualConsent:true,confirmed:true,
    requestId:randomUUID(),brief:project.brief,publicTopic:"coffee Ilorin",sourceRevision:project.sourceRevision,designEvidence:view.project.designEvidence});
  const {ticket}=await again.json();
  rejectNext=true;
  const firstId=randomUUID();
  for(const index of [0,1,2]){
    const res=await call({action:"draw",ticket,index,confirmed:true,requestId:index===0?firstId:randomUUID()});
    assert.equal(res.status,index===0?502:200,await res.clone().text());
    if(index){
      const {continuation}=await res.json();
      assert.equal((await call({action:"develop",ticket:continuation,index,confirmed:true,requestId:randomUUID()})).status,200);
    }
  }
  const missing=await costs();
  const failedRuns=missing.runs.filter((r:{status:string})=>r.status==="failed");
  assert.equal(failedRuns.length,1,"missing direction zero remains failed");
  assert.equal(failedRuns[0].failures,1);
  assert.equal(missing.sessions[0].failures,2);
  const redraw=await call({action:"draw",ticket,index:0,confirmed:true,requestId:randomUUID(),retryOf:firstId});
  assert.equal(redraw.status,200);
  const complete=await costs();
  assert.equal(complete.sessions[0].retries,1);
  assert.equal(complete.sessions[0].failures,2);
  assert.ok(complete.runs.every((r:{status:string})=>r.status==="succeeded"));
  const incomplete=await handleClientLogo(request({providerScope:view.providerScope,action:"research",visualConsent:true,confirmed:true,requestId:randomUUID(),brief:project.brief,publicTopic:"coffee Ilorin",sourceRevision:project.sourceRevision,designEvidence:view.project.designEvidence}),env,{...api,research:async()=>({message:"Need another source",costUSD:0.01,findings:[],sources:[],explored:0,directions:[]})});
  assert.ok(incomplete.status>=400||(await incomplete.clone().json()).message);
  const after=await listUsageEvents({sessionId:id});
  assert.ok(after.some(event=>event.status==="failed"));
  assert.equal((await handleClientLogo(request({providerScope:"stale",action:"research",visualConsent:true,confirmed:true,requestId:randomUUID(),brief:project.brief,publicTopic:"coffee Ilorin",sourceRevision:project.sourceRevision,designEvidence:view.project.designEvidence}),env,api)).status,403);

  // A founder keeps both valid ideas even through a second incomplete result.
  // Every attempt needs a new explicit approval and a single-use credential.
  const mock=await api.research(project.brief);
  let passes=0;
  const completing:typeof researchLogo=async(brief,topic,mode,reviewed,_collect,prior)=>{
    passes++;
    assert.equal(brief.name,project.brief.name);
    assert.equal(topic,"coffee Ilorin");
    assert.equal(mode,"visual");
    assert.deepEqual(reviewed,view.project.designEvidence);
    if(passes===1){
      assert.equal(prior,undefined);
      return {...mock,costUSD:0.094,directions:[...mock.directions.slice(0,2),mock.directions[0]]};
    }
    assert.deepEqual(prior?.directions,mock.directions.slice(0,2));
    assert.deepEqual(prior?.references,mock.references);
    return {...mock,costUSD:0.025,directions:passes===2?[]:mock.directions.slice(2)};
  };
  const approved={providerScope:view.providerScope,action:"research",visualConsent:true,confirmed:true};
  const continueStudy=(fields:Record<string,unknown>)=>handleClientLogo(request({...approved,requestId:randomUUID(),...fields}),env,{...api,research:completing});
  const firstPartial=await (await continueStudy({brief:project.brief,publicTopic:"coffee Ilorin",sourceRevision:project.sourceRevision,designEvidence:view.project.designEvidence})).json();
  assert.equal(typeof firstPartial.ticket,"string");
  assert.equal(firstPartial.study.directions.length,2);
  assert.equal(firstPartial.study.costUSD,0.094);
  assert.match(firstPartial.message,/one more/);
  const completionTicket=firstPartial.completionTicket;
  const drawAt=(ticket:string,index:number)=>call({action:"draw",ticket,index,confirmed:true,requestId:randomUUID()});
  const inkAt=async(ticket:string,index:number)=>{
    const rough=await drawAt(ticket,index);
    assert.equal(rough.status,200,await rough.clone().text());
    const {continuation}=await rough.json();
    const final=await call({action:"develop",ticket:continuation,index,confirmed:true,requestId:randomUUID()});
    assert.equal(final.status,200,await final.clone().text());
  };
  await inkAt(firstPartial.ticket,0);
  await inkAt(firstPartial.ticket,1);
  assert.equal((await drawAt(firstPartial.ticket,2)).status,400);
  assert.equal((await call({action:"refine",ticket:firstPartial.ticket,index:1,feedback:"new badge",confirmed:true,requestId:randomUUID()})).status,403);
  assert.match(completionTicket,/^[a-zA-Z0-9_-]+$/);
  assert.ok(completionTicket.length<=62700);
  assert.equal((await call({action:"draw",ticket:completionTicket,index:0,confirmed:true,requestId:randomUUID()})).status,403);
  assert.equal((await continueStudy({completionTicket,confirmed:false})).status,403);
  assert.equal((await continueStudy({completionTicket,visualConsent:false})).status,403);
  assert.equal((await continueStudy({completionTicket,providerScope:"stale"})).status,403);
  assert.equal((await continueStudy({completionTicket:completionTicket+"a"})).status,403);
  assert.equal(passes,1);
  const secondPartial=await (await continueStudy({completionTicket,brief:{name:"Other"},publicTopic:"Other"})).json();
  assert.equal(typeof secondPartial.ticket,"string");
  assert.match(secondPartial.message,/no new ideas/i);
  assert.equal((await drawAt(secondPartial.ticket,0)).status,409,"a fresh finish grant cannot rebuy the previous drawing");
  assert.equal(secondPartial.study.costUSD,0.119);
  assert.deepEqual(secondPartial.study.directions,firstPartial.study.directions);
  assert.notEqual(secondPartial.completionTicket,completionTicket);
  assert.equal((await continueStudy({completionTicket})).status,409);
  assert.equal(passes,2);
  const full=await (await continueStudy({completionTicket:secondPartial.completionTicket})).json();
  assert.equal(passes,3);
  assert.equal(typeof full.ticket,"string");
  assert.equal(full.completionTicket,undefined);
  assert.deepEqual(full.study.directions,mock.directions);
  assert.equal(full.study.costUSD,0.144);
  assert.equal((await drawAt(full.ticket,1)).status,409);
  await inkAt(full.ticket,2);
  assert.equal((await continueStudy({completionTicket:secondPartial.completionTicket})).status,409);
  assert.equal(passes,3);
  const failures=(await listUsageEvents({sessionId:id})).filter(e=>e.errorCode==="logo_concepts_incomplete");
  assert.equal(failures.length,3);

  // The live-shaped path uses the real planner, consent, route, ledger,
  // journal, signing and completion. All network transports stay offline.
  const traces:string[]=[];
  let turn=0;
  const proposed=["Wordmark","Badge","Icon + name"].map((form,i)=>({
    ...mock.directions[i],source:[1,"2",3][i],
    strategy:{...mock.directions[i].strategy,form,basis:"1",insight:i===1?"Cut the seal open.":"Unverified citation"},
  }));
  t.mock.method(globalThis,"fetch",async(url:string,init:RequestInit)=>{
    const wire=JSON.parse(String(init.body));
    if(url==="https://api.firecrawl.dev/v2/search"){
      traces.push("search");
      const site=wire.query.endsWith("competing brands")?"one":"two";
      return Response.json({success:true,creditsUsed:1,data:{web:[{title:"Coffee bags",url:"https://"+site+".example/coffee",description:"Local coffee pack designs for a morning roast."}]}});
    }
    assert.equal(url,"https://api.openai.com/v1/chat/completions");
    const content=wire.messages[1].content;
    const visual=Array.isArray(content);
    traces.push(visual?"inspect":"design");
    const data=JSON.parse(visual?content[0].text:content);
    if(!visual)assert.deepEqual(data.plan.available,turn===1?["wordmark","combination"]:["wordmark","emblem","combination"]);
    const rounds=[
      [proposed[1],{...proposed[0],rationale:"Ask person@example.invalid"}],
      [proposed[0],proposed[2]],
      proposed,
    ];
    const value=visual?{references:[{source:"2",observation:"Small internal spaces",avoid:"Avoid tight counters"}]}:
      {concepts:rounds[turn++]};
    return Response.json({model:wire.model,usage:{prompt_tokens:500,completion_tokens:180},choices:[{finish_reason:"stop",message:{content:JSON.stringify(value)}}]});
  });
  const pixels=async()=>[{source:2,digest:"d".repeat(64),image:"data:image/jpeg;base64,/9j/YWJj"}];
  const plan:typeof researchLogo=(b,topic,mode,reviewed,_collect,prior)=>researchLogo(b,topic,mode,reviewed,pixels,prior);
  const liveShape=async(fields:Record<string,unknown>)=>{
    const response=await handleClientLogo(request({...approved,requestId:randomUUID(),...fields}),process.env,{...api,research:plan});
    assert.equal(response.status,200,await response.clone().text());
    const data=await response.json();
    assert.doesNotMatch(JSON.stringify(data),/person@example|Unverified citation|invalid_anchor|incomplete_copy/);
    return data;
  };
  const initial={brief:{...project.brief,logoIntent:{kinds:["wordmark","badge","combo"],feelings:[],essential:false}},
    publicTopic:"coffee Ilorin",sourceRevision:project.sourceRevision,designEvidence:view.project.designEvidence};
  const one=await liveShape(initial);
  assert.equal(one.study.directions.length,1);
  assert.equal(one.study.directions[0].strategy.form,"emblem");
  assert.match(one.message,/Wordmark and Icon \+ name/);
  await inkAt(one.ticket,0);
  const all=await liveShape({completionTicket:one.completionTicket});
  assert.deepEqual(all.study.directions.map((d:{strategy:{form:string}})=>d.strategy.form),["emblem","wordmark","combination"]);
  assert.deepEqual(all.study.directions[0],one.study.directions[0]);
  assert.equal((await drawAt(all.ticket,0)).status,409);
  await inkAt(all.ticket,1);
  await inkAt(all.ticket,2);
  assert.deepEqual(traces,["search","search","inspect","design","design"]);
  // One surviving reference and two incorrect citation IDs alone must not
  // require a Finish or a second planner call for three grounded proposals.
  const trio=await liveShape(initial);
  assert.equal(trio.completionTicket,undefined);
  assert.deepEqual(trio.study.directions.map((d:{strategy:{form:string}})=>d.strategy.form),["wordmark","emblem","combination"]);
  assert.deepEqual(trio.study.directions.map((d:{source?:number})=>d.source),[undefined,2,undefined]);
  for(let index=0;index<3;index++)await inkAt(trio.ticket,index);
  assert.deepEqual(traces.slice(5),["search","search","inspect","design"]);
  const rows=await sql<{e:LogoReview}>(`select payload->'event' as e from discovery_assessment_groups
    where session_id=$1 and group_no=4 and evidence_key like 'journey:v1:logo_review:%' order by created_at`,[id]);
  assert.equal(rows.length,3);
  assert.deepEqual(rows[0].e.requested,["Wordmark","Badge","Icon + name"]);
  assert.deepEqual(rows[0].e.proposals[1].decisions,["incomplete_copy"]);
  assert.deepEqual(rows[1].e.proposals[0].decisions,["omitted_citation","retained"]);
  assert.deepEqual(rows[1].e.selected,["emblem","wordmark","combination"]);
  assert.deepEqual(rows[2].e.selected,["wordmark","emblem","combination"]);
  assert.doesNotMatch(JSON.stringify(rows),/person@example/);
});
