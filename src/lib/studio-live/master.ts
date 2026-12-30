/** Apply the same static-vector constraints before the first paid call and at delivery. */
export function assertStudioMaster(svg:string) {
  if(!/^<svg\s/i.test(svg.trim())||!/<\/svg>$/i.test(svg.trim())||
    /<(?!\/?(?:svg|path|g|rect|circle|ellipse|polygon|polyline|line|title|desc)\b)|\bon\w+\s*=|href\s*=|url\s*\(|\bstyle\s*=|@import/i.test(svg))
    throw Error("studio_invalid_master");
}
