import test from "node:test";
import assert from "node:assert/strict";
import { openStudio, advanceStudio, revealedPdf, type StudioState, type StudioEvent } from "../src/lib/studio-live/studio-flow";

const asset = (id: string) => ({id, digest: id.repeat(64)});
const lock = {projectId:"p", sessionId:"s", identityDigest:asset("a").digest, coreDigest:asset("b").digest};
const boards = ["1","2","3"].map(id => ({id, title:"Look "+id, story:"A story.", lock, asset:asset(id),pixelDigest:asset(id).digest}));
const source = {lock, boardId:"2", boardDigest:asset("2").digest};
const plan = {...source, research:asset("c"), media:[
  {medium:"illustration", purpose:"Show use"},
  {medium:"3D", purpose:"Show construction"},
]};
const applications = ["4","5","6"].map(id => ({...source, id, title:id, purpose:"Show use "+id, asset:asset(id)}));
const step = (state:StudioState,event:StudioEvent) => advanceStudio(state, lock, state.revision, event);
function initial() { return openStudio(lock,boards); }
function selected() { return step(initial(),{type:"select", boardId:"2"}); }
function reviewed() {
  const planned = step(selected(),{type:"plan", plan});
  return step(planned,{type:"applications",applications});
}
function verifying() {
  const review = reviewed();
  const approved = step(review,{type:"approve"});
  return step(approved,{type:"pdf_created",pdf:{...source, asset:asset("d"), story:"The brand story",
    approvalRevision:review.revision, pages:8}});
}
const verified = {type:"pdf_checked",digest:asset("d").digest,pages:8,verified:true} as const;

test("three distinct boards carry one pinned identity and one core",()=>{
  assert.throws(()=>openStudio(lock,boards.map(b=>({...b,pixelDigest:asset("a").digest}))),/duplicate_board_pixels/);
  assert.throws(()=>openStudio(lock,boards.map(b=>({...b,pixelDigest:""}))),/missing_board_pixels/);
  assert.throws(()=>openStudio(lock,boards.slice(1)),/three_required/);
  assert.throws(()=>openStudio(lock,[boards[0],boards[0],boards[1]]), /duplicate_proof/);
  for (const field of ["projectId","sessionId","identityDigest","coreDigest"]) {
    const changed = {...lock, [field]:asset("f").digest};
    assert.throws(()=>openStudio(lock,[...boards.slice(0,2), {...boards[2], lock:changed}]), /different_identity/);
    assert.throws(()=>advanceStudio(initial(),changed,1,{type:"select",boardId:"1"}),/stale_identity/);
  }
  const copy = structuredClone(boards), state = openStudio(lock,copy);
  copy[0].title = "different";
  assert.equal(state.boards[0].title, "Look 1");
  assert.ok(Object.isFrozen(state.boards[0].asset));
});

test("no plan without a selection, no arbitrary number of shots or limited media types",()=>{
  assert.throws(()=>step(initial(),{type:"plan",plan}),/selection_required/);
  assert.throws(()=>step(initial(),{type:"select",boardId:"missing"}),/unknown_board/);
  assert.throws(()=>step(selected(),{type:"applications",applications}),/plan_required/);
  assert.throws(()=>step(selected(),{type:"plan",plan:{...plan,boardDigest:asset("1").digest}}),/stale_board/);
  for (const media of [[],plan.media,Array.from({length:19},()=>plan.media[0])]) {
    assert.equal(step(selected(),{type:"plan",plan:{...plan,media}}).plan?.media.length,media.length);
  }
});

test("changing moodboards invalidates earlier results and stale writes",()=>{
  const prev=reviewed(), next=step(prev,{type:"select",boardId:"1"});
  assert.equal(next.stage,"planning");
  assert.equal(next.applications,undefined);
  assert.equal(next.plan,undefined);
  assert.throws(()=>step(next,{type:"plan",plan}),/stale_board/);
  assert.throws(()=>advanceStudio(next,lock,prev.revision,{type:"approve"}),/stale_revision/);
});

test("application review requires the right three proofs and targeted corrections",()=>{
  const planned=step(selected(),{type:"plan",plan});
  const bags=applications.map((a,i)=>({...a,title:["Bag","Carry bag","Shopping bag"][i],
    purpose:i===0?"Carry the purchase home.":"CARRY  the purchase home"}));
  assert.throws(()=>step(planned,{type:"applications",applications:bags}),/duplicate_application_purpose/);
  assert.throws(()=>step(planned,{type:"applications",applications:applications.slice(1)}),/three_required/);
  assert.throws(()=>step(planned,{type:"applications",applications:applications.map(a=>({...a,boardId:"1"}))}),/stale_board/);
  const first=step(reviewed(),{type:"request_change",applicationId:"4",note:"Adjust copy"});
  const second=step(first,{type:"request_change",applicationId:"5",note:"Adjust size"});
  assert.throws(()=>step(second,{type:"approve"}),/review_required/);
  assert.throws(()=>step(second,{type:"revise",application:applications[2]}),/unrequested_revision/);
  assert.throws(()=>step(second,{type:"revise",application:applications[1]}),/unchanged_proof/);
  const revision=step(second,{type:"revise",application:{...applications[1],asset:asset("e")}});
  assert.equal(revision.stage,"changes");
  const review=step(revision,{type:"revise",application:{...applications[0],asset:asset("f")}});
  assert.deepEqual(review.applications?.[2],applications[2]);
  assert.equal(review.stage,"review");
  assert.equal(review.approvalRevision,undefined);
  assert.equal(step(review,{type:"approve"}).approvalRevision,review.revision);
});

test("PDF generation and verification are distinct, bound to approval and file digest",()=>{
  const v=verifying();
  assert.throws(()=>revealedPdf(v,lock),/reveal_unavailable/);
  assert.throws(()=>step(reviewed(),{type:"pdf_created",pdf:v.pdf!}),/unapproved_set/);
  const building=step(reviewed(),{type:"approve"});
  assert.throws(()=>step(building,{type:"pdf_created",pdf:{...v.pdf!,approvalRevision:999}}),/unapproved_set/);
  assert.throws(()=>step(building,verified),/unexpected_pdf/);
  assert.throws(()=>step(v,{...verified,digest:asset("e").digest}),/unexpected_pdf/);
  const ready=step(v,verified);
  assert.deepEqual(revealedPdf(ready,lock),v.pdf);
  assert.throws(()=>revealedPdf(ready,{...lock,sessionId:"other"}),/reveal_unavailable/);
  assert.throws(()=>step(ready,{type:"approve"}),/review_required/);
});

test("failed checks keep customer decisions and require a rebuilt PDF",()=>{
  for(const check of [{...verified,pages:7},{...verified,verified:false}]){
    const v=verifying(),failed=step(v,check);
    assert.equal(failed.stage,"failed");
    assert.throws(()=>revealedPdf(failed,lock),/reveal_unavailable/);
    const retry=step(failed,{type:"retry"});
    assert.equal(retry.stage,"building");
    assert.equal(retry.pdf,undefined);
    assert.equal(retry.selectedBoardId,v.selectedBoardId);
    assert.equal(retry.approvalRevision,v.approvalRevision);
    assert.deepEqual(retry.applications,v.applications);
  }
  const interrupted=step(verifying(),{type:"fail",reason:"verification_service_busy"});
  assert.equal(step(interrupted,{type:"retry"}).stage,"verifying");
});

