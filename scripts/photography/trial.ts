// From the repository root, after the two Studio replays in scripts/ileri/README.md:
// node --import tsx scripts/photography/trial.ts
// For the optional offline OCR worker, see scripts/local-proof-ocr.cjs.
// Reuse their signed test kits and inject all external responses. No database,
// credentials, user session, live model or automatic release is involved.
import assert from "node:assert/strict";
import {testProvider,offlineResearch} from "../../tests/helpers/artwork-inspection";
import {createHash} from "node:crypto";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import sharp from "sharp";
import {produce,type JobIO} from "../../src/lib/studio-live/jobs";
import {advanceStudio,openStudio,type Asset} from "../../src/lib/studio-live/studio-flow";
import {projectScreen,visibleAsset,type Project,type RunData} from "../../src/lib/studio-live/project";
import {checkStudioExport,readStudioKit} from "../../src/lib/studio-live/studio-export";
import {inspectDelivery} from "../../src/lib/studio-live/inspect-delivery";
import {hasProofReader} from "../../src/lib/studio-live/proof-inspection";
import type {DirectorConfig} from "../../src/lib/studio-live/studio-director";

const hash=(value:string|Uint8Array)=>createHash("sha256").update(value).digest("hex");
const config:DirectorConfig={...testProvider("local-only"),enabled:true,apiKey:"sk-"+"0".repeat(24),textModel:"local-only",
  imageModel:"gpt-image-2.6-flare",quality:"high"};
const rgb=(image:Uint8Array)=>sharp(image).removeAlpha().toColourspace("srgb").raw().toBuffer();
type Artwork={id:string;title:string;copy:string;image:string};
type Fixture={boards:Artwork[];applications:Artwork[];revision:Artwork;content:string;
  index:Record<string,{start:number;length:number}>};

// Imitate a generator that gets the backdrop right but damages the product.
// A conspicuous patch on the label must be gone in the saved shot, and the
// entire original proof (including the label) must survive byte-for-byte in RGB.
async function backdrop(source:Uint8Array,coffee:boolean,index:number){
  const {width,height}=await sharp(source).metadata();
  assert.equal(width,1440);assert.equal(height,960);
  // Continue the rays, linen and tabletop from each studio-art.ts fixture
  // beyond its original frame. No labels or packaging are drawn here.
  const wall=coffee?["#FFEDC8","#F4CA90","#C8814A"]:["#F6E7CE","#EAD2B2","#C79468"];
  const gradient=(id:string,start:number,end:number,colours:string[])=>
    `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${start}" x2="0" y2="${end}">`+
    colours.map((c,i)=>`<stop offset="${i/2}" stop-color="${c}"/>`).join("")+"</linearGradient>";
  const setting=coffee?
    '<path fill="url(#top)" d="M-180 655H1620V1080H-180Z"/>'+
    '<path fill="#FFF3D8" opacity=".31" d="M-180 -120H358L-180 699ZM436 -120H650L-180 1069V756Z"/>'+
    '<path fill="#392317" opacity=".08" d="M1620 -19L868 1080H1030L1620 255Z"/>':
    '<path fill="#CF9B72" d="M-180 692H1620V1080H-180Z"/>'+
    '<path fill="#FFE2A9" opacity=".25" d="M190 -120H448L-180 735V347ZM520 -120H942L25 1080H-180V816Z"/>'+
    (index===0?'<path transform="translate(0 625) rotate(6)" fill="#EADAB9" d="M-200 0H1700V248H-200Z"/>':
      '<ellipse cx="1345" cy="838" rx="287" ry="21" fill="#511A0D" opacity=".23"/>');
  const scene=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-180 -120 1800 1200" width="1800" height="1200"><defs>'+
    gradient("wall",0,960,wall)+gradient("top",655,960,["#BC7644","#EDA969","#F9D398"])+'</defs>'+
    '<path fill="url(#wall)" d="M-180 -120H1620V1080H-180Z"/>'+setting+'</svg>');
  const plate=await sharp(scene).composite([{left:180,top:120,input:Buffer.from(source)}]).png().toBuffer();
  return sharp(plate).resize(1536,1024).composite([{left:310,top:330,
    input:{create:{width:1010,height:435,channels:3,background:"#fa00aa"}}}]).removeAlpha().png().toBuffer();
}

async function sheet(images:Uint8Array[],path:string){
  const w=480,h=320,gap=12;
  const tiles=await Promise.all(images.map(async(image,i)=>({
    input:await sharp(image).resize(w,h,{fit:"contain"}).png().toBuffer(),
    left:(w+gap)*(i%3),top:(h+gap)*Math.floor(i/3)
  })));
  await sharp({create:{width:3*(w+gap)-gap,height:Math.ceil(images.length/3)*(h+gap)-gap,
    channels:3,background:"#edece6"}}).composite(tiles).jpeg({quality:94,chromaSubsampling:"4:4:4"}).toFile(path);
}

async function trial(key:"ileri"|"dawnfold"){
  const coffee=key==="dawnfold";
  const root=coffee?"../work/dawnfold/studio/":"../work/studio/";
  const out="../work/photography/"+key+"/";
  await mkdir(out,{recursive:true});
  const svg=await readFile(root+"Logo.svg","utf8");
  const original=await readFile(root+"verified.zip");
  const signed=JSON.parse(await readFile(root+"verification.json","utf8"));
  assert.equal(hash(original),signed.zipDigest);
  assert.equal(hash(svg),signed.vector);
  const {input}=readStudioKit(original,svg);
  const {name,colours,fonts,core,story,productionCount,namingCulture}=input;
  assert.equal(name,coffee?"Dawnfold":"Ìlérí");
  const f:Fixture=JSON.parse(await readFile(root+"fixtures.json","utf8"));
  const bundle=Buffer.from(f.content,"base64");
  const png=async(item:Artwork)=>{
    const {start,length}=f.index[item.image];
    const bytes=bundle.subarray(start,start+length);
    assert.equal(hash(bytes),item.image);
    // Trial artwork uses JPEG. The director expects PNG. Keep every decoded pixel.
    const image=await sharp(bytes).png().toBuffer();
    assert.equal(hash(await rgb(image)),hash(await rgb(bytes)));
    return image;
  };
  const heroes=coffee?["Whole beans","Drip bags"]:["Body oils","Shea-baobab balms"];
  const proposals=[coffee?
    {name:"Cold brew",reason:"Offer a chilled option for the bus ride",category:"Ready to drink coffee",
      priceLevel:"Same tier as drip bags",materials:"A returnable glass bottle with a sunrise stripe",story:"Take the sisters’ first cup on the road"}:
    {name:"Hand balm",reason:"Extend the daily ritual",category:"Body care",priceLevel:"Same tier as body oils",
      materials:"Reuse amber glass and raw linen",story:"Draw on the balm ritual"}];
  const offer=story.split("\n\n")[1].split(".")[0]+".";
  const lock={sessionId:key,projectId:"offline-"+key,coreDigest:hash(core),identityDigest:hash(svg)};
  assert.equal(productionCount,51);
  const brand:Project={lock,name,svg,productionCount,core,colours:[...colours],fonts:[...fonts],
    story:JSON.stringify({narrative:story,offer}),
    identity:JSON.stringify({colours,fonts,decision:{heroes,conceptsOnly:proposals}}),
    planning:{nameIntelligence:{name,source:"naming_finalist",dimensions:{},territories:[],gaps:[]},
      research:[],references:{status:"unavailable"},rejected:[]},
    shared:{version:1,sessionId:key,revision:1,epoch:1,interview:1,
      foundation:{evidence:[offer],fields:[],refs:[],language:"",unanswered:[]},
      provenance:[{field:"offer",turn:1,original:offer,value:offer,status:"confirmed"}],
      range:{heroes,proposals},naming:{name,selection:[0],route:coffee?"open":"cultural",culture:namingCulture??null,review:{}}}};
  const p:Project=namingCulture?{...brand,namingCulture}:brand;
  const topic=coffee?"Coffee Abuja":"Skincare Port Harcourt";
  const shoot={lighting:"Soft side light from upper left. Keep the contact shadows.",
    setting:coffee?"A sunlit morning counter.":"A neutral linen tabletop.",
    palette:coffee?"Roast brown and parchment.":"Graphite, porcelain and warm amber glass.",
    lens:"50 mm product portrait at counter height.",
    shots:heroes.map((lead,index)=>({index,application:index,lead,composition:index===0?
      "Leave clear air beside the hero.":"Carry the tabletop to the edge of the frame."}))};
  const assets=new Map<string,Uint8Array>();
  const save:JobIO["save"]=async(kind,bytes)=>{
    const digest=hash(bytes),id=kind+"-"+digest;
    assets.set(id,bytes);
    return {id,digest};
  };
  const read=async(asset:Asset)=>{
    const bytes=assets.get(asset.id);
    assert.ok(bytes);assert.equal(hash(bytes),asset.digest);
    return bytes;
  };
  const logo=await save("logo",input.logo);
  const boards=await Promise.all(f.boards.map(async b=>{
    const image=await png(b);
    return {lock,id:b.id,title:b.title,story:b.copy,asset:await save("board",image),pixelDigest:hash(await rgb(image))};
  }));
  const board=boards[0],source={lock,boardId:board.id,boardDigest:board.asset.digest};
  assert.equal(hash(input.board.image),f.boards[0].image);
  const research=await save("research",Buffer.from("Offline application plan"));
  const media=input.media.map(m=>({medium:"photography",purpose:m.purpose}));
  const application=async(a:Artwork)=>({...source,id:a.id,title:a.title,purpose:a.copy,asset:await save("application",await png(a))});
  const first=await Promise.all(f.applications.map(application));
  const revision=await application(f.revision);
  let state=openStudio(lock,boards);
  state=advanceStudio(state,lock,state.revision,{type:"select",boardId:board.id});
  state=advanceStudio(state,lock,state.revision,{type:"plan",plan:{...source,research,media}});
  state=advanceStudio(state,lock,state.revision,{type:"applications",applications:first});
  state=advanceStudio(state,lock,state.revision,{type:"request_change",applicationId:revision.id,note:"Enlarge the label."});
  state=advanceStudio(state,lock,state.revision,{type:"revise",application:revision});
  state=advanceStudio(state,lock,state.revision,{type:"approve",inspected:true});
  const apps=state.applications!;
  const approved=await Promise.all(apps.map(a=>read(a.asset)));
  for(const [i,image] of approved.entries())assert.equal(hash(await rgb(image)),hash(await rgb(input.applications[i].image)));
  const references=[logo.digest,board.asset.digest,...apps.map(a=>a.asset.digest)];
  assert.ok(!references.includes(first[1].asset.digest));
  const calls:string[]=[],images:string[][]=[],replies:Buffer[]=[],prompts:string[]=[];
  const sent=({image_url}: {image_url:string})=>hash(Buffer.from(image_url.split(",")[1],"base64"));
  const io:JobIO={...offlineResearch,save,read,async reserve(operation){calls.push(operation);return true;},
    async fetch(_url,init){
      const body=JSON.parse(String(init?.body));
      assert.equal(body.store,false);
      const message=(text:string,annotations:unknown[]=[])=>({type:"message",role:"assistant",content:[
        {type:"output_text",text,annotations}]});
      if(body.tools)return Response.json({status:"completed",output:[
        {type:"web_search_call",status:"completed"},message(topic,["one","two"].map(host=>({
          type:"url_citation",title:topic,url:"https://"+host+".example/scene"})))]});
      if(body.text?.format?.name==="studio_case_story"){
        const [context,...art]=body.input[0].content;
        assert.deepEqual(art.map(sent),references);
        assert.deepEqual(JSON.parse(context.text).confirmedHeroes,heroes);
        const beat=(asset:string,index:number,job:string)=>({asset,index,job,source:index%2,
          change:"Separate label and setting",transition:"Move to the customer view",core:index===0,
          anchor:asset==="application"?40+index*20:index*20,focusX:50,focusY:50,weight:74,contrast:45});
        const storyboard={experience:0,phase:"before",premise:"Compare the two confirmed products",recognition:core,
          ending:"Return to the pair",socialDecision:"No approved social artwork",pace:40,intimacy:65,
          beats:[...apps.map((a,i)=>beat("application",i,a.title)),
            ...media.map((m,i)=>beat("visual",i,m.purpose))]};
        const edit={story,applicationOrder:[0,1,2],mediaOrder:[0,1],shoot,storyboard};
        return Response.json({status:"completed",output:[message(JSON.stringify(edit))]});
      }
      const image=await backdrop(approved[images.length],coffee,images.length);
      prompts.push(body.prompt);
      images.push(body.images.map(sent));
      replies.push(image);
      return Response.json({data:[{b64_json:image.toString("base64")}]});
    }};

  let data:RunData={state,logo,reviewedStory:story};
  const jobs=[];
  for(let job=1;job<=4;job++){
    const start=calls.length;
    // At every worker boundary only JSON and the immutable blob store survive.
    data=await produce(p,JSON.parse(JSON.stringify(data)),topic,config,io);
    const screen=projectScreen(p,{revision:job,stopped:false,expired:false,worker_id:null,
      proof_digest:null,public_topic:topic,payload:data});
    const log={job,operations:calls.slice(start),stage:screen.stage,media:data.media?.length??0,pdf:!!data.state?.pdf};
    jobs.push(log);
    console.log(name,JSON.stringify(log));
    assert.equal(screen.delivery,undefined);
    assert.doesNotMatch(JSON.stringify(screen),/photography|camera|contact shadows|roast brown and parchment/i);
    for(const ref of data.media??[])assert.equal(visibleAsset(screen,ref.digest),undefined);
    assert.deepEqual(data.edition?.shoot,shoot);
    assert.ok(data.edition.binding);
    assert.equal(data.photography?.binding,data.edition.binding);
    assert.deepEqual(data.photography?.frames,data.media?.map((asset,index)=>({
      index,method:"protected",attempts:1,source:apps[index].asset.digest,output:asset.digest
    })));
    if(job<4){
      assert.equal(screen.stage,"building");assert.equal(data.files,undefined);assert.equal(data.state?.pdf,undefined);
      assert.equal(log.media,job-1);
      assert.ok(![...assets.keys()].some(id=>/^(pdf|guide|page|kit)-/.test(id)));
    }
  }
  assert.equal(data.state?.stage,"verifying");
  assert.equal(data.state?.pdf?.story,story);
  assert.deepEqual(images,[references,references]);
  for(const [index,prompt] of prompts.entries()){
    const shot=shoot.shots[index];
    for(const detail of [shoot.lighting,shoot.setting,shoot.palette,shoot.lens,shot.composition,shot.lead])
      assert.ok(prompt.includes(detail));
    assert.ok(!prompt.includes(shoot.shots[1-index].composition));
  }
  assert.deepEqual(data.edition?.mediaOrder,[0,1]);
  assert.equal(data.media?.length,2);
  assert.deepEqual(jobs.map(j=>j.operations),[["case:search","case:edit"],["media:0"],["media:1"],[]]);
  assert.ok(data.files&&data.state.pdf);
  const files=data.files;
  const pages=await Promise.all(files.pages.map(read));
  const pdf=await read(data.state.pdf.asset),guide=await read(files.guide),kit=await read(files.kit);
  assert.ok(await checkStudioExport(pdf,pages));
  const {proof}=await inspectDelivery(p,data,read);
  assert.deepEqual(proof.issues,[]);
  const archive=readStudioKit(kit,svg);
  assert.equal(archive.input.publication,2);
  assert.deepEqual(archive.pages.map(hash),pages.map(hash));
  assert.equal(archive.guidePages.length,6);
  assert.equal(archive.files.size,65+pages.length);
  assert.equal([...archive.files.keys()].filter(path=>path.startsWith("Production/")).length,51);
  assert.equal(hash(archive.input.board.image),board.asset.digest);
  assert.deepEqual(archive.input.applications.map(a=>hash(a.image)),references.slice(2));
  assert.equal(hash(archive.input.logo),logo.digest);
  const photos=await Promise.all(data.media!.map(read));
  const review=proof.assets.filter(a=>a.photo).map(({path,photo})=>({path,...photo}));
  assert.equal(review.length,photos.length*2);
  const shots=[];
  for(const [index,image] of photos.entries()){
    const visual="Visuals/0"+(index+1)+".png";
    const rule=review.find(a=>a.path===visual);
    assert.ok(rule?.application);
    assert.equal(rule.original,false);
    assert.equal(rule.lead,heroes[index]);
    assert.equal(hash(archive.files.get(rule.application)!),apps[index].asset.digest);
    const position=files.spreads!.findIndex(s=>s.full&&"image" in s&&s.image===hash(image));
    assert.ok(position>=0);
    const path="Pages/"+String(position+1).padStart(2,"0")+".jpg";
    assert.deepEqual(review.find(a=>a.path===path),{...rule,path});
    const {width,height}=await sharp(image).metadata();
    assert.equal(width,1800);assert.equal(height,1200);
    const damage=await sharp(replies[index]).extract({left:768,top:512,width:1,height:1}).removeAlpha().raw().toBuffer();
    assert.deepEqual([...damage],[250,0,170]);
    const center=await sharp(image).extract({left:180,top:120,width:1440,height:960}).removeAlpha().raw().toBuffer();
    const pixel=(480*1440+720)*3;
    assert.notDeepEqual(center.subarray(pixel,pixel+3),damage);
    const sourceHash=hash(await rgb(approved[index]));
    assert.equal(hash(center),sourceHash);
    assert.equal(hash(archive.input.media[index].image),hash(image));
    const spread=files.spreads!.find(s=>s.kind===(index===0?"cover":"core"));
    assert.ok(spread&&"image" in spread&&spread.image===hash(image));
    shots.push({title:apps[index].title,lead:shoot.shots[index].lead,width,height,damagedInput:hash(replies[index]),
      simulatedCenterRGB:[...damage],sourceHash,centerHash:hash(center),saved:hash(image)});
    await writeFile(out+"shot-"+(index+1)+".png",image);
  }
  await sheet(photos.flatMap((image,i)=>[approved[i],replies[i],image]),out+"comparison.jpg");
  await sheet(pages,out+"pages.jpg");
  await writeFile(out+"case.pdf",pdf);
  await writeFile(out+"guide.pdf",guide);
  await writeFile(out+"kit.zip",kit);
  const report={name,sourceKit:hash(original),board:board.id,approvalRevision:state.approvalRevision,
    jobs,references,images,frames:data.photography?.frames,shots,review,pages:pages.length,
    guidePages:archive.guidePages.length,kitFiles:archive.files.size,pdf:hash(pdf),guide:hash(guide),kit:hash(kit),
    simulatedResponses:true,localOCR:hasProofReader(),issues:proof.issues,approval:"No human review issued"};
  await writeFile(out+"trial.json",JSON.stringify(report,null,2));
  console.log(name,"passed. Saved local test evidence in",out);
}
async function main(){
  globalThis.fetch=async()=>{throw Error("External requests disabled");};
  await trial("ileri");
  await trial("dawnfold");
}
main().catch(err=>{console.error(err);process.exitCode=1;});
