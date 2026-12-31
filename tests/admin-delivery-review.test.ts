import test from "node:test";
import assert from "node:assert/strict";
import {deliveryDecision} from "../components/identity/deliveryDecision";
import {reviewIssues,type Inspection} from "../src/lib/studio-live/delivery-policy";

const proof:Inspection={
  version:"v1",facts:["Launch in Port Harcourt"],fonts:["Lora"],issues:[],paths:["guide.pdf","logo.svg"],
  range:{heroes:["Cocoa soap","Body wash"],proposals:[{name:"Hand cream",reason:"A companion to the wash",
    category:"Skin care",priceLevel:"Premium tier",materials:"Consider a glass jar",story:"An evening ritual"}]},
  assets:[
    {id:"cover",path:"Cover",role:"cover",kind:"image"},
    {id:"reveal",path:"First reveal",role:"reveal",kind:"image"},
    {id:"reference",path:"Type specimen",role:"reference",kind:"image"},
    {id:"pdf",path:"guide.pdf",role:"reference",kind:"pdf"},
    {id:"kit",path:"files.zip",role:"reference",kind:"kit"},
  ],
};
function checked(){
  const form=new FormData();
  form.set("reviewer","Alex");
  form.set("promised","logo.svg\r\nguide.pdf\n");
  ["facts","clean","master","typography","concepts"].forEach(field=>form.set(field,"on"));
  proof.assets.forEach((_,index)=>form.set("checked-"+index,"on"));
  form.set("shown-0","Cocoa soap");
  form.set("lead-0","Cocoa soap");
  form.set("shown-1","Body wash");
  form.append("shown-1","Hand cream");
  form.set("lead-1","Body wash");
  return form;
}
test("Delivery form maps exact names, an empty reference and an independent ZIP promise to the signed review",()=>{
  const raw=deliveryDecision(proof,checked());
  assert.deepEqual(raw.promised,["logo.svg","guide.pdf"]);
  assert.deepEqual(raw.checkedAssets,["cover","reveal","reference","pdf","kit"]);
  assert.deepEqual(raw.scenes,[
    {id:"cover",shown:["Cocoa soap"],lead:"Cocoa soap"},
    {id:"reveal",shown:["Body wash","Hand cream"],lead:"Body wash"},
    {id:"reference",shown:[],lead:null},
  ]);
  assert.deepEqual(reviewIssues(proof,raw),[]);
  assert.ok(reviewIssues({...proof,version:"v2"},raw).length);
});
test("The server binds each checked image, PDF and ZIP to this edition",()=>{
  const raw=deliveryDecision(proof,checked());
  for(const checkedAssets of [undefined,null,"yes",["cover","reveal","reference"],
    ["cover","reveal","reference","pdf","pdf"],["cover","reveal","reference","pdf","old-kit"],
    ["cover","reveal","reference","kit","old-pdf"],["cover","reveal","pdf","kit"]]){
    assert.ok(reviewIssues(proof,{...raw,checkedAssets}).length);
  }
  assert.deepEqual(reviewIssues(proof,{...raw,checkedAssets:proof.assets.map(a=>a.id).reverse()}),[]);
});
test("Missing checks, unchecked PDF/ZIP, missing promises, unseen leads and proposed leads never pass the form",()=>{
  for(const field of ["facts","clean","master","typography","concepts","promised","checked-0","checked-2","checked-3","checked-4"]){
    const form=checked();
    form.delete(field);
    assert.throws(()=>deliveryDecision(proof,form));
  }
  for(const lead of ["Cocoa soap","Hand cream"]){
    const form=checked();
    form.set("lead-1",lead);
    assert.throws(()=>deliveryDecision(proof,form));
  }
  const missing=checked();
  missing.set("promised","logo.svg");
  assert.ok(reviewIssues(proof,deliveryDecision(proof,missing)).some(issue=>issue.includes("archive")));
});
