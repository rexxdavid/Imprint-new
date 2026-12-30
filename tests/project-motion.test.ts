import assert from "node:assert/strict";
import test from "node:test";
import {motionPaper,projectOpening} from "../components/motion/project-motion";
import {currentMotionSource} from "../components/motion/motion-source";
import {savedResearchPlan} from "../components/naming/saved-research";
import {previewRound} from "../src/lib/naming-preview-fixtures";
import {directedScene} from "../src/lib/naming-scene";
import {buildIllustrationBrief,localIllustration} from "../src/lib/naming-art-direction";

test("Naming keeps a directed research scene even in a category with a stock plate",()=>{
  const round=previewRound("coffee");
  const ref=buildIllustrationBrief(round)!.evidenceIds[0];
  const scene=directedScene({
    ref,subject:"A coffee cup",title:["A morning","ritual"],moment:"Coffee before the morning commute.",
    layers:[
      [["e","shadow",140,219,91,11]],
      [["p","teal",80,107,203,107,185,208,96,208]],
      [["e","cocoa",142,107,62,14],["e","gold",144,162,17,12],["e","clay",143,162,9,6],["e","cream",124,120,4,3]],
      [["l","cream",140,50,146,90,3],["l","cream",152,44,160,90,3]]]
  },round);
  assert.ok(scene?.plan);
  assert.deepEqual(savedResearchPlan(round,scene),scene.plan);
  assert.notDeepEqual(scene.plan.layers,localIllustration(round).plan?.layers);
});

test("A changed market, different evidence, missing art or fallback cannot borrow an old image",()=>{
  const round=previewRound("coffee"), art=localIllustration(round);
  assert.ok(art.plan);
  assert.deepEqual(savedResearchPlan(round,art),art.plan);
  assert.equal(savedResearchPlan({...round,scope:{...round.scope,market:"A different city"}},art),null);
  assert.equal(savedResearchPlan({...round,evidence:[]},art),null);
  assert.equal(savedResearchPlan(round,{...art,plan:{...art.plan,evidenceIds:["elsewhere"]}}),null);
  assert.equal(savedResearchPlan(round,{...art,fallback:true}),null);
  assert.equal(savedResearchPlan(round,{...art,plan:null}),null);
  assert.equal(savedResearchPlan(round),null);
});

test("Ink only uses the current project and the exact selected version, including late decodes",()=>{
  const first={image:"first",model:"test",at:"yesterday",costUSD:0},latest={...first,image:"updated"};
  const choice={index:1,version:1};
  const record={id:"client-a",choice,book:{1:[first,latest]}};
  const decoded={...choice,caseId:record.id,sketch:latest};
  assert.ok(currentMotionSource(decoded,record,choice));
  assert.equal(currentMotionSource(undefined,record,choice),false);
  assert.equal(currentMotionSource({...decoded,caseId:"other"},record,choice),false);
  assert.equal(currentMotionSource({...decoded,version:0,sketch:first},record,choice),false);
  assert.equal(currentMotionSource({...decoded,sketch:first},record,choice),false);
  assert.equal(currentMotionSource(decoded,{...record,choice:null},choice),false);
  assert.equal(currentMotionSource(decoded,{...record,choice:{index:0,version:1}},choice),false);
});

test("Identity review and Studio core use the exact canvas regardless of palette order",()=>{
  const ink={role:"ink",hex:"#113355"},paper={role:"canvas",hex:"#E4E6A9"};
  assert.equal(motionPaper([ink,paper]),paper.hex);
  assert.equal(motionPaper([{...paper,hex:"#eeddCC"},ink]),"#eeddCC");
  assert.equal(motionPaper([ink]),"#fffefa");
  assert.equal(motionPaper([{...paper,hex:"url(#wrong)"}]),"#fffefa");
});

test("Studio opens the bag and curtains only for a saved selection and actual logo",()=>{
  const project={selected:"b",logo:"saved",boards:[{id:"b",title:"B",copy:"B",image:"image-b"}]};
  assert.equal(projectOpening({...project,stage:"ready",logo:undefined}),"core-elements");
  for(const stage of ["planning","applications","building","verifying"] as const){
    assert.equal(projectOpening({...project,stage}),stage==="planning"||stage==="applications"?"brand-applications":"brand-reveal");
    assert.equal(projectOpening({...project,stage,selected:"a"}),null);
    assert.equal(projectOpening({...project,stage,logo:undefined}),null);
    assert.equal(projectOpening({...project,stage,selected:undefined}),null);
  }
  for(const stage of ["boards","review","paused","revealed"] as const)
    assert.equal(projectOpening({...project,stage}),null);
});
