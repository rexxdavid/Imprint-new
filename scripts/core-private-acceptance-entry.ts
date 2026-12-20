/** E422: portable, private original-source acceptance; no remote DB or provider imports. */
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { verifyOriginalSourcePglite } from "./core-original-source-pglite.js";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length !== 2) {
    console.error("Usage: node acceptance.cjs manifest.json /private/original-source.md");
    process.exitCode = 2;
    return;
  }
  const [manifestPath, sourcePath] = args.map(value => resolve(value));
  const bundledMigration = resolve(__dirname, "migrations/017_core_memory.sql");
  const migrationPath = existsSync(bundledMigration)
    ? bundledMigration : resolve(__dirname, "../migrations/017_core_memory.sql");
  const result = await verifyOriginalSourcePglite(manifestPath, sourcePath, migrationPath);
  const [source, migration, manifest] = await Promise.all(
    [sourcePath, migrationPath, manifestPath].map(path => readFile(path)),
  );
  const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  console.log(JSON.stringify({
    status: "passed", database: "disposable PGlite/PostgreSQL",
    originalSourceVerified: true, sourceBytes: source.length,
    sourceSha256: hash(source), migrationSha256: hash(migration),
    manifestSha256: hash(manifest), ...result,
    productionWrites: 0, providerCalls: 0,
    limitations: ["Does not prove live deployment, database-role grants, or generative creative quality"],
  }));
}
main().catch(() => {
  // Do not put private source text, input paths, or database error details in logs.
  console.error("Original-source acceptance failed; no live database was used.");
  process.exitCode = 1;
});
