import test from "node:test";
import assert from "node:assert/strict";
import {designFromObservations,isLogoTrio} from "../src/lib/identity-engine/logo-research";
import {planLogo} from "../src/lib/identity-engine/logo-strategy";
import {withRepairs,takeRepairs} from "../src/lib/repair-log";
import {matchesRequestedSlots} from "../src/lib/identity-engine/logo-intent";
import {readBoardReview} from "../src/lib/studio-live/board-review";
import {verifyStoryShoot} from "../src/lib/studio-live/story-shoot";
import {validCoreDesign} from "../src/lib/studio-live/contract";
import {deliveryCopyIssue} from "../src/lib/studio-live/publication";
import {nearestChoice,trimText} from "../src/lib/repair-log";

const brief={name:"Daybreak",business:"Coffee sachets",audience:"Night workers",positioning:"A quiet cup",personality:"Warm",meaning:"Morning",use:"Canteen",research:"",avoid:"",initials:"",preference:"open" as const,format:"open" as const};
const plan=planLogo(brief,[]);
const refs=[{source:1,digest:"a".repeat(64),observation:"Three dark arcs repeat along the pack.",avoid:"Avoid a row of identical arcs."}];

function concept(form:string,technique:string,rationale:string){
  return {title:"Dawn "+form,source:1,strategy:{form,technique,basis:1,why:"This form is easier to recognise at the counter.",feature:"An open gap beside the first letter of "+form,insight:"The pack already uses a quiet gap."},
    idea:"The gap from the pack becomes the first thing a tired worker sees for "+form+".",rationale,construction:"Draw the full name with one open counter and a short gap for "+form+"."};
}

test("Live-shaped logo concepts with near-miss form, technique and long rationale are kept",()=>withRepairs(()=>{
  const long="A tired worker can read the name before the shift starts and still recognise it on a small sachet. ".repeat(8);
  const directions=designFromObservations({concepts:[
    concept("Wordmark","Direct",long),
    concept("pictorial mark","negative space","The mark stays clear on a small pack."),
    concept("emblem","custom illustration","The letters carry the morning pause."),
  ]},plan,refs);
  assert.equal(directions.length,3);
  assert.equal(directions[0].strategy?.form,"wordmark");
  assert.equal(directions[1].strategy?.form,"pictorial");
  assert.ok((directions[0].rationale??"").length<=450);
  assert.ok(takeRepairs().length>0);
  assert.equal(isLogoTrio(directions),true);
}));

test("One unusable logo concept does not discard the others",()=>{
  const directions=designFromObservations({concepts:[
    concept("wordmark","direct","The name stays readable on the sachet."),
    {title:"",source:1,strategy:{},idea:"",rationale:"",construction:""},
    concept("emblem","direct","The seal suits a canteen counter."),
  ]},plan,refs);
  assert.equal(directions.length,2);
  assert.equal(isLogoTrio(directions),false);
});

test("Zero usable logo concepts still fail",()=>{
  assert.throws(()=>designFromObservations({concepts:[{},{}]},plan,refs),/logo_concepts_incomplete/);
});

test("Private text in a logo concept is still rejected",()=>{
  const bad=concept("wordmark","direct","Write to founder@example.com about the pack.");
  const directions=designFromObservations({concepts:[bad,concept("emblem","direct","The seal suits a canteen counter.")]},plan,refs);
  assert.equal(directions.length,1);
  assert.equal(directions[0].title,"Dawn emblem");
});

test("One matching logo is still short of a full set",()=>{
  assert.equal(matchesRequestedSlots({kinds:["wordmark"],feelings:[],essential:false} as never,[{strategy:{form:"wordmark",technique:"direct",why:"why",feature:"feature",basis:"Offer"}}]),false);
});

test("Board review keeps a failed quality note as a warning",()=>{
  const seen=(text:string,pass=true)=>({pass,seen:text});
  const review=readBoardReview({
    coherence:seen("Shared gap",false),specificity:seen("Canteen pause",false),mark:seen("Name stays clear"),
    offer:seen("Sachet is visible"),typography:seen("Name is readable"),colour:seen("Warm paper tone"),
    material:seen("Paper pack edge"),integration:seen("Counter scene holds"),posts:[],
  },false);
  assert.equal(review.coherence.pass,false);
});

test("Story shoot requires photographs of two distinct moments",()=>{
  const binding="a".repeat(64),outputs=["b".repeat(64),"c".repeat(64)];
  const frame=(index:number,extra:Record<string,boolean>)=>({index,photographic:true,fitsOccasion:true,natural:true,unbranded:true,noLettering:true,noMerchandise:true,composition:true,...extra});
  verifyStoryShoot({binding,outputs,report:{distinct:true,frames:[frame(0,{}),frame(1,{})]}},binding,outputs);
  assert.throws(()=>verifyStoryShoot({binding,outputs,report:{distinct:true,frames:[frame(0,{unbranded:false}),frame(1,{})]}},binding,outputs),/story_review_required/);
});

test("A long core idea is trimmed and a caption label is not treated as a prompt leak",()=>{
  assert.equal(validCoreDesign({elements:["colour"],idea:"Warm paper. ".repeat(40)},[{id:"colour",title:"Colour",detail:"Paper"}]),true);
  assert.equal(deliveryCopyIssue("Caption: The cup waits on the counter."),undefined);
  assert.equal(trimText("One two three four five",12).length<=12,true);
  assert.equal(nearestChoice("Wordmark",["wordmark","emblem"],"wordmark").value,"wordmark");
});
