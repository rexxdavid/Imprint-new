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

function book(social=false):Inspection{
  return {...proof,version:"book",creative:{pages:["cover","reveal","reference"],colours:["Ink #201B17"],
    core:"The daily ritual",applications:[{id:"reveal",title:"Care pair",social:false},
      {id:"reference",title:social?"Social campaign":"Shop sign",social}]}};
}
function signed(social=false){
  const form=checked();
  form.set("recognition","The outline of a cupped hand frames each photograph.");
  for(const field of ["colour","craft","pacing","application-0","application-1"])form.set(field,"on");
  form.set("verdict","approve");
  form.set("social",social?"included":"omitted");
  if(social){
    form.set("social-flat","on");
    form.set("social-profile","reference");
    ["Introduce the maker","Show the routine","Announce the launch"].forEach((job,i)=>{
      form.set("social-page-"+i,"reference");
      form.set("social-job-"+i,job);
    });
  }else form.set("social-reason","This is a retail signage commission.");
  return form;
}
test("Technical checks alone cannot release an adaptive book, and a creative decision cannot bypass them",()=>{
  const p=book();
  const decision=deliveryDecision(p,signed());
  assert.deepEqual(reviewIssues(p,decision),[]);
  assert.equal(deliveryDecision(proof,checked()).creative,undefined);
  assert.ok(reviewIssues(p,{...decision,creative:undefined}).length);
  for(const name of ["master","typography","clean","facts","concepts"])
    assert.ok(reviewIssues(p,{...decision,[name]:false}).length);
  for(const field of ["recognition","craft","pacing","colour","verdict","application-0","application-1","social","social-reason"]){
    const form=signed();
    form.delete(field);
    assert.throws(()=>deliveryDecision(p,form),field);
  }
  const hold=signed();
  hold.set("verdict","hold");
  assert.throws(()=>deliveryDecision(p,hold));
  const c=decision.creative!;
  for(const change of [{verdict:"hold"},{craft:false},{pacing:"yes"},{colour:false},{recognition:"ok"},
    {recognition:""},{social:{kind:"omitted",reason:" "}}, {applications:["reveal"]},
    {pages:[...c.pages].reverse()},{pages:["cover","reveal","old"]},{applications:[...c.applications].reverse()}])
    assert.ok(reviewIssues(p,{...decision,creative:{...c,...change}}).length,JSON.stringify(change));
});
test("A social application needs a flat profile and exactly three distinct post purposes tied to reviewed pages",()=>{
  const p=book(true);
  assert.throws(()=>deliveryDecision(p,signed()));
  assert.ok(reviewIssues(p,deliveryDecision(book(),signed())).length);
  const decision=deliveryDecision(p,signed(true));
  assert.deepEqual(reviewIssues(p,decision),[],"a single spread can present the four pieces together");
  const c=decision.creative!;
  assert.equal(c.social.kind,"included");
  const posts=c.social.posts;
  for(const field of ["social-profile","social-flat","social-page-1","social-job-2"]){
    const form=signed(true);
    form.delete(field);
    assert.throws(()=>deliveryDecision(p,form),field);
  }
  assert.deepEqual(reviewIssues(p,{...decision,creative:{...c,social:{...c.social,posts:posts.slice(1)}}}),[]);
  for(const change of [{flat:false},{profile:"unknown"},{posts:[...posts,posts[0]]},
    {posts:[...posts.slice(1),null]},{posts:[...posts.slice(1),{...posts[0],page:"unknown"}]},
    {posts:[...posts.slice(1),{...posts[0],job:"Show the ROUTINE!"}]},
    {profile:"cover",posts:posts.map(post=>({...post,page:"reveal"}))}])
    assert.ok(reviewIssues(p,{...decision,creative:{...c,social:{...c.social,...change}}}).length,JSON.stringify(change));
});

test("A directed publication requires a separate observation against the exact approved board",()=>{
  const p=book(),form=signed();
  p.creative!.moodboard={id:"reveal",title:"At the press",story:"A binding in daylight."};
  assert.throws(()=>deliveryDecision(p,form),/selected board/);
  form.set("continuity","The binding stitches line up with the repeated edge on the cover.");
  const review=deliveryDecision(p,form);
  assert.deepEqual(reviewIssues(p,review),[]);
  assert.equal(review.creative?.moodboard?.id,"reveal");
  p.creative!.moodboard.id="another";
  assert.ok(reviewIssues(p,review).length);
});

test("A native edition reviews its actual social pieces without imposing a profile or triptych",()=>{
  const native=book(true);native.creative!.publication=3;
  const form=signed(true);
  form.set("social-count","2");
  form.set("social-profile","");
  form.set("social-page-0","cover");
  form.set("social-page-1","reference");
  form.delete("social-page-2");form.delete("social-job-2");
  const decision=deliveryDecision(native,form),creative=decision.creative!;
  assert.equal(creative.social.kind,"included");
  assert.equal(creative.social.profile,"");
  assert.equal(creative.social.posts.length,2);
  assert.deepEqual(reviewIssues(native,decision),[]);
  assert.throws(()=>deliveryDecision(book(true),form),"Earlier editions retain their profile and three-post contract");
  assert(reviewIssues(book(true),decision).length>0);

  for(const count of ["","0","25","1.5"]){
    form.set("social-count",count);
    assert.throws(()=>deliveryDecision(native,form));
  }
  form.set("social-count","2");
  for(const change of [
    {profile:"unknown"},
    {posts:[{page:"cover",job:"Introduce the maker"},{page:"unknown",job:"Show the routine"}]},
    {posts:[{page:"cover",job:"Introduce the maker"},{page:"reveal",job:"Show the routine"}]},
    {posts:[{page:"reference",job:"Show the routine"},{page:"cover",job:"Show the ROUTINE!"}]}
  ])assert(reviewIssues(native,{...decision,creative:{...creative,social:{...creative.social,...change}}}).length>0);
  assert.throws(()=>deliveryDecision(native,signed()),"Required approved social work cannot be omitted");
  assert(reviewIssues(native,{...decision,creative:{...creative,social:{kind:"omitted",reason:"Leave it out"}}}).length>0);
});
