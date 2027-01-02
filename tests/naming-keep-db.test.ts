import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {resetLocalDbForTests,sql,transaction} from "../src/lib/db";
import {createLink,createSession} from "../src/lib/sessions";
import {ensureState,setGrant} from "../src/lib/ava-store";
import {sha256} from "../src/lib/http";
import {saveExistingName} from "../src/lib/naming-api";
import {blank,fresh,namingInputs,type NamingState} from "../src/lib/naming-state";
import {readSharedBrief} from "../src/lib/shared-brief-store";
import {avaConsentScopes} from "../src/lib/ava-provider-consent";
import {defaultAISettings} from "../src/lib/ai-settings";
import {fixture} from "./naming-fixtures";

test("Explicit keep after failed Naming persists a current name decision and preserves explored history",async t=>{
  await resetLocalDbForTests();await sql("select 1");
  const markers:Record<string,string|undefined>={IMPRINT_ADMIN_KEY:randomUUID(),IMPRINT_AVA_CLIENT:undefined,IMPRINT_AVA_CLIENT_KEY:undefined,
    IMPRINT_AVA_QA:"1",IMPRINT_ACCEPTANCE_SYNTHETIC:"1",GITHUB_ACTIONS:"true",IMPRINT_OPENROUTER_API_KEY:"e441-fixture-only",
    IMPRINT_ENABLE_CLIENT_AI:"0",DATABASE_URL:"postgresql://127.0.0.1/ava_qa",DATABASE_URL_UNPOOLED:"postgresql://127.0.0.1/ava_qa"};
  const before=Object.fromEntries(Object.keys(markers).map(k=>[k,process.env[k]]));
  const apply=(values:Record<string,string|undefined>)=>Object.entries(values).forEach(([k,v])=>{if(v===undefined)delete process.env[k];else process.env[k]=v;});
  apply(markers);t.after(async()=>{apply(before);await resetLocalDbForTests();});
  const network=t.mock.method(globalThis,"fetch",async()=>{throw Error("No network in a keep-name confirmation");});
  const link=await createLink("E441 fictional keep after failure");
  const session=await createSession({name:"Fictional Founder",email:"founder@example.invalid",mode:"write",linkCode:link.code});
  assert.ok(session);
  const [{id}]=await sql<{id:string}>("select id from sessions where resume_token_hash=$1",[sha256(session.token)]);
  const {memory}=fixture();memory.coverage.find(r=>r.field==="offer")!.status="confirmed";
  memory.range={heroes:["small sachet"],proposals:[]};
  await ensureState(id,memory);
  await sql("update sessions set semantic_consent=true,semantic_consent_revision=1 where id=$1",[id]);
  await setGrant(id,1,false,true,null,true,avaConsentScopes(defaultAISettings()).providerScope);
  const [{revision}]=await sql<{revision:number}>("select (payload->>'revision')::int as revision from discovery_assessment_groups where session_id=$1 and evidence_key='ava:v1:state'",[id]);
  const state=fresh();state.issue="spend_limit";
  state.previous.push({run:"earlier-attempt",mode:"open",language:"",scope:blank(),evidence:namingInputs(memory).evidence,sources:[],
    plan:{hero:{subject:"",title:"",emphasis:"",scenario:"",art:"",palette:"clay"},groups:[],insight:"",crossover:""},ideas:[],saved:[],ratings:{}});
  await sql("insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload) values($1,'naming:v1:studio',3,$2::jsonb)",[id,JSON.stringify(state)]);
  await assert.rejects(transaction(()=>saveExistingName(session.token,{action:"keep",name:"Ìlérí",approval:true,revision:revision+1})),/stale_revision/);
  assert.equal(await transaction(()=>saveExistingName(session.token,{action:"keep",name:"Ìlérí",approval:true,revision})),"Ìlérí");
  const [{payload}]=await sql<{payload:NamingState}>("select payload from discovery_assessment_groups where session_id=$1 and evidence_key='naming:v1:studio'",[id]);
  assert.deepEqual(payload.keptName,{name:"Ìlérí",approval:true,epoch:1,interview:revision});
  assert.equal(payload.previous.length,1);assert.equal(payload.pending,undefined);assert.equal(payload.issue,undefined);
  const shared=await readSharedBrief(sql,id);
  assert.equal(shared?.naming?.name,"Ìlérí");assert.equal(shared?.naming?.route,"kept");
  assert.ok(shared?.naming?.selection.length);assert.equal(shared?.interview,revision);
  assert.equal(network.mock.callCount(),0);
});
