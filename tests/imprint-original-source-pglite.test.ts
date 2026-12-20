import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { verifyOriginalSourcePglite } from "../scripts/core-original-source-pglite.js";

test("original-source importer executes actual migration 017 on disposable PGlite",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"imprint-e416-"));
 try{
  const original=Buffer.from("Historical user feedback: this output is rejected. Keep original words.");
  const digest=createHash("sha256").update(original).digest("hex");
  const source=join(dir,"source.md"),manifest=join(dir,"manifest.json");
  await writeFile(source,original);
  const entry={id:"fixture-rejection-e416",sourceId:"fixture-source",sourceSha256:digest,
    revision:"v1",kind:"feedback",scope:"brand",brandId:"test-chop-yard",
    text:"this output is rejected",status:"rejected"};
  await writeFile(manifest,JSON.stringify({source_sha256:digest,
    source_size_bytes:original.length,entries:[entry]}));
  const result=await verifyOriginalSourcePglite(manifest,source);
  assert.deepEqual(result,{verified:1,rejected:1,crossBrandLeaks:0,approvedMisclassifications:0});
  await writeFile(source,Buffer.from("Altered user feedback"));
  await assert.rejects(verifyOriginalSourcePglite(manifest,source),/source mismatch/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
