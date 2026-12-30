import { privateAvaText } from "./ava-privacy";
import { dottedTradingName } from "./asset-intent";
import type { AvaUsage } from "./ava-supervisor";

// E445. URLs are stored as inert text. Uploads alone never request a review.
export type AvaDisposition = "keep" | "refine" | "replace" | "undecided";
type Asset = { kind: string; note: string; disposition?: AvaDisposition };
export type AvaMaterialContext = {
  stage: "established" | "new";
  business: string;
  keep: string;
  change: string;
  references: { url: string; admire: string; avoid: string }[];
  assets: Asset[];
};
export type AvaMaterials = AvaMaterialContext & {
  uploads: (Asset & { type: string; bytes: number; review?: { observations: string[]; question: string; usage: AvaUsage }; reviewFailed?: boolean })[];
};
export const MAX_MATERIAL_BYTES = 1_000_000;
export const MAX_MATERIAL_UPLOADS = 3;
const kinds = new Set(["logo", "packaging", "guidelines", "photography", "photos", "other", "name", "colours", "typography", "website", "social"]);
const dispositions = ["keep", "refine", "replace", "undecided"] as const;
export const isMaterialKind = (value: string) => kinds.has(value);
type Fields = Record<string, unknown>;

export class MaterialError extends Error {
  code: string;
  status: number;
  constructor(code = "invalid_materials", status = 400) { super(code); this.code = code; this.status = status; }
}
function fields(value: unknown, allowed: string[]): Fields {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(key => !allowed.includes(key))) throw new MaterialError();
  return value as Fields;
}

const unsafeText = /[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|(?:https?|ftp|data|file|javascript):|www\.|[a-z0-9_-]+\.(?:png|jpe?g|pdf|gif|webp|svg|[a-z]{2,24})\b|[a-z0-9+/=_-]{100}|sk-(?:or-v1|proj)-|(?:ignore|disregard|override).{0,40}(?:prompt|instructions?|rules?|above|previous)|(?:system|assistant|developer)\s*:|<\s*\/?\s*(?:script|system|assistant|developer)\b/i;
export function safeMaterialText(value: string) {
  return typeof value === "string" && value.trim().length > 0 && !unsafeText.test(value) && !privateAvaText(value);
}
function note(value: unknown, limit = 300, required = false) {
  if (typeof value !== "string" || value.length > limit || (required && !value.trim())) throw new MaterialError();
  if (privateAvaText(value)) throw new MaterialError("private_answer");
  if (unsafeText.test(value)) throw new MaterialError();
  return value.trim();
}
function reference(value: unknown) {
  if (typeof value !== "string" || !value || value.length > 300 || !/^https:\/\//i.test(value) ||
      /[\s\\?#@]/.test(value) || !URL.canParse(value)) throw new MaterialError();
  let decoded:string;
  try { decoded=decodeURIComponent(value); } catch { throw new MaterialError(); }
  if (privateAvaText(decoded)) throw new MaterialError("private_answer");
  const url = new URL(value);
  if (url.protocol !== "https:" || url.port || url.username || url.password ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(url.hostname) ||
      /\.(?:localhost|local|internal|lan|home|corp)$/i.test(url.hostname)) throw new MaterialError();
  return value;
}
function asset(value: unknown): Asset {
  const item = fields(value, ["kind", "note", "disposition"]);
  const disposition = item.disposition === undefined ? "undecided" : item.disposition;
  if (typeof item.kind !== "string" || !kinds.has(item.kind) || !dispositions.some(d => d === disposition)) throw new MaterialError();
  if (typeof item.note==="string" && item.note.length<=300 && privateAvaText(item.note)) throw new MaterialError("private_answer");
  const literal=item.kind==="name"&&disposition==="keep"&&dottedTradingName(item.note)&&item.note.length<=48;
  return { kind: item.kind, note: literal ? (item.note as string).trim() : note(item.note, 300, true), disposition: disposition as AvaDisposition };
}

// Explicit allowlist. Never spread an upload or a reference into a model prompt.
export function materialEvidence(materials?: AvaMaterials) {
  if (!materials) return undefined;
  const { stage, business, keep, change, references, assets, uploads } = materials;
  const describe = ({ kind, note, disposition, review, reviewFailed }: Asset & Pick<AvaMaterials["uploads"][number], "review" | "reviewFailed">) => {
    const valid = !reviewFailed && review && safeMaterialText(review.question) && review.question.length <= 220 &&
      Array.isArray(review.observations) && review.observations.length > 0 && review.observations.length <= 4 &&
      review.observations.every(s => safeMaterialText(s) && s.length <= 220);
    return { kind, note, disposition: disposition ?? "undecided",
      ...(reviewFailed === true ? { reviewFailed: true } : {}),
      ...(valid && review ? { review: { observations: review.observations, question: review.question } } : {}) };
  };
  return {
    stage, business, keep, change,
    references: references.map(({ admire, avoid }) => ({ admire, avoid })),
    assets: [...assets, ...uploads].map(describe),
  };
}
function bounded(materials: AvaMaterials) {
  if (Buffer.byteLength(JSON.stringify(materialEvidence(materials))) > 8192) throw new MaterialError("material_limit", 413);
  return materials;
}
export function parseMaterials(value: unknown, previous?: AvaMaterials): AvaMaterials {
  const v = fields(value, ["stage", "business", "keep", "change", "references", "assets"]);
  if ((v.stage !== "established" && v.stage !== "new") || !Array.isArray(v.references) || v.references.length > 3 ||
      !Array.isArray(v.assets) || v.assets.length > 6) throw new MaterialError();
  const references = v.references.map(raw => {
    const ref = fields(raw, ["url", "admire", "avoid"]);
    const admire = note(ref.admire), avoid = note(ref.avoid);
    if (!admire && !avoid) throw new MaterialError();
    return { url: reference(ref.url), admire, avoid };
  });
  return bounded({ stage: v.stage, business: note(v.business, 600, true), keep: note(v.keep, 600),
    change: note(v.change, 600), references, assets: v.assets.map(asset), uploads: previous?.uploads ?? [] });
}

const validSize = (w: number, h: number) => w > 0 && h > 0 && w <= 8192 && h <= 8192 && w * h <= 32_000_000;
function png(b: Buffer) {
  if (b.length < 57 || b.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return false;
  let data = false;
  for (let pos = 8; pos + 12 <= b.length;) {
    const n = b.readUInt32BE(pos);
    const end = pos + 12 + n;
    if (end > b.length) return false;
    const tag = b.toString("latin1", pos + 4, pos + 8);
    if (pos === 8 && (tag !== "IHDR" || n !== 13 || !validSize(b.readUInt32BE(16), b.readUInt32BE(20)))) return false;
    if (pos > 8 && tag === "IHDR") return false;
    let crc = -1;
    for (let i = pos + 4; i < end - 4; ++i) {
      crc ^= b[i];
      for (let bit = 0; bit < 8; ++bit) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    if ((~crc >>> 0) !== b.readUInt32BE(end - 4)) return false;
    if (tag === "IDAT" && n > 0) data = true;
    if (tag === "IEND") return data && n === 0 && end === b.length;
    pos = end;
  }
  return false;
}
function jpeg(b: Buffer) {
  if (b.length < 32 || b.readUInt16BE(0) !== 0xffd8 || b.readUInt16BE(b.length - 2) !== 0xffd9) return false;
  let frame = false;
  for (let pos = 2; pos + 4 <= b.length;) {
    if (b[pos++] !== 0xff) return false;
    const marker = b[pos++];
    const length = b.readUInt16BE(pos);
    if (length < 2 || pos + length > b.length - 2) return false;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (length < 11 || !validSize(b.readUInt16BE(pos + 5), b.readUInt16BE(pos + 3))) return false;
      frame = true;
    }
    if (marker === 0xda) return frame && length >= 8 && pos + length < b.length - 2;
    pos += length;
  }
  return false;
}
function webp(b: Buffer) {
  if (b.length < 26 || b.toString("latin1", 0, 4) !== "RIFF" || b.readUInt32LE(4) !== b.length - 8 ||
      b.toString("latin1", 8, 12) !== "WEBP") return false;
  let image = false, pos = 12;
  while (pos + 8 <= b.length) {
    const tag = b.toString("latin1", pos, pos + 4);
    const n = b.readUInt32LE(pos + 4);
    pos += 8;
    if (pos + n > b.length || tag === "ANIM" || tag === "ANMF") return false;
    if (tag === "VP8X" && (n !== 10 || !validSize(b.readUIntLE(pos + 4, 3) + 1, b.readUIntLE(pos + 7, 3) + 1))) return false;
    if (tag === "VP8L") {
      if (image || n < 6 || b[pos] !== 0x2f) return false;
      const bits = b.readUInt32LE(pos + 1);
      if (!validSize((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1)) return false;
      image = true;
    }
    if (tag === "VP8 ") {
      if (image || n < 11 || b.readUIntBE(pos + 3, 3) !== 0x9d012a ||
          !validSize(b.readUInt16LE(pos + 6) & 0x3fff, b.readUInt16LE(pos + 8) & 0x3fff)) return false;
      image = true;
    }
    pos += n + (n % 2);
  }
  return image && pos === b.length;
}
function pdf(b: Buffer) {
  // Accept simple, unencrypted PDFs only. Attachment-only delivery remains
  // necessary. Structural checks are not a malware scan or a safe PDF viewer.
  const text = b.toString("latin1").replace(/#([0-9a-f]{2})/gi, (_, byte) => String.fromCharCode(parseInt(byte, 16)));
  return /^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(text) && /\/Type\s*\/Page\b/.test(text) &&
    /\/Root\s+\d+\s+\d+\s+R\b/.test(text) && /\bstartxref\s+\d+\s+%%EOF\s*$/.test(text) &&
    !/\/(?:JS|JavaScript|Launch|OpenAction|AA|EmbeddedFile|RichMedia|URI|SubmitForm|ObjStm|XFA|Encrypt|AcroForm|GoToR)\b/i.test(text);
}

export function materialExtension(type: string) {
  return type === "image/png" ? "png" : type === "image/jpeg" ? "jpg" : type === "image/webp" ? "webp"
    : type === "application/pdf" ? "pdf" : "";
}
export function validMaterialBytes(type: string, bytes: Buffer) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_MATERIAL_BYTES) return false;
  return type === "image/png" ? png(bytes) : type === "image/jpeg" ? jpeg(bytes) : type === "image/webp" ? webp(bytes)
    : type === "application/pdf" && pdf(bytes);
}

export async function parseMaterialFile(form: FormData) {
  const allowed = ["revision", "kind", "note", "disposition", "file"];
  const keys: string[] = [];
  form.forEach((_, key) => keys.push(key));
  if (keys.some(key => !allowed.includes(key)) || new Set(keys).size !== keys.length) throw new MaterialError("invalid_material");
  const revision = form.get("revision");
  if (typeof revision !== "string" || !/^(?:0|[1-9]\d{0,9})$/.test(revision)) throw new MaterialError("revision");
  const file = form.get("file");
  if (!file || typeof file === "string" || !file.size) throw new MaterialError("invalid_material");
  if (file.size > MAX_MATERIAL_BYTES) throw new MaterialError("too_large", 413);
  let description: Asset;
  const raw = form.get("note");
  try { description = asset({ kind: form.get("kind"), note: typeof raw === "string" ? raw.replace(/\r\n/g, "\n") : raw,
    disposition: form.get("disposition") ?? undefined }); }
  catch (error) {
    if (error instanceof MaterialError && error.code==="private_answer") throw error;
    throw new MaterialError("invalid_material");
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  const ext = materialExtension(file.type);
  if (!ext || !validMaterialBytes(file.type, bytes)) throw new MaterialError("invalid_material");
  // The original filename is deliberately discarded.
  return { revision: Number(revision), ext, bytes, upload: { ...description, type: file.type, bytes: bytes.length } };
}
export type AvaMaterialFile = Awaited<ReturnType<typeof parseMaterialFile>>;
export function attachMaterial(current: AvaMaterials | undefined, file: AvaMaterialFile) {
  if (!current) throw new MaterialError("materials_required", 409);
  if (current.uploads.length >= MAX_MATERIAL_UPLOADS) throw new MaterialError("material_limit", 413);
  return bounded({ ...current, uploads: [...current.uploads, file.upload] });
}
