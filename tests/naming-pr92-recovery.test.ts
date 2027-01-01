import test from "node:test";
import assert from "node:assert/strict";
import {namingSearch} from "../src/lib/naming-api";
import {createBudget} from "../src/lib/naming-engine/budget";
import {canConfirmExistingName} from "../src/lib/naming-access";
import {confirmedExistingName,fresh} from "../src/lib/naming-state";
import {runNaming,type RunContext} from "../src/lib/naming-engine/run";
import {fromReport} from "../src/lib/naming-engine/brief";
import {approval,fixture,generatorBuckets,namingSamples} from "./naming-fixtures";
import {failureLessons} from "../src/lib/naming-engine/techniques";
import {namingModel} from "../src/lib/naming-engine/model";
import {defaultAISettings} from "../src/lib/ai-settings";
import {resolveAIProvider} from "../src/lib/ai-provider";
import {keptName} from "../src/lib/identity-engine/logo-source";

test("Naming uses the selected OpenAI role model and never switches on provider failure",async t=>{
  const flags={IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_REALTIME_SEMANTIC:"1",IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",
    IMPRINT_OPENROUTER_MODELS:"openai/gpt-6.2-sol",IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention"};
  const before=Object.entries(flags).map(([k])=>[k,process.env[k]] as const);
  Object.assign(process.env,flags);
  t.after(()=>before.forEach(([k,v])=>{if(v===undefined)delete process.env[k];else process.env[k]=v;}));
  const urls:string[]=[];
  const model=namingModel({key:"router-is-not-a-fallback",resolve:role=>resolveAIProvider(role,{settings:defaultAISettings(),env:{NODE_ENV:"test",OPENAI_API_KEY:"openai-fixture"}}),
    send:async(url,init)=>{urls.push(String(url));assert.equal(JSON.parse(String(init?.body)).model,"gpt-5.4");return new Response("private body",{status:429});}});
  await assert.rejects(model({role:"director",system:"Judge the names.",data:{names:[]}},new AbortController().signal),/naming_openai_error_429/);
  assert.deepEqual(urls,["https://api.openai.com/v1/chat/completions"]);
});

test("Missing Firecrawl key has a named error, even when another provider is available",t=>{
  const saved=process.env.FIRECRAWL_API_KEY;
  delete process.env.FIRECRAWL_API_KEY;
  t.after(()=>{if(saved===undefined)delete process.env.FIRECRAWL_API_KEY;else process.env.FIRECRAWL_API_KEY=saved;});
  let sent=0;
  const budget=createBudget(async()=>{sent++;throw Error("No paid request is permitted");});
  assert.throws(()=>namingSearch(budget,"available-router-key"),/firecrawl_key_missing/);
  assert.equal(sent,0);
});

test("A founder who requested Naming may explicitly keep a name after that attempt fails",()=>{
  const {memory}=fixture();
  assert.equal(canConfirmExistingName(memory),true);
  const state=fresh();
  state.issue="spend_limit";
  state.keptName={name:"Ìlérí",approval:true,interview:8,epoch:3};
  assert.equal(confirmedExistingName(state,memory,3,8),"Ìlérí");
  assert.equal(confirmedExistingName(state,memory,3,9),undefined);
  assert.equal(confirmedExistingName(state,memory,4,8),undefined);
  assert.equal(canConfirmExistingName({...memory,done:false}),false);
});

test("A current explicit keep confirmation supersedes an older material name decision",()=>{
  const {memory}=fixture();
  memory.materials={stage:"established",business:"Coffee",keep:"",change:"",references:[],uploads:[],
    assets:[{kind:"name",note:"Earlier Name",disposition:"replace"}]};
  assert.equal(keptName(memory),"");
  assert.equal(keptName(memory,"Ìlérí"),"Ìlérí");
  assert.equal(memory.materials.assets[0].note,"Earlier Name","Earlier interview material remains an audit record");
});

function scenario(){
  const {report,choices}=fixture();
  const receipt=approval(fromReport(report,choices,1));
  let searches=0,publications=0;
  const roles:string[]=[];
  const ctx:RunContext={run:"pr92-local-recovery",refill:true,signal:new AbortController().signal,
    read:async()=>({report,choices,receipt,revision:1}),reserve:async()=>true,
    ledger:{start:async()=>{},event:async()=>{},decision:async()=>{},
      available:async names=>names.map(()=>true),publish:async()=>{publications++;return true;},
      lessons:async ids=>failureLessons.filter(x=>ids.includes(x.id)),cache:{get:async()=>null,set:async()=>{}}},
    search:async query=>{searches++;return {status:"completed",results:query.startsWith('"')?[]:[{
      title:"Amber Field",url:"https://example.com/evidence-"+searches,description:"A sourcing example."}]};},
    rdap:async()=>({status:"unknown",url:null}),
    model:async job=>{
      roles.push(job.role);
      if(job.role==="generator")return {costUSD:.01,value:{opening:"A buying ritual.",
        analogues:[{source:2,interpretation:"A moment of relief."},{source:3,interpretation:"A practical gesture."}],buckets:generatorBuckets(namingSamples)}};
      const names=(job.data as {names:{name:string}[]}).names;
      if(job.role==="director")return {costUSD:.01,value:{reviews:names.map(({name},i)=>({name,scores:[5+i%5,7,8,7,8],
        read:"A light sound.",sentence:"I asked for "+name+" today.",tradeoff:"Check local spelling."}))}};
      return {costUSD:.01,value:{cards:names.map(({name})=>({name,pronunciation:name,origin:"Sound",meaning:"An association",
        idea:"A fresh start",story:"Imagine mentioning "+name+" to a friend.",why:"Easy to say at the counter.",
        tagline:"Begin here",sentence:"Please bring "+name+".",risk:"Check local meanings."}))}};
    }};
  return {ctx,roles,get searches(){return searches},get publications(){return publications}};
}

test("Searches are bounded across a run; a ten-name result leaves the unused pool unsearched",async()=>{
  const s=scenario();
  const result=await runNaming(s.ctx);
  assert.equal(result.status,"ready");
  assert.equal(result.collections.flat().length,10);
  assert.ok(s.searches<=56,"Run searched "+s.searches+" times instead of reserving its finite search budget");
  assert.ok(result.collections.flat().every(card=>card.critic.pass&&card.critic.mean>=5));
  assert.equal(s.publications,1);
});

test("Exhaustion after candidate checks retains useful names with an explicit unfinished status",async()=>{
  const s=scenario();
  let models=0;
  s.ctx.reserve=async kind=>kind!=="model"||++models<=1;
  const result=await runNaming(s.ctx);
  assert.equal(result.status,"held");
  if(result.status!=="held")return;
  assert.equal(result.reason,"spend_limit");
  assert.equal(result.partial.length,10);
  assert.ok(result.partial.every(row=>row.stage==="critic_pending"&&!row.critic));
  assert.equal(result.collections.length,0);
  assert.equal(s.publications,0,"Unfinished candidates must not be published as approved names");
});
