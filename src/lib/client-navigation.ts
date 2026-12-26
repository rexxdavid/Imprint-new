/** Tab-scoped navigation only. Never store credentials, answers or approval here. */
export type ClientLocation = { screen: "discovery" } | { screen: "session"; sessionId: string };
type StorageRead = Pick<Storage, "getItem">;
type StorageWrite = Pick<Storage, "setItem" | "removeItem">;
export const clientLocationKey = (code: string) => "imprint:location:e402:" + (code ? "invite:" + encodeURIComponent(code) : "direct");

export function tabStorage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; }
}
export function readClientLocation(code: string, storage: StorageRead | null = tabStorage()): ClientLocation | null {
  try {
    const raw = storage?.getItem(clientLocationKey(code));
    if (!raw || raw.length > 1024) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || !("version" in value) || value.version !== 1 || !("screen" in value)) return null;
    if (value.screen === "discovery") return { screen: "discovery" };
    if (value.screen === "session" && "sessionId" in value && typeof value.sessionId === "string" && value.sessionId.length > 0 && value.sessionId.length <= 200) {
      return { screen: "session", sessionId: value.sessionId };
    }
  } catch { /* Malformed or unavailable storage must not block the client. */ }
  return null;
}
export function saveClientLocation(code: string, value: ClientLocation | null, storage: StorageWrite | null = tabStorage()): void {
  try {
    if (value) storage?.setItem(clientLocationKey(code), JSON.stringify({ version: 1, ...value }));
    else storage?.removeItem(clientLocationKey(code));
  } catch { /* Navigation still works when browser storage is blocked. */ }
}
export function reviewWasOpen(sessionId: string): boolean {
  try { return tabStorage()?.getItem("imprint:review-open:e402:" + sessionId) === "1"; } catch { return false; }
}
export function rememberReviewOpen(sessionId: string, open: boolean): void {
  try {
    const key = "imprint:review-open:e402:" + sessionId;
    if (open) tabStorage()?.setItem(key, "1"); else tabStorage()?.removeItem(key);
  } catch { /* No interview content or credential is stored here. */ }
}
