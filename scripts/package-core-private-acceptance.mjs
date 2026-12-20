/** Build an offline runner from locked dependencies; never package private source bytes. */
import { build } from "esbuild";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, resolve, relative } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync, spawnSync } from "node:child_process";
import assert from "node:assert/strict";

const work = await mkdtemp(join(tmpdir(), "imprint-e422-"));
const root = join(work, "core-private-acceptance");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
try {
  await mkdir(root, { recursive: true });
  await build({
    entryPoints: ["scripts/core-private-acceptance-entry.ts"],
    outfile: join(root, "acceptance.cjs"), bundle: true,
    platform: "node", target: "node22", format: "cjs",
    external: ["@electric-sql/pglite"], legalComments: "none",
  });
  await cp("node_modules/@electric-sql/pglite", join(root, "node_modules/@electric-sql/pglite"), { recursive: true });
  for (const file of ["migrations/017_core_memory.sql", "fixtures/core/verified-archive-e413.json"]) {
    const dest = join(root, file);
    await mkdir(resolve(dest, ".."), { recursive: true });
    await cp(file, dest);
  }
  await writeFile(join(root, "README.md"), [
    "# Private original-source acceptance",
    "Node 22 required. No installation or network access is needed.",
    "From this folder run:",
    "node acceptance.cjs fixtures/core/verified-archive-e413.json /private/Imprint_Studio_Training_Addendum_V220.md",
    "Original source stays local. Only digest/count evidence is printed.",
    "This creates an in-memory PGlite database using migration 017; it never selects a remote database.",
    "The bundled historical manifest is a candidate, not a new approval, deployment, or quality score.",
    "",
  ].join("\n"));
  const paths = [
    "scripts/core-private-acceptance-entry.ts", "scripts/core-original-source-pglite.ts",
    "scripts/package-core-private-acceptance.mjs", "src/lib/imprint-core.ts",
    "src/lib/imprint-archive.ts", "src/lib/imprint-source-integrity.ts",
    "src/lib/imprint-memory-query.ts", "migrations/017_core_memory.sql",
    "fixtures/core/verified-archive-e413.json", "package-lock.json",
  ];
  const sourceFiles = [];
  for (const path of paths) sourceFiles.push({ path, sha256: sha(await readFile(path)) });
  const pglite = JSON.parse(await readFile("node_modules/@electric-sql/pglite/package.json", "utf8"));
  await writeFile(join(root, "BUILD.json"), JSON.stringify({
    record: "E422", commit: process.env.GITHUB_SHA ?? null,
    node: process.version, pglite: pglite.version, sourceFiles,
    privateOriginalSourceIncluded: false,
  }, null, 2) + "\n");

  // Synthetic bundle smoke test. These temporary bytes are NOT shipped.
  const bytes = Buffer.from("E422 synthetic portable smoke fixture.");
  const sourcePath = join(work, "synthetic.txt"), manifestPath = join(work, "synthetic.json");
  await writeFile(sourcePath, bytes);
  await writeFile(manifestPath, JSON.stringify({
    source_sha256: sha(bytes), source_size_bytes: bytes.length,
    entries: [{ id: "e422-smoke", sourceId: "synthetic-e422", sourceSha256: sha(bytes),
      revision: "v1", scope: "brand", brandId: "e422-smoke", kind: "feedback",
      status: "rejected", text: bytes.toString("utf8") }],
  }));
  const run = () => spawnSync(process.execPath, [join(root, "acceptance.cjs"), manifestPath, sourcePath],
    { cwd: work, encoding: "utf8", timeout: 60000 });
  const ok = run();
  assert.equal(ok.status, 0, ok.stderr);
  const result = JSON.parse(ok.stdout);
  assert.equal(result.verified, 1);
  assert.equal(result.rejected, 1);
  assert.equal(result.crossBrandLeaks, 0);
  assert.equal(result.approvedMisclassifications, 0);
  assert.ok(!ok.stdout.includes(bytes.toString("utf8")));
  await writeFile(sourcePath, "tampered synthetic source");
  const rejected = run();
  assert.equal(rejected.status, 1);
  assert.ok(!rejected.stdout.includes("passed"));
  assert.ok(!rejected.stderr.includes(sourcePath));

  const checksums = [];
  async function walk(dir) {
    for (const item of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(dir, item.name);
      if (item.isDirectory()) await walk(path);
      else if (item.isFile()) checksums.push(sha(await readFile(path)) + "  " + relative(root, path));
      else throw new Error("Unsupported package entry");
    }
  }
  await walk(root);
  await writeFile(join(root, "SHA256SUMS"), checksums.join("\n") + "\n");
  await mkdir("evidence", { recursive: true });
  const archive = resolve("evidence/core-private-acceptance.tgz");
  execFileSync("tar", ["-czf", archive, "-C", work, "core-private-acceptance"]);
  const summary = { record: "E422", commit: process.env.GITHUB_SHA ?? null,
    syntheticBundleSmoke: "passed", tamperedSourceRejected: true,
    privateOriginalSourceIncluded: false, sha256: sha(await readFile(archive)) };
  await writeFile("evidence/core-private-acceptance-build.json", JSON.stringify(summary, null, 2) + "\n");
  console.log(JSON.stringify(summary));
} finally {
  await rm(work, { recursive: true, force: true });
}
