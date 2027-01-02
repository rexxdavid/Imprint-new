import test from "node:test";
import assert from "node:assert/strict";
import {fromReport} from "../src/lib/naming-engine/brief";
import {director,generator,grade} from "../src/lib/naming-engine/editor";
import {isAbstractMashup,gateNames} from "../src/lib/naming-engine/gates";
import {createResearch,culturalQueryPlan,isLowSignalSource,type ResearchScope} from "../src/lib/naming-engine/research";
import {runNaming,type RunContext} from "../src/lib/naming-engine/run";
import {failureLessons} from "../src/lib/naming-engine/techniques";
import {approval,fixture,generatorBuckets,namingSamples,refillSamples} from "./naming-fixtures";
import type {Ledger} from "../src/lib/naming-engine/ledger";
import type {Job} from "../src/lib/naming-engine/editor";
import type {MarketStudy,Screen} from "../src/lib/naming-engine/research";

function screen(name:string):Screen {
  return {name,status:"completed",queries:[],domains:[],preliminary:true,
    conflict:"no_obvious_match",meaning:"no_obvious_match"};
}

const clothing:ResearchScope={
  subcategory:"clothing",market:"Nigeria",job:"Everyday wear",price:"Affordable",
};

test("Research source filter rejects generic listicles and keeps real brand or category references",()=>{
  assert.equal(isLowSignalSource({
    url:"https://example.com/perks",
    title:"10 Hospitality Brands With Cooler Perks Than a Free Breakfast",
    description:"A clickbait listicle of hotel extras.",
  }),true);
  assert.equal(isLowSignalSource({
    url:"https://www.aarp.org/money/personal-finance/retailer-names",
    title:"How 14 Iconic Retailers Got Their Names",
    description:"A personal-finance roundup of famous store names.",
  }),true);
  assert.equal(isLowSignalSource({
    url:"https://makioh.example/studio",
    title:"Maki Oh",
    description:"Maki Oh is a clothing label known for sculptural Nigerian fashion.",
  }),false);
  assert.equal(isLowSignalSource({
    url:"https://design.example/case",
    title:"A hospitality brand identity case study",
    description:"How a hotel group built a wearable visual system.",
  }),false);
});

test("Outside-category research drops listicles from analogue evidence and keeps brand references",async()=>{
  const queries:string[]=[];
  const engine=createResearch({search:async q=>{
    queries.push(q);
    if(q.includes("brand identity case study")||q.includes("brand design cultural reference"))
      return {status:"completed",results:[
        {url:"https://example.com/listicle",title:"10 Hospitality Brands With Cooler Perks",description:"Cooler perks than breakfast."},
        {url:"https://www.aarp.org/retailers",title:"How 14 Iconic Retailers Got Their Names",description:"Personal finance roundup."},
        {url:"https://atelier.example/case",title:"Atelier Case",description:"A hospitality brand identity case study for a quiet members club."},
      ]};
    return {status:"completed",results:[
      {url:"https://maki.example/"+encodeURIComponent(q),title:"Maki Oh",description:"A clothing brand in Nigeria."},
    ]};
  }});
  const study=await engine.market(clothing);
  const analogueHits=study.queries.filter(q=>q.purpose==="analogue").flatMap(q=>q.results);
  assert.ok(analogueHits.length>=2);
  assert.ok(analogueHits.every(hit=>hit.title==="Atelier Case"));
  assert.ok(!JSON.stringify(study.queries.filter(q=>q.purpose==="analogue")).includes("Cooler Perks"));
  assert.ok(!JSON.stringify(study.queries.filter(q=>q.purpose==="analogue")).includes("AARP")&&
    !analogueHits.some(hit=>/aarp\.org/i.test(hit.url)));
  assert.ok(queries.every(q=>!/brands name origin/.test(q)));
  assert.ok(study.competitors.includes("Maki Oh"));
});

test("Generator and critic keep Jester, category fit and anti-mashup rules without banning 1-3 word names",()=>{
  const {report,choices}=fixture();
  choices.subcategory="clothing";
  choices.businessModel="Ready to wear sold through boutiques";
  choices.market="Nigeria";
  choices.job="Everyday wear";
  choices.price="Affordable";
  choices.aesthetics=["Artistic","Futuristic","Friendly"];
  choices.freedom="surprise";
  choices.notes="Jester";
  const brief=fromReport(report,choices,1);
  const market:MarketStudy={status:"completed",queries:[
    {purpose:"analogue",query:"hospitality",status:"completed",checkedAt:"2026-01-01T00:00:00Z",
      results:[{url:"https://example.com/a",title:"A",description:"A",checkedAt:"2026-01-01T00:00:00Z"}]},
    {purpose:"analogue",query:"retail",status:"completed",checkedAt:"2026-01-01T00:00:00Z",
      results:[{url:"https://example.com/b",title:"B",description:"B",checkedAt:"2026-01-01T00:00:00Z"}]},
  ],competitors:["Maki Oh"],crowded:[],references:[
    {url:"https://example.com/a",title:"A",description:"A",checkedAt:"2026-01-01T00:00:00Z"},
    {url:"https://example.com/b",title:"B",description:"B",checkedAt:"2026-01-01T00:00:00Z"},
  ]};
  const generated=generator(brief,market,[],[]);
  const judged=director(brief,market,[screen("Jester")]);
  for(const prompt of [generated.system,judged.system]){
    assert.match(prompt,/Jester/);
    assert.match(prompt,/Artistic/);
    assert.match(prompt,/Futuristic/);
    assert.match(prompt,/Friendly/);
  }
  assert.match(generated.system,/Affordable versus Luxury and quality|brand tension/);
  assert.match(generated.system,/including when freedom is surprise/);
  assert.match(generated.system,/Velvet Sprint/);
  assert.match(generated.system,/Quiet Flash/);
  assert.match(generated.system,/Dry Lightning/);
  assert.match(generated.system,/Slant Rain/);
  assert.match(generated.system,/one-, two- or three-word name/);
  assert.match(generated.system,/neck tag or storefront/);
  assert.match(judged.system,/Adjective \+ Noun poetry mashup/);
  assert.match(judged.system,/One-, two- and three-word names remain valid/);
  assert.equal(isAbstractMashup("Velvet Sprint"),true);
  assert.equal(isAbstractMashup("Jester"),false);
  assert.equal(isAbstractMashup("North Star"),false);
  assert.ok(!gateNames(["Jester","North Star","Maki Oh Atelier"],{history:[],competitors:[],offer:"clothing"}).some(r=>r.reasons.length));
  const [row]=grade({reviews:[{name:"Jester",scores:[8,8,8,8,8],read:"A wearable clothing name",
    sentence:"I asked for Jester today.",tradeoff:"Check local meaning."}]},[screen("Jester")]);
  assert.equal(row.pass,true);
});

test("Cultural Surprise me keeps research open across regions and verifies sources beyond four searches",async()=>{
  const plan=culturalQueryPlan({...clothing,language:"Surprise me"},"Surprise me");
  assert.ok(plan.length>=4);
  assert.ok(plan.every(([,query])=>!/surprise/i.test(query)));
  assert.ok(plan.every(([,query])=>!/Yoruba|Igbo|Hausa|Nigeria|Lagos/i.test(query)));
  for(const choice of ["Māori","日本語","ʻŌlelo Hawaiʻi","Quechua","Gàidhlig","العربية","Yorùbá","Ainu","Sámi"]) {
    const queries=culturalQueryPlan({...clothing,market:"Accra",language:choice});
    assert.ok(queries.length>=3 && queries.every(([,q])=>q.includes(choice) && !/Accra|Akan/.test(q)));
  }
  assert.deepEqual(culturalQueryPlan({...clothing,language:""}),[]);
  assert.ok(plan.some(([,query])=>/cultural design heritage|cultural brand names/.test(query)));

  const queries:string[]=[];
  const engine=createResearch({search:async q=>{
    queries.push(q);
    return {status:"completed",results:[
      {url:"https://culture.example/"+encodeURIComponent(q),title:"Lagos Atelier",
        description:"A clothing brand and cultural design reference in Nigeria."},
    ]};
  }});
  const study=await engine.market({...clothing,language:"Surprise me"});
  assert.equal(study.status,"completed");
  assert.ok(queries.length>4);
  assert.ok(queries.every(q=>!/surprise/i.test(q)));
  assert.ok(study.queries.some(q=>q.purpose==="cultural"&&q.status==="completed"&&q.results.length));
  assert.ok(study.competitors.length);
  assert.ok(study.queries.filter(q=>q.purpose==="analogue"&&q.results.length).length>=2);

  const {report,choices}=fixture();
  choices.subcategory="clothing";
  choices.businessModel="Ready to wear sold through boutiques";
  choices.market="Nigeria";
  choices.job="Everyday wear";
  choices.price="Affordable";
  choices.aesthetics=["Cultural","Artistic","Friendly"];
  choices.language={status:"owner_confirmed",value:"Surprise me",marksRequired:false,spellings:[]};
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
  const names=namingSamples;
  const ctx:RunContext={
    refill:true,
    run:"cultural-surprise",ledger,signal:new AbortController().signal,
    read:async()=>({report,choices,receipt,revision:1}),
    reserve:async()=>true,
    search:async q=>{
      queries.push(q);
      if(q.startsWith('"'))return {status:"completed",results:[]};
      return {status:"completed",results:[{
        title:"Lagos Atelier",url:"https://culture.example/"+encodeURIComponent(q),
        description:"A clothing brand and cultural design reference in Nigeria.",
      }]};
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
  assert.notEqual(out.status,"held");
  assert.equal(out.status,"ready");
  assert.ok(out.stats.searches>4);
  assert.ok(jobs.length>0);
  const research=events.find(e=>e.stage==="research")?.payload as MarketStudy;
  assert.ok(research.queries.some(q=>q.purpose==="cultural"));
  assert.ok(research.queries.filter(q=>q.purpose==="cultural").every(q=>!/surprise/i.test(q.query)));
});
