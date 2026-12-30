import type {LogoStyleEvidence} from "./logo-contract";
import type {PaletteStudy} from "./palette-study";
import {exactContrast} from "./colour-math";

export function originalType(rules?:LogoStyleEvidence){
  const f=rules?.preservedType;
  if(!f?.length||f.length>2)return;
  return {display:f[0],body:f[1]??f[0],weight:700,bodyWeight:400};
}
export function originalPalette(rules?:LogoStyleEvidence):PaletteStudy|undefined {
  const list=rules?.preservedColours;
  if(!list?.length||list.length>4||list.some(c=>!/^#[A-F0-9]{6}$/i.test(c)))return;
  const codes=[...list];
  // A lone brand swatch needs a visible paper or ink partner. Show it for
  // explicit review, without changing or tinting the supplied swatch.
  if(codes.length===1){
    const c=codes[0];
    const light=exactContrast(c,"#FFFFFF"),dark=exactContrast(c,"#000000");
    if(light>=dark)codes.unshift("#FFFFFF");
    else codes.push("#000000");
  }
  let contrast=0,primary="",paper="";
  for(const bg of codes)for(const ink of codes){
    const ratio=exactContrast(bg,ink);
    if(ratio>contrast){contrast=ratio;paper=bg;primary=ink;}
  }
  if(contrast<4.5)return;
  const sorted=[paper,primary,...codes.filter(c=>c!==paper&&c!==primary)];
  const weights=sorted.length===2?[70,30]:sorted.length===3?[60,30,10]:[55,25,15,5];
  return {id:"owner-colours",title:"Your preserved colours",contrast,
    rationale:list.length===1?"Your exact colour with a contrasting neutral for legible text.":"Original swatches, arranged for contrast.",
    roles:sorted.map((hex,i)=>({role:["canvas","ink","accent","support"][i],
      name:["Paper","Ink","Accent","Support"][i],hex,proportion:weights[i]}))};
}
export function matchesType(rules:LogoStyleEvidence|undefined,type?:{display:unknown;body:unknown;weight:unknown;bodyWeight?:unknown}){
  if(!rules||rules.typeLock==="open")return true;
  const v=originalType(rules);
  return !!type&&!!v&&type.display===v.display&&type.body===v.body&&type.weight===v.weight&&(type.bodyWeight??400)===v.bodyWeight;
}
export function matchesColours(rules:LogoStyleEvidence|undefined,roles?:{hex:string;role:string;proportion:number}[]){
  if(!rules||rules.colourLock==="open")return true;
  const v=originalPalette(rules);
  return !!roles&&!!v&&roles.length===v.roles.length&&v.roles.every((c,i)=>roles[i]?.hex===c.hex&&roles[i].role===c.role&&roles[i].proportion===c.proportion);
}
