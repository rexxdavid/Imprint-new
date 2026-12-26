import { readFileSync } from "node:fs";
import { join } from "node:path";

// Distribute each family’s own notice with the self-hosted font specimens.
export const dynamic = "force-static";

export function GET() {
  const notices = ["atkinson-hyperlegible","bricolage-grotesque","dm-sans","figtree","fraunces","ibm-plex-sans","ibm-plex-serif","instrument-sans","inter","karla","libre-franklin","literata","lora","manrope","merriweather","newsreader","noto-sans","noto-serif","nunito-sans","outfit","playfair-display","plus-jakarta-sans","recursive","roboto","source-sans-3","source-serif-4","space-grotesk","work-sans"]
    .map(family => family+"\n\n"+readFileSync(join(process.cwd(),"node_modules","@fontsource",family,"LICENSE"),"utf8"));
  return new Response(notices.join("\n\n"), {headers:{"Content-Type":"text/plain; charset=utf-8"}});
}
