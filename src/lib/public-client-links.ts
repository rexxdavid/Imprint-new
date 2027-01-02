/** Shared client invitations always point at the published client app, never the admin browser origin. */
export const PUBLIC_CLIENT_ORIGIN = "https://imprintstudio.duckdns.org";

export function publicClientLink(path: string): string {
  // Only the two application-issued invitation forms; no arbitrary external URLs or redirects.
  if (!/^\/i\/[A-Za-z0-9_-]{1,80}$/.test(path) &&
      !/^\/followup#[A-Za-z0-9_-]{1,160}$/.test(path)) {
    throw new Error("Invalid client invitation path.");
  }
  return PUBLIC_CLIENT_ORIGIN + path;
}
