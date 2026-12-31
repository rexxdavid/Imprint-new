import assert from "node:assert/strict";
import {test} from "node:test";
import {pageTranscript,publicationReading,type MobileSpread} from "../src/lib/studio-live/contract";
import {families} from "../src/lib/studio-live/sequence-legacy";
import {projectScreen,visibleAsset,type Project,type Run} from "../src/lib/studio-live/project";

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

test("Adaptive mobile readings follow the exact rendered page even if the source or logo is unavailable",()=>{
  const page="a".repeat(64);
  const spread:MobileSpread={...application,edition:2,page,full:true};
  const missing=new Set(["photo","wordmark"]);
  assert.equal(publicationReading(spread,screen,missing,page),spread);
  for(const wrong of [undefined,"","bad-page","b".repeat(64)]){
    assert.equal(publicationReading(spread,screen,missing,wrong),undefined);
  }
  assert.equal(publicationReading(spread,screen,new Set([page]),page),undefined);
  assert.equal(publicationReading({...spread,publication:undefined},screen,missing,page),undefined);
  assert.equal(publicationReading({...spread,page:"bad-page"},screen,missing,"bad-page"),undefined);
});

test("Adaptive copy preserves a repeated opening exactly and never infers design notes",()=>{
  const edition={edition:2 as const,publication:true as const,page:"b".repeat(64)};
  const title="Ìlérí",body="Port Harcourt first.\n\nCalabar later.";
  const original=title+" first came to me in the morning.\n\n"+body;
  assert.deepEqual(pageTranscript({...edition,kind:"story",title,copy:original}),{title,body:original,caption:undefined});
  assert.deepEqual(pageTranscript({...edition,kind:"core",title,copy:body,caption:body}),{title,body,caption:undefined});
  assert.deepEqual(pageTranscript({...edition,kind:"application",image:"photo",title:"One",copy:"Ones and twos."}),
    {title:"One",body:"Ones and twos.",caption:undefined});
  assert.equal(pageTranscript({...edition,kind:"logo"}),undefined);
  assert.equal(pageTranscript({...edition,kind:"feature",title:"",copy:"",image:"photo"}),undefined);
  assert.equal(pageTranscript(application),undefined);
});

test("V2 exposes the composite page instead of a raw photo and drops stale reading metadata",()=>{
  const asset=(id:string)=>({id,digest:id.repeat(64)});
  const lock={projectId:"a",sessionId:"b",identityDigest:asset("a").digest,coreDigest:asset("b").digest};
  const brand:Project={lock,name:"Field",identity:"{}",story:"{}",core:"A line.",svg:"",fonts:[],colours:[]};
  const photo=asset("c"),page=asset("d"),pdf=asset("e");
  const screenFor=(spread:MobileSpread)=>{
    const run:Run={revision:1,stopped:false,expired:false,worker_id:null,proof_digest:null,public_topic:"",
      payload:{media:[photo],state:{lock,revision:1,stage:"revealed",boards:[],changes:[],
        pdf:{lock,boardId:"one",boardDigest:asset("f").digest,approvalRevision:1,asset:pdf,pages:1,story:"A day."}},
        files:{guide:asset("1"),kit:asset("2"),pages:[page],spreads:[spread]}}};
    return projectScreen(brand,run);
  };
  const old={...application,image:photo.digest};
  assert.equal(visibleAsset(screenFor(old),photo.digest)?.mime,"image/png");
  const current:MobileSpread={...old,edition:2,page:page.digest,full:true};
  const view=screenFor(current);
  assert.deepEqual(view.delivery?.spreads,[current]);
  assert.equal(visibleAsset(view,photo.digest),undefined);
  assert.equal(visibleAsset(view,page.digest)?.mime,"image/jpeg");
  const stale=screenFor({...current,page:asset("3").digest});
  assert.equal(stale.delivery?.spreads,undefined);
  assert.equal(visibleAsset(stale,page.digest)?.mime,"image/jpeg");
});
