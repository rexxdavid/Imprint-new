import assert from "node:assert/strict";
import {mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import test, {type TestContext} from "node:test";
import sharp from "sharp";
import {importReference, type ReferenceAssetConfig, type ReferenceFontConfig} from "../scripts/studio-publication/replay-reference";
import {resourceDigest, type PublicationGroup, type PublicationText} from "../src/lib/studio-live/publication-document";
import {publicationTextMeasurer} from "../src/lib/studio-live/publication-render";

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "imprint-reference-"));
  t.after(() => rm(root, {recursive: true, force: true}));
  const fontFile = resolve("node_modules/@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-400-normal.woff2");
  const licenceFile = resolve("node_modules/@fontsource/atkinson-hyperlegible/LICENSE");
  const [font, licence] = await Promise.all([readFile(fontFile), readFile(licenceFile)]);
  const master = await sharp({create: {width: 16, height: 8, channels: 4, background: "#222222"}}).png().toBuffer();
  const photo = await sharp({create: {width: 80, height: 40, channels: 3, background: "#aa5522"}}).png().toBuffer();
  const fonts: ReferenceFontConfig = {version: 1, fonts: {body: {
    family: "Atkinson Hyperlegible", weight: 400, role: "body", file: fontFile,
    digest: resourceDigest(font), format: "woff2", licence: "OFL-1.1", licenceFile, licenceDigest: resourceDigest(licence),
  }}};
  const assets: ReferenceAssetConfig = {version: 1, background: "#FFFFFF", assets: [
    {source: "master.png", id: "master-one", kind: "master", digest: resourceDigest(master)},
    {source: "photo.png", id: "photo-one", kind: "visual", digest: resourceDigest(photo)},
  ], pages: {"1": {kind: "cover"}}};
  const source = {title: "Reference specimen", width: 600, height: 400, pages: [{number: 1, section: "Opening", elements: [
    {type: "image", src: "master.png", x: 20, y: 20, w: 80, h: 40, fit: "contain"},
    {type: "group", matrix: [.8, 0, 0, .8, 30, 20], children: [
      {type: "text", text: "First line\n\nAgain.", x: 100, y: 100, size: 24, leading: 30, font: "body", fill: "#222222", align: "center"},
    ]},
    {type: "image", src: "photo.png", x: 250, y: 50, w: 120, h: 120, fit: "cover", zoom: 2, ax: .25, ay: .75},
    {type: "path", commands: [["M", 20, 300], ["C", 30, 280, 40, 280, 50, 300], ["Z"]], fill: "#222222"},
  ]}]};
  const options = {source: join(root, "design.json"), fonts: join(root, "fonts.json"), assets: join(root, "assets.json")};
  await Promise.all([
    writeFile(options.source, JSON.stringify(source)), writeFile(options.fonts, JSON.stringify(fonts)),
    writeFile(options.assets, JSON.stringify(assets)), writeFile(join(root, "master.png"), master), writeFile(join(root, "photo.png"), photo),
  ]);
  return {options, source, fonts, assets, master};
}

test("reference replay preserves baselines, blank-line gaps, affine placement and focused zoom without editing master bytes", async t => {
  const f = await fixture(t), imported = await importReference(f.options);
  const page = imported.document.pages[0], group = page.nodes[1] as PublicationGroup;
  assert.deepEqual(group.matrix, [.8, 0, 0, .8, 30, 20]);
  const measure = await publicationTextMeasurer(imported.document.fonts, imported.fontAssets);
  const lines = group.children as PublicationText[];
  assert.deepEqual(lines.map(line => line.text), ["First line", "Again."]);
  for (const [index, line] of lines.entries()) {
    const metrics = measure("body", line.text, 24);
    assert.ok(Math.abs(line.y + metrics.top - (index === 0 ? 100 : 160)) < 1e-8);
    assert.ok(Math.abs(line.x - metrics.left + metrics.advance / 2 - 100) < 1e-8);
    assert.equal(line.lineHeight, 30);
  }
  const crop = page.nodes[2] as PublicationGroup;
  assert.deepEqual(crop.clip, {x: 250, y: 50, width: 120, height: 120});
  assert.deepEqual(crop.children[0], {id: "p01-e03-crop", type: "image", asset: "photo-one", fit: "contain", focusX: .5, focusY: .5,
    x: 160, y: -40, width: 480, height: 240});
  assert.equal(page.nodes[3].type, "path");
  assert.deepEqual(imported.assets.get("master-one"), f.master);
  assert.equal(imported.evidence.sourceTextLines, 3);
  assert.equal(imported.evidence.importedTextLines, 2);
  assert.equal(imported.evidence.zoomClips, 1);
});

test("reference replay rejects a changed approved font instead of falling back to an installed namesake", async t => {
  const f = await fixture(t);
  f.fonts.fonts.body.digest = "0".repeat(64);
  await writeFile(f.options.fonts, JSON.stringify(f.fonts));
  await assert.rejects(importReference(f.options), /reference_font_changed/);
});

test("reference replay requires explicit image provenance and never permits cropping the approved master", async t => {
  const f = await fixture(t);
  Object.assign(f.source.pages[0].elements[0], {fit: "cover"});
  await writeFile(f.options.source, JSON.stringify(f.source));
  await assert.rejects(importReference(f.options), /reference_master_crop_or_distortion/);
  Object.assign(f.source.pages[0].elements[0], {fit: "contain", src: "unregistered.png"});
  await writeFile(f.options.source, JSON.stringify(f.source));
  await assert.rejects(importReference(f.options), /reference_asset_not_allowlisted/);
});
