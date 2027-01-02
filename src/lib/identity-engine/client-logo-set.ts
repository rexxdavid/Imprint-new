import type {Choice,Sketch,SketchBook,Study} from "./logo-case";
import {isLogoTrio} from "./logo-trio";

// The combined verdict is historical review data. A critic's preference alone
// cannot veto a usable drawing. Fail closed on partial or inconsistent records.
export function selectableSketch(sketch?:Sketch):boolean {
  if(!sketch)return false;
  const d=sketch.development;
  return !d || (d.fidelity==="pass" && ((d.creative==="pass" && d.verdict==="ready") ||
    (d.creative==="rework" && d.verdict==="rework")));
}

// A printable sheet can differ even when the very same ink was reused.
// Keep earlier valid versions available after a failed refinement. A choice
// must itself be one of the three distinct drawings in the comparison.
export function completeLogoSet(study:Study|undefined,book:SketchBook,choice?:Choice|null) {
  if(!study || !isLogoTrio(study.directions))return false;
  if(choice && (!Number.isInteger(choice.index)||choice.index<0||choice.index>2||
      !Number.isInteger(choice.version)||choice.version<0))return false;
  const options=study.directions.map((_,index)=>{
    const rows=book[index];
    const possible=new Set<string>();
    if(!Array.isArray(rows))return possible;
    for(const [version,row] of rows.entries()){
      if(choice?.index===index && version!==choice.version)continue;
      if(!row?.image||!selectableSketch(row)||study.references?.length&&!row.development)continue;
      const art=row.development?row.development.master:row.image;
      if(typeof art==="string"&&art)possible.add(art);
    }
    return possible;
  });
  // With three directions, every pair needs at least two possible works
  // between them, and the whole set needs at least three.
  return options.every((set,i)=>set.size>0&&new Set([...set,...options[(i+1)%3]]).size>=2)
    && new Set(options.flatMap(set=>[...set])).size>=3;
}
