import { createHash, timingSafeEqual } from "node:crypto";

/** Verify exact original source bytes; never hash normalized or re-rendered text. */
export function verifyArchiveSourceBytes(bytes: Uint8Array, expectedSha256: string): boolean {
  if (!/^[a-f0-9]{64}$/.test(expectedSha256)) return false;
  const actual = createHash("sha256").update(bytes).digest();
  const expected = Buffer.from(expectedSha256, "hex");
  return timingSafeEqual(actual, expected);
}
