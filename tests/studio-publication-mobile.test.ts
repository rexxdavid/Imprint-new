import assert from "node:assert/strict";
import {test} from "node:test";
import {publicationReading,type MobileSpread} from "../src/lib/studio-live/contract";
import {families} from "../src/lib/studio-live/case-sequence";

const item=(image:string)=>({id:image,title:"Review",copy:"Approved",image});
const screen={boards:[item("illustrated-board")],applications:[item("signed-proof")],logo:"wordmark"};
const application:MobileSpread={publication:true,kind:"application",title:"The pair",copy:"Oil and balm.",image:"photo"};
const available=new Set<string>();

test("A missing mobile photo yields the PDF page, never an illustrated board or earlier application",()=>{
  assert.equal(publicationReading(application,screen,available),application);
  assert.equal(publicationReading(application,screen,new Set(["photo"])),undefined);
  for(const image of ["","illustrated-board","signed-proof","wordmark"]){
    assert.equal(publicationReading({...application,image},screen,available),undefined);
  }
  assert.equal(publicationReading({publication:true,kind:"board"},screen,available),undefined);
  const story:MobileSpread={publication:true,kind:"story",copy:"My story.",image:"story-image"};
  assert.equal(publicationReading(story,screen,new Set(["story-image"])),undefined);
  assert.equal(publicationReading(story,screen,new Set(["photo"])),story);
});

test("The closing page stays mark-only and can fall back to the verified page",()=>{
  const closing:MobileSpread={publication:true,kind:"logo",ground:"#fff8ea"};
  assert.equal(publicationReading(closing,screen,available),closing);
  assert.equal(publicationReading(closing,screen,new Set(["wordmark"])),undefined);
  assert.equal(publicationReading(closing,{...screen,logo:undefined},available),undefined);
  assert.equal(publicationReading(application,screen,new Set(["wordmark"])),application);
});

test("The reading view groups type roles in the same family order as the rendered pages",()=>{
  const fonts=["display","heading","body","caption","ui"].map((role,i)=>({
    role,family:i<2?"Fraunces":"Atkinson Hyperlegible"
  }));
  assert.deepEqual(families(fonts),[
    {family:"Fraunces",roles:["display","heading"]},
    {family:"Atkinson Hyperlegible",roles:["body","caption","ui"]}
  ]);
});
