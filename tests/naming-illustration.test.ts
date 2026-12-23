import assert from "node:assert/strict";
import test from "node:test";
import { classifyMotif, directArt, localIllustration } from "../src/lib/naming-art-direction";
import { approveIllustration } from "../src/lib/naming-illustrate";
import { reviewComposition, sanitizeComposition } from "../src/lib/naming-illustration";
import { RESEARCH_STAGES, researchStage } from "../src/lib/naming-progress";
import { blank } from "../src/lib/naming-state";
import { INDUSTRIES, previewRound, type Industry } from "../src/lib/naming-preview-fixtures";
import type { NamingBrief } from "../src/lib/naming-types";

function brief(industry:Industry):NamingBrief {
  const item=INDUSTRIES[industry];
  return {mode:"open",language:"",sources:[],evidence:[...item.evidence],
    scope:{...blank(),subcategory:item.subcategory,market:item.market,job:item.job,price:"Everyday",
      businessModel:item.businessModel,character:item.character,audience:"",channels:"",avoid:"",marksRequired:false}};
}

test("Brand DNA chooses a relevant motif and never defaults an unrelated business to coffee or bakery",()=>{
  assert.equal(classifyMotif(brief("coffee")),"coffee");
  assert.equal(classifyMotif(brief("bakery")),"bakery");
  assert.equal(classifyMotif(brief("skincare")),"skincare");
  assert.equal(classifyMotif(brief("architecture")),"architecture");
  assert.equal(classifyMotif(brief("fashion")),"fashion");
  assert.equal(classifyMotif(brief("fintech")),"fintech");
  const music={...brief("coffee"),scope:{...brief("coffee").scope,subcategory:"Music lessons"},evidence:["Offer · Direct · Piano lessons"]};
  assert.equal(classifyMotif(music),"general");
  assert.equal(directArt(brief("coffee")).emphasis,"your cup?");
  assert.equal(directArt(brief("bakery")).emphasis,"the bag?");
  assert.match(directArt(brief("skincare")).congratulations,/skincare/i);
  assert.notEqual(directArt(music).motif,"coffee");
  assert.notEqual(directArt(music).motif,"bakery");
});

test("Local illustrations stay consistent, pass validation and reject unsafe compositions",()=>{
  for(const industry of Object.keys(INDUSTRIES) as Industry[]){
    const first=localIllustration(brief(industry));
    const second=localIllustration(brief(industry), first);
    assert.equal(second.key, first.key);
    assert.equal(second.composition.subject, INDUSTRIES[industry].subcategory);
    assert.ok(sanitizeComposition(first.composition));
    assert.equal(reviewComposition(first.composition, brief(industry).scope.subcategory).ok, true);
    assert.equal(previewRound(industry).plan.illustration?.key, first.key);
  }
  assert.equal(sanitizeComposition({subject:"Cup",personality:"Warm",palette:{},layers:[]}), null);
  assert.equal(sanitizeComposition({
    subject:"Bottle", personality:"Calm",
    palette:{ink:"#22241e",paper:"#fff6df",accent:"#923952",warm:"#c9683c",gold:"#f2bd51",shadow:"#e9ceb4",wash:"#f7eef2"},
    layers:[{t:"path",d:"M10 10<script>alert(1)</script>",fill:"#923952"}]
  }), null);
});

test("Art Director paid calls stay inside leftover naming slots and fixtures never reserve",async()=>{
  let reserved=0;
  const local=await approveIllustration({brief:brief("skincare")});
  assert.equal(local.source,"local");
  const skipped=await approveIllustration({
    brief:brief("fashion"),
    reserve:async()=>{reserved++;return false},
    model:async()=>{throw new Error("paid call")},
    signal:new AbortController().signal,
  });
  assert.equal(reserved,1);
  assert.equal(skipped.source,"local");
  assert.equal(RESEARCH_STAGES.length,6);
  assert.equal(researchStage(0).title,"Understanding Brand DNA.");
  assert.equal(researchStage(5).title,"Preparing the stories and presentation.");
});
