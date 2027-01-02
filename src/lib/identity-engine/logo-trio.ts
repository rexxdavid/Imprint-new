import type {SketchConcept} from "./logo-contract";

function norm(s: string) { return s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu," ").trim(); }

// Two copies of a construction reworded only with a different ink or
// font weight are one idea. Keep geometry, word order and numbers intact.
// The owner still evaluates the actual drawings.
function constructionKey(value:string){
  return norm(value.replace(/#[a-f\d]{6}\b/gi," ").replace(/\b(?:black|white|red|blue|brown|green|orange|violet|indigo|yellow|pink|purple|gold|silver|navy|cream|bold|semibold|regular|medium|italic)\b/gi," "));
}
export function distinct(directions:readonly SketchConcept[]) {
  // Shared by the server planner and the browser when restoring a study.
  if(!Array.isArray(directions)||directions.some(d=>!d||typeof d.title!=="string"||
    typeof d.idea!=="string"||typeof d.construction!=="string"||typeof d.rationale!=="string"||
    !norm(d.rationale)||(d.strategy&&typeof d.strategy.feature!=="string")))return false;
  if(directions.some(d=>d.strategy)){
    if(directions.some(d=>!d.strategy) || new Set(directions.map(d=>norm(d.strategy!.feature))).size!==directions.length)return false;
  }
  return directions.every(d=>constructionKey(d.construction)&&norm(d.title)&&norm(d.idea)&&(!d.strategy||norm(d.strategy.feature))) &&
    new Set(directions.map(d=>constructionKey(d.construction))).size===directions.length &&
    (["title","idea","construction"] as const).every(key=>
      new Set(directions.map(d=>norm(d[key]))).size===directions.length);
}

export function isLogoTrio(directions:readonly SketchConcept[]) {
  return Array.isArray(directions) && directions.length===3 && distinct(directions);
}
