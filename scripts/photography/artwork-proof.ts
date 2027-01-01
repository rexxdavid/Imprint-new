// Offline, private proof only. No provider client or write access to Studio.
import assert from "node:assert/strict";
import {mkdir,readFile,realpath,writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {boardInput} from "./board-input";
import {sources} from "./pages";
import {boardCopy} from "../../src/lib/studio-live/moodboard";
import {hasProofReader,readProofText} from "../../src/lib/studio-live/proof-inspection";
import {cleanStockPrompt,printDigest} from "../../src/lib/studio-live/artwork-direction";
import {extendSocialPrompt,makeArtworkStudy,registerArtwork,selectedArtwork,studyRequests} from "../../src/lib/studio-live/artwork-study";

async function run(){
  const [brand,id,dir,stage]=process.argv.slice(2);
  assert((brand==="ileri"||brand==="dawnfold")&&/^board-[123]$/.test(id)&&/^[a-z0-9-]+$/.test(dir));
  assert(["board","plan","proof"].includes(stage));
  const parent=await realpath("../work"),root=resolve(parent,dir);
  await mkdir(root,{recursive:true,mode:0o700});
  assert.equal(await realpath(root),root);
  const get=(name:string)=>readFile(join(root,name));
  const json=async(name:string)=>JSON.parse((await get(name+".json")).toString());
  // Reject an old request before it can be associated with new artwork.
  async function bind(name:string,value:string|Uint8Array){
    try{await writeFile(join(root,name),value,{flag:"wx",mode:0o600});}
    catch(error){
      if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;
      assert.equal(printDigest(await get(name)),printDigest(value),"Stale proof input "+name);
    }
  }
  const {brief,master}=await boardInput(brand),route=selectedArtwork(brief,id);
  await bind("board.txt",route.prompt);
  await bind("master.png",master);
  if(stage==="board"){
    await bind("clean.txt",cleanStockPrompt());
    return;
  }
  const stock=await get("clean.png"),ink=await json("clean");
  const board=await registerArtwork(brief,master,stock,ink);
  await bind("selected.png",board);
  const selected={id,route:route.route,source:printDigest(board),stock:printDigest(stock)};
  const {headline,beats,source}=await json("reading");
  assert.equal(source,selected.source,"Read the campaign on the selected board");
  const {commission,input}=await sources(brand);
  assert.equal(input.name,brief.name);
  assert.equal(printDigest(input.logo),brief.logo.digest);
  const {mark,meaning}=commission.world;
  const typography=input.design.essays.find(e=>e.kind==="type");
  assert(typography&&input.design.art);
  const notes={mark,meaning:meaning.split(".")[0],campaign:input.design.headline,headline,beats,
    detail:input.design.art.subject,caption:typography.details.map(s=>s.split(".")[0]+".").join(" ")};
  const jobs=studyRequests(brief,selected,notes);
  for(const job of jobs)await bind(job.id+".txt",job.prompt);
  const manifest=JSON.stringify({selected,requests:jobs.map(({id,request})=>({id,request}))},null,2);
  await bind("requests.json",manifest);
  if(stage==="plan")return;
  assert(hasProofReader(),"Configure local OCR for this private proof");
  const reads=JSON.parse((await get("requests.json")).toString()).requests;
  const proof=await makeArtworkStudy(brief,master,id,board,notes,async(job,[ref])=>{
    assert.equal(printDigest(ref),selected.stock);
    const request=reads.find((r:{id:string})=>r.id===job.id).request;
    let stem=job.id;
    if(job.role==="social"&&route.facts.social){
      const extended=await get("extended.png").catch((error:NodeJS.ErrnoException)=>{
        if(error.code!=="ENOENT")throw error;
      });
      if(extended){
        await bind("extended.txt",extendSocialPrompt());
        await bind("panorama.json",JSON.stringify({request,original:printDigest(await get(stem+".png")),
          expansion:printDigest(extendSocialPrompt()),extended:printDigest(extended)}));
        stem="extended";
      }
    }
    return {data:await get(stem+".png"),registration:await json(stem),request};
  },stock);
  // Local proof only. The OCR worker sometimes reads coarse fabric as
  // prices. Preserve every flag and require a transcription bound to the
  // exact final plate. This review never grants a delivery or a release.
  const checks=[];
  for(const [index,page] of [board,...proof.pages].entries()){
    await bind("proof-"+index+(index?".jpg":".png"),page);
    const digest=printDigest(page);
    const text=await readProofText(page);
    const role=index?jobs[index-1]?.role:"board";
    const copyExpected=role&&["board","origin","lettering","colour","typography","elements","packaging","campaign",
      ...(route.facts.social?["social"]:[])].includes(role);
    if(copyExpected)assert(text.trim(),"Unreadable spread "+index);
    const leak=/\b(?:my family|inspired this business|we are launching|capture the|prompt|stockists)\b/i;
    assert(!leak.test(text));
    let transcription:string|undefined;
    try{boardCopy(text,brief);}catch(error){
      if(!(error instanceof Error&&error.message==="unsafe_board_copy"))throw error;
      await bind("flag-"+index+".json",JSON.stringify({digest,text}));
      const review=await json("reading-"+index);
      assert.equal(review.digest,digest);
      assert(typeof review.visible==="string"&&review.visible.trim()&&!leak.test(review.visible));
      transcription=boardCopy(review.visible,brief);
    }
    checks.push({index,digest,reading:printDigest(text),transcription});
  }
  await bind("receipt.json",JSON.stringify({...proof.receipt,checks},null,2));
  await bind("case.pdf",proof.pdf);
  console.log({pages:proof.pages.length,pdf:proof.receipt.pdf,release:false});
}
void run();
