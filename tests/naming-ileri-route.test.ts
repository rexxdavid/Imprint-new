import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {initialMemory,AVA_MODEL} from "../src/lib/ava-supervisor";
import {avaConsentScopes} from "../src/lib/ava-provider-consent";
import {defaultAISettings} from "../src/lib/ai-settings";
import {ensureState,setGrant} from "../src/lib/ava-store";
import {resetLocalDbForTests,sql} from "../src/lib/db";
import {sha256} from "../src/lib/http";
import {loadClientLogoProject} from "../src/lib/identity-engine/logo-project";
import {readSharedBrief} from "../src/lib/shared-brief-store";
import {handleNaming,adminNaming} from "../src/lib/naming-api";
import {blank} from "../src/lib/naming-state";
import {createLink,createSession} from "../src/lib/sessions";
import {add,generatorBuckets,namingSamples} from "./naming-fixtures";
import type {NamingView} from "../src/lib/naming-types";

// Exercise the production queue, consent checks, research adapters, ledger,
// model validation, editorial gate and final selection on disposable Postgres.
// Only outbound HTTP is simulated, with no real credential or network path.
for(const minimal of [true,false])test("Ìlérí · "+(minimal?"the essentials-only brief":"the full brief")+" publishes ten researched candidates and saves a finalist",async t=>{
  assert.equal(process.env.NODE_ENV,"production");
  await resetLocalDbForTests();
  await sql("select 1");
  t.after(()=>resetLocalDbForTests());
  const markers={
    IMPRINT_ADMIN_KEY:randomUUID(),IMPRINT_AVA_QA:"1",IMPRINT_ACCEPTANCE_SYNTHETIC:"1",GITHUB_ACTIONS:"true",
    IMPRINT_OPENROUTER_API_KEY:"e441-fixture-only",OPENAI_API_KEY:"openai-fixture-only",IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_REALTIME_SEMANTIC:"1",
    IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",IMPRINT_OPENROUTER_MODELS:AVA_MODEL,
    IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention",FIRECRAWL_API_KEY:"fixture-only",
    DATABASE_URL:"postgresql://127.0.0.1/ava_qa",DATABASE_URL_UNPOOLED:"postgresql://127.0.0.1/ava_qa",
  };
  const saved=Object.entries(markers).map(([k])=>[k,process.env[k]] as const);
  t.after(()=>{for(const [k,v] of saved){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
  Object.assign(process.env,markers);
  const queries:string[]=[],jobs:string[]=[];
  t.mock.method(globalThis,"fetch",async (url:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body));
    if(String(url)==="https://api.firecrawl.dev/v2/search"){
      const q=String(body.query);queries.push(q);
      const web=q.startsWith('"')?[]:[{title:"Amber Field",url:"https://example.com/reference-"+queries.length,
        description:"A local skincare brand in Lagos."}];
      return Response.json({success:true,data:{web}});
    }
    assert.equal(String(url),"https://api.openai.com/v1/chat/completions");
    const system=body.messages[0].content;
    const data=JSON.parse(body.messages[1].content);
    const names:{name:string}[]=data.names;
    const role=!names?"generator":system.includes("independent naming director")?"director":"writer";
    jobs.push(role);
    const value=role==="generator"?{
      opening:"Try a daily ritual.",analogues:[{source:2,interpretation:"A private moment."},{source:3,interpretation:"Packaging by hand."}],
      buckets:generatorBuckets(["Ìlérí",...namingSamples.slice(1)])}:
      role==="director"?{reviews:names.map(({name})=>({name,scores:name==="Ìlérí"?[10,10,10,10,10]:[9,8,9,8,8],read:"A light sound",
        sentence:"I asked for "+name+" today.",tradeoff:"Check spelling with a fluent speaker."}))}:
      {cards:names.map(({name})=>({name,pronunciation:name,origin:"A creative proposal",meaning:"An association",
        idea:"A fresh start",story:"Imagine someone mentioning "+name+" to a friend.",why:"Easy to say at the counter.",
        tagline:"Begin here",sentence:"Please bring "+name+".",risk:"Check local meanings."}))};
    assert.equal(body.model,role==="director"?"gpt-5.4":"gpt-4.1");
    return Response.json({model:body.model,provider:"OpenAI",usage:{cost:.02,prompt_tokens:180,completion_tokens:200},
      choices:[{finish_reason:"stop",message:{content:JSON.stringify(value)}}]});
  });
  const link=await createLink("E441 fictional naming");
  const session=await createSession({name:"Fictional Tola",email:"tola@example.invalid",mode:"write",linkCode:link.code});
  assert.ok(session);
  const {token}=session;
  const [{id}]=await sql<{id:string}>("select id from sessions where resume_token_hash=$1",[sha256(token)]);
  const memory={...initialMemory(),range:{heroes:["Body oils","shea-baobab balms"],proposals:[]},startingFromScratch:true,done:true,focus:"",question:""};
  add(memory,"offer","confirmed","We sell body oils.");
  add(memory,"offer","confirmed","We also offer shea-baobab balms.");
  add(memory,"audience","confirmed","Women with dry skin");
  add(memory,"difference","confirmed","We wrap amber apothecary glass in raw linen.");
  if(!minimal){
    add(memory,"launch","confirmed","We launch in Lagos.");
    add(memory,"price","confirmed","₦18,000–₦28,000");
  }
  add(memory,"naming","confirmed","Please find a new name with Yorùbá roots.");
  await ensureState(id,memory);
  await sql("update sessions set semantic_consent=true,semantic_consent_revision=1 where id=$1",[id]);
  await setGrant(id,1,false,true,null,true,avaConsentScopes(defaultAISettings()).providerScope);
  async function request(body?:object){
    const response=await handleNaming(new Request("https://example.invalid/api/sessions/current/ava/naming",body?
      {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{}),token,{trusted:true,id:"fixture"});
    return {status:response.status,view:await response.json() as NamingView&{error?:string}};
  }
  const {view}=await request();
  assert.equal(view.providers?.search,"Firecrawl");
  const start={action:"start",approval:true,consent:true,mode:"cultural",language:"Yorùbá",grant:view.providers.grant,
    revision:view.revision,include:view.fields.map((_,i)=>i),
    preferences:{target:"business",styles:["Minimalist"],freedom:"inspired",notes:"Keep the accents"},
    scope:minimal?{...blank(),subcategory:"Skincare",priceUnset:true,avoid:"Glow"}:{...blank(),subcategory:"Skincare",businessModel:"Direct sales",market:"Lagos",price:"Premium",job:"Daily body care",
      channels:"Boutiques",character:"Warm",avoid:"Glow"}};
  delete process.env.FIRECRAWL_API_KEY;
  assert.equal((await request(start)).view.error,"firecrawl_key_missing");
  assert.equal(queries.length+jobs.length,0);
  process.env.FIRECRAWL_API_KEY=markers.FIRECRAWL_API_KEY;
  const partial={...start,include:start.include.filter(i=>i!==view.fields.lastIndexOf("offer"))};
  assert.equal((await request(partial)).view.error,"lead_offers_required");
  assert.equal(queries.length+jobs.length,0);
  const accepted=await request(start);
  assert.equal(accepted.status,200,accepted.view.error);
  assert.ok(accepted.view.progress);
  assert.equal((await request(start)).status,409);
  let finished=accepted.view;
  for(let i=0;i<200&&finished.progress;i++){
    await new Promise(resolve=>setTimeout(resolve,30));
    finished=(await request()).view;
  }
  const round=finished.rounds?.cultural;
  assert.equal(round?.ideas.length,10,JSON.stringify([finished.issue,jobs,queries.length]));
  assert.equal(round.ideas[0].name,"Ìlérí");
  assert.deepEqual(jobs,["generator","director","writer","writer"]);
  for(const idea of round.ideas){
    assert.ok(idea.say&&idea.why&&idea.quote&&idea.screening?.length);
    assert.equal(queries.filter(q=>q===JSON.stringify(idea.name)||q.startsWith(JSON.stringify(idea.name)+' ')).length,4);
  }
  assert.ok(!queries.some(q=>/Tola|glass|linen|Glow|@/.test(q)));
  if(minimal){
    assert.equal(round.scope.market,"");
    assert.equal(round.scope.job,"");
    assert.equal(round.scope.businessModel,"");
    assert.doesNotMatch(queries.join("\n"),/Lagos|Bristol|TBD|undefined|unknown|not applicable|undecided|  /i);
    assert.doesNotMatch(JSON.stringify(round.sources),/Local market/);
    assert.doesNotMatch(JSON.stringify(round.ideas),/No obvious local meaning/);
  }
  const selected=await request({revision:finished.revision,mode:"cultural",action:"confirm",index:0});
  assert.equal(selected.status,200,selected.view.error);
  assert.deepEqual((await request()).view.finalist,{mode:"cultural",index:0});
  const shared=await readSharedBrief(sql,id);
  assert.deepEqual(shared?.range,memory.range);
  assert.equal(shared?.naming?.name,"Ìlérí");
  assert.equal(shared?.naming?.culture,"Yorùbá");
  assert.equal(shared?.research?.find(d=>d.stage==="naming")?.status,"completed");
  if(minimal){
    assert.equal(shared?.research?.find(d=>d.stage==="naming")?.scope,"Skincare");
    assert.deepEqual(shared?.naming?.search,{category:"Skincare",market:"",job:"",price:null});
  }
  const identity=await loadClientLogoProject(token);
  for(const hero of memory.range.heroes){
    assert.ok(identity.brief.business.toLowerCase().includes(hero.toLowerCase()),identity.brief.business);
    assert.ok(identity.storyFacts?.offer?.toLowerCase().includes(hero.toLowerCase()),identity.storyFacts?.offer);
  }
  const {costs}=await (await adminNaming(id)).json();
  assert.equal(costs.length,1);
  assert.equal(costs[0].status,"complete");
  assert.ok(costs[0].reservedCents<=216);
  t.diagnostic(JSON.stringify({ideas:round.ideas.length,simulatedQueries:queries.length,simulatedJobs:jobs,heldCents:costs[0].reservedCents}));
});
