import test from "node:test";
import assert from "node:assert/strict";
import {artistDecision,boardDirection,checkRoutes,readBoardArt,type BoardArt} from "../src/lib/studio-live/moodboard";
import type {StudioBrief} from "../src/lib/studio-live/studio-director";

const brief:StudioBrief={
  name:"North Room",story:JSON.stringify({offer:"We tune pianos in rehearsal rooms."}),
  identity:"House type",core:"The distance between the keys sets the spacing.",
  publicTopic:"Music services",logo:{id:"p",digest:"a".repeat(64)},
  lock:{sessionId:"s",projectId:"p",identityDigest:"a".repeat(64),coreDigest:"b".repeat(64)}
};
const tuning:BoardArt={
  evidence:"pianos in rehearsal rooms",signature:"Type follows the intervals between the keys.",
  composition:"An oblique keyboard leads the eye from the room to a single key.",
  headline:"One more run through?",support:"A tuning before rehearsal.",light:"Stage light at dusk.",
  moments:[
    {view:"action",job:"Listen",subject:"The player testing a chord",cue:"Space between the fingers"},
    {view:"detail",job:"Check the setting",subject:"The tuner turns the lever",cue:"A highlight on the pin"},
    {view:"context",job:"See the room",subject:"The piano before rehearsal",cue:"Chairs echo the keys"}
  ],channel:"Private bookings through the school.",posts:[]
};
test("A service needs neither merchandise nor social posts to carry recognition",()=>{
  const art=readBoardArt({...tuning,untrusted:"Extra headline"},brief);
  const send=artistDecision(art,brief);
  assert.deepEqual(send.posts,[]);
  assert.doesNotMatch(JSON.stringify(send),/Extra headline|Private bookings|rehearsal rooms|packaging/);
  assert.match(boardDirection("Last rehearsal",art),/intervals between the keys/);
});

const garments={...brief,story:"Clothes with a contrasting selvage.",photoEvidence:{
  facts:["offer · Overshirt and trousers","launch · Lagos","Future reach · Accra"],
  range:{heroes:["Overshirt","Trousers"],proposals:[{name:"Duffel bag",category:"Travel",priceLevel:"Mid",
    reason:"Matching set",materials:"Cotton",story:"Carry the set"}]}}};
const street:BoardArt={
  evidence:"contrasting selvage",signature:"A raw edge appears only when the wearer moves.",
  composition:"Let the walking figure break into a run of close garment studies.",
  headline:"Turn up the cuff.",support:"Two pieces, one edge.",light:"Bright overcast sky.",
  moments:[
    {view:"action",job:"Show fit",subject:"Overshirt in motion",cue:"Folded cuff"},
    {view:"application",job:"Show the pair",subject:"Trousers beside a shirt",cue:"Selvages line up"},
    {view:"detail",job:"Explain construction",subject:"The hem",cue:"Exposed stitch"}
  ],channel:"View the cut and fit in a flat lookbook.",posts:[
    {job:"Meet the wearer",line:"On the move",visual:"A stride across the street"},
    {job:"Explain fit",line:"Turn",visual:"A sleeve rolls up"},
    {job:"Show construction",line:"The inside edge",visual:"A loop of thread"}
  ]
};
test("A fashion collection can choose a different hierarchy and a full three-post campaign",()=>{
  const art=readBoardArt(street,garments);
  const send=artistDecision(art,garments);
  assert.deepEqual(send.confirmedHeroes,["Overshirt","Trousers"]);
  assert.deepEqual(send.posts,street.posts);
  assert.doesNotMatch(JSON.stringify(send),/Duffel bag/);
  for(const posts of [street.posts.slice(1),street.posts.slice(2),[...street.posts,street.posts[0]]])
    assert.throws(()=>readBoardArt({...street,posts},garments),/incomplete_board_social/);
  for(const key of ["job","line","visual"] as const){
    const copy=structuredClone(street);
    copy.posts[2][key]=copy.posts[0][key].toUpperCase()+"!";
    assert.throws(()=>readBoardArt(copy,garments),/repeated_board_idea/);
  }
});
test("Future markets, proposal-only subjects and production notes cannot become campaign copy",()=>{
  for(const headline of ["Now in Accra","Duffel bag in stock","Use the attached reference image.","Image: woman applying oil","[Add logo]"]){
    assert.throws(()=>readBoardArt({...street,headline},garments),/unsafe_board_copy/);
  }
  const art=readBoardArt(street,garments);
  assert.throws(()=>checkRoutes([{art,purpose:"A new arrival",scene:"An open duffel bag."}],garments),/unapproved_board_subject/);
  art.moments[0].cue="An open duffel bag";
  assert.throws(()=>checkRoutes([{art,purpose:"A new arrival",scene:"Morning walk"}],garments),/unapproved_board_subject/);
  assert.doesNotThrow(()=>readBoardArt({...street,headline:"Proposed duffel bag"},garments));
});

test("Identity restrictions apply beyond customer-facing text",()=>{
  const b={...garments,photoEvidence:{...garments.photoEvidence,facts:["Amber glass and raw linen"]}};
  const art=readBoardArt(street,b);
  for(const scene of ["Frosted white bottles","Campaign inside a smartphone"]){
    assert.throws(()=>checkRoutes([{art,purpose:"Morning",scene}],b),/conflicting_board_scene/);
  }
  assert.throws(()=>readBoardArt({...tuning,evidence:"in"},brief),/unverified_board_evidence/);
});
