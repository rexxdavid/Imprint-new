// The only inputs for these two private reruns are the signed application
// bundles, their verified exposure receipts, design decisions and research.
import assert from "node:assert/strict";
import {join} from "node:path";
import {readFile,writeFile} from "node:fs/promises";
import {DatabaseSync} from "node:sqlite";
import {pathToFileURL} from "node:url";
import {handoff} from "./live";
import {proofInputs,receipts} from "./book-proof";
import {privateFolder,sha} from "./live-store";
import {openPageJournal} from "./page-journal";
import {digestOf} from "../../src/lib/identity-engine/digest";
import {photoEvidence} from "../../src/lib/studio-live/editorial-job";
import {fullStudy} from "../../src/lib/studio-live/case-commission";
import {commissionPages,editionBinding,type Commission} from "../../src/lib/studio-live/case-edition";
import type {DirectorConfig} from "../../src/lib/studio-live/studio-director";
type Brand="ileri"|"dawnfold";
export async function sources(key:Brand){
  assert(key==="ileri"||key==="dawnfold");
  const raw=new Map<string,Uint8Array>();
  function ref(bytes:Uint8Array){const digest=sha(bytes);raw.set(digest,bytes);return {digest,id:digest};}
  const initial=await handoff(key,{async reserve(){throw Error("offline_only");},
    async save(_,bytes){return ref(bytes);},async read(a){return raw.get(a.digest)!;}});
  const folder=join("../work/engine-live",key),options={readOnly:true,open:true};
  const db=new DatabaseSync(join(folder,"run.sqlite"),options);
  try{
    db.exec("PRAGMA query_only=ON; BEGIN");
    const ledger=receipts(db);
    const {input,summary}=await proofInputs(db,initial);
    const {project,data,topic}=initial;
    const {textModel,imageModel}=ledger;
    const research=await ledger.decision("case:search");
    assert(research.sources.length>=2&&research.text.length>100);
    // Use the manuscript matched to both the approved SVG and the signed
    // handoff, never a route number from the exploratory identity screen.
    const approved=data.state!.boards.find(b=>b.id===data.state!.selectedBoardId);
    assert(approved&&approved.asset.digest===sha(input.board.image)&&
      approved.title===input.board.title&&approved.story===input.board.story);
    const essay=(kind:string)=>input.design.essays.find(e=>e.kind===kind);
    const mark=essay("mark"),origin=essay("brief");
    assert(mark&&origin);
    const selected={meaning:origin.body,mark:[mark.body,...mark.details],
      direction:[approved.title,approved.story,approved.feeling].filter(Boolean).join(" "),
      avoid:"Preserve the approved master, lettering and application materials."};
    const facts=photoEvidence(project)!;
    const world={...selected,name:input.name,core:input.core,heroes:facts.range.heroes,colours:input.colours,
      fonts:input.fonts};
    const brief={...project,photoEvidence:facts,logo:data.logo!,publicTopic:topic};
    const applications=input.applications.map(a=>ref(a.image));
    const photos=input.media.map(m=>ref(m.image));
    const commission:Commission={board:approved,brief,roles:fullStudy,world,applications,photos,
      revision:digestOf({binding:summary.binding,edition:summary.edition,decision:selected}),
      editorial:{evidence:JSON.parse(project.story),research:research.text,
        applications:input.applications.map(a=>a.title+". "+a.purpose),
        sources:["confirmed offers","signature material",...input.applications.map(a=>a.title),"human moment","use detail"].map((s,i)=>i+" · "+s)}};
    return {commission,raw,folder,models:{textModel,imageModel,quality:"high" as const},input,summary};
  }finally{db.close();}
}
async function keep(dir:string,stage:string,value:unknown){
  if(stage==="plan")stage="press-plan";
  const binary=value instanceof Uint8Array;
  const bytes=binary?value:Buffer.from(JSON.stringify(value));
  const path=join(dir,stage+(binary?".png":".json"));
  try{await writeFile(path,bytes,{flag:"wx",mode:0o600});}catch(e){
    if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;
    assert.equal(sha(await readFile(path)),sha(bytes),"private_art_changed");
  }
}
async function run(){
  const [, ,mode,key,stop]=process.argv;
  assert(key==="ileri"||key==="dawnfold");
  assert(mode==="--check"||mode==="--commission"||mode==="--reconcile-plan");
  const {commission:c,raw,folder,models}=await sources(key);
  const binding=editionBinding(c,models);
  if(mode==="--check"){console.log(key,c.roles.length,raw.size,binding.slice(0,10));return;}
  const {IMPRINT_STUDIO_OPENAI_KEY:apiKey,IMPRINT_STUDIO_TEXT_MODEL,IMPRINT_STUDIO_IMAGE_MODEL}=process.env;
  assert(apiKey&&IMPRINT_STUDIO_TEXT_MODEL===models.textModel&&IMPRINT_STUDIO_IMAGE_MODEL===models.imageModel);
  const config:DirectorConfig={...models,enabled:true,apiKey};
  const dir=join(folder,"pages-v2");privateFolder(dir);
  if(mode==="--reconcile-plan"){
    assert(stop&&/^[a-f0-9]{64}$/.test(stop));
    openPageJournal(dir,binding,stop).close();
    return;
  }
  // Exercise the configured transport with no credentials or billable call.
  const check=await fetch("https://api.openai.com/v1/models",{method:"HEAD",redirect:"error",signal:AbortSignal.timeout(20000)});
  assert(check.status===401,"studio_connection_required");
  const {io,close,summary,combined}=openPageJournal(dir,binding);
  try{
    for(const [id,bytes] of raw)assert.equal((await io.save("application",bytes)).digest,id);
    await commissionPages(c,config,io,Number(stop),async(stage,value)=>{
      await keep(dir,stage,value);
      console.log(key,stage,summary().length);
    },combined);
  }finally{close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  run().catch(e=>{console.error(String(e?.message).slice(0,128),String(e?.stack).split("\n").slice(1,4).join("\n"));process.exitCode=1;});
