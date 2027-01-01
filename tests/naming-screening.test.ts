import test from "node:test";
import assert from "node:assert/strict";
import {createResearch,firecrawlSearch,type FirecrawlClock,type ResearchScope} from "../src/lib/naming-engine/research";
import {director} from "../src/lib/naming-engine/editor";
import {screening,runNaming,type RunContext} from "../src/lib/naming-engine/run";
import {fromReport} from "../src/lib/naming-engine/brief";
import {approval,fixture,generatorBuckets,namingSamples,refillSamples} from "./naming-fixtures";
import {failureLessons} from "../src/lib/naming-engine/techniques";
import type {Ledger} from "../src/lib/naming-engine/ledger";
import type {Job} from "../src/lib/naming-engine/editor";
import type {Screen} from "../src/lib/naming-engine/research";

const coffee:ResearchScope={subcategory:"coffee",market:"Lagos",job:"quiet pause",price:"premium",industry:"beverages"};
const site=(title:string,description:string="",path="one",host="sample.example")=>({
  title,description,url:"https://"+host+"/"+path,
});
const signal=new AbortController().signal;
const instant:FirecrawlClock={sleep:async()=>{}};

function screenRow(partial:Partial<Screen>&Pick<Screen,"name">):Screen{
  return {status:"completed",queries:[],domains:[],preliminary:true,
    conflict:"no_obvious_match",meaning:"no_obvious_match",...partial};
}

test("meaning=needs_review and conflict=adjacent reach the critic instead of being hard-dropped",()=>{
  assert.equal(screening(screenRow({name:"Headroom",meaning:"needs_review"})),"editor");
  assert.equal(screening(screenRow({name:"E Kaaro",meaning:"needs_review"})),"editor");
  assert.equal(screening(screenRow({name:"Count Me In",meaning:"needs_review"})),"editor");
  assert.equal(screening(screenRow({name:"Stirwell",meaning:"needs_review"})),"editor");
  assert.equal(screening(screenRow({name:"Before the First Call",conflict:"adjacent"})),"editor");
  assert.equal(screening(screenRow({name:"Deskspoon",conflict:"unrelated"})),"editor");
  assert.equal(screening(screenRow({name:"Kettle First",conflict:"no_obvious_match"})),"editor");
  assert.equal(screening(screenRow({name:"Rival Roast",conflict:"same_category"})),"reject");
  assert.equal(screening(screenRow({name:"Ugly Word",meaning:"harmful"})),"reject");
  assert.equal(screening(screenRow({name:"Broken",status:"failed",conflict:"unknown",meaning:"unknown"})),"review");
});

test("Ordinary dictionary, YouTube and Issuu meaning pages stay needs_review and are not treated as harmful",async()=>{
  const classify=async(name:string,hits:ReturnType<typeof site>[],language?:string)=>{
    const service=createResearch({search:async q=>({status:"completed",results:q.includes("slang")?hits:[]})});
    return (await service.screen({...coffee,language},[name]))[0];
  };
  const headroom=await classify("Headroom",[site("meaning of Headroom","Headroom meaning in English and everyday use")]);
  assert.equal(headroom.meaning,"no_obvious_match");
  const count=await classify("Count Me In",[site("What is the meaning of COUNT ME IN","YouTube explanation of the phrase Count Me In","watch","youtube.com")]);
  assert.equal(count.meaning,"no_obvious_match");
  const issuu=await classify("Stirwell",[site("Stirwell","Issuu magazine uses Stirwell as a chapter title","doc","issuu.com")]);
  assert.equal(issuu.meaning,"no_obvious_match");
  const cultural=await classify("E Kaaro",[site("E Kaaro","E Kaaro appears on a Yoruba greeting page")],"Yorùbá");
  assert.equal(cultural.meaning,"needs_review");
  const harmful=await classify("Headroom",[site("Headroom","Headroom is an offensive slur in this market")]);
  assert.equal(harmful.meaning,"harmful");
});

test("Meaning queries keep the market and dictionary terms and never inject Surprise me",async()=>{
  const queries:string[]=[];
  const service=createResearch({search:async q=>{queries.push(q);return {status:"completed",results:[]};}});
  await service.screen({...coffee,language:"Surprise me"},["Headroom"]);
  const meaning=queries.find(q=>q.includes("meaning slang dictionary"));
  assert.ok(meaning);
  assert.equal(meaning,'"Headroom" Lagos meaning slang dictionary');
  assert.doesNotMatch(meaning,/Surprise me/i);
  queries.length=0;
  await service.screen({...coffee,language:"Yorùbá"},["E Kaaro"]);
  assert.ok(queries.some(q=>q==='"E Kaaro" Yorùbá Lagos meaning slang dictionary'));
  queries.length=0;
  await service.screen({...coffee,language:"inspired"},["Stirwell"]);
  assert.ok(queries.some(q=>q==='"Stirwell" Lagos meaning slang dictionary'));
});

test("Loosely similar coffee phrases and social posts are not same_category collisions",async()=>{
  const classify=async(name:string,hit:ReturnType<typeof site>)=>{
    const service=createResearch({search:async q=>({status:"completed",results:q.includes("slang")?[]:[hit]})});
    return (await service.screen(coffee,[name]))[0];
  };
  const loose=await classify("Before the First Call",site(
    "Before Duty Calls Coffee Company",
    "The barista smiles right before the first call comes in at Before Duty Calls Coffee Company.",
  ));
  assert.notEqual(loose.conflict,"same_category");
  assert.ok(["adjacent","unrelated"].includes(loose.conflict));
  const social=await classify("Headroom",site(
    "Headroom Coffee",
    "Headroom Coffee shop photo from this morning.",
    "post","instagram.com",
  ));
  assert.notEqual(social.conflict,"same_category");
  const brand=await classify("Headroom",site("Headroom Coffee","Headroom Coffee is a specialty coffee shop in Lagos."));
  assert.equal(brand.conflict,"same_category");
});

test("Failed Firecrawl queries keep an HTTP or transport reason instead of a null error",async()=>{
  const failed=createResearch({search:firecrawlSearch("fixture-only",async()=>Response.json({success:false},{status:503}),instant)});
  const [row]=await failed.screen(coffee,["Headroom"]);
  assert.equal(row.status,"failed");
  assert.ok(row.queries.every(q=>q.status==="failed"&&q.error==="http_503"));
  const network=createResearch({search:firecrawlSearch("fixture-only",async()=>{throw Error("socket hang up");},instant)});
  const [down]=await network.screen(coffee,["Stirwell"]);
  assert.equal(down.status,"failed");
  assert.ok(down.queries.every(q=>q.error==="network"));
  const limited=firecrawlSearch("fixture-only",async()=>Response.json({success:false},{status:429,headers:{"retry-after":"1"}}),instant);
  const exhausted=await limited("coffee Lagos competing brands",signal);
  assert.equal(exhausted.status,"failed");
  assert.equal(exhausted.error,"http_429");
});

test("Firecrawl keeps screening through 80+ queries across repeated 10-per-minute windows",async()=>{
  let now=0,inWindow=0,calls=0;
  const waits:number[]=[];
  const clock:FirecrawlClock={
    now:()=>now,
    sleep:async ms=>{waits.push(ms);now+=ms;inWindow=0;},
  };
  const search=firecrawlSearch("fixture-only",async()=>{
    calls++;
    if(inWindow>=10)return Response.json({success:false},{status:429,headers:{"retry-after":"60"}});
    inWindow++;
    return Response.json({success:true,data:{web:[site("Quay","A Lagos coffee note.",String(calls))]}});
  },clock);
  const results=await Promise.all(Array.from({length:84},(_,i)=>search("query "+i,signal)));
  assert.equal(results.length,84);
  assert.ok(results.every(row=>row.status==="completed"));
  assert.ok(waits.length>=7);
  assert.ok(calls>=84);
  assert.ok(results.every(row=>!row.error));
});

test("A naming run sends needs_review and adjacent survivors to the critic with review notes",async()=>{
  const {report,choices}=fixture();
  choices.language={status:"owner_confirmed",value:"Yorùbá",marksRequired:false,spellings:[]};
  const brief=fromReport(report,choices,1);
  const receipt=approval(brief);
  const jobs:Job[]=[];
  const events:{stage:string;payload:unknown}[]=[];
  const ledger:Ledger={
    async start(){},async event(_,stage,payload){events.push({stage,payload})},
    async decision(){throw Error("no automatic rating")},
    async available(names){return names.map(()=>true)},
    async publish(){return true},
    async lessons(ids){return failureLessons.filter(l=>ids.includes(l.id))},
    cache:{get:async()=>null,set:async()=>{}},
  };
  const names=["Headroom","E Kaaro","Count Me In","Stirwell","Before the First Call",
    ...namingSamples.filter(n=>!["Headroom","E Kaaro","Count Me In","Stirwell","Before the First Call","Basket","Ticket","Undated"].includes(n))].slice(0,20);
  // Pools interleave five creative territories. Put each edge case at the
  // front of a territory so a bounded first batch still exercises all five.
  for(const [i,name] of ["Headroom","E Kaaro","Count Me In","Stirwell","Before the First Call"].entries()){
    const at=names.indexOf(name);[names[i*4],names[at]]=[names[at],names[i*4]];
  }
  const ctx:RunContext={
    refill:true,
    run:"relaxed-screening",ledger,signal:new AbortController().signal,
    read:async()=>({report,choices,receipt,revision:1}),
    reserve:async()=>true,
    search:async q=>{
      if(!q.startsWith('"'))return {status:"completed",results:[{title:"Amber Field",url:"https://example.com/evidence-"+encodeURIComponent(q),description:"A sourcing example."}]};
      const name=q.match(/^"([^"]+)"/)?.[1]??"";
      if(q.includes("slang")){
        if(["Headroom","Count Me In","Stirwell","E Kaaro"].includes(name))
          return {status:"completed",results:[site("meaning of "+name,"What is the meaning of "+name+" on a dictionary page")]};
        return {status:"completed",results:[]};
      }
      if(name==="Before the First Call")
        return {status:"completed",results:[site("Before Duty Calls Coffee Company","A nearby coffee company mention of Before the First Call")]};
      return {status:"completed",results:[]};
    },
    rdap:async()=>({status:"unknown",url:null}),
    model:async job=>{
      jobs.push(job);
      if(job.role==="generator")return {costUSD:.02,value:{
        opening:"Look for a buying ritual.",analogues:[{source:2,interpretation:"A moment of relief."},{source:3,interpretation:"A practical gesture."}],
        buckets:generatorBuckets(jobs.filter(j=>j.role==="generator").length===1?names:refillSamples)}};
      const rows=(job.data as {names:{name:string}[]}).names;
      if(job.role==="director")return {costUSD:.01,value:{reviews:rows.map(({name})=>({name,
        scores:[8,8,8,8,8],read:"A light sound",sentence:"I asked for "+name+" today.",
        tradeoff:"Check how listeners spell it."}))}};
      return {costUSD:.03,value:{cards:rows.map(({name})=>({name,pronunciation:name,origin:"Sound",meaning:"An association",
        idea:"A fresh start",story:"Imagine someone mentioning "+name+" to a friend.",why:"Easy to say at the counter.",
        tagline:"Begin here",sentence:"Please bring "+name+".",risk:"Check local meanings."}))}};
    },
  };
  const out=await runNaming(ctx);
  const preliminary=events.filter(e=>e.stage==="preliminary").flatMap(e=>
    (e.payload as {checks:{row:{name:string;conflict:string;meaning:string};disposition:string}[]}).checks);
  for(const name of ["Headroom","E Kaaro","Count Me In","Stirwell"]){
    const row=preliminary.find(c=>c.row.name===name);
    assert.ok(row,name);
    assert.equal(row.disposition,"editor",name);
    assert.equal(row.row.meaning,"needs_review",name);
  }
  const firstCall=preliminary.find(c=>c.row.name==="Before the First Call");
  assert.ok(firstCall);
  assert.equal(firstCall.disposition,"editor");
  assert.notEqual(firstCall.row.conflict,"same_category");
  const directorJob=jobs.find(j=>j.role==="director");
  assert.ok(directorJob);
  const judged=(directorJob.data as {names:{name:string;notes:string[];meaning:string;conflict:string}[]}).names;
  for(const name of ["Headroom","Count Me In","Stirwell","Before the First Call"])
    assert.ok(judged.some(row=>row.name===name),name);
  assert.ok(judged.some(row=>row.meaning==="needs_review"&&row.notes.some(note=>/human check/i.test(note))));
  assert.equal(out.status,"ready");
  const critic=director(brief,{status:"completed",queries:[],competitors:[],crowded:[],references:[]},[
    screenRow({name:"Headroom",meaning:"needs_review"}),
  ]);
  assert.equal((critic.data as {names:{notes:string[]}[]}).names[0].notes.length>0,true);
});
