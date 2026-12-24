import test from "node:test";
import assert from "node:assert/strict";
import {allowsEmptyCoinage,brandFitScore,compareScores,culturalBrief,director,generator,grade,namingLanguage,styleDirection,wantsCoinedNames,writer} from "../src/lib/naming-engine/editor";
import {fromReport} from "../src/lib/naming-engine/brief";
import {selectTechniques} from "../src/lib/naming-engine/techniques";
import {fixture} from "./naming-fixtures";
import type {MarketStudy} from "../src/lib/naming-engine/research";
import type {Screen} from "../src/lib/naming-engine/research";

function screen(name:string):Screen {
  return {name,status:"completed",queries:[],domains:[],preliminary:true,
    conflict:"no_obvious_match",meaning:"no_obvious_match"};
}
function review(name:string,scores:number[]) {
  return {name,scores,read:"A light sound",sentence:"I asked for "+name+" today.",
    tradeoff:"Check how listeners spell it."};
}

test("Critic pass is mean 5 and above, including a weaker axis",()=>{
  const names=["Floor","WeakAxis","ExactFive","Below"];
  const scored=grade({reviews:[
    review("Floor",[4,7,7,7,7]),
    review("WeakAxis",[4,6,6,6,6]),
    review("ExactFive",[5,5,5,5,5]),
    review("Below",[4,5,5,5,5]),
  ]},names.map(screen));
  const byName=Object.fromEntries(scored.map(row=>[row.name,row]));
  assert.equal(byName.Floor.mean,6.4);
  assert.equal(byName.Floor.pass,true);
  assert.equal(byName.WeakAxis.mean,5.6);
  assert.equal(byName.WeakAxis.pass,true);
  assert.equal(byName.ExactFive.mean,5);
  assert.equal(byName.ExactFive.pass,true);
  assert.equal(byName.Below.mean,4.8);
  assert.equal(byName.Below.pass,false);
});

test("A high average with one low axis still passes when the mean is at least 5",()=>{
  const [row]=grade({reviews:[review("Amber",[10,10,6,10,10])]},[screen("Amber")]);
  assert.equal(row.mean,9.2);
  assert.equal(row.pass,true);
});

test("Brand-fit ranking keeps a low no-explanation name behind a real brand-matched name",()=>{
  const invented=grade({reviews:[review("Nimoru",[4,8,8,8,8])]},[screen("Nimoru")])[0];
  const matched=grade({reviews:[review("Desk Kettle",[7,6,6,7,6])]},[screen("Desk Kettle")])[0];
  assert.equal(invented.pass,true);
  assert.equal(matched.pass,true);
  assert.ok(invented.mean>matched.mean);
  assert.ok(brandFitScore(matched)>brandFitScore(invented));
  assert.ok(compareScores(matched,invented)<0);
});

test("Generator, director and writer prompts keep real-name, screening and story guardrails",()=>{
  const {report,choices}=fixture();
  const brief=fromReport(report,choices,1);
  const market:MarketStudy={status:"completed",queries:[
    {purpose:"analogue",query:"hospitality",status:"completed",checkedAt:"2026-01-01T00:00:00Z",
      results:[{url:"https://example.com/a",title:"A",description:"A",checkedAt:"2026-01-01T00:00:00Z"}]},
    {purpose:"analogue",query:"apparel",status:"completed",checkedAt:"2026-01-01T00:00:00Z",
      results:[{url:"https://example.com/b",title:"B",description:"B",checkedAt:"2026-01-01T00:00:00Z"}]},
  ],competitors:["Rival"],crowded:[],references:[
    {url:"https://example.com/a",title:"A",description:"A",checkedAt:"2026-01-01T00:00:00Z"},
    {url:"https://example.com/b",title:"B",description:"B",checkedAt:"2026-01-01T00:00:00Z"},
  ]};
  const generated=generator(brief,market,[],[]);
  assert.match(generated.system,/16–20 total/);
  assert.match(generated.system,/syllable-salad/);
  assert.match(generated.system,/moodboard/);
  assert.match(generated.system,/Yoruba or Pidgin/);
  assert.match(generated.system,/coined or blended/);
  assert.match(generated.system,/routine captions/);
  assert.doesNotMatch(generated.system,/everyday idioms/);
  assert.doesNotMatch(generated.system,/lived daily rituals/);
  assert.equal((generated.data as {coinedAllowed:boolean}).coinedAllowed,true);
  assert.equal(wantsCoinedNames(brief),true);
  assert.equal(allowsEmptyCoinage(brief),false);
  const judged=director(brief,market,[screen("Desk Kettle")]);
  assert.match(judged.system,/wrong industry/);
  assert.match(judged.system,/noExplanation/);
  assert.match(judged.system,/1–4/);
  assert.match(judged.system,/needs_review/);
  assert.match(judged.system,/adjacent/);
  assert.match(judged.system,/brand taste/);
  assert.match(judged.system,/instruction on a pack/);
  assert.match(judged.system,/inventory count/);
  assert.match(judged.system,/below 5/);
  const written=writer(brief,[screen("Desk Kettle")]);
  assert.match(written.system,/vivid real-life scene/);
  assert.match(written.system,/commercial or channel reason/);
  assert.match(written.system,/punchy memorable line/);
  assert.match(written.system,/honest practical check/);
});

test("Style picks, notes and example brands become active generator and critic direction",()=>{
  const {report,choices}=fixture();
  choices.aesthetics=["Elegant","Minimalist","Luxurious"];
  choices.notes="I want something unique and classy, we have examples like Nescafé, happy coffees, eko brew etc";
  const brief=fromReport(report,choices,1);
  const market:MarketStudy={status:"completed",queries:[
    {purpose:"analogue",query:"hospitality",status:"completed",checkedAt:"2026-01-01T00:00:00Z",
      results:[{url:"https://example.com/a",title:"A",description:"A",checkedAt:"2026-01-01T00:00:00Z"}]},
    {purpose:"analogue",query:"retail",status:"completed",checkedAt:"2026-01-01T00:00:00Z",
      results:[{url:"https://example.com/b",title:"B",description:"B",checkedAt:"2026-01-01T00:00:00Z"}]},
  ],competitors:["Rival"],crowded:[],references:[
    {url:"https://example.com/a",title:"A",description:"A",checkedAt:"2026-01-01T00:00:00Z"},
    {url:"https://example.com/b",title:"B",description:"B",checkedAt:"2026-01-01T00:00:00Z"},
  ]};
  const generated=generator(brief,market,[],[]);
  const judged=director(brief,market,[screen("Nescafe")]);
  for(const prompt of [generated.system,judged.system,styleDirection(brief)]){
    assert.match(prompt,/Elegant/);
    assert.match(prompt,/Minimalist/);
    assert.match(prompt,/Luxurious/);
    assert.match(prompt,/Nescafé/);
    assert.match(prompt,/eko brew/i);
    assert.match(prompt,/unique and classy/);
  }
  assert.match(generated.system,/sleek, refined/);
  assert.match(generated.system,/elevated, ownable and premium/);
  assert.match(judged.system,/print this on a bottle/);
  assert.equal((generated.data as {styleDirection:string}).styleDirection,styleDirection(brief));
  assert.deepEqual((judged.data as {taste:{styles:string[];notes:string}}).taste.styles,["Elegant","Minimalist","Luxurious"]);
  assert.match((judged.data as {taste:{notes:string}}).taste.notes,/Nescafé/);
});

test("Cultural Surprise is a preference, not a language, and still opens cultural territories",()=>{
  const {report,choices}=fixture();
  choices.aesthetics=["Elegant","Minimalist","Luxurious"];
  choices.language={status:"owner_confirmed",value:"Surprise",marksRequired:false,spellings:[]};
  const brief=fromReport(report,choices,1);
  assert.equal(brief.publicScope.language,"Surprise");
  assert.equal(namingLanguage(brief),undefined);
  assert.equal(culturalBrief(brief),true);
  const market:MarketStudy={status:"completed",queries:[
    {purpose:"analogue",query:"hospitality",status:"completed",checkedAt:"2026-01-01T00:00:00Z",
      results:[{url:"https://example.com/a",title:"A",description:"A",checkedAt:"2026-01-01T00:00:00Z"}]},
    {purpose:"analogue",query:"retail",status:"completed",checkedAt:"2026-01-01T00:00:00Z",
      results:[{url:"https://example.com/b",title:"B",description:"B",checkedAt:"2026-01-01T00:00:00Z"}]},
  ],competitors:["Rival"],crowded:[],references:[
    {url:"https://example.com/a",title:"A",description:"A",checkedAt:"2026-01-01T00:00:00Z"},
    {url:"https://example.com/b",title:"B",description:"B",checkedAt:"2026-01-01T00:00:00Z"},
  ]};
  const generated=generator(brief,market,[],[]);
  assert.equal((generated.data as {culturalMode:boolean;namingLanguage:string|null}).culturalMode,true);
  assert.equal((generated.data as {namingLanguage:string|null}).namingLanguage,null);
  assert.match(generated.system,/not a language name/);
  assert.match(generated.system,/Do not treat Surprise as a language/);
  assert.match(generated.system,/geographic and cultural context/);
  assert.match(generated.system,/cultural or place-rooted names/);
  assert.doesNotMatch(generated.system,/confirmed naming language Surprise/);
  const recommended=(generated.data as {recommended:string[]}).recommended;
  assert.ok(recommended.some(id=>["t10","t11","t07"].includes(id)));
  const techniques=(generated.data as {techniques:{id:string}[]}).techniques.map(t=>t.id);
  assert.ok(techniques.includes("t10"));
  const open=selectTechniques("Everyday instant coffee in Lagos",false).map(t=>t.id);
  const cultural=selectTechniques("Everyday instant coffee in Lagos",true).map(t=>t.id);
  assert.ok(open.includes("t39")||open.includes("t36"));
  assert.ok(cultural.includes("t10"));
});

test("A confirmed language still drives cultural naming without treating Surprise as that language",()=>{
  const {report,choices}=fixture();
  choices.language={status:"owner_confirmed",value:"Yorùbá",marksRequired:false,spellings:[]};
  const brief=fromReport(report,choices,1);
  assert.equal(namingLanguage(brief),"Yorùbá");
  assert.equal(culturalBrief(brief),true);
  const market:MarketStudy={status:"completed",queries:[
    {purpose:"analogue",query:"hospitality",status:"completed",checkedAt:"2026-01-01T00:00:00Z",
      results:[{url:"https://example.com/a",title:"A",description:"A",checkedAt:"2026-01-01T00:00:00Z"}]},
    {purpose:"analogue",query:"retail",status:"completed",checkedAt:"2026-01-01T00:00:00Z",
      results:[{url:"https://example.com/b",title:"B",description:"B",checkedAt:"2026-01-01T00:00:00Z"}]},
  ],competitors:["Rival"],crowded:[],references:[
    {url:"https://example.com/a",title:"A",description:"A",checkedAt:"2026-01-01T00:00:00Z"},
    {url:"https://example.com/b",title:"B",description:"B",checkedAt:"2026-01-01T00:00:00Z"},
  ]};
  const generated=generator(brief,market,[],[]);
  assert.match(generated.system,/confirmed naming language Yorùbá/);
  assert.equal((generated.data as {namingLanguage:string|null}).namingLanguage,"Yorùbá");
});

test("Avoiding coined names still closes invented routes without restoring ritual-caption prompts",()=>{
  const {report,choices}=fixture();
  choices.avoid=["coined names"];
  const brief=fromReport(report,choices,1);
  assert.equal(wantsCoinedNames(brief),false);
  const market:MarketStudy={status:"completed",queries:[
    {purpose:"analogue",query:"hospitality",status:"completed",checkedAt:"2026-01-01T00:00:00Z",
      results:[{url:"https://example.com/a",title:"A",description:"A",checkedAt:"2026-01-01T00:00:00Z"}]},
    {purpose:"analogue",query:"retail",status:"completed",checkedAt:"2026-01-01T00:00:00Z",
      results:[{url:"https://example.com/b",title:"B",description:"B",checkedAt:"2026-01-01T00:00:00Z"}]},
  ],competitors:["Rival"],crowded:[],references:[
    {url:"https://example.com/a",title:"A",description:"A",checkedAt:"2026-01-01T00:00:00Z"},
    {url:"https://example.com/b",title:"B",description:"B",checkedAt:"2026-01-01T00:00:00Z"},
  ]};
  const generated=generator(brief,market,[],[]);
  assert.equal((generated.data as {coinedAllowed:boolean}).coinedAllowed,false);
  assert.match(generated.system,/excludes coined or invented names/);
  assert.doesNotMatch(generated.system,/everyday idioms/);
});
