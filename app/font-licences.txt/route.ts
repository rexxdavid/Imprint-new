import { readFileSync } from "node:fs";
import { join } from "node:path";

// Distribute each family’s own notice with the self-hosted font specimens.
export const dynamic = "force-static";

export function GET() {
  const notices = ["figtree","instrument-sans","libre-franklin","nunito-sans","playfair-display","source-sans-3"]
    .map(family => family+"\n\n"+readFileSync(join(process.cwd(),"node_modules","@fontsource",family,"LICENSE"),"utf8"));
  return new Response(notices.join("\n\n"), {headers:{"Content-Type":"text/plain; charset=utf-8"}});
}
