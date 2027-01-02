import test from "node:test";
import assert from "node:assert/strict";
import {add,approval,fixture,founders,generatorBuckets,namingSamples,refillSamples} from "./naming-fixtures";
import {digest,fromReport} from "../src/lib/naming-engine/brief";
import {createBudget} from "../src/lib/naming-engine/budget";
import {runNaming,type RunContext} from "../src/lib/naming-engine/run";
import {failureLessons} from "../src/lib/naming-engine/techniques";
import {compareScores,type Job} from "../src/lib/naming-engine/editor";
import {type Ledger} from "../src/lib/naming-engine/ledger";
import {present} from "../src/lib/naming-presentation";
import {namingDossier} from "../src/lib/brief-research";
import {takeRepairs,withRepairs} from "../src/lib/repair-log";
import type {MarketStudy} from "../src/lib/naming-engine/research";

// Identical fixed inputs across four sectors deliberately exercise filtering
// and routing. No live creative performance or founder rating is inferred.
const samples=namingSamples;
function replay(i=0) {
  const {report,choices}=fixture(founders[i]);
  const brief=fromReport(report,choices,1);
  const receipt=approval(brief);
  const events:{stage:string;payload:unknown}[]=[],jobs:Job[]=[],queries:string[]=[];
  const ledger:Ledger={
    async start(){},async event(_,stage,payload){events.push({stage,payload})},
    async decision(){throw Error("no automatic rating")},
    async available(names){return names.map(n=>n!=="Ticket")},
    async publish(_,names,language){events.push({stage:"published",payload:{names,language}});return true},
    async lessons(ids){return failureLessons.filter(l=>ids.includes(l.id))},
    cache:{get:async()=>null,set:async()=>{}}
  };
  const ctx:RunContext={
    refill:true,
    run:"isolated",ledger,signal:new AbortController().signal,
    read:async()=>({report,choices,receipt,revision:1}),reserve:async()=>true,
    search:async q=>{
      queries.push(q);
      assert.doesNotMatch(q,/neighbour|@|secret|the founder|customer phone|staff room/i);
      if(q.startsWith('"')){
        if(q.startsWith('"Basket"'))return {status:"completed",results:[{title:"Basket",url:"https://example.com/basket",description:"Basket "+choices.subcategory+" brand"}]};
        return {status:"completed",results:[]};
      }
      return {status:"completed",results:[{title:"Amber Field",url:"https://example.com/evidence-"+queries.length,description:"A sourcing example."}]};
    },
    rdap:async()=>({status:"unknown",url:null}),
    model:async job=>{
      jobs.push(job);
      if(job.role==="generator")return {costUSD:.02,value:{
        opening:"Look for a buying ritual.",analogues:[{source:2,interpretation:"A moment of relief."},{source:3,interpretation:"A practical gesture."}],
        buckets:generatorBuckets(jobs.filter(j=>j.role==="generator").length===1?samples:refillSamples)}};
      const rows=(job.data as {names:{name:string}[]}).names;
      if(job.role==="director"){
        assert.doesNotMatch(JSON.stringify(job),/GENERATOR_PRIVATE_HOOK|interpretation|t27/);
        return {costUSD:.01,value:{reviews:rows.map(({name},index)=>({name,
          scores:index===0?[4,5,4,5,4]:[9,8,9,8,8],read:"A light sound",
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
  assert.equal(out.collections.length,2);
  assert.ok(out.collections.every(group=>group.length===5));
  assert.equal(shown.length,10);
  assert.equal(jobs[0].role,"generator");
  assert.equal(jobs[1].role,"director");
  assert.deepEqual(jobs.map(j=>j.role),["generator","director","writer","writer"]);
  assert.equal(new Set(shown.map(c=>c.name)).size,10);
  assert.deepEqual((jobs[0].data as {traps:{id:string}[]}).traps.map(t=>t.id),[f.lab]);
  assert.ok(out.stats.screened>=10&&out.stats.screened<=40);
  assert.equal(out.stats.searches,4+out.stats.screened*4);
  assert.equal(out.stats.domains,out.stats.screened*4);
  assert.equal(queries.filter(q=>q.includes("brand identity case study")).length,2);
  const rejected=(jobs[1].data as {names:{name:string}[]}).names[0].name;
  assert.ok(shown.every(r=>![rejected,"Basket","Ticket","Undated"].includes(r.name)&&r.rating===null&&!r.saved&&
    r.screen.preliminary&&r.screen.domains.every(d=>d.status==="unknown")));
  assert.equal(events.at(-1)?.stage,"published");
  assert.deepEqual((events.at(-1)?.payload as {names:string[]}).names,shown.map(c=>c.name));
  for(const card of shown){
    assert.equal(card.critic.name,card.name);
    assert.equal(card.critic.mean,8.4);
    assert.deepEqual(card.critic.scores,[9,8,9,8,8]);
    assert.equal(card.critic.read,"A light sound");
    assert.equal(card.critic.tradeoff,"Check how listeners spell it.");
    assert.equal(card.critic.sentence,"I asked for "+card.name+" today.");
    assert.equal(card.rating,null);
  }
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
  c.ctx.ledger.available=async ns=>ns.map(()=>false);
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

test("Only the generator sees approved ratings, prior names and notes. Reused names are excluded before search",async()=>{
  const {ctx,queries,jobs,events}=replay();
  const input=await ctx.read();
  const choices={...input.choices,supplement:{audience:"Private clue",channels:"",character:""},
    feedback:["Banyan · 4/10 · Oversized tree image"],prior:["Banyan"],notes:"Prefer quieter words"};
  const receipt=approval(fromReport(input.report,choices,input.revision));
  ctx.read=async()=>({...input,choices,receipt});
  const result=await runNaming(ctx);
  assert.equal(result.status,"ready");
  const generation=JSON.stringify(jobs[0].data);
  assert.match(generation,/Oversized tree image/);
  assert.match(generation,/Prefer quieter words/);
  assert.match(generation,/"exclude":\["Banyan"\]/);
  assert.match(String(jobs[0].system),/Prefer quieter words/);
  const directorJob=jobs.find(job=>job.role==="director");
  assert.ok(directorJob);
  assert.match(String(directorJob.system),/Prefer quieter words/);
  assert.match(JSON.stringify(directorJob.data),/Prefer quieter words/);
  assert.doesNotMatch(JSON.stringify(directorJob.data),/Banyan|Oversized tree image/);
  for(const job of jobs.filter(job=>job.role==="writer")){
    assert.doesNotMatch(JSON.stringify(job.data),/Banyan|Oversized tree image|Prefer quieter words/);
    assert.match(JSON.stringify(job.data),/Private clue/);
  }
  assert.doesNotMatch(queries.join(" "),/Private clue|Banyan|Oversized tree image|Prefer quieter words/);
  assert.ok(!result.collections.flat().some(c=>c.name==="Banyan"));
  assert.ok(JSON.stringify(events.find(e=>e.stage==="gates")).includes("history_"));
});

test("One page reused by the market and both outside searches counts only once",async()=>{
  const {ctx,jobs,events}=replay();
  ctx.search=async()=>({status:"completed",results:[{url:"https://example.org/story",title:"Mill Park",description:"Single page."}]});
  const output=await runNaming(ctx);
  assert.equal(output.status,"ready");
  assert.deepEqual((jobs[0].data as {analogueSourceIds:number[]}).analogueSourceIds,[0]);
  assert.ok(events.some(e=>e.stage==="research_warning"));
});

test("Only final names acquire claims, and a concurrent winner prevents any partial publication",async()=>{
  const {ctx,events}=replay();
  let attempts=0;
  ctx.ledger.publish=async(_,names)=>{
    attempts++;
    assert.equal(names.length,10);
    assert.ok(!names.some(n=>["Basket","Ticket","Undated"].includes(n)));
    return false;
  };
  const result=await runNaming(ctx);
  assert.equal(attempts,1);
  assert.equal(result.status,"held");
  assert.deepEqual(result.collections,[]);
  assert.ok(!events.some(e=>e.stage==="published"));
  const b=replay();
  const model=b.ctx.model;
  b.ctx.model=async(j,s)=>{if(j.role==="writer")throw Error("timeout");return model(j,s)};
  await assert.rejects(runNaming(b.ctx),/timeout/);
  assert.ok(!b.events.some(e=>e.stage==="published"));
  const stopped=b.events.find(e=>e.stage==="stopped")?.payload as {error?:string;aborted?:boolean};
  assert.equal(stopped.error,"generation_failed");
  assert.equal(stopped.aborted,false);
  const c=replay();
  const {NamingModelError}=await import("../src/lib/naming-engine/model");
  c.ctx.model=async()=>{throw new NamingModelError("naming_provider_error_402");};
  await assert.rejects(runNaming(c.ctx),/naming_provider_error_402/);
  const failed=c.events.find(e=>e.stage==="stopped")?.payload as {error?:string};
  assert.equal(failed.error,"naming_provider_error_402");
  assert.ok(!JSON.stringify(c.events).includes("private diagnostics"));
});

test("Owner competitor sentences are split before gates, and only Direct competitors veto a name",async()=>{
  for(const status of ["confirmed","planned"] as const){
    const {ctx,queries,events}=replay();
    const input=await ctx.read();
    const pointer=add(input.report.memory,"competitors",status,"Our main competitors are Banyan and Maple.");
    input.choices.include.push(pointer);
    input.receipt=approval(fromReport(input.report,input.choices,input.revision));
    ctx.read=async()=>input;
    await runNaming(ctx);
    const decisions=(events.find(e=>e.stage==="gates")!.payload as {decisions:{name:string;reasons:string[]}[]}).decisions;
    for(const name of ["Banyan","Maple"]){
      const veto=decisions.find(r=>r.name===name)!.reasons.includes("competitor_exact");
      assert.equal(veto,status==="confirmed");
      if(veto)assert.ok(!queries.some(q=>q.startsWith('"'+name+'" ')));
    }
  }
});

function quotedName(query:string){
  const match=query.match(/^"([^"]+)"/);
  return match?.[1]??"";
}
test("A search cap skips an optional refill and publishes only fully screened, approved names",async()=>{
  const screened:string[]=[];
  const short=replay();
  short.ctx.search=async q=>{
    short.queries.push(q);
    if(q.startsWith('"')){
      const name=quotedName(q);
      if(!screened.includes(name))screened.push(name);
      if(screened.indexOf(name)<8)return {status:"completed",results:[{title:name,url:"https://example.com/"+encodeURIComponent(name),description:name+" "+short.brief.publicScope.subcategory+" brand"}]};
      return {status:"completed",results:[]};
    }
    return {status:"completed",results:[{title:"Amber Field",url:"https://example.com/evidence-"+short.queries.length,description:"A sourcing example."}]};
  };
  const model=short.ctx.model;
  short.ctx.model=async(job,signal)=>{
    if(job.role!=="director")return model(job,signal);
    const rows=(job.data as {names:{name:string}[]}).names;
    return {costUSD:.01,value:{reviews:rows.map(({name})=>({name,scores:[9,8,9,8,8],read:"A light sound",
      sentence:"I asked for "+name+" today.",tradeoff:"Check how listeners spell it."}))}};
  };
  const result=await runNaming(short.ctx);
  assert.ok(screened.length>8, "expected remaining eligible names to be screened");
  assert.equal(result.status,"ready");
  const cards=result.collections.flat();
  assert.deepEqual(cards.map(card=>card.name).sort(),screened.slice(8).sort());
  assert.ok(cards.every(card=>card.critic.pass&&card.screen.queries.length===4&&
    card.screen.queries.every(q=>q.status==="completed")));
  assert.equal(result.stats.searches,56);
  assert.equal(short.jobs.filter(job=>job.role==="generator").length,1);
  assert.ok(short.events.some(e=>e.stage==="published"));
  const enough=replay();
  const enoughOut=await runNaming(enough.ctx);
  assert.equal(enoughOut.status,"ready");
  assert.ok(enoughOut.stats.screened>=10&&enoughOut.stats.screened<=40);
  assert.equal(enoughOut.stats.searches,4+enoughOut.stats.screened*4);
  assert.equal(enoughOut.stats.domains,enoughOut.stats.screened*4);
});

test("Conservative unreleased reservations can still deliver ten names below the $2.16 allowance",async()=>{
  const budget=createBudget(async()=>{throw Error("unexpected transport")});
  const live=replay();
  live.ctx.reserve=budget.reserve;
  const screened:string[]=[];
  live.ctx.search=async q=>{
    live.queries.push(q);
    if(q.startsWith('"')){
      const name=quotedName(q);
      if(!screened.includes(name))screened.push(name);
      if(screened.indexOf(name)<12)return {status:"completed",results:[{title:name,url:"https://example.com/"+encodeURIComponent(name),description:name+" conflict"}]};
      return {status:"completed",results:[]};
    }
    return {status:"completed",results:[{title:"Amber Field",url:"https://example.com/evidence-"+live.queries.length,description:"A sourcing example."}]};
  };
  const saved=await runNaming(live.ctx);
  assert.equal(saved.status,"ready");
  assert.equal(saved.collections.flat().length,10);
  assert.ok(screened.length>0);
  assert.ok(budget.usage.reservedCents<=216);
  assert.ok(live.events.some(e=>e.stage==="published"));

  const lumel=replay();
  const lumelNames=["Lumel","Porcelain Fold","Satin Current","Quiet Margin","Ease Note",
    ...samples.filter(n=>!["Lumel","Porcelain Fold","Satin Current","Quiet Margin","Ease Note","Basket","Undated","Ticket","Studio Olne"].includes(n))].slice(0,20);
  const model=lumel.ctx.model;
  lumel.ctx.model=async(job,signal)=>{
    if(job.role==="generator")return {costUSD:.02,value:{
      opening:"Look for a buying ritual.",analogues:[{source:2,interpretation:"A moment of relief."},{source:3,interpretation:"A practical gesture."}],
      buckets:generatorBuckets(lumelNames)}};
    return model(job,signal);
  };
  lumel.ctx.search=async q=>{
    lumel.queries.push(q);
    if(q.startsWith('"Lumel"'))return {status:"completed",results:[
      {title:"LUMEL CONCEPT Nigeria company profile",url:"https://example.com/lumel-concept",description:"Lumel company profile"},
      {title:"Lumel Studios & Gather Café",url:"https://example.com/lumel-cafe",description:"Lumel Studios and Gather Café"},
      {title:"Lumel – Reservas y Gestión para Restaurantes",url:"https://example.com/lumel-reservas",description:"Reservas y Gestión para Restaurantes"},
    ]};
    if(q.startsWith('"'))return {status:"completed",results:[]};
    return {status:"completed",results:[{title:"Amber Field",url:"https://example.com/evidence-"+lumel.queries.length,description:"A sourcing example."}]};
  };
  const lumelOut=await runNaming(lumel.ctx);
  const preliminary=lumel.events.filter(e=>e.stage==="preliminary").flatMap(e=>(e.payload as {checks:{row:{name:string;conflict:string};disposition:string}[]}).checks);
  const lumelRow=preliminary.find(c=>c.row.name==="Lumel");
  assert.ok(lumelRow);
  assert.equal(lumelRow.row.conflict,"unrelated");
  assert.equal(lumelRow.disposition,"editor");
  assert.ok(lumel.jobs.find(j=>j.role==="director"));
  assert.ok(["ready","held"].includes(lumelOut.status));
});

test("A confirmed language travels with the read-only history check and with publication",async()=>{
  const {ctx}=replay();
  const input=await ctx.read();
  input.choices.language={status:"owner_confirmed",value:"Yorùbá",marksRequired:false,spellings:[]};
  input.receipt=approval(fromReport(input.report,input.choices,input.revision));
  ctx.read=async()=>input;
  const seen:(string|undefined)[]=[];
  const original=ctx.ledger.available;
  ctx.ledger.available=async(names,language)=>{seen.push(language);return original(names,language)};
  ctx.ledger.publish=async(_,names,language)=>{seen.push(language);return names.length>=1&&names.length<=10};
  assert.equal((await runNaming(ctx)).status,"ready");
  assert.deepEqual(seen,["Yorùbá","Yorùbá"]);
});

test("Each pool is capped at twenty proposals and publication requires two reviewed collections",async()=>{
  const oversized=replay();
  const model=oversized.ctx.model;
  oversized.ctx.model=async(job,signal)=>{
    if(job.role!=="generator"||oversized.events.some(e=>e.stage==="pool"))return model(job,signal);
    oversized.jobs.push(job);
    const names=[...namingSamples,"Sailboat","Flock","Roundhouse","Bonsai","Tinsel"];
    return {costUSD:.02,value:{
      opening:"Look for a buying ritual.",analogues:[{source:2,interpretation:"A moment of relief."},{source:3,interpretation:"A practical gesture."}],
      buckets:["t27","t29","t31","t38","t40"].map((id,j)=>({id,candidates:Array.from({length:5},(_,k)=>
        ({name:names[j+k*5],hook:"GENERATOR_PRIVATE_HOOK"}))}))}};
  };
  const oversizedOut=await runNaming(oversized.ctx);
  assert.equal(oversizedOut.status,"ready");
  assert.ok(oversizedOut.stats.screened>=10&&oversizedOut.stats.screened<=40);
  const oversizedPool=oversized.events.find(e=>e.stage==="pool")?.payload as {candidates:{name:string}[]};
  assert.equal(oversizedPool.candidates.length,20);

  const capped=replay();
  const cappedModel=capped.ctx.model;
  capped.ctx.model=async(job,signal)=>{
    if(job.role==="director"){
      const rows=(job.data as {names:{name:string}[]}).names;
      return {costUSD:.01,value:{reviews:rows.map(({name})=>({name,scores:[9,8,9,8,8],read:"A light sound",
        sentence:"I asked for "+name+" today.",tradeoff:"Check how listeners spell it."}))}};
    }
    return cappedModel(job,signal);
  };
  const out=await runNaming(capped.ctx);
  assert.equal(out.status,"ready");
  assert.equal(out.collections.length,2);
  assert.equal(out.collections.flat().length,10);
  assert.match(String(capped.jobs[0].system),/16–20 total/);
  assert.doesNotMatch(String(capped.jobs[0].system),/25–30 total/);
  assert.match(String(capped.jobs[0].system),/syllable-salad/);
  assert.match(String(capped.jobs[0].system),/moodboard/);
  assert.match(String(capped.jobs[0].system),/Never force local or cultural dictionary words from any language/);
  assert.match(String(capped.jobs[0].system),/coined or blended/);
  assert.doesNotMatch(String(capped.jobs[0].system),/everyday idioms/);
});

test("Passing names with mean 5 and above fill collections from the highest critic mean",async()=>{
  const ranked=replay();
  const model=ranked.ctx.model;
  ranked.ctx.model=async(job,signal)=>{
    if(job.role!=="director")return model(job,signal);
    const rows=(job.data as {names:{name:string}[]}).names;
    const scoresFor=(index:number)=>{
      if(index===0)return [4,5,4,5,4];
      if(index===1)return [5,5,5,5,5];
      if(index===2)return [5,7,7,7,7];
      const high=10-Math.min(index-3,4);
      return [high,high,high,high,high];
    };
    return {costUSD:.01,value:{reviews:rows.map(({name},index)=>({name,scores:scoresFor(index),
      read:"A light sound",sentence:"I asked for "+name+" today.",tradeoff:"Check how listeners spell it."}))}};
  };
  const out=await runNaming(ranked.ctx);
  assert.equal(out.status,"ready");
  const critic=ranked.events.filter(e=>e.stage==="critic").flatMap(e=>(e.payload as {scored:{name:string;mean:number;pass:boolean;scores:number[]}[]}).scored);
  const failed=critic.filter(row=>!row.pass);
  assert.ok(failed.length>=1);
  assert.ok(failed.every(row=>row.mean<5));
  const passing=critic.filter(row=>row.pass).sort((a,b)=>compareScores(a,b));
  assert.ok(passing.some(row=>row.mean===5&&row.scores.includes(5)));
  assert.ok(passing.some(row=>row.mean===6.6&&row.scores[0]===5&&row.scores.includes(7)));
  assert.ok(passing.every(row=>row.mean>=5));
  const expected=passing.slice(0,10).map(row=>row.name);
  const shown=out.collections.flat();
  assert.equal(out.collections.length,2);
  assert.deepEqual(shown.map(card=>card.name),expected);
  assert.deepEqual(out.collections[0].map(card=>card.name),expected.slice(0,5));
  assert.ok(shown.every(card=>card.critic.pass&&card.critic.mean>=5));
  for(let i=1;i<shown.length;i++)assert.ok(compareScores(shown[i-1].critic,shown[i].critic)<=0);
  assert.ok(!shown.some(card=>failed.some(row=>row.name===card.name)));
  const weakFit=passing.find(row=>row.scores[0]<6);
  const strongFit=passing.find(row=>row.scores[0]>=6);
  if(weakFit&&strongFit)assert.ok(shown.findIndex(card=>card.name===strongFit.name)<shown.findIndex(card=>card.name===weakFit.name)||
    !shown.some(card=>card.name===weakFit.name));
});

test("A smaller passing shortlist can publish and a full first pool needs no refill",async()=>{
  for(const rejectOne of [true,false]){
    const {ctx,events,jobs}=replay();
    ctx.ledger.available=async names=>names.map((_,i)=>i<10);
    const model=ctx.model;
    ctx.model=async(job,signal)=>{
      const answer=await model(job,signal);
      if(job.role==="generator")return {...answer,value:{...answer.value as object,buckets:generatorBuckets(refillSamples)}};
      if(job.role==="director"&&!rejectOne){
        const rows=(answer.value as {reviews:{scores:number[]}[]}).reviews;
        rows[0].scores=[8,8,8,8,8];
      }
      return answer;
    };
    const out=await runNaming(ctx);
    if(rejectOne){
      assert.equal(out.status,"ready");
      assert.ok(out.collections.flat().length>=1);
      assert.ok(out.collections.flat().length<10);
      assert.ok(out.collections.every(group=>group.length>=1&&group.length<=5));
      assert.ok(events.some(e=>e.stage==="published"));
      assert.ok(jobs.filter(j=>j.role==="generator").length>=1);
    }else{
      assert.equal(out.status,"ready");
      assert.equal(out.collections.flat().length,10);
      assert.equal(jobs.filter(j=>j.role==="generator").length,1);
    }
  }
});

test("A short published shortlist presents, and a partial-research warning does not replace the market study",()=>withRepairs(async()=>{
  const {ctx,events}=replay();
  ctx.ledger.available=async names=>names.map((_,i)=>i<8);
  ctx.refill=false;
  const search=ctx.search;
  let open=0;
  ctx.search=async(q,s)=>{
    if(q.startsWith('"'))return search(q,s);
    if(++open===1)return search(q,s);
    return {status:"completed",results:[]};
  };
  const out=await runNaming(ctx);
  assert.equal(out.status,"ready");
  assert.ok(out.collections.flat().length<10);
  assert.ok(takeRepairs().some(note=>note.step==="naming-shortlist"));
  assert.ok(events.some(e=>e.stage==="research_warning"));
  const studies=events.filter(e=>e.stage==="research");
  assert.equal(studies.length,1);
  const market=studies[0].payload as MarketStudy;
  assert.ok(Array.isArray(market.queries));
  const pool=events.find(e=>e.stage==="pool")!.payload as {opening:string;analogues:{source:number;interpretation:string}[]};
  const {report,choices}=fixture(founders[0]);
  const brief=fromReport(report,choices,1);
  const round=present("isolated",{mode:"open",language:"",sources:[],evidence:[],
    scope:{subcategory:brief.publicScope.subcategory,market:brief.publicScope.market,businessModel:brief.businessModel,
      price:"",job:"",balance:brief.balance,audience:"",channels:"",character:"",avoid:"",marksRequired:false}},out,market,pool);
  assert.equal(round.ideas.length,out.collections.flat().length);
  assert.ok(round.ideas.length<10);
  assert.doesNotThrow(()=>namingDossier(market,brief.publicScope.market||brief.publicScope.subcategory,"Firecrawl"));
}));

test("Testing records full pricing for every naming role and still rejects invalid charges",async()=>{
  const {ctx,events}=replay();
  const model=ctx.model;
  ctx.testing=true;
  ctx.model=async(j,s)=>({...await model(j,s),costUSD:1.25});
  const out=await runNaming(ctx);
  assert.equal(out.status,"ready");
  assert.equal(out.stats.paid,5);
  assert.equal(events.filter(e=>e.stage==="receipt").length,4);
  assert(events.filter(e=>e.stage==="reserved").every(e=>!(e.payload as {maximumCents?:number}).maximumCents));
  const invalid=replay();
  invalid.ctx.testing=true;
  invalid.ctx.model=async()=>({value:{},costUSD:-1});
  await assert.rejects(runNaming(invalid.ctx),/invalid_cost/);
});

test("Cultural research needs a usable cultural source before generating names",async()=>{
  for(const mode of ["failed","empty","filtered","recovered"] as const){
    const {ctx,events,jobs}=replay(2);
    const input=await ctx.read();
    input.choices.language={value:"Yorùbá",status:"owner_confirmed",marksRequired:false,spellings:[]};
    input.choices.aesthetics=["Cultural"];
    input.receipt=approval(fromReport(input.report,input.choices,input.revision));
    ctx.read=async()=>input;
    const search=ctx.search;
    let attempts=0;
    ctx.search=async(q,s)=>{
      if(!q.startsWith("Yorùbá"))return search(q,s);
      attempts++;
      if(mode==="recovered"&&attempts===4)return search(q,s);
      if(mode==="filtered")return {status:"completed",results:[{
        title:"Top 20 brand names",description:"Popular names",url:"https://example.com/list"
      }]};
      return {status:mode==="empty"?"completed":"failed",results:[]};
    };
    const out=await runNaming(ctx);
    const market=events.find(e=>e.stage==="research")!.payload as MarketStudy;
    assert.equal(attempts,5);
    assert.equal(market.queries.filter(q=>q.purpose!=="cultural").length,4);
    if(mode==="recovered"){
      assert.equal(out.status,"ready");
      assert.equal(market.queries.filter(q=>q.purpose==="cultural"&&q.results.length).length,1);
      assert.equal(out.stats.searches,53);
      assert.equal(out.collections.flat().length,9);
      assert.equal(jobs.filter(job=>job.role==="generator").length,1);
    }else{
      assert.equal(out.status,"held");
      assert.equal(out.reason,"research_incomplete");
      assert.notEqual(market.status,"completed");
      assert.equal(jobs.length,0);
      assert.ok(!events.some(e=>e.stage==="published"));
    }
  }
});

test("The generator gives valid JSON and asks only for the outside sources actually found",async()=>{
  for(const count of [0,1,2]){
    const {ctx,events,jobs}=replay();
    const search=ctx.search;
    ctx.search=async(q,s)=>{
      if(!q.includes("brand identity case study"))return search(q,s);
      if(count===0)return {status:"failed",results:[]};
      if(count===1)return {status:"completed",results:[{
        title:"One reference",description:"A relevant example",url:"https://example.com/shared"
      }]};
      return search(q,s);
    };
    const out=await runNaming(ctx);
    assert.equal(out.status,"ready");
    const {system,data}=jobs[0];
    const ids=(data as {analogueSourceIds:number[]}).analogueSourceIds;
    assert.equal(ids.length,count);
    const example=JSON.parse(system.match(/^Return (\{.*\})\. Opening under/m)![1]);
    assert.deepEqual(example.analogues.map((a:{source:number})=>a.source),ids);
    assert.match(system,[/empty analogues array/,/only the one outside-industry source/,/two distinct outside-industry sources/][count]);
    if(count<2)assert.doesNotMatch(system,/two distinct|undefined/);
    const pool=events.find(e=>e.stage==="pool")!.payload as {analogues:{source:number}[]};
    assert.deepEqual(pool.analogues.map(a=>a.source),ids);
    assert.equal(events.some(e=>e.stage==="research_warning"),count<2);
  }
});

test("A founder's explicit coinage exclusion survives an off-brief generator response",async()=>{
  for(const source of ["avoid","notes","interview"]){
    const {ctx,events,jobs,queries}=replay(2);
    const input=await ctx.read();
    if(source==="avoid")input.choices.avoid=["Invented names"];
    else if(source==="notes")input.choices.notes="Please avoid made-up words.";
    else input.choices.include.push(add(input.report.memory,"limits","confirmed","I don't want coined names."));
    input.receipt=approval(fromReport(input.report,input.choices,input.revision));
    ctx.read=async()=>input;
    const model=ctx.model;
    ctx.refill=false;
    ctx.model=async(job,s)=>{
      const response=await model(job,s);
      if(job.role==="generator"){
        const buckets=generatorBuckets(["Nimoru",...samples.slice(1)]);
        buckets[3]={id:"t36",candidates:[{name:"Crisparoo",hook:"A made-up word"}]};
        return {...response,value:{...response.value as object,buckets}};
      }
      return response;
    };
    const out=await runNaming(ctx);
    assert.equal(out.status,"ready");
    const data=jobs[0].data as {recommended:string[];techniques:{id:string}[];coinedAllowed:boolean};
    assert.equal(data.coinedAllowed,false);
    assert.ok(data.recommended.length>=4);
    assert.ok([...data.recommended,...data.techniques.map(t=>t.id)].every(id=>!["t36","t38","t39"].includes(id)));
    assert.doesNotMatch(jobs[0].system,/coined or blended names/);
    const gates=events.find(e=>e.stage==="gates")!.payload as {decisions:{name:string;reasons:string[]}[]};
    for(const name of ["Nimoru","Crisparoo"]){
      assert.ok(gates.decisions.find(x=>x.name===name)?.reasons.includes("owner_exclusion"));
      assert.ok(!queries.some(q=>q.includes(name)));
      assert.ok(!out.collections.flat().some(card=>card.name===name));
    }
  }
});

test("No room for another screening round never waives a required writer reservation",async()=>{
  for(const affordWriters of [true,false]){
    const {ctx,jobs,events}=replay();
    ctx.ledger.available=async names=>names.map((_,i)=>i<10);
    ctx.screenCapacity=extra=>extra&&jobs.length?0:10;
    ctx.reserve=async kind=>kind!=="model"||affordWriters||!jobs.some(job=>job.role==="director");
    const out=await runNaming(ctx);
    assert.equal(jobs.filter(job=>job.role==="generator").length,1);
    if(affordWriters){
      assert.equal(out.status,"ready");
      assert.ok(out.collections.flat().every(row=>row.critic.pass&&row.screen.status==="completed"));
      assert.ok(out.collections.flat().length>0&&out.collections.flat().length<10);
    }else{
      assert.equal(out.status,"held");
      assert.equal(out.reason,"spend_limit");
      assert.ok(!jobs.some(job=>job.role==="writer"));
      assert.ok(!events.some(e=>e.stage==="published"));
    }
  }
});
