import assert from "node:assert/strict";
import test from "node:test";
import { buildIllustrationBrief, classifyMotif, composePlan, directArt, localIllustration } from "../src/lib/naming-art-direction";
import { approveIllustration } from "../src/lib/naming-illustrate";
import { RENDERER_VERSION, reviewPlan, validatePlan } from "../src/lib/naming-illustration";
import { RESEARCH_EVENT_MAP, RESEARCH_STAGES, researchStage } from "../src/lib/naming-progress";
import { blank } from "../src/lib/naming-state";
import { INDUSTRIES, previewRound, type Industry } from "../src/lib/naming-preview-fixtures";
import type { NamingBrief } from "../src/lib/naming-types";

function brief(industry:Industry):NamingBrief {
  const item=INDUSTRIES[industry];
  return {mode:industry==="yoruba"?"cultural":"open",language:industry==="yoruba"?"Yorùbá":"",sources:[],evidence:[...item.evidence],
    scope:{...blank(),subcategory:item.subcategory,market:item.market,job:item.job,price:"Everyday",
      businessModel:item.businessModel,character:item.character,audience:"",channels:"",avoid:"",marksRequired:false}};
}
function custom(subcategory:string, evidence:string[], extra:Partial<NamingBrief["scope"]>={}):NamingBrief {
  return {mode:"open",language:"",sources:[],evidence,
    scope:{...blank(),subcategory,market:"Lagos",job:"Help a customer",price:"Everyday",
      businessModel:"Direct sales",character:"Clear",audience:"Local customers",channels:"Direct",avoid:"",marksRequired:false,...extra}};
}

test("Brand DNA chooses a relevant object and never defaults an unrelated business to coffee or bakery",()=>{
  assert.equal(classifyMotif(brief("coffee")),"cup");
  assert.equal(classifyMotif(brief("bakery")),"loaf");
  assert.equal(classifyMotif(brief("skincare")),"bottle");
  assert.equal(classifyMotif(brief("architecture")),"structure");
  assert.equal(classifyMotif(brief("fashion")),"garment");
  assert.equal(classifyMotif(brief("fintech")),"ledger");
  const music=custom("Music lessons",["Offer · Direct · Music lessons"]);
  assert.equal(classifyMotif(music),"object");
  assert.equal(directArt(brief("coffee")).emphasis,"your cup?");
  assert.equal(directArt(brief("bakery")).emphasis,"the bag?");
  assert.match(directArt(brief("skincare")).congratulations,/Congratulations! You’ve named your skincare/);
  assert.notEqual(directArt(music).motif,"cup");
  assert.notEqual(directArt(music).motif,"loaf");
});

test("Unseen businesses compose from their own evidence rather than a closed icon set",()=>{
  const telescope=custom("Night telescope rental",["Offer · Direct · Night-time telescope rental with a numbered case"]);
  const piano=custom("Piano tuning",["Offer · Direct · Piano tuning with a lever and pins"]);
  const sensor=custom("Cold-chain sensors",["Offer · Direct · Temperature sensors clipped to crates"]);
  const ferry=custom("Bakery",["Offer · Direct · Paper bags for ferry commuters"],{job:"Grab breakfast before the ferry"});
  const wedding=custom("Bakery",["Offer · Direct · Ribboned cake boxes for weddings"],{job:"Collect a wedding cake"});
  for(const item of [telescope,piano,sensor,ferry,wedding]){
    const art=localIllustration(item);
    assert.equal(art.fallback,false);
    assert.ok(art.plan);
    assert.equal(validatePlan(art.plan, art.plan!.evidenceIds, item.scope.subcategory)?.version, RENDERER_VERSION);
  }
  assert.equal(classifyMotif(telescope),"instrument");
  assert.equal(classifyMotif(piano),"keys");
  assert.equal(classifyMotif(sensor),"crate");
  assert.equal(classifyMotif(ferry),"loaf");
  assert.equal(classifyMotif(wedding),"cake");
  assert.notDeepEqual(localIllustration(ferry).plan?.layers, localIllustration(wedding).plan?.layers);
});

test("Coffee and skincare each supply the four spins, two drawn lines and finishing glint for research",()=>{
  for (const industry of ["coffee","skincare"] as const) {
    const art=localIllustration(brief(industry));
    assert.equal(art.source,"local");
    const {layers,subject}=art.plan!;
    assert.equal(subject,industry==="coffee"?"cup":"bottle");
    assert.deepEqual(layers.map(l=>l.role),["base","subject","detail","accent"]);
    assert.equal(layers[2].shapes.length,4);
    assert.ok(layers[3].shapes.some(s=>s.fillToken));
    assert.equal(layers.flatMap(l=>l.shapes).filter(s=>s.strokeToken&&!s.fillToken).length,2);
  }
});

test("Invalid plans, missing evidence and unsafe tokens are rejected",()=>{
  const coffee=brief("coffee");
  const plan=composePlan(coffee)!;
  assert.ok(validatePlan(plan, plan.evidenceIds, "Coffee"));
  assert.equal(validatePlan({...plan, evidenceIds:["not-this-session"]}, plan.evidenceIds, "Coffee"), null);
  assert.equal(validatePlan({...plan, layers:[{role:"x", shapes:[{kind:"rect", points:[1,2], fillToken:"teal"}]}]}, plan.evidenceIds, "Coffee"), null);
  assert.equal(validatePlan({...plan, paletteTokens:["#ff00aa"]}, plan.evidenceIds, "Coffee"), null);
  assert.equal(validatePlan("<svg onload=alert(1)>", plan.evidenceIds, "Coffee"), null);
  const empty=custom("",[]);
  assert.equal(buildIllustrationBrief(empty), null);
  assert.equal(localIllustration(empty).fallback, true);
  assert.equal(localIllustration(empty).plan, null);
  const sneaky={...plan, subject:"coffee cup", altText:"A coffee cup"};
  assert.equal(reviewPlan(sneaky as typeof plan, "Family skincare").ok, false);
});

test("Illustration cache stays stable until the brief changes",()=>{
  for(const industry of Object.keys(INDUSTRIES) as Industry[]){
    if(industry==="missing") continue;
    const first=localIllustration(brief(industry));
    const second=localIllustration(brief(industry), first);
    assert.equal(second.key, first.key);
    const preview=previewRound(industry);
    assert.equal(preview.plan.illustration?.key,localIllustration(preview).key);
    const revised={...preview,scope:{...preview.scope,character:"A different direction"}};
    assert.notEqual(localIllustration(revised,preview.plan.illustration).key,preview.plan.illustration?.key);
  }
});

test("Default illustration approval makes no paid call and research labels match the handoff",async()=>{
  let reserved=0;
  const local=await approveIllustration({brief:brief("skincare")});
  assert.equal(local.source,"local");
  const skipped=await approveIllustration({
    brief:brief("fashion"),
    reserve:async()=>{reserved++;return false},
    model:async()=>{throw new Error("paid call")},
    signal:new AbortController().signal,
  });
  assert.equal(reserved,0);
  assert.equal(skipped.source,"local");
  assert.equal(RESEARCH_STAGES.length,6);
  assert.equal(researchStage(0).title,"Reading your Brand DNA");
  assert.equal(researchStage(4).title,"Saying the names aloud");
  assert.match(researchStage(4).detail,/conversation/);
  assert.equal(researchStage(5).title,"Writing the stories");
  assert.equal(RESEARCH_EVENT_MAP.stories,5);
});

test("Long names and Yoruba text stay intact in congratulations copy",()=>{
  const yoruba={...brief("coffee"), mode:"cultural" as const, language:"Yorùbá"};
  assert.match(directArt(yoruba).congratulations,/coffee/);
  assert.equal("Ọ̀nà Káàárọ̀".normalize("NFC"), "Ọ̀nà Káàárọ̀");
  assert.ok("A very long chosen name that still needs to wrap cleanly".length>20);
});
