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

test("Plural and store wording never turn a concept into a current offer",()=>{
  const {proof}=approval();
  for(const phrase of ["Hand balms currently available","Proposed hand balm, now in stores"])
    assert.ok(copyConflicts(phrase,proof));
});

test("QA-22 • planned Calabar stockists are not a current point of sale",()=>{
  const {proof}=approval();
  proof.facts.push("launch · Port Harcourt","Future reach · We plan to add stockists in Calabar after the trial.");
  assert.ok(copyConflicts("Available in Calabar",proof));
  assert.equal(copyConflicts("Available in Port Harcourt",proof),undefined);
  assert.equal(copyConflicts("We plan to add Calabar later.",proof),undefined);
});
