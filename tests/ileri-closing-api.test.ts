import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import assert from "node:assert/strict";
import test from "node:test";
import {handleAva} from "../src/lib/ava-api";
import {ensureState,setGrant} from "../src/lib/ava-store";
import {initialMemory,type AvaMemory} from "../src/lib/ava-supervisor";
import {resetLocalDbForTests,sql} from "../src/lib/db";
import {sha256} from "../src/lib/http";
import {createLink,createSession} from "../src/lib/sessions";
import {readSharedBrief} from "../src/lib/shared-brief-store";
import {closingReadiness} from "../src/lib/ava-closing-review";
import {add} from "./naming-fixtures";

test("Ìlérí • repeated Closing Review saves use current consent, reject stale tabs and preserve prior answers",async t=>{
  // Initialize the in-memory PostgreSQL instance before setting the same
  // fictional eligibility markers used by the local strategy tests.
  await resetLocalDbForTests();
  await sql("select 1");
  const env=process.env;
  t.after(async()=>{process.env=env;await resetLocalDbForTests();});
  process.env={NODE_ENV:"production",IMPRINT_AVA_QA:"1",IMPRINT_STRATEGY_ENABLED:"0",
    DATABASE_URL:"postgresql://imprint-qa-db/imprint_qa",DATABASE_URL_UNPOOLED:"postgresql://imprint-qa-db/imprint_qa"};
  const http=t.mock.method(globalThis,"fetch",async()=>{throw new Error("offline closing review");});
  const link=await createLink("E441 fictional skincare");
  const session=await createSession({name:"Fictional Skincare",email:"skincare@example.invalid",mode:"write",linkCode:link.code});
  assert.ok(session);
  const [{id}]=await sql<{id:string}>("select id from sessions where resume_token_hash=$1",[sha256(session.token)]);
  const m:AvaMemory={...initialMemory(),done:true,question:"",focus:"",startingFromScratch:true,
    pacing:{reason:"deadline",remainingSeconds:0,nextSeconds:40,deferredField:"offer"}};
  add(m,"brand","confirmed","Ìlérí is a skincare business.");
  add(m,"launch","confirmed","Port Harcourt");
  await ensureState(id,m);
  await sql("update sessions set semantic_consent=true,semantic_consent_revision=1 where id=$1",[id]);
  await setGrant(id,1,false,true,null,true,(await runtimeAvaConsentScopes()).providerScope);
  const call=async(revision?:number,values?:Record<string,string>,range?:unknown)=>{
    const request=new Request("https://example.invalid/api/sessions/current/ava",values||range?{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify(values?
        {revision,action:"topup",confirm:true,answers:Object.entries(values).map(([field,answer])=>({field,answer}))}:
        {revision,action:"range",confirm:true,range}),
    }:{});
    const response=await handleAva(request,session.token,{id:"fictional",trusted:true},false);
    return {status:response.status,...await response.json()};
  };
  const {state:start}=await call();
  const first=await call(start.revision,{offer:"Body oils and shea-baobab balms",audience:"contact@example.invalid"});
  assert.equal(first.status,200,first.error);
  assert.equal(first.state.memory.topUp.length,1);
  assert.ok(closingReadiness(first.state.memory).missing.includes("audience"));
  assert.ok(!JSON.stringify(first).includes("contact@"));
  assert.equal((await call(start.revision,{launch:"Calabar"})).error,"stale_revision");
  const second=await call(first.state.revision,{audience:"Women with dry skin",difference:"We use amber glass and raw linen."});
  assert.equal(second.status,200,second.error);
  const third=await call(second.state.revision,{launch:"Lagos"});
  assert.equal(third.status,200,third.error);
  const {state:restored}=await call();
  assert.equal(restored.revision,start.revision+3);
  assert.equal(restored.closing,undefined);
  const metrics=closingReadiness(restored.memory);
  assert.deepEqual(metrics.missing,[]);
  t.diagnostic(JSON.stringify({fixture:"Ileri",before:metrics.before,after:metrics.after,missing:metrics.missing}));
  assert.deepEqual(restored.memory.turns,start.memory.turns);
  assert.deepEqual(restored.receipts,[]);
  assert.equal(restored.memory.pacing.remainingSeconds,0);
  const brief=await readSharedBrief(sql,id);
  assert.equal(brief?.interview,restored.revision);
  assert.match(brief!.foundation.evidence.join(" "),/Lagos/);
  assert.doesNotMatch(brief!.foundation.evidence.join(" "),/Port Harcourt|Calabar|contact@/);
  const range={heroes:["Body oils","shea-baobab balms"],proposals:[{name:"Hand balm",reason:"Extend the daily ritual",
    category:"Body care",priceLevel:"Same tier as body oils",materials:"Reuse amber glass and raw linen",story:"Draw on the balm ritual"}]};
  const guessed=await call(restored.revision,undefined,{...range,heroes:["Serum"]});
  assert.equal(guessed.error,"invalid_range");
  const result=await call(restored.revision,undefined,range);
  assert.equal(result.status,200,result.error);
  const readback=(await call()).state;
  assert.deepEqual(readback.memory.range,range);
  const withRange=await readSharedBrief(sql,id);
  assert.deepEqual(withRange?.range,range);
  assert.equal((await call(restored.revision,undefined,range)).error,"stale_revision");
  assert.ok(!JSON.stringify((await readSharedBrief(sql,id))?.foundation.evidence).includes("Hand balm"));
  const changed=await call(readback.revision,{offer:"We sell shea body creams."});
  assert.equal(changed.status,200,changed.error);
  assert.equal((await call()).state.memory.range,undefined);
  const latest=await readSharedBrief(sql,id);
  assert.equal(latest?.range,undefined);
  assert.equal(latest?.interview,changed.state.revision);
  assert.match(latest!.foundation.evidence.join(" "),/shea body creams/);
  const history=await sql<{payload:typeof latest}>("select payload from imprint_brief_versions where session_id=$1 order by revision",[id]);
  assert.equal(history.length,5);
  assert.deepEqual(history.at(-2)?.payload?.range,range);
  assert.deepEqual(history.at(-1)?.payload,latest);
  assert.ok(history.every(row=>!JSON.stringify(row.payload).includes("Calabar")));
  await sql("update sessions set semantic_consent=false,semantic_consent_revision=2 where id=$1",[id]);
  assert.equal((await call(changed.state.revision,{launch:"Abuja"})).error,"consent_required");
  assert.equal((await call(changed.state.revision,undefined,range)).error,"consent_required");
  assert.equal(http.mock.callCount(),0);
});
