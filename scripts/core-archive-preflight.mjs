#!/usr/bin/env node
/**
 * Offline IMPRINT archive preflight. Does not connect to any database.
 * Usage: node scripts/core-archive-preflight.mjs <manifest.json> <original-source-file>
 */
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const [manifestPath, sourcePath] = process.argv.slice(2);
if (!manifestPath || !sourcePath) {
  console.error("Usage: core-archive-preflight.mjs <manifest.json> <original-source-file>");
  process.exitCode = 2;
} else {
  try {
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const bytes = await readFile(sourcePath);
    const sha = createHash("sha256").update(bytes).digest("hex");
    if (!/^[0-9a-f]{64}$/.test(manifest.source_sha256) || sha !== manifest.source_sha256) {
      throw new Error("Original source digest mismatch");
    }
    if (manifest.source_size_bytes !== bytes.length) throw new Error("Source size mismatch");
    if (!Array.isArray(manifest.entries) || !manifest.entries.length) {
      throw new Error("No archive entries");
    }
    const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const seen = new Set();
    for (const entry of manifest.entries) {
      if (!entry.id || seen.has(entry.id)) throw new Error("Missing or duplicate entry ID");
      seen.add(entry.id);
      if (entry.sourceSha256 !== sha) throw new Error("Entry digest mismatch");
      if (!["draft","proposed","approved","rejected"].includes(entry.status)) throw new Error("Invalid status");
      if (entry.status === "approved" && !entry.approvalEvidenceId) throw new Error("Approval evidence missing");
      if (entry.scope !== "brand" || !entry.brandId) throw new Error("Explicit brand scope required");
      if (typeof entry.text !== "string" || !source.includes(entry.text)) {
        throw new Error("Verbatim excerpt missing from original source");
      }
    }
    console.log(JSON.stringify({
      result: "verified-for-offline-review", sourceSha256: sha,
      entries: manifest.entries.length, statuses: manifest.entries.map(e => e.status),
      databaseWrites: 0
    }));
  } catch (error) {
    console.error("Archive preflight rejected:", error.message);
    process.exitCode = 1;
  }
}
