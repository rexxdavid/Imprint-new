import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import assert from "node:assert/strict";
import test from "node:test";
import {GET,POST} from "../app/api/identity/logo/studies/route";
import {ensureState,setGrant} from "../src/lib/ava-store";
import {resetLocalDbForTests,sql} from "../src/lib/db";
import {sha256} from "../src/lib/http";
import {createLink,createSession} from "../src/lib/sessions";
import {initialCase,capture} from "../src/lib/identity-engine/logo-case";
import {loadClientLogoProject} from "../src/lib/identity-engine/logo-project";
import {listFounderStudies,loadFounderStudy,saveFounderStudy} from "../src/lib/identity-engine/logo-study-client";
import {loadCase,saveCase} from "../src/lib/identity-engine/logo-case-store";
import {handleClientLogo} from "../src/lib/identity-engine/logo-test-api";
import {mockIndexedDB} from "./logo-indexeddb-fixture";
import {fixture} from "./naming-fixtures";

async function founder(label:string){
  const link=await createLink("E441 fictional "+label);
  const session=await createSession({name:"Fictional "+label,email:label+"@example.invalid",mode:"write",linkCode:link.code});
  assert.ok(session);
  const {token}=session;
  const [{id}]=await sql<{id:string}>("select id from sessions where resume_token_hash=$1",[sha256(token)]);
  const {memory}=fixture();
  memory.coverage.find(c=>c.field==="offer")!.status="confirmed";
  memory.materials={stage:"established",business:"Coffee",references:[],keep:"name",change:"",
    assets:[{kind:"name",note:"Ìlérí",disposition:"keep"}],uploads:[]};
  await ensureState(id,memory);
  await sql("update sessions set semantic_consent=true,semantic_consent_revision=1 where id=$1",[id]);
  await setGrant(id,1,false,true,null,true,(await runtimeAvaConsentScopes()).providerScope);
  return {id,client:{token,archiveScope:sha256("imprint/client-logo/archive-scope/v1\0"+id)}};
}
test("logo study migrations and founder recovery use isolated Postgres",async t=>{
  assert.equal(process.env.NODE_ENV,"production");
  await resetLocalDbForTests();
  await sql("select 1");
  const env=process.env;
  t.after(async()=>{process.env=env;await resetLocalDbForTests();});
  // The isolated PGlite connection has already opened. Mark only these
  // fictional interviews eligible. No outbound requests are allowed.
  process.env={...env,IMPRINT_AVA_QA:"1",IMPRINT_ENABLE_IDENTITY_SYSTEM:"1",IMPRINT_ADMIN_KEY:crypto.randomUUID(),
    GITHUB_ACTIONS:"true",IMPRINT_ACCEPTANCE_SYNTHETIC:"1",IMPRINT_OPENROUTER_API_KEY:"e441-fixture-only",
    DATABASE_URL:"postgresql://127.0.0.1/ava_qa",DATABASE_URL_UNPOOLED:"postgresql://127.0.0.1/ava_qa"};
  let offline=false,lostReceipt=false;
  const path="/api/identity/logo/studies",url="https://example.invalid"+path;
  t.mock.method(globalThis,"fetch",async (input:string,init:RequestInit)=>{
    if(offline&&init.method==="POST")throw Error("offline");
    const req=new Request("https://example.invalid"+input,init);
    req.headers.set("sec-fetch-site","same-origin");
    if(input==="/api/identity/logo/client?archive=unlock"&&init.method==="GET")return handleClientLogo(req,process.env);
    assert.equal(input.split("?")[0],path);
    const response=await (req.method==="POST"?POST(req):GET(req));
    if(lostReceipt&&init.method==="POST"&&response.ok)throw Error("response lost");
    return response;
  });
  const {client,id}=await founder("coffee");
  const {sessionId,...project}=await loadClientLogoProject(client.token);
  assert.equal(sessionId,id);
  const start=()=>capture(initialCase(project.brief,project.publicTopic,project),{},"Brief confirmed");
  const first=start();
  const headers={authorization:"Bearer "+client.token,"x-imprint-archive":client.archiveScope,
    "sec-fetch-site":"same-origin","content-type":"application/json"};
  await t.test("acknowledged writes are idempotent and recoverable without browser data",async()=>{
    assert.deepEqual(await listFounderStudies(client),{list:[],warning:""});
    lostReceipt=true;
    await assert.rejects(saveFounderStudy(first,client),/connection/);
    lostReceipt=false;
    const saved=await saveFounderStudy(first,client);
    assert.equal(saved.name,"Ìlérí");
    assert.equal(saved.revision,1);
    assert.ok(Date.parse(saved.updated));
    assert.deepEqual(await saveFounderStudy(first,client),saved);
    assert.deepEqual(await listFounderStudies(client),{list:[saved],warning:""});
    const restored=await loadFounderStudy(first.id,client);
    assert.deepEqual(restored.saved,saved);
    assert.deepEqual(restored.record,JSON.parse(JSON.stringify(first)));
  });
  await t.test("two tabs cannot overwrite one another, and earlier versions remain readable",async()=>{
    const updates=["A","B"].map(message=>capture(first,{message,book:{0:[{image:"data:image/png;base64,YQ==",model:"fixture",costUSD:0,at:first.updated}]}},"Saved "+message));
    const writes=await Promise.allSettled(updates.map(record=>saveFounderStudy(record,client)));
    assert.equal(writes.filter(w=>w.status==="fulfilled").length,1);
    const winner=writes.findIndex(w=>w.status==="fulfilled");
    await assert.rejects(saveFounderStudy(updates[1-winner],client),/newer version/);
    assert.deepEqual((await loadFounderStudy(first.id,client)).record,JSON.parse(JSON.stringify(updates[winner])));
    const earlier=await GET(new Request(url+"?id="+first.id+"&revision=1",{headers}));
    assert.equal(earlier.status,200);
    assert.deepEqual((await earlier.json()).record,JSON.parse(JSON.stringify(first)));
  });
  await t.test("original browser keeps its copy after interrupted import and retries without duplicates",async ctx=>{
    const {databases}=mockIndexedDB(ctx);
    const base=start();
    base.source!.sourceRevision="0".repeat(64);
    const old=capture(base,{message:"Original artwork"},"Old choice");
    // Exercise the actual encrypted pre-migration writer and archive-key route.
    await saveCase(base,client);
    await saveCase(old,client);
    const original=structuredClone(databases);
    offline=true;
    const pending=await listFounderStudies(client);
    assert.match(pending.warning,/could not be imported/i);
    assert.equal(pending.list.length,1);
    assert.equal((await loadCase(old.id,client)).message,"Original artwork");
    assert.deepEqual(databases,original);
    offline=false;
    const migrated=await listFounderStudies(client);
    assert.equal(migrated.warning,"");
    assert.equal(migrated.list.length,2);
    assert.deepEqual(await listFounderStudies(client),migrated);
    assert.deepEqual(databases,original);
    // Another browser has neither the encrypted record nor the key.
    databases.clear();
    assert.deepEqual(await listFounderStudies(client),migrated);
    const restored=await loadFounderStudy(old.id,client);
    assert.equal(restored.record.message,"Original artwork");
    assert.equal(restored.record.revision,2);
    await assert.rejects(saveFounderStudy(capture(old,{},"Wrong brief"),client),/newer version/);
    const rows=await sql("select revision from imprint_logo_studies where session_id=$1 and study_id=$2",[id,old.id]);
    assert.deepEqual(rows,[{revision:2}]);
  });
  await t.test("server rejects foreign owners, cross-site requests, credentials and unsafe archive data",async()=>{
    const other=await founder("other");
    assert.deepEqual(await listFounderStudies(other.client),{list:[],warning:""});
    await assert.rejects(loadFounderStudy(first.id,other.client));
    await assert.rejects(listFounderStudies({...other.client,archiveScope:client.archiveScope}),/interview/);
    await assert.rejects(saveFounderStudy(start(),other.client),/newer version/);
    assert.equal((await GET(new Request(url,{headers:{...headers,"sec-fetch-site":"cross-site"}}))).status,403);
    assert.equal((await GET(new Request(url,{headers:{"sec-fetch-site":"same-origin"}}))).status,401);
    for(const damage of [{sessionId:id},{ticket:"secret"},{clientStudy:false},{book:{0:[{image:"https://example.invalid/a.png"}]}}]){
      const body=JSON.stringify({record:{...start(),...damage},expected:0,importing:false});
      assert.equal((await POST(new Request(url,{headers,method:"POST",body}))).status,400);
    }
  });
  await t.test("the server accepts pending artwork but requires three different drawings for a new selection",async()=>{
    const directions=["Corner","Fold","Spine"].map(title=>({title,source:1,idea:"A "+title,rationale:"Small print",construction:"Draw a "+title}));
    const study={directions,findings:[],sources:[],costUSD:0,explored:3};
    const sketch=(base64:string)=>({image:"data:image/png;base64,"+base64,model:"fixture",costUSD:0,at:first.updated});
    const book={0:[sketch("YQ==")],1:[sketch("Yg==")]};
    const draft=capture(start(),{study,book},"Pending");
    const choice={index:1,version:0};
    // Submit raw records to verify server checks independently of the browser.
    const submit=(record:unknown)=>POST(new Request(url,{headers,method:"POST",
      body:JSON.stringify({record,expected:0,importing:false})}));
    const pending={...draft,revision:1};
    assert.equal((await submit({...pending,choice})).status,400);
    assert.equal((await submit({...pending,choice,book:{...book,2:book[0]}})).status,400);
    assert.equal((await submit(pending)).status,200);
    const filled=capture(pending,{choice,book:{...book,2:[sketch("Yw==")]}},"Selected");
    assert.equal((await saveFounderStudy(filled,client)).revision,2);
    assert.deepEqual((await loadFounderStudy(filled.id,client)).record.choice,choice);
  });
  await t.test("withdrawn consent blocks reads and writes",async()=>{
    await sql("update sessions set semantic_consent=false where id=$1",[id]);
    await assert.rejects(listFounderStudies(client),/consent/);
    await assert.rejects(loadFounderStudy(first.id,client),/consent/);
    await assert.rejects(saveFounderStudy(start(),client),/consent/);
  });
});
