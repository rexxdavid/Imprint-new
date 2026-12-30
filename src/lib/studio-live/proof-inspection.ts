import {execFile} from "node:child_process";
import type {Application} from "./studio-flow";

type Description=Pick<Application,"title"|"purpose">;
type Inspection=Pick<Application,"reviewCheck"|"reviewConflict">;
type Identity={name:string;core:string;identity:string};
const normalize=(s:string)=>s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const measure=/(?<![\p{L}\p{N}.,])(\d+(?:[.,]\d+)?)\s*(kg|mg|g|ml|cl|l|oz|lb)\b/giu;
const facts=(s:string)=>Array.from(s.matchAll(measure),m=>({
  label:m[0], key:m[1].replace(",",".")+m[2].toLowerCase(),
}));
const sizes=(s:string)=>[...new Set(facts(s).map(m=>m.key))];

// Apply only an explicit, unambiguous correction to the named proof. A
// dimension in an instruction about layout must never replace the net weight.
export function revisedDescription(current:Description,note:string):Description {
  const {title,purpose}=current;
  const original=sizes(title+" "+purpose), entries=facts(note);
  if(!original.length||!entries.length)return {title,purpose};
  const before=original.filter(k=>entries.some(x=>x.key===k));
  const after=entries.filter(x=>!original.includes(x.key));
  const replace=before.length===1?before[0]:original.length===1?original[0]:undefined;
  if(!replace || after.length!==1 || !/\b(?:replace|change|update|correct|make|set|should be|instead of|to|with)\b|→|->/i.test(note) ||
     /\b(?:do not|don't|don’t|never|keep unchanged)\b/i.test(note))return {title,purpose};
  const revised=(s:string)=>s.replace(measure,(value:string)=>facts(value)[0]?.key===replace?after[0].label:value);
  return {title:revised(title),purpose:revised(purpose)};
}

function limits(b:Identity){
  let identity:{avoid?:unknown;colours?:{hex?:unknown}[]};
  try{identity=JSON.parse(b.identity);}catch{return;}
  if(!identity||!Array.isArray(identity.colours)||identity.colours.length!==2)return;
  const avoid=Array.isArray(identity.avoid)?identity.avoid.join(" "):"";
  if(!/third (?:ink|colou?r)|two (?:inks?|colou?rs?) only/i.test(avoid+" "+b.core))return;
  return identity.colours.flatMap(c=>typeof c?.hex==="string"&&/^#[a-f0-9]{6}$/i.test(c.hex)
    ?[[1,3,5].map(i=>parseInt((c.hex as string).slice(i,i+2),16))]:[]);
}

// Only for explicit two-ink restrictions. Look for a large flat extra ink,
// not individual antialiased pixels, natural shading or a small photo detail.
export function checkArtworkPalette(pixels:Uint8Array,b:Identity){
  const palette=limits(b);
  if(palette?.length!==2)return;
  const count=new Map<number,number>();
  const max=Math.ceil(pixels.length/3/16*.01);
  for(let i=0;i<pixels.length;i+=3*16){
    const r=pixels[i],g=pixels[i+1],blue=pixels[i+2];
    if(Math.max(r,g,blue)-Math.min(r,g,blue)<35)continue;
    if(palette.some(([x,y,z])=>Math.max(Math.abs(r-x),Math.abs(g-y),Math.abs(blue-z))<40))continue;
    const key=(r<<16)|(g<<8)|blue;
    const n=(count.get(key)??0)+1;
    if(n>max)throw Error("studio_unapproved_flat_ink");
    count.set(key,n);
  }
}

// Process only the generated image in memory. No arbitrary arguments, paths,
// web requests, copied environment secrets, temporary files or provider calls.
// If the worker lacks local OCR, the server still requires visual confirmation.
export function readProofText(bytes:Uint8Array):Promise<string>{
  return new Promise(resolve=>{
    const child=execFile("/usr/bin/tesseract",["stdin","stdout","-l","eng","--psm","11"],
      {timeout:8000,maxBuffer:32768,env:{OMP_THREAD_LIMIT:"1",LC_ALL:"C"}},
      (error,stdout)=>resolve(error?"":stdout.trim()));
    child.stdin?.on("error",()=>resolve(""));
    child.stdin?.end(bytes);
  });
}

export async function inspectProof(b:Identity,item:Description,bytes:Uint8Array,
  recognize=readProofText):Promise<Inspection>{
  const {title,purpose}=item;
  const label=title+" "+purpose;
  const weights=sizes(label);
  const signage=/\b(?:sign|signage|shopfront|storefront|fascia|billboard)\b/i.test(title);
  const loan=/\b(?:borrow\w*|rental\w*|library|loan|lend\w*)\b/i.test(b.core+" "+label) &&
    /\b(?:due|return|reminder|borrow\w*|rental\w*)\b/i.test(label);
  const seal=/\b(?:pouch|wrapper|sachet|package|packaging|bag)\b/i.test(title) &&
    /\b(?:seals?|bleed|dieline|trim|fold|seam)\b/i.test(b.core+" "+label);
  const attention:string[]=[];
  if(signage)attention.push("the exact name “"+b.name+"”");
  if(weights.length)attention.push("the printed amount against “"+purpose+"”");
  if(loan)attention.push("the borrowing terms and return date");
  if(seal)attention.push("the print margins and seal clearance against your supplier’s template");
  if(!attention.length){
    return limits(b)?{reviewCheck:"Check that the board and all three proofs use the approved inks and respect the design exclusions."}:{};
  }
  const visible=await recognize(bytes);
  const fail=(reason:string):Inspection=>({reviewConflict:title+" — "+reason+" Request a corrected proof."});
  if(weights.length&&sizes(visible).some(k=>!weights.includes(k)))
    return fail("The printed amount disagrees with the caption.");
  if(loan&&!/\b(?:buy|purchase|sale|order now)\b/i.test(label)&&
    /\b(?:buy|purchase|on sale|order now|add to cart|shop now)\b/i.test(visible))
    return fail("The borrowing proof contains a sales offer.");
  const due=/\bdue(?: back)?(?: on)?\s+(\d{1,2}\s+\p{L}+|\p{L}+\s+\d{1,2})\b/iu;
  const promised=purpose.match(due)?.[1],printed=visible.match(due)?.[1];
  if(loan&&promised&&printed&&normalize(promised)!==normalize(printed))
    return fail("The printed return date disagrees with the caption.");
  // A legible multi-word heading on a sign is a conflict if none of the
  // approved name is present. Partial or uncertain readings need inspection.
  const words=normalize(b.name).split(" ").filter(t=>t.length>=2);
  const first=normalize(visible.split(/\r?\n/)[0]);
  if(signage&&words.length&&first.split(" ").length>=2&&/^[a-z0-9 ]+$/i.test(normalize(b.name))&&
    !words.some(word=>normalize(visible).split(" ").includes(word)))
    return fail("The sign could not be matched to “"+b.name+"”.");
  return {reviewCheck:title+" — Check "+attention.join(" and ")+" in the artwork."};
}

