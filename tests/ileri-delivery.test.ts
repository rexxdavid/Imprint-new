import assert from "node:assert/strict";
import {test} from "node:test";
import {copyConflicts,reviewIssues,type Inspection,type DeliveryReview} from "../src/lib/studio-live/delivery-policy";

const concept=(name:string)=>({name,reason:"Continue the balm ritual",category:"Body care",priceLevel:"Comparable tier",
  materials:"Amber apothecary glass",story:"A compact daily ritual"});
const heroes=["Body oils","Shea-baobab balms"];
function approval(){
  const proof:Inspection={assets:["cover","reveal","scene","scene","scene"].map((role,i)=>({
    id:String(i),path:"page "+i,kind:"image",role:role as "cover"|"reveal"|"scene"})),issues:[],
    version:"one",paths:Array.from({length:51},(_,i)=>"file-"+i),facts:["Amber apothecary glass, raw linen, ₦18,000–₦28,000."],
    fonts:["Fraunces"],range:{heroes,proposals:[concept("Hand balm"),concept("Foot balm")]}};
  const decision:DeliveryReview={version:"one",reviewer:"Reviewer",promised:[...proof.paths],facts:true,clean:true,master:true,
    checkedAssets:proof.assets.map(a=>a.id),
    typography:true,concepts:true,scenes:proof.assets.map(({id},i)=>({id,lead:heroes[i%2],shown:i<2?[heroes[i]]:[heroes[i%2],"Hand balm"]}))};
  return {proof,decision};
}
test("Ìlérí • repeated hand balm counts once and two supported concepts can accompany two heroes",()=>{
  const {proof,decision}=approval();
  assert.deepEqual(reviewIssues(proof,decision),[]);
  decision.scenes[4].shown.push("Foot balm");
  assert.deepEqual(reviewIssues(proof,decision),[]);
  assert.equal(copyConflicts("Hand balm concept",proof),undefined);
  assert.equal(copyConflicts("Body oils in amber glass. ₦18,000",proof),undefined);
});
test("A protected photograph cannot silently drop a product, switch the hero or introduce another proposal",()=>{
  const {proof,decision}=approval();
  proof.assets[4].photo={application:proof.assets[2].path,lead:heroes[0],original:false};
  assert.deepEqual(reviewIssues(proof,decision),[]);
  const mismatch=()=>assert.ok(reviewIssues(proof,decision).some(issue=>issue.includes("products and the lead")));
  decision.scenes[4].shown=[heroes[0]];
  mismatch();
  decision.scenes[4].shown=[heroes[0],"Foot balm"];
  mismatch();
  decision.scenes[4].shown=decision.scenes[2].shown=[...heroes];
  decision.scenes[4].lead=heroes[1];
  mismatch();
  decision.scenes[2].lead=heroes[1];
  mismatch();
});
function editorial(slot:"cover"|"detail"|"application"){
  const {proof,decision}=approval();
  const lead=heroes[slot==="application"?0:1],shown=slot==="application"?[...heroes]:[lead];
  decision.scenes[2].shown=[...heroes];
  for(const i of [0,4]){
    proof.assets[i].photo={application:proof.assets[2].path,lead,original:false,editorial:{slot,shown}};
    decision.scenes[i]={id:proof.assets[i].id,lead,shown:[...shown].reverse()};
  }
  return {proof,decision};
}
test("Cover and detail may isolate a confirmed product, but the visual and page must match the exact shot",()=>{
  for(const slot of ["cover","detail"] as const){
    const {proof,decision}=editorial(slot);
    const fails=()=>assert.ok(reviewIssues(proof,decision).some(issue=>issue.includes("planned products")));
    assert.deepEqual(reviewIssues(proof,decision),[]);
    for(const i of [0,4]){
      decision.scenes[i].shown.push(heroes[0]);
      fails();
      decision.scenes[i].shown=[heroes[1],"Hand balm"];
      fails();
      decision.scenes[i].shown=[heroes[1]];
    }
    decision.scenes[2].shown=[heroes[0]];
    fails();
  }
});
test("Reconstructed application photos preserve every confirmed product and the original lead",()=>{
  const {proof,decision}=editorial("application");
  const fails=()=>assert.ok(reviewIssues(proof,decision).some(issue=>issue.includes("planned products")));
  assert.deepEqual(reviewIssues(proof,decision),[]);
  for(const i of [0,2,4]){
    decision.scenes[i].lead=heroes[1];
    fails();
    decision.scenes[i].lead=heroes[0];
    decision.scenes[i].shown=[heroes[0]];
    fails();
    decision.scenes[i].shown=[...heroes,"Hand balm"];
    fails();
    decision.scenes[i].shown=[...heroes];
  }
  // A reviewer cannot extend the plan by selecting the same additional product everywhere.
  for(const i of [0,2,4])decision.scenes[i].shown.push("Foot balm");
  fails();
});
test("No opening takeover, missing hero, unrecorded service, unsupported extension, or incomplete kit",()=>{
  const {proof,decision}=approval();
  const fails=(d:Partial<DeliveryReview>)=>assert.ok(reviewIssues(proof,{...decision,...d}).length);
  fails({version:"previous"});fails({scenes:decision.scenes.slice(1)});
  fails({scenes:decision.scenes.map(s=>({...s,lead:heroes[0],shown:[heroes[0]]}))});
  fails({scenes:[{id:"0",shown:["Hand balm"],lead:"Hand balm"},...decision.scenes.slice(1)]});
  fails({promised:proof.paths.slice(0,25)});
  assert.ok(reviewIssues({...proof,paths:proof.paths.slice(0,25)},decision).length);
  fails({master:false as true});fails({typography:false as true});
  decision.scenes[2].shown.push("Serum");
  fails({});
  proof.range.proposals.push(concept("Serum"));
  decision.scenes[4].shown.push("Foot balm");
  fails({});
  proof.range.proposals.pop();decision.scenes[2].shown.pop();
  proof.range.proposals[0].reason="";
  fails({});
});
test("Material, amount and availability conflicts are independent of the count",()=>{
  const {proof}=approval();
  for(const text of ["Frosted white glass.","Hand balm is available now.","Hand balm","Proposed hand balm contains shea.","Body oils ₦19,000"])
    assert.ok(copyConflicts(text,proof),text);
});

test("A cent sign after a number belongs to that price, even when another number follows",()=>{
  const {proof}=approval();
  for(const price of ["11¢","11¢ 2:","¢2","$12","₦19,000"])
    assert.equal(copyConflicts(price,proof),"unsupported price",price);
  proof.facts.push("price · 11¢");
  assert.equal(copyConflicts("11¢ 2: remaining",proof),undefined);
  assert.equal(copyConflicts("11¢ or $12",proof),"unsupported price");
  assert.equal(copyConflicts("12¢ 2:",proof),"unsupported price");
  assert.equal(copyConflicts("Proposed hand balm 11¢",proof),"an extension must be labelled as a proposal without unsupported claims");
});

test("Plural and store wording never turn a concept into a current offer",()=>{
  const {proof}=approval();
  for(const phrase of ["Hand balms currently available","Proposed hand balm, now in stores"])
    assert.ok(copyConflicts(phrase,proof));
});

test("QA-22 • planned Calabar stockists are not a current point of sale",()=>{
  const {proof}=approval();
  const future="We plan to add stockists in Calabar after the trial.";
  proof.facts.push("launch · Port Harcourt","Future reach · "+future);
  for(const line of [future,"We plan to add stockists in Calabar later.","We plan to add Calabar later.",
    "Available in Port Harcourt. "+future,"Our first stockists are in Port Harcourt, and we plan to add stockists in Calabar."])
    assert.equal(copyConflicts(line,proof),undefined,line);
  for(const line of ["Available in Calabar","Stockists in Calabar","Our first stockists are in Calabar.",
    future+" Available in Calabar.","Now in Calabar. "+future,
    "We plan to add stockists in Calabar, but our stockists in Calabar already sell it.",
    "We plan to add stockists in Port Harcourt and have stockists in Calabar."])
    assert.match(copyConflicts(line,proof)??"",/current market/,line);
});
