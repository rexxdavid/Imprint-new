import test from "node:test";
import assert from "node:assert/strict";
import {approval,fixture,founders} from "./naming-fixtures";
import {digest,fromReport} from "../src/lib/naming-engine/brief";
import {runNaming,type RunContext} from "../src/lib/naming-engine/run";
import {failureLessons} from "../src/lib/naming-engine/techniques";
import {type Job} from "../src/lib/naming-engine/editor";
import {type Ledger} from "../src/lib/naming-engine/ledger";

// Identical fixed inputs across four sectors deliberately exercise filtering
// and routing. No live creative performance or founder rating is inferred.
const samples=[
  "Undated","Nexa","Have You Eaten?","Studio Olne","Lumina",
  "Basket","Banyan","Ticket","Portico","Masthead",
  "Maple","Old Pond","Cherish","Treetop","Point of View",
  "Decimal","Turtle","Indigo","Swift River","Rye",
  "Sailboat","Flock","Roundhouse","Bonsai","Tinsel",
];
function replay(i=0) {
  const {report,choices}=fixture(founders[i]);
  const brief=fromReport(report,choices,1);
  const receipt=approval(brief);
  const events:{stage:string;payload:unknown}[]=[],jobs:Job[]=[],queries:string[]=[];
  const ledger:Ledger={
    async start(){},async event(_,stage,payload){events.push({stage,payload})},
    async decision(){throw Error("no automatic rating")},
    async reserve(names){return names.map(n=>n!=="Ticket")},
    async lessons(ids){return failureLessons.filter(l=>ids.includes(l.id))},
    cache:{get:async()=>null,set:async()=>{}}
  };
  const ctx:RunContext={
    run:"isolated",ledger,signal:new AbortController().signal,
    read:async()=>({report,choices,receipt,revision:1}),reserve:async()=>true,
    search:async q=>{
      queries.push(q);
      assert.doesNotMatch(q,/neighbour|@|secret|the founder|customer phone|staff room/i);
      if(q.startsWith('"')){
        if(q.startsWith('"Basket"'))return {status:"completed",results:[{title:"Basket",url:"https://example.com/basket",description:"Basket "+choices.subcategory}]};
        return {status:"completed",results:[]};
      }
      return {status:"completed",results:[{title:"Amber Field",url:"https://example.com/evidence-"+queries.length,description:"A sourcing example."}]};
    },
    rdap:async()=>({status:"unknown",url:null}),
    model:async job=>{
      jobs.push(job);
      if(job.role==="generator")return {costUSD:.02,value:{
        opening:"Look for a buying ritual.",analogues:[{source:2,interpretation:"A moment of relief."},{source:3,interpretation:"A practical gesture."}],
        buckets:["t27","t29","t31","t38","t40"].map((id,j)=>({id,candidates:Array.from({length:5},(_,k)=>
          ({name:samples[j+k*5],hook:"GENERATOR_PRIVATE_HOOK"}))}))}};
      const rows=(job.data as {names:{name:string}[]}).names;
      if(job.role==="director"){
        assert.doesNotMatch(JSON.stringify(job),/GENERATOR_PRIVATE_HOOK|interpretation|t27|Basket|Undated|Ticket|Studio Olne/);
        return {costUSD:.01,value:{reviews:rows.map(({name},index)=>({name,
          scores:index===0?[10,10,6,10,10]:[9,8,9,8,8],read:"A light sound",
          sentence:"I asked for "+name+" today.",tradeoff:"Check how listeners spell it."}))}};
      }
      return {costUSD:.03,value:{cards:rows.map(({name})=>({name,pronunciation:name,origin:"Sound",meaning:"An association",
        idea:"A fresh start",story:"Imagine someone mentioning "+name+" to a friend.",why:"Easy to say at the counter.",
        tagline:"Begin here",sentence:"Please bring "+name+".",risk:"Check local meanings."}))}};
    }
  };
  return {ctx,jobs,events,queries,brief,receipt};
}
for(const [i,f] of founders.slice(0,4).entries())test("Zero follow-up control replay · "+f.category+" in "+f.market,async()=>{
  const {ctx,jobs,events,queries}=replay(i);
  const out=await runNaming(ctx);
  assert.equal(out.status,"ready");
  const shown=out.collections.flat();
  assert.equal(shown.length,10);
  assert.deepEqual(jobs.map(j=>j.role),["generator","director","writer","writer"]);
  assert.deepEqual((jobs[0].data as {traps:{id:string}[]}).traps.map(t=>t.id),[f.lab]);
  assert.equal(out.stats.searches,52);
  assert.equal(out.stats.domains,48);
  assert.equal(queries.filter(q=>q.includes("brands name origin")).length,2);
  const rejected=(jobs[1].data as {names:{name:string}[]}).names[0].name;
  assert.ok(shown.every(r=>![rejected,"Basket","Ticket","Undated"].includes(r.name)&&r.rating===null&&!r.saved&&
    r.screen.preliminary&&r.screen.domains.every(d=>d.status==="unknown")));
  assert.equal(events.at(-1)?.stage,"published");
  assert.equal(events.filter(e=>e.stage==="pool").length,1);
});
test("Approval is tied to content, independent of object key order. Withdrawal ends the run before further calls",async()=>{
  const {ctx,receipt,queries,brief,jobs}=replay();
  assert.equal(digest({...brief,publicScope:Object.fromEntries(Object.entries(brief.publicScope).reverse()) as typeof brief.publicScope}),digest(brief));
  receipt.publicSearch=false as true;
  await assert.rejects(runNaming(ctx),/approval_required/);
  assert.equal(queries.length,0);
  receipt.publicSearch=true;
  const model=ctx.model;
  ctx.model=async(j,s)=>{const r=await model(j,s);receipt.approved=false as true;return r};
  await assert.rejects(runNaming(ctx),/approval_required/);
  assert.equal(jobs.length,1);
});
test("Incomplete research, unfunded calls and insufficient survivors cannot become a customer collection",async()=>{
  const a=replay();
  a.ctx.search=async()=>({status:"unavailable",results:[]});
  assert.equal((await runNaming(a.ctx)).status,"held");
  assert.equal(a.jobs.length,0);
  const b=replay();
  b.ctx.reserve=async kind=>kind!=="model";
  await assert.rejects(runNaming(b.ctx),/spend_limit/);
  assert.equal(b.jobs.length,0);
  const c=replay();
  c.ctx.ledger.reserve=async ns=>ns.map(()=>false);
  c.ctx.refill=true;
  assert.equal((await runNaming(c.ctx)).status,"held");
  assert.equal(c.jobs.length,2);
  assert.ok(!c.events.some(e=>e.stage==="published"));
});
test("Failed candidate searches are held. Forged names and malformed critique cannot reach writing",async()=>{
  const a=replay();
  const search=a.ctx.search;
  a.ctx.search=(q,s)=>q.startsWith('"')?Promise.resolve({status:"failed",results:[]}):search(q,s);
  assert.equal((await runNaming(a.ctx)).status,"held");
  assert.equal(a.jobs.length,1);
  const b=replay();
  const model=b.ctx.model;
  b.ctx.model=(j,s)=>j.role==="director"?Promise.resolve({value:{reviews:[]},costUSD:.02}):model(j,s);
  await assert.rejects(runNaming(b.ctx),/incomplete_critique/);
  assert.ok(!b.events.some(e=>e.stage==="published"));
});
