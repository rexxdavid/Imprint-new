// Standalone offline worker. Only the renderer supplies pixels. No network,
// API configuration, sessions, launch inventory or past board approvals.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {autonomousBoards,boardCommissions} from "../../src/lib/studio-live/studio-director";
import {openStudio} from "../../src/lib/studio-live/studio-flow";
import {boardInput} from "./board-input";

const sha=(b:string|Uint8Array)=>createHash("sha256").update(b).digest("hex");
async function run(){
  const [, ,key,mode]=process.argv;
  assert((key==="ileri"||key==="dawnfold")&&(mode==="plan"||mode==="proof"),
    "Expected a saved trial name and plan or proof");
  const {brief:approved,master}=await boardInput(key);
  // Preserve the historical negative-only requests and their receipt hashes.
  const brief={...approved,boardRendering:"press" as const};
  const read=async()=>master;
  const requests=await boardCommissions(brief,{read});
  const jobs=requests.map(({id,prompt,references})=>{
    assert.equal(references.length,1);
    assert.equal(sha(references[0]),brief.logo.digest);
    return {id,request:sha(JSON.stringify([prompt,brief.logo.digest]))};
  });
  const root=join("..","work","board-proofs",key,sha(JSON.stringify(jobs)));
  const path=(file:string)=>join(root,file);
  if(mode==="plan"){
    await mkdir(root,{recursive:true,mode:0o700});
    await writeFile(path("master.png"),master);
    for(const [i,{prompt}] of requests.entries())await writeFile(path(jobs[i].request+".txt"),prompt);
    console.log({root,jobs});
    return;
  }
  assert.equal(sha(await readFile(path("master.png"))),brief.logo.digest);
  const shots=new Map<string,Buffer>();
  for(const {id,request} of jobs){
    const prompt=await readFile(path(request+".txt"),"utf8");
    assert.equal(sha(JSON.stringify([prompt,brief.logo.digest])),request,"changed commission");
    shots.set(id,await readFile(path(request+".png")));
  }
  const outputs=new Map<string,Buffer>();
  const result=await autonomousBoards(brief,{read,save:async(kind,bytes)=>{
    const digest=sha(bytes);
    if(kind==="board")outputs.set(digest,Buffer.from(bytes));
    return {id:digest,digest};
  }},async({id,prompt,references})=>{
    const job=jobs.find(j=>j.id===id);
    assert.equal(sha(JSON.stringify([prompt,sha(references[0])])),job?.request);
    return shots.get(id)!;
  });
  const state=openStudio(brief.lock,result.boards);
  const manifest=state.boards.map(({id,title,asset,pixelDigest},i)=>({
    id,title,request:jobs[i].request,source:sha(shots.get(id)!),output:asset.digest,pixelDigest
  }));
  for(const item of manifest)await writeFile(path(item.id+".png"),outputs.get(item.output)!);
  await writeFile(path("proof.json"),JSON.stringify({master:sha(master),plan:result.research.digest,manifest},null,2));
  console.log({root,titles:manifest.map(m=>m.title)});
}
void run();
