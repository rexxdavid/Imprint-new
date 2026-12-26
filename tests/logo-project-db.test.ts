import assert from "node:assert/strict";
import test from "node:test";
import { ensureState, setGrant } from "../src/lib/ava-store";
import { resetLocalDbForTests, sql, transaction } from "../src/lib/db";
import { sha256 } from "../src/lib/http";
import { buildSharedIdentityContext } from "../src/lib/identity-engine/context";
import { LogoError } from "../src/lib/identity-engine/logo-engine";
import { loadLogoProject } from "../src/lib/identity-engine/logo-project";
import { createIdentityStore, freshIdentityState } from "../src/lib/identity-engine/store";
import { blank, changeNaming, fresh, namingInputs } from "../src/lib/naming-state";
import { createLink, createSession, setSemanticConsent } from "../src/lib/sessions";
import { fixture } from "./naming-fixtures";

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
    IMPRINT_AVA_CLIENT:undefined, IMPRINT_AVA_CLIENT_KEY:undefined, IMPRINT_AVA_QA:"1",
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
  await setGrant(id,1,false,true,null,true);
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

  await setSemanticConsent(session.token,false,"ava");
  await assert.rejects(loadLogoProject(id),rejected("consent_required"));
  assert.equal(network.mock.callCount(),0);
});
