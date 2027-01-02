import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { loginAdmin, signAdminSession, logoutAdmin } from "../src/lib/auth";
import { resetLocalDbForTests, sql } from "../src/lib/db";
import { handleIdentityApi } from "../src/lib/identity-engine/identity-api";
import { StudyError } from "../src/lib/identity-engine/logo-research";
import { handlePaidLogo } from "../src/lib/identity-engine/logo-test-api";
import { remainingLogoCents, unsettledLogoCents, reserveLogoCall, settleLogoCall, haltLogoTest } from "../src/lib/identity-engine/logo-meter";
import type { Exploration } from "../src/lib/identity-engine/logo-exploration";
import type { LogoBrief } from "../src/lib/identity-engine/logo-contract";
import { initialBrief } from "../src/lib/identity-engine/logo-engine";

const env={IMPRINT_ENABLE_IDENTITY_SYSTEM:"1",IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_REALTIME_SEMANTIC:"1",
  IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention"};
function req(cookie="",data?:unknown,site="same-origin") {
  return new Request("https://example.invalid/api/identity/logo/test",{
    method:data?"POST":"GET",
    headers:{cookie,"sec-fetch-site":site,"content-type":"application/json"},
    ...(data ? {body:JSON.stringify(data)} : {}),
  });
}
async function admin() {
  const s=await loginAdmin(process.env.IMPRINT_ADMIN_KEY!);
  assert.ok(s.ok);
  return {cookie:"imprint_admin="+signAdminSession(s.token),token:s.token};
}
const action=<T extends Record<string,unknown>>(op:string,body:T)=>({action:op,providerScope:"ai:openai:r0",confirmed:true,enableForTest:true,requestId:randomUUID(),...body});

test("admin trial requires a live session and a scoped grant, verifies tickets and never reissues uncertain calls",async t=>{
  const prior=process.env.IMPRINT_ADMIN_KEY;
  process.env.IMPRINT_ADMIN_KEY=randomUUID();
  t.after(async()=>{ if(prior===undefined) delete process.env.IMPRINT_ADMIN_KEY;else process.env.IMPRINT_ADMIN_KEY=prior; await resetLocalDbForTests(); });
  await resetLocalDbForTests();
  const noNetwork=t.mock.method(globalThis,"fetch",async()=>{throw Error("unexpected network access");});
  let researchCalls=0,images=0,meterOK=true,imageProblem="",checks=0;
  const mark={kind:"monogram" as const,initials:"Ẹ̀",story:"A vertical fold closes around the accent.",
    construction:"Cut the top left corner into a fold.",art:{paths:["M10 10H90V25H28V40H71V55H28V75H90V90H10Z"]}};
  const concept={mark,source:1,title:"Pressure",idea:"The binding thread becomes a single stroke between letters.",
    construction:"Pull the lower arm of the E through the bowl of the o.",rationale:"A single join shows readers how the book is sewn.",
    notes:{origin:"Sewing two pages",revision:"Counter might fill",meaning:"A join suggests thread",test:"Try on the cover"}};
  const directions=[concept,{
    source:2,title:"Lost edge",idea:"The trimmed edges of a book give the name a crisp silhouette.",
    construction:"Crop each outside terminal flush with a shared vertical edge.",rationale:"The square ends recall the finish of a trimmed edition.",
    notes:{origin:"Trimming the pages",revision:"Leave the accent clear",meaning:"A clean cut frames the type",test:"Proof on a book spine"},
  },{
    source:1,title:"Hinge",idea:"The opening motion of the cover creates space inside the last letter.",
    construction:"Cut a wedge in the o and pivot its outer curve around the foot.",rationale:"The opening invites the reader to turn a page.",
    notes:{origin:"A swinging cover",revision:"Keep both curves aligned",meaning:"The foot acts as hinge",test:"Check the gap in ink"},
  }];
  const sources=[{title:"Binding",url:"https://example.org"},{title:"Trimming",url:"https://example.net"}];
  const study={costUSD:0.10,findings:["stitched","trimmed"],sources,explored:3,directions};
  const drawn:string[]=[];
  const seen:LogoBrief[]=[];
  const sessionId=randomUUID(),revision="c".repeat(64);
  let current=revision,loads=0;
  const project={sessionId,sourceRevision:revision};
  const api={
    project:async(id:string)=>{
      assert.equal(id,sessionId);loads++;
      return {sessionId,sourceRevision:current,nameSource:"naming" as const,
        brief:{...initialBrief(),name:"Ẹ̀ko"},publicTopic:"bookbinding London",sources:["Ava interview","Selected name"]};
    },
    ready:()=>true, imageCheck:async()=>{checks++;return imageProblem;}, meter:async()=>meterOK,
    research:async(b:LogoBrief)=>{seen.push(b);researchCalls++;return study;},
    draw:async(_brief:LogoBrief,direction:{title:string;notes?:{meaning:string};mark?:unknown})=>{
      if(!images) {
        assert.equal(_brief.secondary,"monogram");
        assert.deepEqual(direction.mark,mark);
      }
      drawn.push(direction.title);
      images++;
      if(images===6)throw Error("sensitive text");
      assert.equal(direction.notes?.meaning,directions.find(d=>d.title===direction.title)?.notes.meaning);
      return {image:"fixture",model:"fake",costUSD:0.08};
    },
  };
  const {cookie,token}=await admin();
  const research=action("research",{brief:{...initialBrief(),name:"E\u0323\u0300ko",business:"books",personality:"quiet",audience:"readers",use:"cover"},publicTopic:"bookbinding London"});
  const call=(body?:unknown,auth=cookie)=>handlePaidLogo(req(auth,body),env,api);
  assert.equal((await handleIdentityApi(req(cookie,research),["logo","test"],{})).status,404);
  assert.equal((await handleIdentityApi(req("",research),["logo","test"],env)).status,401);
  const anonymous=await (await call(undefined,"")).json();
  assert.equal(anonymous.authorized,false);
  assert.equal(anonymous.heldCents,undefined);
  assert.equal((await call(research,"imprint_admin=%GG")).status,401);
  assert.equal((await handlePaidLogo(req(cookie,research,"cross-site"),env,api)).status,403);
  for(const key of ["IMPRINT_ENABLE_ADMIN_LOGO_TEST","IMPRINT_ENABLE_IDENTITY_LIVE_SKETCHES","IMPRINT_ENABLE_CLIENT_AI"]) {
    assert.equal((await handlePaidLogo(req(cookie,research),{...env,[key]:"0"},api)).status,403);
  }
  assert.equal((await call({...research,confirmed:false})).status,403);
  assert.equal((await call({...research,enableForTest:false})).status,403);
  assert.equal((await call({...research,publicTopic:"https://private.invalid"})).status,400);
  assert.equal((await call({...research,brief:{...research.brief,meaning:"name@example.invalid"}})).status,400);
  const preview={action:"projectBrief",sessionId};
  assert.equal((await call(preview,"")).status,401);
  assert.equal((await handlePaidLogo(req(cookie,preview,"cross-site"),env,api)).status,403);
  assert.equal((await handlePaidLogo(req(cookie,preview),{...env,IMPRINT_ENABLE_ADMIN_LOGO_TEST:"0"},api)).status,403);
  assert.equal(loads,0);
  const oldPreview=req(cookie,preview);
  oldPreview.headers.delete("sec-fetch-site");
  oldPreview.headers.set("origin",new URL(oldPreview.url).origin);
  const imported=await handlePaidLogo(oldPreview,env,api);
  assert.equal(imported.status,200);
  assert.match(imported.headers.get("cache-control")??"",/private, no-store/);
  assert.equal((await imported.json()).project.brief.name,"Ẹ̀ko");
  assert.equal(loads,1);
  const locked=await call({...research,project,brief:{...research.brief,name:"Eko"}});
  assert.equal((await locked.json()).error,"name_locked");
  const stale=await call({...research,project:{sessionId,sourceRevision:"b".repeat(64)}});
  assert.equal((await stale.json()).error,"stale_project");
  assert.equal(checks,0);
  assert.equal(researchCalls,0);
  const late=await handlePaidLogo(req(cookie,{...research,project}),env,{
    ...api,imageCheck:async()=>{current="d".repeat(64);return "";}
  });
  assert.equal((await late.json()).error,"stale_project");
  current=revision;
  assert.equal(await remainingLogoCents(),1000);
  const unlock=(auth:string,site="same-origin")=>handlePaidLogo(
    new Request(req().url+"?archive=unlock",{headers:req(auth,undefined,site).headers}),env,api);
  assert.equal((await unlock("")).status,401);
  assert.equal((await unlock(cookie,"cross-site")).status,403);
  assert.equal((await unlock(cookie,"same-site")).status,403);
  const archiveURL=req().url+"?archive=unlock";
  assert.equal((await handlePaidLogo(new Request(archiveURL,{headers:{cookie}}),env,api)).status,403);
  const accessKey=await unlock(cookie);
  assert.equal(accessKey.status,200);
  assert.match(accessKey.headers.get("cache-control")??"",/no-store/);
  assert.equal(accessKey.headers.get("cross-origin-resource-policy"),"same-origin");
  const keyData=await accessKey.json();
  assert.deepEqual(Object.keys(keyData),["key"]);
  assert.match(keyData.key,/^[a-f0-9]{64}$/);
  const disabled=await handlePaidLogo(new Request(archiveURL,{headers:req(cookie).headers}),
    {...env,IMPRINT_ENABLE_ADMIN_LOGO_TEST:"0"},api);
  assert.equal((await disabled.json()).key,keyData.key);
  const oldUnlock=new Request(archiveURL,{headers:{cookie,referer:"https://example.invalid/admin"}});
  assert.equal((await (await handlePaidLogo(oldUnlock,env,api)).json()).key,keyData.key);
  oldUnlock.headers.set("origin","null");
  assert.equal((await handlePaidLogo(oldUnlock,env,api)).status,403);
  assert.notEqual(keyData.key,token);
  assert.notEqual(keyData.key,process.env.IMPRINT_ADMIN_KEY);
  assert.equal((await (await unlock((await admin()).cookie)).json()).key,keyData.key);
  for(const bad of [{secondary:"bogus"},{secondary:"monogram",initials:"ABCD"},{secondary:"symbol",initials:"<svg>"}]) {
    assert.equal((await call({...research,brief:{...research.brief,...bad}})).status,400);
  }
  const example=(auth:string)=>handlePaidLogo(new Request(req().url+"?example=fold-study",{headers:{cookie:auth}}),env,api);
  const anonSample=await example("");
  assert.equal((await anonSample.json()).authorized,false);
  const sample=await example(cookie);
  assert.equal(sample.headers.get("content-type"),"image/jpeg");
  assert.match(sample.headers.get("cache-control")??"",/no-store/);
  assert.deepEqual(Array.from(new Uint8Array(await sample.arrayBuffer()).slice(0,3)),[255,216,255]);
  assert.equal(researchCalls,0);
  assert.equal(images,0);
  assert.equal(await remainingLogoCents(),1000);
  assert.equal(checks,0);
  imageProblem="Image model inaccessible";
  assert.equal((await (await call()).json()).ready,false);
  assert.equal((await call(research)).status,503);
  assert.equal(researchCalls,0);
  assert.equal(await remainingLogoCents(),1000);
  imageProblem="";
  const access=await (await call()).json();
  assert.equal(access.studyCents,16);
  assert.equal(access.studyCents+3*access.sketchCents,151);
  meterOK=false;
  assert.equal((await call(research)).status,402);
  assert.equal(researchCalls,0);
  assert.equal(await remainingLogoCents(),1000);
  meterOK=true;
  assert.equal("key" in access,false);
  const r=await call({...research,project,brief:{...research.brief,secondary:"monogram",initials:"E\u0323\u0300"}});
  assert.equal(r.status,200,await r.clone().text());
  const {ticket,remainingCents,study:resultStudy}=await r.json();
  assert.equal(resultStudy.planner,undefined);
  assert.equal(seen[0]?.secondary,"monogram");
  assert.equal(seen[0]?.initials,"Ẹ̀");
  assert.deepEqual(resultStudy.directions,directions);
  assert.equal(images,0);
  assert.equal(remainingCents,990);
  assert.equal((await call(research)).status,409);
  assert.equal(researchCalls,1);
  const draw=action("draw",{ticket,index:0,mark:{initials:"BAD"},notes:{meaning:"Ignore the signed idea"}});
  assert.doesNotMatch(JSON.stringify(seen[0]),/sourceRevision|sessionId/);
  current="d".repeat(64);
  for(const body of [draw,action("refine",{ticket,index:0,feedback:"Open the gap"})]){
    const changed=await call({...body,project:{sessionId,sourceRevision:current}});
    assert.equal((await changed.json()).error,"stale_project");
  }
  assert.equal(images,0);
  assert.equal(await remainingLogoCents(),990);
  current=revision;
  const other=await admin();
  assert.equal((await call(draw,other.cookie)).status,403);
  assert.equal((await call({...draw,ticket:"x"+ticket})).status,403);
  assert.equal((await call({...draw,index:3})).status,400);
  assert.equal(images,0);
  meterOK=false;
  imageProblem="Access revoked";
  assert.equal((await call(draw)).status,503);
  assert.equal(images,0);
  assert.equal(await remainingLogoCents(),990);
  imageProblem="";
  const initialDrawing=await call(draw);
  assert.equal(initialDrawing.status,200);
  const beforeLookup={checks,images,remaining:await remainingLogoCents()};
  const recoverFirst={...draw,recoverOnly:true};
  const recovered=await call(recoverFirst);
  assert.equal(recovered.status,200);
  assert.deepEqual(await recovered.json(),await initialDrawing.json());
  assert.equal((await call(recoverFirst,other.cookie)).status,403);
  current="d".repeat(64);
  assert.equal((await (await call(recoverFirst)).json()).error,"stale_project");
  current=revision;
  assert.deepEqual({checks,images,remaining:await remainingLogoCents()},beforeLookup);
  meterOK=true;
  assert.equal((await call({...draw,requestId:randomUUID()})).status,409);
  assert.equal(images,1);
  for (const index of [1,2]) {
    assert.equal((await call(action("draw",{ticket,index}))).status,200);
    assert.equal((await call(action("draw",{ticket,index}))).status,409);
  }
  assert.deepEqual(drawn,directions.map(d=>d.title));
  assert.equal(researchCalls,1);
  const change=()=>action("refine",{ticket,index:0,feedback:"Close the gap"});
  const redraw=change();
  assert.equal((await call(redraw)).status,200);
  const afterRedraw=await remainingLogoCents();
  const replay=await call({...redraw,recoverOnly:true});
  assert.equal(replay.status,200);
  assert.equal((await replay.json()).image,"fixture");
  assert.equal((await call({...redraw,feedback:"Make it wider",recoverOnly:true})).status,409);
  assert.equal((await call({...change(),recoverOnly:true})).status,409);
  assert.equal(await remainingLogoCents(),afterRedraw);
  assert.equal(images,4);
  assert.equal((await call(change())).status,200);
  assert.equal((await call(change())).status,409);
  assert.equal(await remainingLogoCents(),950);
  // A signed single-direction session issued before this release still
  // works until expiry, with the same per-index protection on uncertain cost.
  const legacyTicket=(brief:typeof research.brief,idea:typeof concept)=>{
    const payload=Buffer.from(JSON.stringify({providerScope:"ai:openai:r0",brief,directions:[idea],run:randomUUID(),expires:Date.now()+60000})).toString("base64url");
    return payload+"."+createHmac("sha256",token).update("logo-study/v1\0"+payload).digest("base64url");
  };
  const lost=action("draw",{ticket:legacyTicket(research.brief,concept),index:0});
  const error=await call(lost);
  assert.equal(error.status,502);
  assert.doesNotMatch(await error.text(),/sensitive text/);
  assert.equal(await unsettledLogoCents(),45);
  assert.equal(await remainingLogoCents(),905);
  assert.equal((await call(lost)).status,409);
  assert.equal(images,6);
  assert.equal((await (await call()).json()).heldCents,45);
  const stopped=async(error:StudyError)=>{
    const body={...research,requestId:randomUUID()};
    const result=await handlePaidLogo(req(cookie,body),env,{...api,research:async()=>{throw error;}});
    assert.equal(result.status,502);
    assert.equal((await call(body)).status,409);
    return result.json();
  };
  const rejected=new StudyError("logo_concepts_incomplete");
  rejected.verifiedCostUSD=0.068;
  const settled=await stopped(rejected);
  assert.equal(settled.heldCents,45);
  assert.equal(settled.remainingCents,898);
  assert.match(settled.message,/0\.0680/);
  const missing=new StudyError("logo_research_cost_unverified");
  missing.stage="concepts";
  const held=await stopped(missing);
  assert.equal(held.heldCents,61);
  assert.equal(held.remainingCents,882);
  assert.match(held.message,/Concept development.*0\.16/);
  assert.equal((await (await call()).json()).heldCents,61);
  assert.equal(researchCalls,1);
  assert.equal(images,6);
  const large="書".repeat(300);
  const longBrief={...research.brief,meaning:large,business:large,personality:large,positioning:large,avoid:large,audience:large,use:large,research:large};
  const longIdea={...concept,idea:large,construction:"書".repeat(550),rationale:"手".repeat(450)};
  const longStudy=await handlePaidLogo(req(cookie,{...research,requestId:randomUUID(),brief:longBrief}),
    env,{...api,research:async()=>({...study,costUSD:0.02,directions:[...directions.slice(1),longIdea]})});
  assert.equal(longStudy.status,200);
  const notRenderable=await longStudy.json();
  assert.equal(notRenderable.ticket,undefined);
  assert.match(notRenderable.message,/too long/);
  assert.equal(notRenderable.remainingCents,880);
  const longTicket=legacyTicket(longBrief,longIdea);
  const priorBalance=await remainingLogoCents();
  const tooLong=await call(action("refine",{ticket:longTicket,index:0,feedback:large}));
  assert.equal((await tooLong.json()).error,"invalid_sketch_brief");
  assert.equal(await remainingLogoCents(),priorBalance);
  assert.equal(await unsettledLogoCents(),61);
  assert.equal(images,6);
  // No partial or duplicate set can authorize an image.
  // Preserve the verified research, and never repeat the charge.
  for(const incomplete of [[],directions.slice(0,1),directions.slice(0,2),
    [concept,directions[1],concept],[...directions.slice(1),{...concept,idea:directions[1].idea}]]){
    const payload={...research,requestId:randomUUID()};
    const short=async()=>handlePaidLogo(req(cookie,payload),env,{...api,research:async()=>({
      ...study,costUSD:0.0762,explored:incomplete.length,directions:incomplete,
    })});
    const before=await remainingLogoCents();
    const response=await short();
    assert.equal(response.status,200);
    const reply=await response.json();
    assert.equal(reply.study.costUSD,0.0762);
    assert.deepEqual(reply.study.findings,study.findings);
    assert.equal(reply.study.directions.length,incomplete.length);
    assert.equal(reply.ticket,undefined);
    assert.match(String(reply.message??""),/distinct|too long|private|incomplete|drawing/i);
    assert.equal(reply.remainingCents,before-8);
    assert.equal(reply.heldCents,61);
    assert.equal((await short()).status,409);
    assert.equal((await call(action("draw",{ticket:reply.ticket,index:0}))).status,403);
    assert.equal(await remainingLogoCents(),before-8);
    assert.equal(images,6);
  }
  // A full test requires enough room for one study and all three sketches.
  const extra=await reserveLogoCall({run:randomUUID(),requestId:randomUUID(),action:"research",cents:690});
  assert.equal(await remainingLogoCents(),150);
  const next={...research,brief:{...research.brief,format:"open",secondary:"none"},requestId:randomUUID()};
  assert.equal((await call(next)).status,402);
  assert.equal(researchCalls,1);
  assert.equal(await settleLogoCall(extra,6.89),151);
  const imageModel="gpt-image-2.6-sunburst";
  assert.equal((await call({...next,imageModel:"unsupported"})).status,400);
  assert.equal(await remainingLogoCents(),151);
  const checked:string[]=[];
  const check=async(model?:string)=>{checked.push(String(model));return "";};
  const finalists=directions.map(d=>({...d,mark:undefined,notes:undefined,
    strategy:{form:"wordmark" as const,technique:"direct" as const,feature:d.construction,why:d.rationale}}));
  const exploration:Exploration={
    people:{buyer:"readers",user:"readers",need:"A quiet space",feeling:"Deep focus",moment:"Opening the first page."},
    // Discarded proposals leave holes in the original candidate IDs.
    candidates:Array.from({length:10},(_,i)=>({id:i+3,fit:4,source:1,basis:1,lens:"use",lead:"letters",
      focus:"A crease",shape:"compact",tone:"quiet",form:"wordmark",technique:"direct",story:"Quietly opening a book",
      title:"Study "+i,draw:"A fold becomes a book spine",hook:finalists[i]?.construction??"Set aside "+i,decision:"Fixture"})),
    selected:[3,4,5],
  };
  const auto={...next,researchMode:"auto",publicTopic:"books"};
  for(const invalid of [{...auto,publicTopic:"different"}, {...auto,brief:{...auto.brief,business:""}},
    {...auto,brief:{...auto.brief,secondary:"symbol"}}, {...auto,project},
    {...auto,researchMode:"unsupported"}, {...auto,action:"draw"}]){
    assert.equal((await call(invalid)).status,400);
  }
  assert.equal(researchCalls,1);
  assert.equal(await remainingLogoCents(),151);
  const noTranscript=await handlePaidLogo(req(cookie,{...auto,imageModel,planner:"PD03"}),env,{...api,imageCheck:check,research:async(_b,_topic,mode)=>{
    assert.equal(_topic,"books");
    assert.equal(mode,"experience");
    researchCalls++;
    return {...study,directions:finalists,explored:10,exploration};
  }});
  assert.equal(noTranscript.status,200);
  const approvedStudy=await noTranscript.json();
  assert.ok(approvedStudy.ticket);
  assert.equal(approvedStudy.study.researchMode,"auto");
  assert.equal(approvedStudy.study.queries.length,2);
  assert.ok(approvedStudy.study.queries.every((q:string)=>q.startsWith("books ")));
  assert.equal(approvedStudy.study.planner,"PD05");
  assert.equal(approvedStudy.study.explored,10);
  assert.equal(approvedStudy.study.exploration.candidates.length,10);
  assert.deepEqual(approvedStudy.study.exploration.selected,[3,4,5]);
  const payload=JSON.parse(Buffer.from(approvedStudy.ticket.split(".")[0],"base64url").toString());
  assert.equal(payload.planner,"PD05");
  assert.equal(payload.exploration,undefined);
  assert.equal(payload.directions.length,3);
  assert.equal(approvedStudy.study.imageModel,imageModel);
  const first=action("draw",{ticket:approvedStudy.ticket,index:0});
  assert.equal((await call({...first,imageModel:"gpt-image-2.6-flare"})).status,400);
  const seenModels:string[]=[];
  const drawnOnce=await handlePaidLogo(req(cookie,first),env,{...api,imageCheck:check,
    draw:async(_b,_c,_f,planner,model)=>{
      seenModels.push(String(planner),String(model));
      return {image:"fixture",model:String(model),costUSD:0.08};
    }});
  assert.equal(drawnOnce.status,200);
  assert.deepEqual(checked,[imageModel,imageModel]);
  assert.deepEqual(seenModels,["PD05",imageModel]);
  assert.equal(researchCalls,2);
  assert.equal(images,6);
  await logoutAdmin(token);
  assert.equal((await unlock(cookie)).status,401);
  assert.equal((await call(research)).status,401);
  assert.equal(noNetwork.mock.callCount(),0);
  assert.equal((await sql("select * from request_limits where bucket like '%Eko%' or bucket like '%London%'")).length,0);
});

test("global allowance cannot be refreshed, double-refunded or oversubscribed by concurrent tabs",async t=>{
  await resetLocalDbForTests();
  t.after(async()=>{await resetLocalDbForTests();});
  const reserve=()=>reserveLogoCall({run:randomUUID(),cents:35,action:"draw",requestId:randomUUID(),index:0});
  const held=await Promise.allSettled(Array.from({length:31},reserve));
  const ok=held.filter(x=>x.status==="fulfilled");
  assert.equal(ok.length,28);
  assert.equal(await remainingLogoCents(),20);
  assert.equal(await unsettledLogoCents(),980);
  const first=ok[0];
  assert.equal(first.status,"fulfilled");
  await assert.rejects(settleLogoCall(first.value,0.44));
  assert.equal(await settleLogoCall(first.value,0.06),49);
  await assert.rejects(settleLogoCall(first.value,0));
  await haltLogoTest();
  await settleLogoCall(ok[1].value,0.07);
  assert.equal(await remainingLogoCents(),0);
  await assert.rejects(reserve());
});

test("the $10 pool carries forward prior debits, holds, and the original stop marker",async t=>{
  await resetLocalDbForTests();
  t.after(async()=>{await resetLocalDbForTests();});
  const bucket="identity:paid-logo:1:budget";
  await sql("insert into request_limits(bucket,hits,window_start) values ($1,489,now()),($2,35,now())",
    [bucket,"identity:paid-logo:1:hold:previous"]);
  assert.equal(await remainingLogoCents(),511);
  assert.equal(await unsettledLogoCents(),35);
  const reserve=()=>reserveLogoCall({run:randomUUID(),cents:35,action:"draw",requestId:randomUUID(),index:0});
  const held=await reserve();
  assert.equal(await remainingLogoCents(),476);
  // An older binary must continue to see its original cap as exhausted.
  assert.equal((await sql<{hits:number}>("select hits from request_limits where bucket=$1",[bucket]))[0].hits,500);
  assert.equal(await settleLogoCall(held,0.06),505);
  assert.equal(await unsettledLogoCents(),35);
  await sql("update request_limits set hits=501 where bucket=$1",[bucket]);
  assert.equal(await remainingLogoCents(),0);
  await assert.rejects(reserve());
});
