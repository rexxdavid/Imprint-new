import type { SketchStorageRecord } from "./types";

export const PREVIEW_WEBP_MAX_BYTES = 40_000;

export function isWebp(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const buf = Buffer.from(bytes);
  return buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP";
}

export function validatePreviewThumbnail(bytes: Uint8Array): { ok: boolean; reason: string } {
  if (!isWebp(bytes)) return { ok: false, reason: "preview_must_be_webp" };
  if (bytes.length > PREVIEW_WEBP_MAX_BYTES) return { ok: false, reason: "preview_exceeds_40kb" };
  return { ok: true, reason: "preview_ok" };
}

export function buildSketchStorageRecord(input: {
  sketch_id: string;
  preview_bytes?: Uint8Array;
  original_digest?: string;
  original_bytes?: number;
}): SketchStorageRecord {
  if (input.preview_bytes) {
    const preview = validatePreviewThumbnail(input.preview_bytes);
    if (!preview.ok) throw new Error(preview.reason);
  }
  return {
    schema: "sketch-storage/v1",
    sketch_id: input.sketch_id,
    status: "sketch",
    preview: {
      kind: "webp_thumbnail",
      max_bytes: 40000,
      temporary: true,
      reconstruction_source: false,
      bytes: input.preview_bytes?.length,
    },
    original_ref: {
      slot: "dedicated_asset_storage",
      ready: true,
      finalized: false,
      digest: input.original_digest,
      bytes: input.original_bytes,
    },
    reconstruction_requires: "original_full_resolution",
  };
}

export function assertReconstructionSource(source: { kind: "preview_thumbnail" | "original_full_resolution" | "vector_blueprint" }): void {
  if (source.kind === "preview_thumbnail") throw new Error("preview_thumbnail_cannot_be_sole_reconstruction_source");
}
