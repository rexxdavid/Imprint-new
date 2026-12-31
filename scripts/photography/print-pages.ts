// Private local printing. Reconstruct the proof from verified receipts,
// with both the network and reservations blocked during replay.
import assert from "node:assert/strict";
import {join} from "node:path";
import {readFile,writeFile,stat} from "node:fs/promises";
import {sources} from "./pages";
import {openPageJournal} from "./page-journal";
import {privateFolder,sha} from "./live-store";
import {commissionPages,editionBinding,reviewedCollection} from "../../src/lib/studio-live/case-edition";
import {createStudioDirector} from "../../src/lib/studio-live/studio-director";
import {buildCollectionProof,checkStudioExport} from "../../src/lib/studio-live/studio-export";
import type {RegistrationSet} from "../../src/lib/studio-live/case-press";

async function main(){
  const [, ,mode,key,path]=process.argv;
  assert(mode==="--offline"||mode==="--review");
  assert(key==="ileri"||key==="dawnfold");
  const {commission:c,folder,models,input}=await sources(key);
  const dir=join(folder,"pages-v2"),binding=editionBinding(c,models);
  assert((await stat(join(dir,"run.sqlite"))).isFile());
  const {io,combined,summary,close}=openPageJournal(dir,binding);
  try{
    assert(summary().length>=13,"incomplete_page_run");
    const offline={...io,async reserve(){return false;},async fetch():Promise<never>{throw Error("offline");}};
    const record=await commissionPages(c,{...models,enabled:true,apiKey:"sk-"+"0".repeat(24)},
      offline,c.roles.length-1,undefined,combined);
    const negatives=await Promise.all(record.plates.map(a=>io.read(a)));
    const reg:RegistrationSet=path?JSON.parse(await readFile(path,"utf8")):{};
    const {pages,pdf,social,spreads,kit,guide}=await buildCollectionProof(input,c,record.plan,negatives,reg,record.proof);
    assert(social&&social.posts.length===3&&pages.length===12&&await checkStudioExport(pdf,pages));
    const signature=sha(pdf);
    const out=join(dir,"proof-"+signature.slice(0,16));
    privateFolder(out);
    async function keep(file:string,bytes:Uint8Array){
      const name=join(out,file);
      try{await writeFile(name,bytes,{flag:"wx",mode:0o600});}catch(e){
        if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;
        assert.equal(sha(await readFile(name)),sha(bytes),"private_proof_changed");
      }
    }
    for(const [i,b] of pages.entries())await keep("page-"+String(i+1).padStart(2,"0")+".jpg",b);
    for(const [i,b] of social.posts.entries())await keep("post-"+(i+1)+".png",b);
    await keep("profile.png",social.profile);
    await keep("registration.json",Buffer.from(JSON.stringify(reg)));
    await keep("study.pdf",pdf);
    await keep("mobile.json",Buffer.from(JSON.stringify(spreads)));
    await keep("review-only.zip",kit);
    await keep("guide.pdf",guide);
    await keep("summary.json",Buffer.from(JSON.stringify({release:false,binding,signature,guide:sha(guide),kit:sha(kit),
      plates:record.plates.map(a=>a.digest),pages:pages.map(b=>sha(b)),posts:social.posts.map(b=>sha(b)),
      profile:sha(social.profile)})));
    let issues:number|undefined;
    if(mode==="--review"){
      const {IMPRINT_STUDIO_OPENAI_KEY:apiKey,IMPRINT_STUDIO_TEXT_MODEL,IMPRINT_STUDIO_IMAGE_MODEL}=process.env;
      assert(apiKey&&IMPRINT_STUDIO_TEXT_MODEL===models.textModel&&IMPRINT_STUDIO_IMAGE_MODEL===models.imageModel);
      const check=await fetch("https://api.openai.com/v1/models",{method:"HEAD",redirect:"error",signal:AbortSignal.timeout(20000)});
      assert(check.status===401,"studio_connection_required");
      const director=createStudioDirector({...models,apiKey,enabled:true},{...io,
        async reserve(op,digest){return op==="case:pages:review"&&io.reserve(op,digest);}});
      const refs=await Promise.all(pages.map(b=>io.save("application",b)));
      const review=await director.inspectCollection(c.brief,c.roles,record.plan,c.applications,refs,"review",c.board);
      await keep("review.json",Buffer.from(JSON.stringify(reviewedCollection(binding,record.plan,refs,signature,review))));
      issues=review.pages.filter(p=>!p.sound).length;
    }
    console.log(JSON.stringify({key,out,signature,pages:pages.length,posts:social.posts.length,release:false,rows:summary().length,issues}));
  }finally{close();}
}
main().catch(e=>{console.error(String(e?.message).slice(0,128),String(e?.stack).split("\n").slice(1,4).join("\n"));process.exitCode=1;});
