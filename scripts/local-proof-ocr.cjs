// Optional local worker for machines without native Tesseract.
//   npm install --prefix /tmp/imprint-ocr --ignore-scripts --no-audit --no-fund \
//     --save-exact tesseract.js@6.0.1 @tesseract.js-data/eng@1.0.0
//   IMPRINT_LOCAL_OCR_MODULES=/tmp/imprint-ocr/node_modules node --import tsx scripts/studio-ocr-check.ts
// Supply a local language directory and image bytes. Never resolve a URL, write a
// trained-data cache, or pass an image to an external service.
"use strict";
const {readFileSync}=require("node:fs");
const {join,isAbsolute}=require("node:path");

// On dark swatches, sparse OCR sometimes reads the C of a hex triplet
// as a euro sign. Never guess a replacement. Isolate the same token and
// require a confident second reading that agrees on every other glyph.
async function recheckSwatch({text,blocks},recognize){
  const matches=[...text.matchAll(/^#[a-f\d€]{6}$/gim)].filter(([s])=>s.split("€").length===2);
  if(matches.length!==1)return text;
  const [match]=matches,token=match[0];
  const lines=blocks.flatMap(b=>b.paragraphs).flatMap(p=>p.lines).filter(l=>l.text.trim()===token);
  if(lines.length!==1||lines[0].words.length!==1)return text;
  const [word]=lines[0].words;
  if(word.text!==token||!(word.confidence<60)||!word.bbox)return text;
  const {x0,y0,x1,y1}=word.bbox,pad=Math.round((y1-y0)*.4);
  if(pad<1||x0<pad||y0<pad||x1<=x0)return text;
  try{
    const result=await recognize({left:x0-pad,top:y0-pad,width:x1-x0+pad*2,height:y1-y0+pad*2});
    const reading=result.text.trim();
    if(result.confidence>=85&&reading===token.replace("€","C"))
      return text.slice(0,match.index)+reading+text.slice(match.index+token.length);
  }catch{/* Keep the possible price on a failed second reading. */}
  return text;
}

// Sparse OCR can split a decorative wordmark into two uncertain amounts.
// Re-read only an isolated ambiguous line. Retain the original evidence
// unless the word itself reads clearly as letters in the second pass.
async function recheckCents({text,blocks},recognize){
  const candidate=text.match(/^\d+¢ +(?:\d+[:.]?|\d +:)$/m)?.[0];
  if(!candidate||text.split("¢").length!==2)return text;
  const lines=blocks.flatMap(b=>b.paragraphs).flatMap(p=>p.lines);
  const line=lines.find(l=>l.text.trim()===candidate);
  const detached=candidate.endsWith(" :");
  if(!line||line.words.length!==(detached?3:2)||!line.words.every(w=>w.confidence<70))return text;
  const [word,accent,colon]=line.words;
  if(word.text!==candidate.split(" ")[0]||!word.bbox)return text;
  const {x0,y0,x1,y1}=word.bbox,h=y1-y0,pad=Math.floor(h/2);
  if(detached){
    // Only reconsider a near-zero reading with a tiny raised glyph and an
    // unrelated punctuation mark well beyond it. A baseline number stays.
    const a=accent.bbox,c=colon.bbox;
    if(!(word.confidence<10&&/^\d$/.test(accent.text)&&colon.text===":"&&a&&c&&
      a.x0>=x1+pad&&a.x0<=x1+h&&a.y0>=y0&&a.y1<=y0+h*2/3&&a.y1-a.y0<=h/3&&
      c.x0-a.x1>=h))return text;
  }
  // Add vertical context for a detached accent without widening the crop
  // into the neighbouring token.
  const vertical=detached?Math.floor(h*.6):pad;
  if(x0<pad||y0<vertical)return text;
  try{
    const result=await recognize({left:x0-pad,top:y0-vertical,width:x1-x0+2*pad,height:h+2*vertical});
    const reading=result.text.trim();
    if(result.confidence>=70&&/^\p{L}{3,}$/u.test(reading))return text.replace(word.text,reading);
  }catch{/* Preserve the first pass on any crop or reader failure. */}
  return text;
}

async function read(){
  const modules=process.env.IMPRINT_LOCAL_OCR_MODULES;
  if(!modules||!isAbsolute(modules))throw Error("missing_local_ocr");
  const {createWorker,OEM,PSM}=require(join(modules,"tesseract.js"));
  const langPath=join(modules,"@tesseract.js-data","eng","4.0.0_best_int");
  const image=readFileSync(0);
  const worker=await createWorker("eng",OEM.LSTM_ONLY,{langPath,cacheMethod:"none"});
  try{
    await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT});
    const {data}=await worker.recognize(image,{},{blocks:true});
    const recognize=async rectangle=>{
      await worker.setParameters({tessedit_pageseg_mode:PSM.SINGLE_WORD});
      return (await worker.recognize(image,{rectangle})).data;
    };
    const text=await recheckSwatch(data,recognize);
    process.stdout.write(await recheckCents({...data,text},recognize));
  }finally{
    await worker.terminate();
  }
}
if(require.main===module)read().catch(()=>{process.exitCode=1;});
module.exports={recheckCents,recheckSwatch};
