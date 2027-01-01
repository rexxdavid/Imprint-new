// Offline integration check. The two historical shoots remain held. Reuse
// the old artwork and placements only to exercise the current renderers.
// This script has no API client, write transaction or publication output.
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {join} from "node:path";
import {readFile} from "node:fs/promises";
import {sources} from "./pages";
import {sha} from "./live-store";
import {editionBinding} from "../../src/lib/studio-live/case-edition";
import {buildCollectionProof,buildStudioExport,checkStudioExport,inspectKit,readStudioKit} from "../../src/lib/studio-live/studio-export";
import {publicationReading} from "../../src/lib/studio-live/contract";
import type {Sequence} from "../../src/lib/studio-live/case-commission";
import type {Composition} from "../../src/lib/studio-live/case-notes";

async function check(key:"ileri"|"dawnfold"){
  const {commission:c,models,folder,input}=await sources(key);
  const legacy=join(folder,"pages-v1");
  const plan:Sequence=JSON.parse(await readFile(join(legacy,"press-plan.json"),"utf8"));
  const options={readOnly:true,open:true};
  const db=new DatabaseSync(join(legacy,"run.sqlite"),options);
  const plates:Uint8Array[]=[];
  try{
    const frame=db.prepare("select output from requests where operation=? and status='saved'");
    for(const i of plan.pages.keys()){
      const n=String(i+1).padStart(2,"0");
      const record=frame.get("case:pages:"+n) as {output:string}|undefined;
      const bytes=await readFile(join(legacy,"plate-"+n+".png"));
      assert.equal(record?.output,sha(bytes));
      plates.push(bytes);
    }
  }finally{db.close();}
  const binding=editionBinding(c,models);
  assert.notEqual(binding,editionBinding({...c,board:{...c.board,asset:{id:"fixture",digest:sha("changed pixels")}}},models));
  // No new planning: map old field coordinates to deterministic test values.
  // These exercise placement and font support, never serve as creative output.
  const composition=(i:number):Composition=>{
    const {field:f}=plan.pages[i%plan.pages.length];
    const left=f.left+f.width/2<50;
    return {edge:f.width>65?"bottom":left?"left":"right",tone:f.ink==="dark"?"paper":"ink",
      emphasis:f.width,focusX:left?77:23,focusY:50,echo:"none"};
  };
  plan.route={alternative:"Offline control",reason:"Replay existing material",signature:c.board.title,exclusions:"No new offers"};
  plan.pages.forEach((page,i)=>Object.assign(page,{purpose:c.roles[i],composition:composition(i)}));
  plan.social.posts.forEach(post=>post.job=post.headline);
  const press=await buildCollectionProof(input,c,plan,plates);
  assert.equal(press.pages.length,12);
  assert.equal(press.social?.posts.length,3);
  assert(await checkStudioExport(press.pdf,press.pages));
  const archive=readStudioKit(press.kit,input.svg);
  assert.equal(press.release,false);
  assert.equal(sha(archive.pdf),sha(press.pdf));
  assert.deepEqual(archive.pages.map(sha),press.pages.map(sha));
  assert.equal(archive.input.productionCount,51);
  assert(!JSON.stringify(press.spreads).includes(plan.route.reason));
  for(const [i,s] of press.spreads.entries())
    assert.equal(publicationReading(s,{boards:[],applications:[]},new Set(),sha(press.pages[i])),s);
  const design=structuredClone(input.design);
  design.art!.opening=composition(0);
  design.art!.closing=composition(1);
  design.essays.forEach((e,i)=>e.composition=composition(i+1));
  const book=await buildStudioExport({...input,design});
  const replay=await inspectKit(book.kit,book.pdf,book.guide,input.svg,undefined,book.pages,input.fonts,input.name,input.productionCount);
  assert.deepEqual(book.spreads,replay.spreads);
  assert.equal(book.pages.length,book.spreads.length);
  for(const [i,s] of book.spreads.entries()){
    const page=sha(book.pages[i]);
    assert.equal(s.page,page);
    assert.equal(publicationReading(s,{boards:[],applications:[]},new Set(),page),s);
  }
  console.log(JSON.stringify({brand:input.name,board:c.board.title,commission:press.pages.length,proofMobile:press.spreads.length,proofArchive:archive.pages.length,posts:press.social?.posts.length,
    deliveredRenderer:book.pages.length,matchedMobile:book.spreads.length,archiveReplayed:true,files:replay.files.size,release:false}));
}
async function main(){
  for(const key of ["ileri","dawnfold"] as const)await check(key);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
