import {checkedArtwork,offlineResearch,testProvider} from "./helpers/artwork-inspection";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import {exposureDirection,type EditorialShot} from "../src/lib/studio-live/editorial";
import {photoBinding} from "../src/lib/studio-live/photography";
import {createStudioDirector,type DirectorIO,type StudioBrief,type CaseDirection} from "../src/lib/studio-live/studio-director";
import type {StudioState} from "../src/lib/studio-live/studio-flow";
import {verifyStoryShoot} from "../src/lib/studio-live/story-shoot";

const shot:EditorialShot={role:"application",application:2,lead:"Salt",shown:["Salt","Pepper"],
  composition:"A hand lifts a pack by its lid.",purpose:"An open box",lettering:["Salt"],benchmark:0};

test("A staging note changes the camera brief without introducing unrelated props",()=>{
  const cover=exposureDirection({...shot,role:"cover",composition:"Separate the front faces"});
  assert.match(cover,/continuous empty gap/);
  assert.doesNotMatch(cover,/fingers|lid grip/);
  const macro=exposureDirection({...shot,role:"detail",composition:"Show the weave"},"Neutralize the orange cast");
  assert.match(macro,/edge to edge/);
  assert.match(macro,/neutral white card/);
  assert.doesNotMatch(macro,/badge|worktop all the way/);
  const product=exposureDirection(shot,"Restore the printed badge");
  assert.match(product,/opposite ends of the lid rim/);
  assert.match(product,/opaque backing/);
});

test("A new application exposure keeps the selected board separate from the signed source and magnified details",async()=>{
  const files=new Map<string,Uint8Array>();
  const reads:string[]=[],operations:string[]=[];
  const primary=await sharp({create:{width:160,height:100,channels:3,background:"#f00"}})
    .composite([{input:{create:{width:80,height:100,channels:3,background:"#00f"}},left:80,top:0}]).png().toBuffer();
  const io:DirectorIO={...checkedArtwork,...offlineResearch,
    async read(ref){reads.push(ref.id);return files.get(ref.id)!;},
    async save(kind,b){
      const id=kind+"-"+files.size;
      files.set(id,b);
      return {id,digest:createHash("sha256").update(b).digest("hex")};
    },
    async reserve(op){operations.push(op);return true;},
    async fetch(_,init){
      const {images,prompt}=JSON.parse(String(init?.body));
      assert.equal(images.length,5);
      assert.match(prompt,/approved moodboard for lighting/);
      assert.match(prompt,/approved application 2/);
      assert.match(prompt,/small printed panel/);
      const readRGB=async(i:number)=>{
        const data=Buffer.from(images[i].image_url.split(",")[1],"base64");
        return sharp(data).resize(1,1,{fit:"fill"}).raw().toBuffer();
      };
      const chosen=await readRGB(1),left=await readRGB(3),right=await readRGB(4);
      assert(chosen[1]>200&&chosen[0]<55&&chosen[2]<55);
      assert(left[0]>200&&left[2]<55&&right[2]>200&&right[0]<55);
      const output=await sharp(primary).resize(1536,1024).png().toBuffer();
      return Response.json({data:[{b64_json:output.toString("base64")}]});
    }
  };
  const lock={projectId:"p",sessionId:"s",identityDigest:"a".repeat(64),coreDigest:"b".repeat(64)};
  const logo=await io.save("board",await sharp(primary).resize(80,50).png().toBuffer());
  const brief:StudioBrief={name:"Table",story:"At breakfast",identity:"Paper",core:"Cut edge",
    publicTopic:"Spices",lock,logo};
  const board=await io.save("board",await sharp({create:{width:80,height:50,channels:3,background:"#00ff00"}}).png().toBuffer());
  const source={lock,boardId:"approved",boardDigest:board.digest};
  const applications=await Promise.all([0,1,2].map(async i=>({...source,id:String(i),title:"Study "+i,
    purpose:"Moment "+i,asset:await io.save("application",i===2?primary:await sharp(primary).resize(20+i).png().toBuffer())})));
  const state:StudioState={stage:"building",lock,changes:[],approvalRevision:5,revision:6,applications,
    boards:[{id:"approved",asset:board,pixelDigest:board.digest,direction:"Natural light",title:"A",story:"B",lock}],
    selectedBoardId:"approved",plan:{...source,research:logo,media:[]}};
  const edition:CaseDirection={approvalRevision:5,boardDigest:board.digest,research:logo,story:"At breakfast",
    applicationOrder:[2,1,0],mediaOrder:[0,1,2,3,4],editorial:{lighting:"Side",lens:"70 mm",setting:"Table",
      palette:"Ink",benchmarks:[{source:0,lesson:"Shape",avoid:"Repetition"}],shots:Array(5).fill(shot)}};
  edition.binding=photoBinding(brief,state,edition);
  const device={device:"Stripe",role:"Join",variation:"Wrap",limit:"Lid only"};
  const rule=(limit:string)=>photoBinding({...brief,developedCore:{
    elements:["graphics"],idea:brief.core,graphics:[{...device,limit}]}},state,edition);
  assert.notEqual(rule("Lid only"),rule("Band only"));
  assert.notEqual(rule("Lid only"),edition.binding);
  assert.notEqual(edition.binding,photoBinding({...brief,developedCore:{elements:["none"],idea:brief.core}},state,edition));
  const director=createStudioDirector({...testProvider(),enabled:true,imageModel:"gpt-image-2.6-flare",apiKey:"sk-"+"0".repeat(24),
    textModel:"test",quality:"high"},io);
  const prior=Array(5).fill({id:"prior",digest:"c".repeat(64)});
  const expose=(note:string,retouch=false)=>director.photograph(brief,state,edition,2,prior,note,retouch,true);
  await assert.rejects(expose(""),/invalid_reshoot_request/);
  await assert.rejects(expose("A new exposure",true),/invalid_reshoot_request/);
  await expose("Restore the paper badge");
  assert.deepEqual(operations,["case:photo:2:reshoot"]);
  assert.deepEqual(reads,[logo.id,board.id,applications[2].asset.id]);
});

test("A private story shoot uses no founder copy, identity artwork, prices or future markets and cannot lift a hold",async()=>{
  const files=new Map<string,Uint8Array>();
  const ops:string[]=[];
  const grade={distinct:true,frames:[0,1].map(index=>({index,photographic:true,fitsOccasion:true,natural:true,
    unbranded:true,noLettering:true,noMerchandise:true,composition:true}))};
  const art=(n:number)=>sharp({create:{width:1536,height:1024,channels:3,background:"#ddd"}})
    .composite([{input:{create:{width:600,height:400,channels:3,background:"#111"}},left:100+n*10,top:200}]).png().toBuffer();
  const io:DirectorIO={...checkedArtwork,...offlineResearch,
    async read(a){return files.get(a.id)!;},
    async save(kind,b){
      const id=kind+"-"+files.size;
      files.set(id,b);
      return {id,digest:createHash("sha256").update(b).digest("hex")};
    },
    async reserve(op){ops.push(op);return true;},
    async fetch(_,init){
      const body=JSON.parse(String(init?.body));
      assert(!body.tools&&!body.store);
      assert.doesNotMatch(String(init?.body),/Founder secret|Private identity|100 NGN|Future market/);
      if(body.images){
        assert.equal(body.images.length,1);
        const ref=await sharp(Buffer.from(body.images[0].image_url.split(",")[1],"base64")).metadata();
        assert.equal(ref.width,384);
        assert.match(body.prompt,ops.length===1?/central half/:/black coffee/);
        return Response.json({data:[{b64_json:(await art(ops.length+6)).toString("base64")}]});
      }
      assert.equal(body.input[0].content.length,3);
      const request=JSON.parse(body.input[0].content[0].text);
      assert.match(request.commissionedScenes[0],/adult commuter/);
      assert.match(request.commissionedScenes[1],/black coffee/);
      assert.equal(request.boardDirection,"A quiet morning");
      assert(!("report" in request||"prior" in request));
      assert(!body.input[0].content[0].text.includes("fitsOccasion"));
      return Response.json({status:"completed",output:[
        {type:"message",role:"assistant",content:[{type:"output_text",text:JSON.stringify(grade)}]}]});
    }
  };
  const lock={projectId:"p",sessionId:"s",identityDigest:"a".repeat(64),coreDigest:"b".repeat(64)};
  const logo=await io.save("board",await art(0));
  const b:StudioBrief={name:"Test",story:"Founder secret",identity:"Private identity",core:"Cut edge",
    publicTopic:"Coffee",lock,logo,photoEvidence:{range:{heroes:["Coffee"],proposals:[]},
      facts:["offer · Coffee","audience · Morning commuters","price · 100 NGN","Future reach · Future market"]}};
  const source={lock,boardId:"approved",boardDigest:logo.digest};
  const applications=await Promise.all([1,2,3].map(async i=>({...source,id:String(i),title:"View "+i,purpose:"Use "+i,
    asset:await io.save("application",await art(i))})));
  const state:StudioState={stage:"failed",failure:{reason:"photo_review_required",resume:"building"},
    lock,changes:[],approvalRevision:5,revision:6,applications,selectedBoardId:"approved",plan:{...source,research:logo,media:[]},
    boards:[{id:"approved",asset:logo,pixelDigest:logo.digest,title:"Sun",story:"A quiet morning",lock}]};
  const e:CaseDirection={approvalRevision:5,boardDigest:logo.digest,research:logo,story:"At breakfast",
    applicationOrder:[2,1,0],mediaOrder:[0,1,2,3,4],editorial:{lighting:"Side",lens:"70 mm",setting:"Table",
      palette:"Ink",benchmarks:[{source:0,lesson:"Shape",avoid:"Repetition"}],shots:Array(5).fill(shot)}};
  e.binding=photoBinding(b,state,e);
  const config={...testProvider(),enabled:true,imageModel:"gpt-image-2.6-flare",apiKey:"sk-"+"0".repeat(24),textModel:"test",quality:"high"} as const;
  const products=Array(5).fill(logo);
  await assert.rejects(createStudioDirector(config,io).storyPhotograph(b,state,e,0,products),/invalid_story_shoot/);
  const director=createStudioDirector({...config,storyPhotos:true},io);
  const extras=[await director.storyPhotograph(b,state,e,0,products),await director.storyPhotograph(b,state,e,1,products)];
  const inspection=await director.inspectStory(b,state,e,extras);
  const value=JSON.parse(Buffer.from(await io.read(inspection)).toString("utf8"));
  const outputs=extras.map(a=>a.digest);
  verifyStoryShoot(value,e.binding,outputs);
  const checkFit=(prior:unknown)=>director.inspectStory(b,state,e,extras,prior);
  const old={binding:e.binding,outputs,report:structuredClone(grade)};
  await assert.rejects(checkFit(old),/invalid_story_shoot/);
  old.report.frames[0].fitsOccasion=false;
  await assert.rejects(checkFit({...old,binding:lock.coreDigest}),/invalid_story_shoot/);
  await assert.rejects(checkFit({...old,outputs:[...outputs].reverse()}),/invalid_story_shoot/);
  await assert.rejects(checkFit({...old,report:{...old.report,distinct:false}}),/invalid_story_shoot/);
  old.report.frames[1].natural=false;
  await assert.rejects(checkFit(old),/invalid_story_shoot/);
  old.report.frames[1].natural=true;
  const fit=await checkFit(old);
  const revised=JSON.parse(Buffer.from(await io.read(fit)).toString("utf8"));
  verifyStoryShoot(revised,e.binding,outputs);
  revised.report.frames[0].fitsOccasion=false;
  await assert.rejects(checkFit(revised),/invalid_story_shoot/);
  assert.throws(()=>verifyStoryShoot(value,e.binding!,[...outputs].reverse()),/invalid_story_shoot/);
  assert.throws(()=>verifyStoryShoot(value,lock.coreDigest,outputs),/invalid_story_shoot/);
  for(const field of ["photographic","fitsOccasion","natural","unbranded","noLettering","noMerchandise","composition"]){
    for(const failed of [false,undefined]){
      const invalid=structuredClone(value);
      invalid.report.frames[1][field]=failed;
      assert.throws(()=>verifyStoryShoot(invalid,e.binding!,outputs),/story_review_required/,field);
    }
  }
  assert.throws(()=>verifyStoryShoot({...value,report:{...value.report,distinct:false}},e.binding!,outputs),/story_review_required/);
  assert.equal(state.stage,"failed");
  assert.deepEqual(ops,["case:story:0","case:story:1","case:story-review","case:story-fit"]);
});
