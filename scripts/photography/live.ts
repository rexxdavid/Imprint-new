// Private local replay from the two verified Studio test handoffs. No session,
// alternate provider, custom fetch, customer approval or direct PDF builder.
import assert from "node:assert/strict";
import {link,mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import sharp from "sharp";
import {digestOf} from "../../src/lib/identity-engine/digest";
import {selectedRange} from "../../src/lib/product-range";
import {produce,type JobIO} from "../../src/lib/studio-live/jobs";
import {requestRetouch,selectReviewedViews} from "../../src/lib/studio-live/editorial-job";
import {projectScreen,visibleAsset,type Project,type RunData} from "../../src/lib/studio-live/project";
import {unsafeStudioEdition} from "../../src/lib/studio-live/publication";
import {hasProofReader} from "../../src/lib/studio-live/proof-inspection";
import {openStudio,advanceStudio} from "../../src/lib/studio-live/studio-flow";
import {readStudioKit} from "../../src/lib/studio-live/studio-export";
import {storyIssue} from "../../src/lib/studio-live/story";
import {openJournal,privateFolder,sha} from "./live-store";

type Brand="ileri"|"dawnfold";
type Artwork={id:string;title:string;copy:string;image:string};
type Fixture={
  study:{name:string;logo:string;core:string;version:string};
  boards:Artwork[];applications:Artwork[];revision:Artwork;
  delivery:{story:string;kit:string};
  content:string;index:Record<string,{start:number;length:number}>;
};
const pixels=async(image:Uint8Array)=>sha(await sharp(image).removeAlpha().toColourspace("srgb").raw().toBuffer());

// Read only the selected facts from the original interviews. In particular,
// do not import competitors, declined answers, private names or prices.
async function selectedFacts(key:Brand){
  const text=await readFile("scripts/"+key+"/discovery.tsx","utf8");
  const rows=text.match(/^export const interview = \[\s*([\s\S]+?),\s*\];/m);
  assert(rows);
  const interview:string[][]=JSON.parse("["+rows[1]+"]");
  const fields=["offer","audience","difference","launch","reach"];
  const facts=interview.flatMap(([field,,value],i)=>fields.includes(field)?
    [{field,turn:i+1,value,original:value,status:"confirmed"}]:[]);
  assert.deepEqual(facts.map(f=>f.field),fields);
  return facts;
}

async function handoff(key:Brand,io:JobIO){
  const coffee=key==="dawnfold",root=coffee?"../work/dawnfold/studio/":"../work/studio/";
  const svg=await readFile(root+"Logo.svg","utf8");
  const original=await readFile(root+"verified.zip");
  const signed=JSON.parse(await readFile(root+"verification.json","utf8"));
  const f:Fixture=JSON.parse(await readFile(root+"fixtures.json","utf8"));
  assert.equal(sha(original),signed.zipDigest);
  assert.equal(f.delivery.kit,signed.zipDigest);
  assert.equal(sha(svg),signed.vector);
  assert.equal(f.study.version,signed.vector);
  const {input}=readStudioKit(original,svg);
  const {name,colours,fonts,core,story,productionCount,namingCulture}=input;
  assert.equal(name,coffee?"Dawnfold":"Ìlérí");
  assert.equal(signed.name,name);
  assert.equal(f.study.name,name);
  assert.equal(f.study.core,core);
  assert.equal(productionCount,51);
  assert.equal(sha(input.logo),signed.approvedLogo);
  assert.equal(f.study.logo,signed.approvedLogo);
  assert.equal(signed.story,story);
  assert.equal(f.delivery.story,story);
  assert.equal(storyIssue(story),"");
  assert.deepEqual(signed.fonts,fonts);
  const provenance=await selectedFacts(key);
  const [offer,audience,difference,launch,reach]=provenance;
  for(const f of [difference,launch,reach])assert(story.includes(f.value));
  const market=coffee?"Abuja":"Port Harcourt";
  assert.equal(launch.value,"We are launching in "+market+".");
  assert.equal(reach.value,"We plan to add stockists in "+(coffee?"Jos":"Calabar")+" later.");
  const heroes=coffee?["Whole beans","Drip bags"]:["Body oils","Shea-baobab balms"];
  const facts=provenance.map(({field,value,status})=>({field:field==="reach"?"futureReach":field,value,status}));
  const lock={sessionId:"local-"+key,projectId:key,identityDigest:signed.vector as string,coreDigest:sha(core)};
  const base:Project={lock,name,svg,productionCount,core,colours:[...colours],fonts:[...fonts],
    story:JSON.stringify({offer:offer.value,audience:audience.value,difference:difference.value}),
    identity:JSON.stringify({colours,fonts,namingCulture,decision:{heroes,facts,conceptsOnly:[]}}),
    shared:{version:1,sessionId:lock.sessionId,epoch:1,interview:1,revision:1,provenance,
      foundation:{fields:[],refs:[],language:"",unanswered:[],evidence:provenance.map(f=>f.value)},
      naming:{name,selection:provenance.map((_,i)=>i),review:{},route:coffee?"open":"cultural",culture:namingCulture??null},
      range:{heroes,proposals:[]}}};
  const project:Project=namingCulture?{...base,namingCulture}:base;
  assert(selectedRange(project.shared));
  const logo=await io.save("logo",input.logo);
  const bundle=Buffer.from(f.content,"base64");
  const png=async(item:Artwork)=>{
    const {start,length}=f.index[item.image];
    const bytes=bundle.subarray(start,start+length);
    assert.equal(sha(bytes),item.image);
    const image=await sharp(bytes).png().toBuffer();
    assert.equal(await pixels(bytes),await pixels(image));
    return image;
  };
  const boards=await Promise.all(f.boards.map(async b=>{
    const image=await png(b);
    return {lock,id:b.id,title:b.title,story:b.copy,asset:await io.save("board",image),pixelDigest:await pixels(image)};
  }));
  const board=boards.find(b=>b.title===input.board.title);
  assert(board&&input.board.story===board.story&&board.pixelDigest===await pixels(input.board.image));
  assert.equal(f.boards.find(b=>b.id===board.id)?.image,sha(input.board.image));
  const source={lock,boardId:board.id,boardDigest:board.asset.digest};
  const app=async(a:Artwork)=>({...source,id:a.id,title:a.title,purpose:a.copy,asset:await io.save("application",await png(a))});
  const originalApps=await Promise.all(f.applications.map(app)),revision=await app(f.revision);
  const change=(await readFile("scripts/"+key+"/studio.tsx","utf8")).match(/^export const change="([^"]+)";/m);
  assert(change);
  // Recreate the original acceptance boundary, never an approval of the
  // new photographs. Neither old rendered visuals nor an old PDF are inputs.
  const research=await io.save("research",Buffer.from(JSON.stringify({scope:"local handoff",source:signed.zipDigest})));
  const media=input.media.map(({purpose})=>({purpose,medium:"photography"}));
  let state=openStudio(lock,boards);
  state=advanceStudio(state,lock,state.revision,{type:"select",boardId:board.id});
  state=advanceStudio(state,lock,state.revision,{type:"plan",plan:{...source,research,media}});
  state=advanceStudio(state,lock,state.revision,{type:"applications",applications:originalApps});
  state=advanceStudio(state,lock,state.revision,{type:"request_change",applicationId:revision.id,note:change[1]});
  state=advanceStudio(state,lock,state.revision,{type:"revise",application:revision});
  for(const [i,a] of state.applications!.entries()){
    const approved=input.applications[i];
    assert.equal(a.title,approved.title);
    assert.equal(a.purpose,approved.purpose);
    assert.equal(await pixels(await io.read(a.asset)),await pixels(approved.image));
  }
  assert(state.applications!.some(a=>a.asset.digest===revision.asset.digest));
  state=advanceStudio(state,lock,state.revision,{type:"approve"});
  const data:RunData={state,logo,reviewedStory:story};
  assert(!unsafeStudioEdition(project,data));
  return {project,data,topic:(coffee?"Coffee ":"Skincare ")+market};
}

// Install only a complete PDF. Reopening a finished study never replaces a
// different file and never exposes a partial write after an interrupted save.
async function install(dir:string,bytes:Uint8Array,filename="case.pdf"){
  const path=join(dir,filename),temp=await mkdtemp(join(dir,".export-"));
  try{
    const ready=join(temp,"ready.pdf");
    await writeFile(ready,bytes,{mode:0o600,flag:"wx",flush:true});
    try{await link(ready,path);}
    catch(error){if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;}
    assert.equal(sha(await readFile(path)),sha(bytes));
    return path;
  }finally{await rm(temp,{recursive:true,force:true});}
}

async function run(key:Brand,live:boolean,retouchOnly:boolean,assemble:boolean,proofOnly:boolean){
  process.umask(0o077);
  const base="../work/engine-live";
  if(live)privateFolder(base);
  const dir=live?join(base,key):await mkdtemp(join(tmpdir(),"imprint-input-"));
  const journal=openJournal(dir);
  const {io}=journal;
  try{
    const {project,data:initial,topic}=await handoff(key,io);
    if(!live){console.log(project.name+" inputs verified, no provider requests.");return;}
    const {IMPRINT_STUDIO_OPENAI_KEY:apiKey,IMPRINT_STUDIO_IMAGE_MODEL:imageModel,
      IMPRINT_STUDIO_TEXT_MODEL:textModel}=process.env;
    delete process.env.IMPRINT_STUDIO_OPENAI_KEY;
    if((!apiKey&&!assemble)||!textModel||!imageModel)throw Error("studio_configuration_missing");
    if(!hasProofReader())throw Error("studio_local_ocr_missing");
    const config={enabled:!assemble,apiKey:assemble?"":apiKey!,textModel,imageModel,quality:"high",photography:"editorial"} as const;
    const maxCalls=Number(process.env.IMPRINT_LOCAL_CASE_CALLS??"10");
    const binding=digestOf({project,initial,topic,imageModel,textModel,quality:config.quality,mode:config.photography});
    let data=journal.resume(binding,maxCalls,initial,retouchOnly);
    if(assemble){
      io.reserve=async()=>false;
      if(!proofOnly&&data.state?.failure?.reason==="photo_review_required"){
        data=await selectReviewedViews(project,data,io.read);
        if(!data.photography?.selection)throw Error("studio_review_hold");
        journal.persist(data);
      }
      assert(data.photography?.inspection&&data.media?.length===5);
    }
    if(retouchOnly&&!data.photography?.retouch){
      data=await requestRetouch(project,data,io.read);
      journal.persist(data);
    }
    for(let revision=1;revision<=30;revision++){
      const screen=projectScreen(project,{revision,stopped:false,expired:false,worker_id:null,
        proof_digest:null,public_topic:topic,payload:data});
      assert(!screen.delivery&&!data.deliveryApproval);
      for(const item of data.media??[])assert(!visibleAsset(screen,item.digest));
      const {state,edition}=data;
      if(edition&&!edition.editorial)throw Error("studio_editorial_unavailable");
      if(proofOnly){
        assert(screen.deliveryReview==="blocked"&&state?.pdf&&state.pdf.story===initial.reviewedStory);
        for(const photo of data.media??[])assert(await journal.hasOutput(photo.digest));
        const {privateProof}=await import("./proof");
        const bytes=await privateProof(project,data,io.read);
        assert.equal(sha(bytes),state.pdf.asset.digest);
        const path=await install(dir,bytes,"private-proof.pdf");
        console.log(project.name+" private inspection only. Release remains on hold. "+path);
        return;
      }
      if(state?.stage==="failed"){
        if(state.failure?.reason!=="delivery_review"||screen.deliveryReview!=="pending"||
           !state.pdf||!data.files||!data.deliveryIssues||data.deliveryIssues.length)
          throw Error("studio_review_hold");
        assert.equal(state.pdf.story,initial.reviewedStory);
        assert(edition?.editorial&&data.media?.length===edition.editorial.shots.length);
        assert(data.photography?.inspection&&data.photography.frames.every(f=>f.method==="reconstructed"));
        for(const photo of data.media)assert(await journal.hasOutput(photo.digest));
        const path=await install(dir,await io.read(state.pdf.asset));
        console.log(project.name+" ready for private review. "+path);
        return;
      }
      assert(state?.stage==="building"||state?.stage==="verifying");
      data=await produce(project,data,topic,config,io);
      journal.persist(data);
    }
    throw Error("studio_transition_limit");
  }finally{
    journal.close();
    if(!live)await rm(dir,{recursive:true,force:true});
  }
}

const [flag,brand,...rest]=process.argv.slice(2);
if(rest.length||!["--check","--live","--retouch","--assemble","--proof"].includes(flag)||!(brand==="ileri"||brand==="dawnfold")){
  console.error("Usage: node --import tsx scripts/photography/live.ts --check|--live|--retouch|--assemble|--proof ileri|dawnfold");
  process.exitCode=2;
}else run(brand,flag!=="--check",flag==="--retouch",flag==="--assemble"||flag==="--proof",flag==="--proof").catch(error=>{
  // No provider response, secrets, stack traces or project data in logs.
  console.error(error instanceof Error&&/^[a-z][a-z0-9_]{2,79}$/.test(error.message)?error.message:"studio_trial_failed");
  process.exitCode=1;
});
