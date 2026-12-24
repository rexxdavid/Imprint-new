import test from "node:test";
import assert from "node:assert/strict";
import {brandFitScore,compareScores,director,generator,grade,writer} from "../src/lib/naming-engine/editor";
import {fromReport} from "../src/lib/naming-engine/brief";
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
  assert.match(generated.system,/everyday idioms/);
  assert.equal((generated.data as {coinedAllowed:boolean}).coinedAllowed,false);
  const judged=director(brief,market,[screen("Desk Kettle")]);
  assert.match(judged.system,/wrong industry/);
  assert.match(judged.system,/noExplanation/);
  assert.match(judged.system,/1–4/);
  assert.match(judged.system,/needs_review/);
  assert.match(judged.system,/adjacent/);
  const written=writer(brief,[screen("Desk Kettle")]);
  assert.match(written.system,/vivid real-life scene/);
  assert.match(written.system,/commercial or channel reason/);
  assert.match(written.system,/punchy memorable line/);
  assert.match(written.system,/honest practical check/);
});
