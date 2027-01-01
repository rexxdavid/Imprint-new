import {execFile} from "node:child_process";
import {existsSync} from "node:fs";
import {isAbsolute,join} from "node:path";
import type {Application} from "./studio-flow";
import {ArtworkRepairHold,assertVisibleArtworkText} from "../artwork-guards";

type Description=Pick<Application,"title"|"purpose">;
type Inspection=Pick<Application,"reviewCheck"|"reviewConflict">;
type Identity={name:string;core:string;identity:string;excludedWords?:readonly string[]};
const normalize=(s:string)=>s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const measure=/(?<![\p{L}\p{N}.,])(\d+(?:[.,]\d+)?)\s*(kg|mg|g|ml|cl|l|oz|lb)\b/giu;
const facts=(s:string)=>Array.from(s.matchAll(measure),m=>({
  label:m[0], index:m.index,
  key:m[1].replace(",",".").replace(/^0+(?=\d)/,"").replace(/(\.\d*?)0+$/,"$1").replace(/\.$/,"")+m[2].toLowerCase(),
  family:/^(?:ml|cl|l)$/i.test(m[2])?"volume":"mass",
}));
const sizes=(s:string)=>[...new Set(facts(s).map(m=>m.key))];

// Match whole instructions, with each amount represented by @. A mere
// reference to a different pack size must never change the selected proof.
export function revisedDescription(current:Description,note:string):Description {
  const {title,purpose}=current;
  const original=facts(title+" "+purpose), entries=facts(note);
  const unchanged={title,purpose};
  if(!original.length||!entries.length||entries.length>2||note.includes("@"))return unchanged;
  const command=note.replace(measure,"@").toLowerCase().trim().replace(/\s+/g," ")
    .replace(/^please /,"").replace(/[.!]+$/,"")
    .replace(/ (?:on|for) (?:this|the) (?:mini|bar|pack|proof|label)(?: only)?$/,"");
  let [old,next]=entries;
  if(entries.length===1){
    if(new Set(original.map(m=>m.key)).size!==1||
      !/^(?:(?:change|update|correct|set)(?: (?:it|this|(?:the )?(?:net )?(?:weight|volume|amount|size)))? to|make (?:it|this)) @$/.test(command))return unchanged;
    old=original[0];
    next=entries[0];
  }else if(/^(?:use )?@ instead of @$/.test(command)){
    [next,old]=entries;
  }else if(!/^(?:replace (?:the )?@ with @|(?:change|update|correct|set)(?: (?:the )?(?:net )?(?:weight|volume|amount|size))? (?:from )?@ to @|@ *(?:→|->) *@)$/.test(command)){
    return unchanged;
  }
  if(old.family!==next.family||!original.some(m=>m.key===old.key)||original.some(m=>m.key===next.key))return unchanged;
  const revised=(s:string)=>s.replace(measure,(value:string)=>facts(value)[0]?.key===old.key?next.label:value);
  return {title:revised(title),purpose:revised(purpose)};
}

// Keep a clear net contradiction blocking, even if another printed amount
// matches. Nutrition rows still require the customer's visual inspection.
const nutrient=String.raw`(?:protein|sugars?|fat|saturates|sodium|carbs?|carbohydrates?|fib(?:er|re))`;
const nutritionPrefix=new RegExp(String.raw`\b(?:${nutrient}[ \t]*:?|salt[ \t]*:)[ \t]*$`,"i");
const nutritionSuffix=new RegExp(String.raw`^[ \t]+(?:${nutrient}|salt)\b`,"i");
function contradictsAmount(visible:string,weights:string[]){
  return facts(visible).some(({key,index,label})=>{
    if(weights.includes(key))return false;
    const before=visible.slice(Math.max(0,index-40),index);
    const after=visible.slice(index+label.length,index+label.length+40);
    if(/\bnet(?:\s*(?:wt\.?|weight|contents?|volume))?\s*[:.-]?\s*$/i.test(before)||/^[ \t]+net\b/i.test(after))return true;
    return !((/^(?:100g|100ml)$/.test(key)&&/\bper[ \t]*$/i.test(before))||
      nutritionPrefix.test(before)||nutritionSuffix.test(after));
  });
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

// Keep the deployed worker on native Tesseract. For a local run without it,
// the operator can supply a standalone, offline JS installation. No command,
// language, file name or installation path comes from the proof or request.
function ocrWorker(){
  const native=["/usr/bin/tesseract","/opt/homebrew/bin/tesseract","/usr/local/bin/tesseract"].find(file=>existsSync(file));
  if(native)return {executable:native,args:["stdin","stdout","-l","eng","--psm","11"],modules:undefined};
  const modules=process.env.IMPRINT_LOCAL_OCR_MODULES;
  if(modules&&isAbsolute(modules))
    return {executable:process.execPath,args:[join(process.cwd(),"scripts","local-proof-ocr.cjs")],modules};
}
export function hasProofReader(){return !!ocrWorker();}

// Process only the generated image in memory. A failed reader cannot stand in
// for the explicit visual confirmation required from the reviewer.
export function readProofText(bytes:Uint8Array):Promise<string>{
  const worker=ocrWorker();
  if(!worker)return Promise.reject(new ArtworkRepairHold("studio_text_reader_unavailable"));
  if(!bytes.length)return Promise.reject(new ArtworkRepairHold("studio_text_reader_failed"));
  return new Promise((resolve,reject)=>{
    const child=execFile(worker.executable,worker.args,
      {timeout:8000,maxBuffer:32768,env:{NODE_ENV:"production",OMP_THREAD_LIMIT:"1",LC_ALL:"C",
        IMPRINT_LOCAL_OCR_MODULES:worker.modules}},
      (error,stdout)=>error?reject(new ArtworkRepairHold("studio_text_reader_failed")):resolve(stdout.trim()));
    child.stdin?.on("error",()=>reject(new ArtworkRepairHold("studio_text_reader_failed")));
    child.stdin?.end(bytes);
  });
}

export async function inspectProof(b:Identity,item:Description,bytes:Uint8Array,
  recognize=readProofText):Promise<Inspection>{
  // Every generated image is inspected, not only signs and quantity labels.
  // A successful blank reading is valid for text-free photography. Unavailable
  // readers and execution errors are distinguishable and always hold delivery.
  let visible:string;
  try{visible=await recognize(bytes);}
  catch(error){throw error instanceof ArtworkRepairHold?error:new ArtworkRepairHold("studio_text_reader_failed");}
  if(typeof visible!=="string")throw new ArtworkRepairHold("studio_text_reader_failed");
  assertVisibleArtworkText(visible,b.excludedWords);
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
  const fail=(reason:string):Inspection=>({reviewConflict:title+" — "+reason+" Request a corrected proof."});
  if(weights.length&&contradictsAmount(visible,weights))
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

