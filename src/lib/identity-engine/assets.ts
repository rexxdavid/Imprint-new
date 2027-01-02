import type { AssetLock, Disposition, IntakeAssetInput, SourceFormat, SourceIntegrity } from "./types";

const KIND_TO_ASSET: Record<string, AssetLock["asset"]> = {
  logo: "logo",
  colours: "colours",
  typography: "typography",
  guidelines: "guidelines",
  name: "name",
};

function asDisposition(value: unknown): Disposition {
  return value === "keep" || value === "refine" || value === "replace" || value === "undecided" ? value : "undecided";
}

function looksLikeSvg(text: string): boolean {
  return /<svg[\s>]/i.test(text) && !/<script[\s>]/i.test(text);
}

function pdfHasRasterImage(bytes: Uint8Array): boolean {
  const text = Buffer.from(bytes).toString("latin1");
  return /\/Subtype\s*\/Image\b/.test(text);
}

function pdfHasVectorMarks(bytes: Uint8Array): boolean {
  const text = Buffer.from(bytes).toString("latin1");
  return /\b(?:m|l|c|re|h|S|s|f|f\*|B|B\*)\b/.test(text) && /stream/.test(text);
}

export function inspectLogoSource(input: {
  mime?: string;
  filename?: string;
  bytes?: Uint8Array;
  svg_text?: string;
}): { source_format: SourceFormat; integrity: SourceIntegrity; flags: string[] } {
  const flags: string[] = [];
  const mime = (input.mime ?? "").toLowerCase();
  const name = (input.filename ?? "").toLowerCase();
  const svg = input.svg_text ?? (input.bytes && (mime.includes("svg") || name.endsWith(".svg"))
    ? Buffer.from(input.bytes).toString("utf8")
    : "");

  if (svg && looksLikeSvg(svg)) {
    if (/<image[\s>]/i.test(svg)) {
      flags.push("svg_contains_embedded_image");
      return { source_format: "svg", integrity: "raster_only", flags };
    }
    return { source_format: "svg", integrity: "vector_source", flags };
  }

  if (mime === "application/pdf" || name.endsWith(".pdf") || (input.bytes && Buffer.from(input.bytes.subarray(0, 5)).toString() === "%PDF-")) {
    const bytes = input.bytes ?? new Uint8Array();
    if (pdfHasRasterImage(bytes) && !pdfHasVectorMarks(bytes)) {
      flags.push("pdf_raster_only");
      flags.push("prefer_original_svg_or_vector_pdf");
      return { source_format: "pdf_raster", integrity: "raster_only", flags };
    }
    if (pdfHasRasterImage(bytes)) flags.push("pdf_contains_raster_images");
    flags.push("prefer_original_svg_when_available");
    return { source_format: "pdf_vector", integrity: pdfHasVectorMarks(bytes) ? "vector_source" : "unknown", flags };
  }

  if (mime === "image/png" || name.endsWith(".png")) {
    flags.push("raster_only_upload");
    flags.push("prefer_original_svg_or_vector_pdf");
    return { source_format: "png", integrity: "raster_only", flags };
  }
  if (mime === "image/jpeg" || name.endsWith(".jpg") || name.endsWith(".jpeg")) {
    flags.push("raster_only_upload");
    flags.push("prefer_original_svg_or_vector_pdf");
    return { source_format: "jpg", integrity: "raster_only", flags };
  }
  if (mime === "image/webp" || name.endsWith(".webp")) {
    flags.push("raster_only_upload");
    flags.push("prefer_original_svg_or_vector_pdf");
    return { source_format: "webp", integrity: "raster_only", flags };
  }

  flags.push("source_format_unknown");
  return { source_format: "text", integrity: "unknown", flags };
}

export function normalizeIntakeLocks(assets: IntakeAssetInput[]): AssetLock[] {
  return assets.map((item) => {
    const asset = KIND_TO_ASSET[item.kind] ?? "other";
    const disposition = asDisposition(item.disposition);
    const lock: AssetLock = { asset, disposition };
    if (item.replace_reason) lock.replace_reason = item.replace_reason;
    if (item.keep_invariants?.length) lock.keep_invariants = [...item.keep_invariants];
    if (disposition === "refine") {
      lock.refine = {
        may_change: [...(item.may_change ?? [])],
        must_preserve: [...(item.must_preserve ?? [])],
      };
    }
    if (asset === "logo" && (item.bytes || item.svg_text || item.mime || item.filename)) {
      const inspected = inspectLogoSource(item);
      lock.original_ref = {
        file_id: item.file_id,
        source_format: inspected.source_format,
        integrity: inspected.integrity,
      };
      lock.admin_flags = inspected.flags;
      if (disposition === "keep") {
        lock.keep_invariants = lock.keep_invariants?.length ? lock.keep_invariants : ["exact geometry", "no redraw"];
        if (inspected.integrity === "raster_only") {
          lock.admin_flags = [...(lock.admin_flags ?? []), "keep_logo_raster_only_requires_admin"];
        }
      }
    } else if (item.file_id || item.mime) {
      lock.original_ref = {
        file_id: item.file_id,
        source_format: "text",
        integrity: "unknown",
      };
    }
    if (disposition === "keep" && asset === "colours" && !lock.keep_invariants?.length) {
      lock.keep_invariants = ["exact HEX"];
    }
    if (disposition === "keep" && asset === "typography" && !lock.keep_invariants?.length) {
      lock.keep_invariants = ["exact family name"];
    }
    if (disposition === "keep" && asset === "name" && !lock.keep_invariants?.length) {
      lock.keep_invariants = ["exact spelling"];
    }
    return lock;
  });
}

export function keepLogoMustNotRedraw(lock: AssetLock, action: { redrew?: boolean; regenerated?: boolean }): { passed: boolean; detail: string } {
  if (lock.asset !== "logo" || lock.disposition !== "keep") return { passed: true, detail: "not_a_kept_logo" };
  if (action.redrew || action.regenerated) {
    return { passed: false, detail: "kept_logo_must_not_be_redrawn" };
  }
  return { passed: true, detail: "kept_logo_preserved" };
}
