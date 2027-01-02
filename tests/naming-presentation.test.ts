import assert from "node:assert/strict";
import test from "node:test";
import { present } from "../src/lib/naming-presentation";
import type { NamingBrief } from "../src/lib/naming-types";
import type { MarketStudy, Query, Source } from "../src/lib/naming-engine/research";

type Ready=Parameters<typeof present>[2];
const checkedAt="2026-01-01T00:00:00Z";
const source=(title:string,id:number):Source=>({
  title,url:"https://example.com/study/"+id,checkedAt,description:"Private result snippet"
});
const query=(purpose:Query["purpose"],results:Source[]):Query=>({
  purpose,query:"private search text",status:"completed",checkedAt,results
});
const references=[source("Bakery directory",0),source("Shop directory",1),source("A hotel",2),source("A music venue",3)];
const market:MarketStudy={status:"completed",references,crowded:[],competitors:["A bakery"],
  queries:[query("category",[references[0]]),query("market",[references[1]]),
    query("analogue",[references[2]]),query("analogue",[references[3]])]};
const pool={opening:"Many local bakeries share the same ending.",analogues:[
  {source:3,interpretation:"Try a short, rhythmic phrase."},{source:2,interpretation:"Suggest a warm welcome."}
]};
function brief(subcategory="Bakery",cultural=false):NamingBrief {
  return {mode:cultural?"cultural":"open",language:cultural?"Yorùbá":"",sources:[],
    evidence:["Offer · Direct · We discussed coffee as an example."],
    scope:{subcategory,market:"Bristol",businessModel:"Walk-up sales",price:"Everyday",job:"Quick breakfast",
      balance:"regional",audience:"",channels:"",character:"",avoid:"",marksRequired:false}};
}
function ready(count=2):Ready {
  const group=(index:number):Ready["collections"][number]=>Array.from({length:5},(_,i)=>{
    const name="Ọ̀nà "+(index*5+i);
    return {name,pronunciation:"Guide",origin:"A creative route",idea:"A central idea",meaning:"A possibility",
      story:"A scene for "+name,why:"Fits the offer",tagline:"A tagline",sentence:"I chose "+name,risk:"Check the spelling.",
      notice:"Preliminary screening only.",interpretation:"creative_proposal",rating:null,saved:false,
      critic:{name,mean:8.6,scores:[9,8,9,8,9],pass:true,read:"Brief and inviting",sentence:"Ask for "+name,tradeoff:"May need repeating"},
      screen:{name,status:"completed",preliminary:true,conflict:i?"no_obvious_match":"unrelated",meaning:i?"no_obvious_match":"definition_found",
        domains:[
          {domain:"ona.com",status:"taken",checkedAt,url:"https://example.com/registry/ona.com"},
          {domain:"ona.ng",status:"not_found",checkedAt,url:null},
          {domain:"ona.co",status:"unknown",checkedAt,url:null}
        ],
        queries:[query("meaning",[source("A dictionary",4),{...source("Bad",5),url:"javascript:alert(1)"}]),
          query("name-brand",[source("Another mention",4)])]}
    };
  });
  return {status:"ready",collections:Array.from({length:count},(_,i)=>group(i)),
    stats:{calls:4,paid:.10,screened:10,domains:40,searches:44,cached:0}};
}

test("Presentation retains the approved brief, collection order, written story and independent rubric",()=>{
  const b=brief(),r=present("run",b,ready(),market,pool);
  assert.equal(r.run,"run");
  assert.deepEqual(r.scope,b.scope);
  assert.deepEqual(r.evidence,b.evidence);
  assert.equal(r.plan.hero.title,"What’s in");
  assert.equal(r.plan.hero.emphasis,"the bag?");
  assert.equal(r.plan.hero.art,"loaf");
  assert.equal(r.plan.groups.length,2);
  assert.equal(r.ideas.length,10);
  assert.equal(r.ideas[5].name,"Ọ̀nà 5");
  const d=r.ideas[0];
  assert.equal(d.origin,"A creative route");
  assert.equal(d.idea,"A central idea");
  assert.equal(d.story,"A scene for Ọ̀nà 0");
  assert.equal(d.meaning,"A possibility");
  assert.equal(d.say,"Guide");
  assert.equal(d.quote,"I chose Ọ̀nà 0");
  assert.equal(d.why,"Fits the offer");
  assert.equal(d.risk,"Check the spelling.");
  assert.equal(d.line,"A tagline");
  assert.deepEqual(d.critic,{mean:8.6,scores:[9,8,9,8,9],read:"Brief and inviting",
    sentence:"Ask for Ọ̀nà 0",tradeoff:"May need repeating"});
  assert.deepEqual(r.ratings,{});
  assert.deepEqual(r.saved,[]);
  assert.deepEqual(r.rejected,[]);
  assert.deepEqual(r.reasons,{});
});

test("Link interpretations to their precise sources while keeping domain uncertainty, local checks and private data separate",()=>{
  const r=present("run",brief(),ready(),market,pool),card=r.ideas[0];
  assert.equal(r.plan.groups.length,2);
  assert.equal(r.plan.insight,pool.opening);
  assert.equal(r.sources[0].url,references[3].url);
  assert.match(r.sources[0].principle,/interpretation.*rhythmic/);
  assert.equal(r.sources[1].url,references[2].url);
  assert.ok(r.sources.some(s=>s.url===references[0].url));
  assert.match(card.screening!.join(" "),/Preliminary.*different field.*possible definition/);
  assert.ok(card.domains!.some(d=>d.includes("ona.com · Registered")));
  assert.ok(card.domains!.some(d=>d.includes("ona.ng · No record found. Availability unconfirmed.")));
  assert.ok(card.domains!.some(d=>d.includes("ona.co · Unknown")));
  assert.deepEqual(card.links!.map(x=>x.url),["https://example.com/study/4","https://example.com/registry/ona.com"]);
  assert.doesNotMatch(JSON.stringify(r),/Private result snippet|private search text|javascript:|"paid"|"stats"/);
});

test("Choose the scene from the subcategory, including weak categories, and vary the coffee palette by brief",()=>{
  const hero=(subject:string,cultural=false)=>present("run",brief(subject,cultural),ready(),market,pool).plan.hero;
  assert.equal(hero("Instant coffee").palette,"forest");
  assert.equal(hero("Coffee",true).palette,"clay");
  assert.equal(hero("Coffee").emphasis,"your cup?");
  for(const [label,art] of [
    ["Coffee tables","object"],["Nigerian packaged snacks","object"],["Nigerian SME fintech","ledger"],
    ["AI productivity tech","screen"],["Lagos architecture","structure"],["Family skincare","bottle"],
    ["Fashion accessories","garment"],["Travel","object"],["Music lessons","object"]
  ])assert.equal(hero(label).art,art);
  assert.equal(present("run",brief("Family skincare"),ready(),market,pool).plan.illustration?.plan?.subject,"bottle");
  assert.doesNotMatch(JSON.stringify(present("run",brief("Family skincare"),ready(),market,pool).plan.illustration),/coffee cup|bakery|bread/i);
  assert.match(hero("Music lessons").scenario,/breakfast|Bristol|recommendation/i);
});

test("Decline incomplete collections, mismatched critics, unresolved screens and unsupported analogues",()=>{
  const render=(r:Ready)=>present("run",brief(),r,market,pool);
  const part=ready();
  part.collections[0].pop();
  assert.equal(render(part).ideas.length,9);
  assert.equal(render(ready(1)).ideas.length,5);
  assert.throws(()=>render(ready(0)),/incomplete_collection/);
  const mixed=ready();
  mixed.collections[0][0].critic.name="A different name";
  assert.throws(()=>render(mixed),/incomplete_review/);
  const failed=ready();
  failed.collections[0][0].screen.status="unavailable";
  assert.throws(()=>render(failed),/incomplete_review/);
  const review=ready();
  review.collections[0][0].screen.conflict="adjacent";
  review.collections[0][0].screen.meaning="needs_review";
  const reviewed=render(review).ideas[0];
  assert.match(reviewed.screening!.join(" "),/nearby commercial use/i);
  assert.match(reviewed.screening!.join(" "),/human check/i);
  const blocked=ready();
  blocked.collections[0][0].screen.conflict="same_category";
  assert.throws(()=>render(blocked),/incomplete_review/);
  const harmful=ready();
  harmful.collections[0][0].screen.meaning="harmful";
  assert.throws(()=>render(harmful),/incomplete_review/);
  assert.throws(()=>present("run",brief(),ready(),market,{...pool,analogues:[{source:0,interpretation:"Invalid"}]}),/ungrounded_analogue/);
});
