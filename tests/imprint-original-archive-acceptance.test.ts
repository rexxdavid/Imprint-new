import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { verifyOriginalSourcePglite } from "../scripts/core-original-source-pglite.js";

/**
 * Optional original-archive acceptance test.
 * CI runs a synthetic fixture by default. Set IMPRINT_CORE_SOURCE_PATH and
 * IMPRINT_CORE_MANIFEST_PATH in a trusted local environment to test original
 * historical bytes; never upload original archive contents to public CI.
 */
test("real original archive passes actual migration 017 when supplied privately",{
 skip:!process.env.IMPRINT_CORE_SOURCE_PATH || !process.env.IMPRINT_CORE_MANIFEST_PATH
},async()=>{
 const source=process.env.IMPRINT_CORE_SOURCE_PATH!;
 const manifest=process.env.IMPRINT_CORE_MANIFEST_PATH!;
 const bytes=await readFile(source);
 const spec=JSON.parse(await readFile(manifest,"utf8"));
 assert.equal(createHash("sha256").update(bytes).digest("hex"),spec.source_sha256);
 const result=await verifyOriginalSourcePglite(manifest,source);
 assert.equal(result.verified,spec.entries.length);
 assert.equal(result.crossBrandLeaks,0);
 assert.equal(result.approvedMisclassifications,0);
});
