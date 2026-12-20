import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("archive preflight verifies original bytes and rejects tampering without DB writes",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"imprint-core-preflight-"));
 try{
  const source=Buffer.from("Original source contains a rejected example.");
  const digest=createHash("sha256").update(source).digest("hex");
  const sourcePath=join(dir,"source.md"),manifestPath=join(dir,"manifest.json");
  const manifest={
   source_sha256:digest,source_size_bytes:source.length,
   entries:[{id:"rejection-v1",sourceSha256:digest,status:"rejected",
    scope:"brand",brandId:"test-brand",text:"rejected example"}]
  };
  await writeFile(sourcePath,source);
  await writeFile(manifestPath,JSON.stringify(manifest));
  const run=()=>spawnSync(process.execPath,["scripts/core-archive-preflight.mjs",manifestPath,sourcePath],{encoding:"utf8"});
  const valid=run();
  assert.equal(valid.status,0,valid.stderr);
  assert.equal(JSON.parse(valid.stdout).databaseWrites,0);
  await writeFile(sourcePath,"Original source contains an altered example.");
  assert.notEqual(run().status,0);
 }finally{await rm(dir,{recursive:true,force:true});}
});
