#!/usr/bin/env node
/**
 * E416 disposable original-source importer. Never uses a remote database.
 * Usage: npx tsx scripts/core-original-source-pglite.ts manifest.json original.md
 * Run from repository root after npm ci. Writes only to an ephemeral PGlite DB.
 */
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { verifyArchiveSourceBytes } from "../src/lib/imprint-source-integrity.js";
import { importArchiveEntries, type ArchiveEntry } from "../src/lib/imprint-archive.js";
import { queryBrandMemory } from "../src/lib/imprint-memory-query.js";
import type { CoreRecord } from "../src/lib/imprint-core.js";

export async function verifyOriginalSourcePglite(
  manifestPath:string, sourcePath:string,
  migrationPath="migrations/017_core_memory.sql",
):Promise<{verified:number; rejected:number; crossBrandLeaks:number; approvedMisclassifications:number}> {
  const manifest=JSON.parse(await readFile(manifestPath,"utf8")) as {
    source_sha256:string; source_size_bytes:number; entries:ArchiveEntry[]
  };
  const bytes=await readFile(sourcePath);
  if (bytes.length !== manifest.source_size_bytes ||
      !verifyArchiveSourceBytes(bytes,manifest.source_sha256)) throw Error("Original source mismatch");
  const text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
  if (!Array.isArray(manifest.entries) || manifest.entries.length===0) throw Error("Missing entries");
  if (manifest.entries.some(x=>x.sourceSha256!==manifest.source_sha256 ||
    !text.includes(x.text))) throw Error("Unverified archive excerpt");
  const imported=importArchiveEntries(manifest.entries);
  if (imported.quarantined.length || imported.records.length!==manifest.entries.length) {
    throw Error("Archive provenance validation failed");
  }
  const db=new PGlite();
  try {
    await db.exec(await readFile(migrationPath,"utf8"));
    for(const record of imported.records){
      await db.query(`insert into imprint_core_memory
        (id,brand_id,scope,kind,revision,status,source_id,source_sha256,
         approval_evidence_id,supersedes,body)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [record.id,record.brandId??null,record.scope,record.kind,record.revision,
         record.status,record.sourceId,record.sourceSha256,record.approvalEvidenceId??null,
         record.supersedes??null,record.text]);
    }
    const rows=(await db.query<{
      id:string;brand_id:string;scope:"brand";kind:CoreRecord["kind"];
      revision:string;status:CoreRecord["status"];source_id:string;
      source_sha256:string;approval_evidence_id:string|null;supersedes:string|null;body:string;
    }>("select * from imprint_core_memory")).rows;
    const restored:CoreRecord[]=rows.map(r=>({
      id:r.id,brandId:r.brand_id,scope:r.scope,kind:r.kind,revision:r.revision,
      status:r.status,sourceId:r.source_id,sourceSha256:r.source_sha256,
      approvalEvidenceId:r.approval_evidence_id??undefined,
      supersedes:r.supersedes??undefined,text:r.body
    }));
    for(const record of imported.records){
      const retrieved=queryBrandMemory(restored,{brandId:record.brandId!,statuses:[record.status]});
      const match=retrieved.find(x=>x.record.id===record.id);
      if (!match || match.record.text!==record.text || match.evidence.sourceSha256!==record.sourceSha256) {
        throw Error("Database round-trip changed source evidence");
      }
    }
    const brands=[...new Set(imported.records.map(x=>x.brandId!))];
    const otherBrand="e416-isolated-other-brand";
    if(brands.includes(otherBrand))throw Error("Test brand collision");
    const crossBrandLeaks=queryBrandMemory(restored,{brandId:otherBrand}).length;
    const approvedMisclassifications=imported.records
      .filter(x=>x.status!=="approved")
      .filter(x=>queryBrandMemory(restored,{brandId:x.brandId!,statuses:["approved"]})
        .some(y=>y.record.id===x.id)).length;
    if(crossBrandLeaks || approvedMisclassifications)throw Error("Brand/status isolation failed");
    return {verified:imported.records.length,
      rejected:imported.records.filter(x=>x.status==="rejected").length,
      crossBrandLeaks,approvedMisclassifications};
  }finally{await db.close();}
}
if(process.argv[1]?.endsWith("core-original-source-pglite.ts")){
  const [manifest,source]=process.argv.slice(2);
  if(!manifest || !source){console.error("Usage: tsx scripts/core-original-source-pglite.ts manifest.json source.md");process.exitCode=2;}
  else verifyOriginalSourcePglite(manifest,source)
    .then(result=>console.log(JSON.stringify({status:"passed",database:"disposable PGlite/PostgreSQL",...result})))
    .catch(error=>{console.error(error);process.exitCode=1;});
}
