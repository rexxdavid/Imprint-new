// Read-only local inspection of a private PDF when decorative print or a
// surface texture might have been misread as an amount. This does not clear
// any issue or create an approval. The ordinary release gate still applies.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {isAbsolute,join} from "node:path";
import sharp from "sharp";
import {copyConflicts,type Inspection} from "../../src/lib/studio-live/delivery-policy";
import {deliveryPreview,inspectDelivery} from "../../src/lib/studio-live/inspect-delivery";
import type {Project,RunData} from "../../src/lib/studio-live/project";
import type {Asset} from "../../src/lib/studio-live/studio-flow";

export function checkReading(text:string,proof:Pick<Inspection,"range"|"facts">){
  assert(text&&!copyConflicts(text,proof)&&!/\d+\s*¢|\p{Sc}\s*\d/u.test(text));
  const words=(s:string)=>s.toLowerCase().match(/\p{L}{4,}/gu)??[];
  const visible=new Set(words(text));
  assert(proof.range.heroes.some(h=>words(h).some(w=>visible.has(w))));
}

export async function privateProof(p:Project,d:RunData,read:(a:Asset)=>Promise<Uint8Array>){
  assert(!d.deliveryApproval&&d.state?.failure?.reason==="delivery_hold"&&d.state.pdf&&d.edition?.editorial);
  const {proof}=await inspectDelivery(p,d,read);
  assert(proof.issues.length);
  assert.deepEqual(proof.issues,d.deliveryIssues);
  const disputed=proof.issues.map(issue=>{
    const match=/^((?:Visuals|Pages)\/\d+\.(?:jpg|png)) · unsupported price$/.exec(issue);
    const asset=match&&proof.assets.find(a=>a.path===match[1]);
    assert(asset?.photo?.editorial&&asset.kind==="image");
    return asset;
  });
  const modules=process.env.IMPRINT_LOCAL_OCR_MODULES;
  assert(modules&&isAbsolute(modules));
  const {createWorker,OEM,PSM}=createRequire(import.meta.url)(join(modules,"tesseract.js"));
  // The regular offline worker uses the LSTM recognizer. Re-examine the
  // entire page separately with the classic engine and its own language data.
  const worker=await createWorker("eng",OEM.TESSERACT_ONLY,{legacyCore:true,legacyLang:true,
    langPath:join(modules,"@tesseract.js-data","eng","4.0.0"),cacheMethod:"none"});
  try{
    await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT});
    for(const asset of disputed){
      const image=await deliveryPreview(p,d,read,asset.id);
      assert(image&&image.mime.startsWith("image/"));
      const bytes=await sharp(image.bytes).resize({width:1536}).greyscale().png().toBuffer();
      const {data}=await worker.recognize(bytes);
      checkReading(data.text,proof);
    }
  }finally{await worker.terminate();}
  const id=proof.assets.find(a=>a.path==="Case study.pdf"&&a.kind==="pdf")?.id;
  assert(id);
  const pdf=await deliveryPreview(p,d,read,id);
  assert(pdf?.mime==="application/pdf");
  return pdf.bytes;
}
