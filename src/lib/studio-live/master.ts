import { privateStudioText } from "./publication";
import { flatProductionPaint } from "../identity-engine/production-validator";

/** Apply the same static-vector constraints before the first paid call and at delivery. */
export function assertStudioMaster(svg:string) {
  if(!flatProductionPaint(svg)||!/^<svg\s/i.test(svg.trim())||!/<\/svg>$/i.test(svg.trim())||
    /<(?!\/?(?:svg|path|g|rect|circle|ellipse|polygon|polyline|line|title|desc)\b)|\bon\w+\s*=|href\s*=|url\s*\(|\bstyle\s*=|@import/i.test(svg))
    throw Error("studio_invalid_master");
  // A kit includes the exact approved SVG, not just its rendered pixels.
  // Check its readable labels without interpreting path coordinates as phones.
  const labels=[svg.replace(/<[^>]*>/g," ")];
  for(const [, ,label] of svg.matchAll(/\s(?:aria-label|title|data-[\w-]+)\s*=\s*(["'])(.*?)\1/gis))labels.push(label);
  for(const label of labels){
    const decoded=label.replace(/&#(x[\da-f]+|\d+);/gi,(_,code:string)=>{
      const value=/^x/i.test(code)?parseInt(code.slice(1),16):Number(code);
      return value<=0x10ffff?String.fromCodePoint(value):"";
    });
    if(privateStudioText(decoded))throw Error("studio_invalid_master");
  }
}
