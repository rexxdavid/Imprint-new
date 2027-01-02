// Local editorial corrections never rewrite the approved interview, the
// photographic commission or its receipts. Only the public manuscript changes.
import {createHash} from "node:crypto";
import {digestOf} from "../identity-engine/digest";
import type {Project,RunData} from "./project";
import type {Asset} from "./studio-flow";
import {copyConflicts,deliveryVersion,type Inspection} from "./delivery-policy";
import {buildStudioExport,readStudioKit,reprintNativeCopy} from "./studio-export";
import {manuscriptFieldLimit,readManuscript,type DesignNotes} from "./case-notes";
import type {PublicationCopyContext} from "./publication-copy";
import {assertPublicCopy} from "./publication";

const hash=(a:Uint8Array)=>createHash("sha256").update(a).digest("hex");
type Edit={key:string;before:string;after:string};
export type CopyCorrection=Edit&{
  actor:string;version:string;previous:string[];page:number;result:string;at:string;
};
export function copyFields(design:DesignNotes){
  const artwork=design.art?[{key:"subject",text:design.art.subject},
    ...design.art.specimen.map((text,i)=>({key:"specimen."+i,text}))]:[];
  const fields=[{key:"headline",text:design.headline},...artwork,...design.essays.flatMap((e,i)=>[
    {key:i+".title",text:e.title},{key:i+".body",text:e.body},
    ...e.details.map((text,j)=>({key:i+".detail."+j,text}))
  ]),{key:"close",text:design.close}];
  if(design.version!==2)return fields;
  const shown=new Set(design.layout?.pages.flatMap(page=>page.nodes.flatMap(node=>node.type==="text"?[node.source]:[])));
  const source=(key:string)=>/^\d+\./.test(key)?"essay-"+key.replaceAll(".","-"):key.replaceAll(".","-");
  return fields.filter(field=>shown.has(source(field.key)));
}
function apply(design:DesignNotes,edit:Edit){
  const {key,before,after}=edit;
  if(typeof after!=="string"||!after.trim()||after.trim()!==after||before===after||
    !copyFields(design).some(f=>f.key===key&&f.text===before))throw Error("invalid_copy_correction");
  if(key==="headline"||key==="close")design[key]=after;
  else if(key==="subject")design.art!.subject=after;
  else if(key.startsWith("specimen."))design.art!.specimen[Number(key.split(".")[1])]=after;
  else{
    const [i,field,j]=key.split(".");
    const essay=design.essays[Number(i)];
    if(field==="title"||field==="body")essay[field]=after;
    else essay.details[Number(j)]=after;
  }
}
export function currentDesign(data:RunData,context:PublicationCopyContext={}){
  const original=data.edition?.storyboard?.design;
  if(!data.corrections?.length)return original;
  if(!original||!data.files)throw Error("missing_original");
  const design=structuredClone(original);
  for(const [i,edit] of data.corrections.entries()){
    const {page,previous,result}=edit;
    const next=data.corrections[i+1]?.previous??data.files.pages.map(a=>a.digest);
    if(!edit.actor||!previous[page]||result===previous[page]||previous.length!==next.length||
       next.some((v,j)=>v!==(page===j?result:previous[j])))throw Error("unexpected_page_change");
    apply(design,edit);
  }
  return readManuscript(design,data.edition!.applicationOrder,context);
}

type Store={read:(ref:Asset)=>Promise<Uint8Array>;
  save:(kind:"pdf"|"kit"|"page",bytes:Uint8Array)=>Promise<Asset>};

// The caller holds a session lock and has independently inspected the current kit.
// Reprint locally and refuse any change outside the single corrected page.
export async function correctCopy(p:Project,data:RunData,proof:Inspection,
  body:Record<string,unknown>,actor:string,store:Store):Promise<RunData>{
  const {state,files}=data;
  if(!actor||!state?.pdf||!files||state.stage!=="failed"||state.failure?.resume!=="verifying"||
    data.deliveryApproval||proof.version!==deliveryVersion(p,data)||body.version!==proof.version||
    !proof.creative||!data.edition)throw Error("stale_copy_correction");
  const {key,before,after}=body;
  if(typeof key!=="string"||typeof before!=="string"||typeof after!=="string"||after.length>manuscriptFieldLimit)throw Error("invalid_copy_correction");
  const correctionContext={brandName:p.name,brief:p.story,purpose:"case-study" as const};
  assertPublicCopy(after,{},correctionContext);
  if(copyConflicts(after,proof,correctionContext))throw Error("invalid_copy_correction");
  const kit=await store.read(files.kit);
  if(hash(kit)!==files.kit.digest)throw Error("changed_asset");
  const {input}=readStudioKit(kit,p.svg,p.mark);
  const copyContext={brandName:input.name,brief:input.story,purpose:"case-study" as const};
  if(!input.design||digestOf(input.design)!==digestOf(currentDesign(data,copyContext)))throw Error("invalid_case_manuscript");
  const layout=input.design.version===2?digestOf(input.design.layout):undefined;
  apply(input.design,{key,before,after});
  input.design=readManuscript(input.design,data.edition.applicationOrder,copyContext);
  if(layout&&digestOf(input.design.layout)!==layout)throw Error("unexpected_layout_change");
  const result=input.publication===3?await reprintNativeCopy(kit,p.svg,p.mark,input.design):await buildStudioExport(input);
  const previous=files.pages.map(a=>a.digest);
  const changed=result.pages.flatMap((b,i)=>hash(b)===previous[i]?[]:[i]);
  if(result.pages.length!==previous.length||changed.length!==1||hash(result.guide)!==files.guide.digest)
    throw Error("unexpected_page_change");
  const page=changed[0];
  const pages=[...files.pages];
  pages[page]=await store.save("page",result.pages[page]);
  const pdf=await store.save("pdf",result.pdf),archive=await store.save("kit",result.kit);
  if(pages[page].digest!==hash(result.pages[page])||pdf.digest!==hash(result.pdf)||archive.digest!==hash(result.kit))
    throw Error("studio_save_mismatch");
  const record={actor,version:proof.version,previous,page,result:pages[page].digest,key,before,after,at:new Date().toISOString()};
  // These two text projections are recomputed in full during inspection.
  // Pixel evidence stays on hold until the revised wording can be read.
  const deliveryIssues=data.deliveryIssues?.filter(i=>!i.startsWith("Reading view · ")&&!i.startsWith("Customer copy · "));
  return {...data,deliveryIssues,corrections:[...data.corrections??[],record],files:{...files,pages,spreads:result.spreads,kit:archive},
    state:{...state,revision:state.revision+1,pdf:{...state.pdf,asset:pdf},failure:{resume:"verifying",reason:"delivery_review"}}};
}
