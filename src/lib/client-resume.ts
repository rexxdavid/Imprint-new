// Public Ava and older direct interviews have separate shortcuts. Invitation
// credentials can also exist under the old key, so always check their scope.
export const STORE = "imprint-discovery-v146";
export const inviteStore = (code: string) => code ? STORE + ":invite:" + code : STORE;
export const PUBLIC_STORE = STORE + ":public-ava";
export const PUBLIC_LOCATION = "public:ava";

type ResumeStore = Pick<Storage, "getItem" | "removeItem">;
function browserStore(): ResumeStore | null {
  try { return window.localStorage; } catch { return null; }
}
export function savedToken(key: string, linkCode = "", storage = browserStore()): string {
  try {
    const saved = JSON.parse(storage?.getItem(key) || "null");
    if (typeof saved?.token === "string" && /^\S+$/.test(saved.token) && (saved.linkCode || "") === linkCode) return saved.token;
  } catch { /* Storage may be blocked or malformed. */ }
  return "";
}

// Only an explicit null from a successful session lookup proves removal.
// A different tab may have saved a newer interview while this request ran.
export function forgetMissingPublic(key: string, credential: string, storage = browserStore()): string {
  const current = savedToken(key, "", storage);
  if (current !== credential) return current;
  try { storage?.removeItem(key); } catch { /* A blocked store must not trap the visitor on Resume. */ }
  return "";
}

export async function checkPublicResume<T extends { id: string }>(
  key: string, lookup: (credential: string) => Promise<{ view?: T | null }>,
  signal: AbortSignal, storage = browserStore(),
): Promise<{ token: string; view?: T; failed?: boolean }> {
  const token = savedToken(key, "", storage);
  if (!token || signal.aborted) return { token: "" };
  try {
    const data = await lookup(token);
    if (!signal.aborted && savedToken(key, "", storage) === token) {
      if (data?.view === null) return { token: forgetMissingPublic(key, token, storage) };
      if (typeof data?.view?.id === "string" && data.view.id) return { token, view: data.view };
    }
  } catch { /* A temporary failure is not evidence that a session is gone. */ }
  return { token: savedToken(key, "", storage), failed: true };
}
