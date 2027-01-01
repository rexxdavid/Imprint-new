// OCR spelling contract. Detected sketch text is compared with the approved
// brand name. Misspelt or garbled sketches are blocked before reconstruction.
// Live OCR models are not called from this module.

import type { OcrSpellingResult } from "./types";

export function normalizeLogoText(value: string, exactCase = false): string {
  const text = value.normalize("NFC");
  return (exactCase ? text : text.toLowerCase()).trim().replace(/\s+/gu, " ");
}

export function checkOcrSpelling(input: {
  approved_name: string;
  detected_text?: string;
  required?: boolean;
  exactCase?: boolean;
}): OcrSpellingResult {
  const approved_name = input.approved_name.trim();
  if (!approved_name) throw new Error("approved_name_required");
  const detected_text = (input.detected_text ?? "").trim();
  // Interior capitals often distinguish a deliberate brand spelling.
  const exactCase = input.exactCase ?? /\p{Ll}\p{Lu}/u.test(approved_name.normalize("NFC"));
  const normalized_approved = normalizeLogoText(approved_name, exactCase);
  const normalized_detected = normalizeLogoText(detected_text, exactCase);
  if (!detected_text) {
    const required = input.required !== false;
    return {
      approved_name,
      detected_text,
      normalized_approved,
      normalized_detected,
      matches_name: false,
      blocked: required,
      reason: required ? "ocr_text_missing_or_illegible" : "ocr_not_applicable",
    };
  }
  const matches_name = normalized_detected === normalized_approved;
  const garbled = detected_text.length > 0 && normalized_detected.length < Math.max(1, Math.floor(normalized_approved.length * 0.5));
  return {
    approved_name,
    detected_text,
    normalized_approved,
    normalized_detected,
    matches_name,
    blocked: !matches_name || garbled,
    reason: matches_name && !garbled ? "spelling_matches_approved_name" : garbled ? "ocr_text_garbled" : "ocr_spelling_mismatch",
  };
}

export function assertOcrAllowsReconstruction(result: OcrSpellingResult): void {
  if (result.blocked || !result.matches_name) throw new Error(result.reason || "ocr_spelling_mismatch");
}
