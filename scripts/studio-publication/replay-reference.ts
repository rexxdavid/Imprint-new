/**
 * Local calibration importer. This does not plan a brand, call a provider, or
 * change a production feature flag. Reference assets and configs stay outside
 * the repository; only their approved bytes enter the publication renderer.
 */
import {createHash} from "node:crypto";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {dirname, isAbsolute, join, relative, resolve, sep} from "node:path";
import {pathToFileURL} from "node:url";
import sharp from "sharp";
import {caseZip} from "../../src/lib/identity-engine/logo-case-zip";
import {
  publicationBytes, publicationDigest, resourceDigest, validatePublication,
  type PublicationAssets, type PublicationDocument, type PublicationFile,
  type PublicationFont, type PublicationFontAssets, type PublicationFontSource,
  type PublicationNode, type PublicationPage, type PublicationResource,
} from "../../src/lib/studio-live/publication-document";

type ReferenceElement = {
  type: "text" | "image" | "rect" | "group" | "path";
  x?: number; y?: number; w?: number; h?: number; fill?: string;
  text?: string; font?: string; size?: number; leading?: number;
  align?: "left" | "center" | "right";
  src?: string; fit?: "contain" | "cover" | "stretch";
  ax?: number; ay?: number; zoom?: number;
  matrix?: [number, number, number, number, number, number];
  children?: ReferenceElement[]; commands?: (string | number)[][];
  opacity?: number; stroke?: string;
};
type ReferenceDesign = {
  title: string; width: number; height: number;
  pages: {number?: number; section?: string; elements: ReferenceElement[]}[];
};
type ReferenceFont = Omit<PublicationFont, "id" | "sources"> & PublicationFontSource & {
  file: string; licenceFile: string; licenceDigest: string;
};
export type ReferenceFontConfig = {version: 1; fonts: Record<string, ReferenceFont>};
export type ReferenceAssetConfig = {
  version: 1; background: string;
  assets: {source: string; file?: string; id: string; kind: PublicationResource["kind"]; digest: string}[];
  pages?: Record<string, {kind: PublicationPage["kind"]; title?: string}>;
};
export type ReferenceImportOptions = {source: string; fonts: string; assets: string};
export type ImportedReference = {
  document: PublicationDocument; assets: PublicationAssets; fontAssets: PublicationFontAssets;
  licences: PublicationFile[];
  evidence: {
    method: string; sourceDigest: string; fontConfigDigest: string; assetConfigDigest: string;
    sourceTextBlocks: number; sourceTextLines: number; importedTextLines: number;
    sourceImages: number; sourcePaths: number; sourceGroups: number; zoomClips: number;
    fontSources: {id: string; digest: string; licenceDigest: string}[];
  };
};

const idPattern = /^[a-z][a-z0-9-]{0,79}$/;
const hashPattern = /^[a-f0-9]{64}$/;
const colourPattern = /^#[a-f0-9]{6}$/i;
function check(value: unknown, code: string): asserts value { if (!value) throw new Error(code); }
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function number(value: unknown, label: string): number {
  check(typeof value === "number" && Number.isFinite(value), `invalid_reference_${label}`);
  return value;
}
function localPath(base: string, name: string): string {
  check(typeof name === "string" && !!name && !/^[a-z][a-z0-9+.-]*:\/\//i.test(name), "reference_local_file_required");
  return isAbsolute(name) ? resolve(name) : resolve(base, name);
}
async function readPinned(file: string, digest: string, label: string) {
  check(hashPattern.test(digest), `invalid_reference_${label}_digest`);
  const bytes = await readFile(file);
  check(resourceDigest(bytes) === digest, `reference_${label}_changed`);
  return bytes;
}
function vectorPath(commands: ReferenceElement["commands"]): string {
  check(Array.isArray(commands) && commands.length > 0, "invalid_reference_path");
  const arity: Record<string, number> = {M: 2, L: 2, C: 6, Z: 0};
  return commands.map(command => {
    const [op, ...values] = command;
    check(typeof op === "string" && Object.hasOwn(arity, op) && values.length === arity[op], "invalid_reference_path_command");
    check(values.every(value => typeof value === "number" && Number.isFinite(value)), "invalid_reference_path_coordinate");
    return [op, ...values].join(" ");
  }).join(" ");
}

/** Converts baseline-positioned reference artwork without designing new pages. */
export async function importReference(options: ReferenceImportOptions): Promise<ImportedReference> {
  const sourcePath = resolve(options.source), fontsPath = resolve(options.fonts), assetsPath = resolve(options.assets);
  const [sourceBytes, fontBytes, assetBytes] = await Promise.all([readFile(sourcePath), readFile(fontsPath), readFile(assetsPath)]);
  const design = JSON.parse(sourceBytes.toString("utf8")) as ReferenceDesign;
  const fontConfig = JSON.parse(fontBytes.toString("utf8")) as ReferenceFontConfig;
  const assetConfig = JSON.parse(assetBytes.toString("utf8")) as ReferenceAssetConfig;
  check(object(design) && typeof design.title === "string" && Array.isArray(design.pages), "invalid_reference_design");
  const width = number(design.width, "width"), height = number(design.height, "height");
  check(object(fontConfig) && fontConfig.version === 1 && object(fontConfig.fonts), "invalid_reference_fonts");
  check(object(assetConfig) && assetConfig.version === 1 && Array.isArray(assetConfig.assets) && colourPattern.test(assetConfig.background), "invalid_reference_assets");

  const fonts: PublicationFont[] = [], fontAssets = new Map<string, Uint8Array>();
  const licences: PublicationFile[] = [];
  const fontSources: ImportedReference["evidence"]["fontSources"] = [];
  for (const [id, item] of Object.entries(fontConfig.fonts)) {
    check(idPattern.test(id) && object(item), "invalid_reference_font_id");
    check(["truetype", "opentype", "woff2"].includes(item.format), "invalid_reference_font_format");
    check(["OFL-1.1", "Apache-2.0"].includes(item.licence), "invalid_reference_font_licence");
    const [bytes, licence] = await Promise.all([
      readPinned(localPath(dirname(fontsPath), item.file), item.digest, "font"),
      readPinned(localPath(dirname(fontsPath), item.licenceFile), item.licenceDigest, "licence"),
    ]);
    fontAssets.set(item.digest, bytes);
    fonts.push({id, family: item.family, weight: item.weight, role: item.role,
      sources: [{digest: item.digest, format: item.format, licence: item.licence}]});
    licences.push({name: `Licences/${id}.txt`, data: licence});
    fontSources.push({id, digest: item.digest, licenceDigest: item.licenceDigest});
  }
  check(fonts.length > 0, "reference_font_required");

  const resources: PublicationResource[] = [], assets = new Map<string, Uint8Array>();
  const bySource = new Map<string, PublicationResource>();
  for (const item of assetConfig.assets) {
    check(object(item) && idPattern.test(item.id) && !assets.has(item.id), "invalid_reference_asset_id");
    const source = localPath(dirname(sourcePath), item.source);
    check(!bySource.has(source), "duplicate_reference_asset_source");
    const file = item.file ? localPath(dirname(assetsPath), item.file) : source;
    const bytes = await readPinned(file, item.digest, "asset");
    const metadata = await sharp(bytes).metadata();
    check((metadata.format === "png" || metadata.format === "jpeg") && metadata.width && metadata.height, "unsupported_reference_image");
    const resource: PublicationResource = {id: item.id, kind: item.kind, digest: item.digest,
      mime: metadata.format === "png" ? "image/png" : "image/jpeg", width: metadata.width, height: metadata.height};
    resources.push(resource); assets.set(item.id, bytes); bySource.set(source, resource);
  }
  check(resources.some(resource => resource.kind === "master"), "reference_explicit_master_required");

  // The renderer owns the font measurement algorithm. Using its exact approved
  // bytes here keeps the import baseline conversion and final shaping aligned.
  const {publicationTextMeasurer} = await import("../../src/lib/studio-live/publication-render");
  const measure = await publicationTextMeasurer(fonts, fontAssets);
  const colours = new Map<string, string>([[assetConfig.background.toLowerCase(), assetConfig.background]]);
  const addColour = (value: unknown): string => {
    check(typeof value === "string" && colourPattern.test(value), "invalid_reference_colour");
    if (!colours.has(value.toLowerCase())) colours.set(value.toLowerCase(), value);
    return colours.get(value.toLowerCase())!;
  };
  const usedResources = new Set<string>();
  const evidence: ImportedReference["evidence"] = {
    method: "Local replay of supplied composition; no creative generation or new approval.",
    sourceDigest: resourceDigest(sourceBytes), fontConfigDigest: resourceDigest(fontBytes), assetConfigDigest: resourceDigest(assetBytes),
    sourceTextBlocks: 0, sourceTextLines: 0, importedTextLines: 0, sourceImages: 0,
    sourcePaths: 0, sourceGroups: 0, zoomClips: 0, fontSources,
  };
  function nodes(elements: ReferenceElement[], prefix: string, depth = 0): PublicationNode[] {
    check(Array.isArray(elements) && depth <= 3, "invalid_reference_elements");
    return elements.flatMap((element, index): PublicationNode[] => {
      check(object(element) && (element.opacity === undefined || element.opacity === 1), "unsupported_reference_opacity");
      const id = `${prefix}-e${String(index + 1).padStart(2, "0")}`;
      if (element.type === "group") {
        evidence.sourceGroups++;
        check(Array.isArray(element.matrix) && element.matrix.length === 6 && Array.isArray(element.children), "invalid_reference_group");
        return [{id, type: "group", matrix: [...element.matrix], children: nodes(element.children, id, depth + 1)}];
      }
      if (element.type === "path") {
        evidence.sourcePaths++;
        check(!element.stroke, "unsupported_reference_path_stroke");
        return [{id, type: "path", d: vectorPath(element.commands), fill: addColour(element.fill)}];
      }
      const x = number(element.x, "x"), y = number(element.y, "y");
      if (element.type === "text") {
        evidence.sourceTextBlocks++;
        check(typeof element.text === "string" && typeof element.font === "string" && fonts.some(font => font.id === element.font), "invalid_reference_text");
        const size = number(element.size, "font_size"), leading = number(element.leading ?? size * 1.24, "line_height");
        const align = element.align ?? "left";
        check(["left", "center", "right"].includes(align), "invalid_reference_alignment");
        const fill = addColour(element.fill);
        return element.text.split("\n").flatMap((line, lineIndex): PublicationNode[] => {
          evidence.sourceTextLines++;
          if (!line.trim()) return []; // Keep its vertical gap in lineIndex.
          const metrics = measure(element.font!, line, size);
          const baselineX = x - (align === "center" ? metrics.advance / 2 : align === "right" ? metrics.advance : 0);
          evidence.importedTextLines++;
          return [{id: `${id}-l${lineIndex + 1}`, type: "text", text: line, font: element.font!, size,
            lineHeight: leading, fill, align: "left", x: baselineX + metrics.left,
            y: y + lineIndex * leading - metrics.top,
            width: Math.max(.01, metrics.right - metrics.left) + .01,
            height: Math.max(.01, metrics.top - metrics.bottom) + .01}];
        });
      }
      const w = number(element.w, "width"), h = number(element.h, "height");
      if (element.type === "rect") return [{id, type: "rect", x, y, width: w, height: h, fill: addColour(element.fill)}];
      check(element.type === "image" && typeof element.src === "string", "unsupported_reference_element");
      evidence.sourceImages++;
      const resource = bySource.get(localPath(dirname(sourcePath), element.src));
      check(resource, "reference_asset_not_allowlisted"); usedResources.add(resource.id);
      const fit = element.fit ?? "cover", focusX = element.ax ?? .5, focusY = element.ay ?? .5;
      const zoom = number(element.zoom ?? 1, "zoom");
      check((fit === "contain" || fit === "cover") && zoom > 0, "unsupported_reference_image_fit");
      check(resource.kind !== "master" || (fit === "contain" && zoom === 1), "reference_master_crop_or_distortion");
      if (zoom === 1) return [{id, type: "image", asset: resource.id, x, y, width: w, height: h, fit, focusX, focusY}];
      const scale = (fit === "cover" ? Math.max : Math.min)(w / resource.width, h / resource.height) * zoom;
      const dw = resource.width * scale, dh = resource.height * scale;
      evidence.zoomClips++;
      return [{id, type: "group", matrix: [1, 0, 0, 1, 0, 0], clip: {x, y, width: w, height: h}, children: [{
        id: `${id}-crop`, type: "image", asset: resource.id, fit: "contain", focusX: .5, focusY: .5,
        x: x + (w - dw) * focusX, y: y + (h - dh) * focusY, width: dw, height: dh,
      }]}];
    });
  }
  const pages: PublicationPage[] = design.pages.map((page, index) => {
    check(object(page), "invalid_reference_page");
    const key = String(page.number ?? index + 1), config = assetConfig.pages?.[key];
    return {id: `page-${String(index + 1).padStart(2, "0")}`, kind: config?.kind ?? "media",
      title: config?.title ?? page.section ?? "", background: assetConfig.background,
      nodes: nodes(page.elements, `p${String(index + 1).padStart(2, "0")}`)};
  });
  check(usedResources.size === resources.length, "reference_unused_asset_allowlist_entry");
  const sourceDigest = createHash("sha256").update(sourceBytes).update(fontBytes).update(assetBytes).digest("hex");
  const document: PublicationDocument = {version: 1, publication: 3, title: design.title, width, height, sourceDigest,
    colours: [...colours.values()], fonts, resources, pages};
  validatePublication(document, assets);
  return {document, assets, fontAssets, licences, evidence};
}

function safeOutput(root: string, name: string) {
  const target = resolve(root, name), rel = relative(root, target);
  check(rel && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel), "unsafe_reference_output_path");
  return target;
}
async function emit(root: string, name: string, data: string | Uint8Array) {
  const file = safeOutput(root, name); await mkdir(dirname(file), {recursive: true}); await writeFile(file, data);
}

export async function replayReference(options: ReferenceImportOptions & {outdir: string; prepareOnly?: boolean; contactSheet?: boolean}) {
  const imported = await importReference(options), outdir = resolve(options.outdir);
  await mkdir(outdir, {recursive: true});
  await emit(outdir, "publication.json", publicationBytes(imported.document));
  await emit(outdir, "reference-import.json", JSON.stringify(imported.evidence, null, 2));
  if (options.prepareOnly) return {outdir, prepared: true, pages: imported.document.pages.length, digest: publicationDigest(imported.document)};
  const {renderPublication} = await import("../../src/lib/studio-live/publication-render");
  const result = await renderPublication(imported.document, imported.assets, imported.fontAssets);
  await emit(outdir, "Reference_Case_Study.pdf", result.pdf);
  const sources = [...result.sources, ...imported.licences, {name: "publication.json", data: publicationBytes(imported.document)}];
  for (const file of sources) await emit(join(outdir, "source"), file.name, file.data);
  const zip = caseZip(sources);
  await emit(outdir, "Reference_Editable_Source.zip", new Uint8Array(await zip.arrayBuffer()));
  for (const [index, page] of result.pages.entries()) {
    const format = (await sharp(page).metadata()).format;
    check(format === "jpeg" || format === "png", "unsupported_reference_preview");
    await emit(outdir, `previews/page-${String(index + 1).padStart(2, "0")}.${format === "jpeg" ? "jpg" : "png"}`, page);
  }
  if (options.contactSheet) {
    const columns = Math.min(3, result.pages.length), cellWidth = 384;
    const cellHeight = Math.round(cellWidth * imported.document.height / imported.document.width), gap = 12;
    const thumbs = await Promise.all(result.pages.map(page => sharp(page).resize(cellWidth, cellHeight, {fit: "contain"}).png().toBuffer()));
    const sheet = await sharp({create: {width: columns * (cellWidth + gap) + gap,
      height: Math.ceil(thumbs.length / columns) * (cellHeight + gap) + gap, channels: 3, background: "#ded9d1"}})
      .composite(thumbs.map((input, index) => ({input, left: gap + (index % columns) * (cellWidth + gap),
        top: gap + Math.floor(index / columns) * (cellHeight + gap)}))).jpeg({quality: 94}).toBuffer();
    await emit(outdir, "contact-sheet.jpg", sheet);
  }
  const manifest = {method: imported.evidence.method, documentDigest: result.digest,
    pdfDigest: resourceDigest(result.pdf), pages: result.pages.length, fontProofs: result.fonts,
    assets: imported.document.resources.map(({id, digest, kind}) => ({id, digest, kind})),
    files: sources.map(file => ({name: file.name, digest: resourceDigest(typeof file.data === "string" ? Buffer.from(file.data) : file.data)}))};
  await emit(outdir, "replay-manifest.json", JSON.stringify(manifest, null, 2));
  return {outdir, prepared: true, rendered: true, pages: result.pages.length, digest: result.digest,
    pdf: join(outdir, "Reference_Case_Study.pdf"), editable: join(outdir, "Reference_Editable_Source.zip")};
}

export async function main(args: string[]) {
  const values = new Map<string, string>(), flags = new Set<string>();
  for (let index = 0; index < args.length; index++) {
    const key = args[index];
    if (["--prepare-only", "--contact-sheet"].includes(key)) flags.add(key);
    else {
      check(["--source", "--fonts", "--assets", "--outdir"].includes(key) && !!args[index + 1] && !values.has(key), "invalid_reference_cli_argument");
      values.set(key, args[++index]);
    }
  }
  for (const key of ["--source", "--fonts", "--assets", "--outdir"]) check(values.has(key), `missing_${key.slice(2)}`);
  const result = await replayReference({source: values.get("--source")!, fonts: values.get("--fonts")!,
    assets: values.get("--assets")!, outdir: values.get("--outdir")!, prepareOnly: flags.has("--prepare-only"), contactSheet: flags.has("--contact-sheet")});
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {process.stderr.write(String(error instanceof Error ? error.message : error) + "\n"); process.exitCode = 1;});
}
