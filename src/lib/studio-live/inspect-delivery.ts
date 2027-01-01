import {currentDesign,copyFields} from "./case-correction";
import {createHash} from "node:crypto";
import {digestOf} from "../identity-engine/digest";
import type {RunData,Project} from "./project";
import type {Asset} from "./studio-flow";
import {coreForRun,guideRules} from "./project";
import {readStudioKit,inspectKit,checkStudioExport} from "./studio-export";
import {unsafeStudioEdition} from "./publication";
import {readProofText} from "./proof-inspection";
import {copyConflicts,deliveryVersion,type Inspection,type InspectionAsset} from "./delivery-policy";
import {rangeMatchesOffers} from "../product-range";
import {checkFrames} from "./photography";
import {verifyPhoto} from "./photo-plate";
import {verifyStoryShoot} from "./story-shoot";
import {ArtworkRepairHold,assertVisibleArtworkText} from "../artwork-guards";
import {isComposedEdition} from "./contract";

type Read=(ref:Asset)=>Promise<Uint8Array>;
const hash=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");
const n=(i:number)=>String(i+1).padStart(2,"0");
export async function inspectDelivery(p:Project,data:RunData,read:Read,recognize=readProofText){
  const {files,edition,state:s}=data;
  if(!files||!s?.pdf||!s.plan||!s.applications||!edition||!data.logo||
     s.pdf.pages!==files.pages.length||!files.spreads||files.pages.length!==files.spreads.length||
     s.pdf.approvalRevision!==s.approvalRevision||edition.approvalRevision!==s.approvalRevision||
     unsafeStudioEdition(p,data))throw Error("invalid_edition");
  const board=s.boards.find(b=>b.id===s.selectedBoardId);
  if(!board||board.asset.digest!==s.pdf.boardDigest||edition.boardDigest!==board.asset.digest)
    throw Error("stale_edition");
  const verified=async(ref:Asset)=>{
    const b=await read(ref);
    if(!b?.length||hash(b)!==ref.digest)throw Error("changed_asset");
    return b;
  };
  const pages=await Promise.all(files.pages.map(verified));
  const pdf=await verified(s.pdf.asset),guide=await verified(files.guide),kit=await verified(files.kit);
  // The exact native PDF is checked by replaying its canonical document in
  // inspectKit. The legacy byte format remains independently checked here.
  const stored=readStudioKit(kit,p.svg,p.mark);
  if(stored.input.publication!==3&&!await checkStudioExport(pdf,pages))throw Error("invalid_pdf");
  const {files:archive,guidePages,fontProof,spreads,native}=await inspectKit(kit,pdf,guide,p.svg,p.mark,pages,p.fonts,p.name,p.productionCount);
  const manifest=JSON.parse(archive.get("Identity/Identity.json")!.toString());
  const selection=data.photography?.selection;
  if(selection&&!edition.editorial)throw Error("invalid_photo_selection");
  const published=selection??edition.mediaOrder;
  const adaptive=manifest.publication===2||manifest.publication===3;
  if(manifest.publication===3&&!native)throw Error("invalid_native_edition");
  if(digestOf(manifest.design??null)!==digestOf(currentDesign(data,{brandName:stored.input.name,brief:stored.input.story})??null))
    throw Error("invalid_case_manuscript");
  const publication=manifest.publication===1||adaptive&&manifest.casePhotos===true;
  const features=data.features?.photos??[];
  if(manifest.casePhotos!==(edition.editorial&&!selection?true:undefined)||
    (data.features||data.photography?.reshoot)&&!publication||
    publication&&!edition.editorial||(publication||adaptive)&&selection)throw Error("invalid_photo_edition");
  if(adaptive){
    // The mobile transcript must match the independent render, including
    // its exact location in this edition. This also protects books made
    // entirely from approved artwork, without a photographic receipt.
    if(digestOf(files.spreads)!==digestOf(spreads)||spreads.length!==pages.length||
       spreads.some((page,i)=>!page.publication||page.edition!==manifest.publication||page.page!==files.pages[i].digest))
      throw Error("invalid_mobile_edition");
  }else if(files.spreads.some(isComposedEdition))throw Error("invalid_mobile_edition");
  if(edition.editorial){
    if(!edition.binding||edition.shoot||edition.editorial.shots.length!==5||
       digestOf(edition.mediaOrder)!==digestOf([0,1,2,3,4])||digestOf(files.spreads)!==digestOf(spreads))
      throw Error("invalid_editorial_sequence");
    const {verifyEditorialReceipt}=await import("./editorial-job");
    await verifyEditorialReceipt(p,data,verified);
    if(publication){
      // The five full product views and the optional pair of contextual
      // photographs are distinct sets, each with its own bound assessment.
      const photos=[...data.media!,...features].map(a=>a.digest);
      if(manifest.visuals.length!==photos.length||new Set(photos).size!==photos.length||
        [data.logo,...s.boards.map(b=>b.asset),...s.applications.map(a=>a.asset)].some(a=>photos.includes(a.digest))||
        spreads.some(page=>!page.publication||"image" in page&&page.image&&!photos.includes(page.image)))
        throw Error("invalid_publication_images");
      if(data.features){
        if(!data.features.inspection||features.length!==2)throw Error("unverified_story_shoot");
        const receipt=JSON.parse(Buffer.from(await verified(data.features.inspection)).toString("utf8"));
        verifyStoryShoot(receipt,edition.binding,features.map(a=>a.digest));
        for(const [i,asset] of features.entries()){
          await verified(asset);
          const index=published.length+i,visual=archive.get("Visuals/"+n(index)+".png");
          if(!visual||hash(visual)!==asset.digest||manifest.visuals[index].purpose!==(i===0?board.title:board.story)||
             !spreads.some(page=>(page.kind===(i===0?"story":"feature")&&page.image===asset.digest&&(!adaptive||page.full))||
               (adaptive&&i===1&&page.kind==="application"&&page.full&&page.companion===asset.digest)))
            throw Error("invalid_story_photo");
        }
      }
    }
  }
  if(adaptive){
    if(!edition.editorial){
      // An approved proof reused in the media plan earns one complete
      // placement. Do not require it to be presented twice.
      const applications=s.applications.map(a=>a.asset.digest);
      const approved=new Set([...applications,...(data.media??[]).map(a=>a.digest)]);
      const full=new Set<string>(),uses=new Set<string>();
      for(const page of spreads){
        const image="image" in page?page.image:undefined;
        if((image&&!approved.has(image))||(page.full&&!image))throw Error("invalid_publication_images");
        if(page.full&&image){
          full.add(image);
          if(page.kind==="application")uses.add(image);
        }
      }
      if(approved.size!==full.size||applications.some(id=>!uses.has(id)))throw Error("invalid_publication_images");
    }
    const {bookDirection}=await import("./case-direction");
    if(!manifest.caseDirection||digestOf(manifest.caseDirection)!==digestOf(bookDirection(p,data)))
      throw Error("invalid_case_direction");
  }
  // A later worker without OCR cannot clear a previously recorded conflict.
  // A newly assembled file set starts with a fresh issue list.
  const issues=new Set<string>(data.deliveryIssues??[]);
  const factIndices=p.shared?.naming?.selection??[];
  const selected=p.shared?.provenance?.filter((f,i)=>factIndices.includes(i)&&
    (f.field!=="price"||p.shared?.naming?.search?.price!==null))??[];
  const facts=selected.map(f=>(f.field==="reach"?"Future reach":f.field)+" · "+f.value);
  const range=p.shared?.range??{heroes:[],proposals:[]};
  if(!rangeMatchesOffers(range,selected.filter(f=>f.field==="offer").map(f=>f.value)))
    issues.add("Confirm the current lead offers and proposal reasons in the brief.");
  if(fontProof.some(f=>f.specimen!=="available"))issues.add("An approved font specimen is missing.");
  const assets:InspectionAsset[]=[];
  const inventory=new Map<string,Uint8Array>();
  const add=(path:string,bytes:Uint8Array,kind:InspectionAsset["kind"],role:InspectionAsset["role"])=>{
    const id=digestOf({path,hash:hash(bytes)});
    inventory.set(id,bytes);
    assets.push({id,path,role,kind});
  };
  const exact=(a:unknown,b:unknown)=>digestOf(a)===digestOf(b);
  const sameBytes=(path:string,digest:string)=>archive.has(path)&&hash(archive.get(path)!)===digest;
  const imageHash=(stem:string,digest:string)=>[".jpg",".png"].some(ext=>sameBytes(stem+ext,digest));
  if(manifest.story!==s.pdf.story||manifest.core!==coreForRun(p,data.coreLead,data.developedCore)||
     manifest.namingCulture!==p.namingCulture||!exact(manifest.colours,p.colours)||
     !exact(manifest.guideRules??null,guideRules(p,data.developedCore)??null)||
     !exact(manifest.direction,{title:board.title,story:board.story})||
     !imageHash("Direction/Moodboard",board.asset.digest)||!imageHash("Identity/Logo",data.logo.digest)||
     !exact(manifest.fonts,p.fonts)||manifest.name!==p.name||
     edition.applicationOrder.length!==s.applications.length||new Set(edition.applicationOrder).size!==s.applications.length||
     edition.mediaOrder.length!==(data.media??[]).length||manifest.visuals.length!==published.length+features.length)
    issues.add("The kit is inconsistent with the approved direction, story or artwork.");
  for(const [i,index] of edition.applicationOrder.entries()){
    const app=s.applications[index],entry=manifest.applications[i];
    if(manifest.design&&entry?.layout!==index)throw Error("invalid_case_manuscript");
    if(!app||!entry||entry.title!==app.title||entry.purpose!==app.purpose||!sameBytes(entry.inUse,app.asset.digest))
      issues.add("Application "+n(i)+" differs from its approval.");
  }
  for(const [i,index] of published.entries()){
    const purpose=edition.editorial?edition.editorial.shots[index].purpose:s.plan.media[index]?.purpose;
    if(manifest.visuals[i]?.purpose!==purpose||
       !imageHash("Visuals/"+n(i),data.media![selection?index:i].digest))issues.add("A visual or caption differs from its approval.");
  }
  // Bind the admin's existing image review to the actual approved application.
  // Neither an editor's description nor an OCR result establishes a product match.
  const reviewPhotos=new Map<string,NonNullable<InspectionAsset["photo"]>>();
  if(edition.binding&&edition.mediaOrder.length){
    if(!data.photography||!data.media||data.media.length!==edition.mediaOrder.length)throw Error("missing_photo_receipt");
    checkFrames(s,edition,data.photography,data.media);
    for(const shot of edition.shoot?.shots??[]){
      const i=edition.mediaOrder.indexOf(shot.index);
      const source=manifest.applications[edition.applicationOrder.indexOf(shot.application)]?.inUse;
      const visual="Visuals/"+n(i)+".png";
      if(!source||!archive.has(source)||!archive.has(visual)||!range.heroes.includes(shot.lead))
        throw Error("invalid_photo_source");
      const original=data.photography.frames[i].method==="approved";
      if(!original)await verifyPhoto(archive.get(source)!,archive.get(visual)!,recognize);
      const rule={application:source,lead:shot.lead,original};
      reviewPhotos.set(visual,rule);
      if(adaptive){
        for(const [j,page] of spreads.entries()){
          if(page.full&&"image" in page&&page.image===data.media[i].digest)
            reviewPhotos.set("Pages/"+n(j)+".jpg",rule);
        }
      }else if(i===0)reviewPhotos.set("Pages/01.jpg",rule);
    }
    if(edition.editorial){
      // Story, type and colour sections can span many pages. Use the verified
      // render to find each actual page instead of assuming fixed page numbers.
      // A publication can repeat crops on supporting pages. Only the cover,
      // first core photograph and three applications are full views.
      const views=spreads.flatMap((page,index)=>"image" in page&&page.image&&
        (publication?(!adaptive||page.full)&&["cover","core","application"].includes(page.kind):!selection||page.kind!=="application")?
        [{path:"Pages/"+n(index)+".jpg",kind:page.kind,digest:page.image}]:[]);
      if(views.length!==published.length)throw Error("invalid_editorial_pages");
      for(const [i,index] of published.entries()){
        const shot=edition.editorial.shots[index];
        const position=edition.applicationOrder.indexOf(shot.application);
        const source=manifest.applications[position]?.inUse,visual="Visuals/"+n(i)+".png";
        // An adaptive sequence can interleave the complete photographs
        // in any order, without associating a page with a different proof.
        const page=adaptive?views.find(v=>v.digest===data.media![index].digest):views[i];
        const kind=selection?(i===0?"cover":i===1?"core":"media"):(shot.role==="detail"?"core":shot.role);
        if(!source||!archive.has(source)||!sameBytes(visual,data.media[index].digest)||
           (index>=2&&position!==index-2)||!page||page.digest!==data.media[index].digest||
           page.kind!==kind)throw Error("invalid_editorial_source");
        const rule={application:source,lead:shot.lead,original:false,editorial:{slot:shot.role,shown:shot.shown}};
        reviewPhotos.set(visual,rule);
        reviewPhotos.set(page.path,rule);
      }
    }
  }
  const copyContext={brandName:stored.input.name,brief:stored.input.story};
  const caseContext={...copyContext,purpose:"case-study" as const};
  const check=(path:string,text:string,publicCopy=false)=>{
    assertVisibleArtworkText(text,p.shared?.naming?.excludedWords);
    const casePage=path==="Customer copy"||path==="Reading view"||path.startsWith("Pages/");
    const issue=copyConflicts(text,{range,facts},publicCopy?(casePage?caseContext:copyContext):undefined);
    if(issue)issues.add(path+" · "+issue);
  };
  for(const concept of range.proposals){
    for(const field of ["category","reason","priceLevel","materials","story"] as const){
      const issue=copyConflicts(concept[field],{range:{heroes:range.heroes,proposals:[]},facts});
      if(issue)issues.add(concept.name+" · "+issue);
    }
  }
  const examine=(path:string,value:unknown,publicCopy=false)=>{
    if(typeof value==="string")check(path,value,publicCopy);
    else if(value&&typeof value==="object")for(const v of Object.values(value))examine(path,v,publicCopy);
  };
  // Native source filenames include font byte digests. Their exact inventory
  // is validated separately; they are not copy printed for the customer.
  examine("Customer copy",{...manifest,name:undefined,story:undefined,design:undefined,native:undefined});
  examine("Customer copy",[manifest.name,manifest.story,manifest.design],true);
  // Image and page hashes can contain long sequences of digits. Scan the
  // actual reading copy, never those byte-level identifiers.
  examine("Reading view",files.spreads.map(s=>Object.fromEntries(
    Object.entries(s).filter(([key])=>!["image","companion","page"].includes(key)))),true);
  for(const [path,bytes] of archive){
    // readKitArchive derives and checks the entire exact filename inventory,
    // including Production/ and native sources, before this loop. Structural
    // names such as Identity/Identity.json are not displayed copy. Classify
    // their validated contents above; unknown/traversal paths already fail.
    if(path.startsWith("Production/")&&path.endsWith(".pdf"))add(path,bytes,"pdf","reference");
    if(!/\.(png|jpg|webp)$/i.test(path))continue;
    const role=path==="Pages/01.jpg"?"cover":path.startsWith("Direction/Moodboard.")?"reveal":
      /^(Pages|Visuals|Applications)\//.test(path)&&!path.includes(" Layout sketch")?"scene":"reference";
    add(path,bytes,"image",role);
  }
  for(const [i,bytes] of guidePages.entries())add("Brand guide / "+n(i),bytes,"image","reference");
  for(const asset of assets){
    const photo=reviewPhotos.get(asset.path);
    if(photo)asset.photo=photo;
  }
  for(const [i,other] of s.boards.entries()){
    if(other.id!==board.id)add("Moodboard / "+n(i),await verified(other.asset),"image","reference");
  }
  if(data.openingArt)add("Opening artwork",await verified(data.openingArt),"image","reference");
  // A blank OCR response never stands in for a positive visual decision.
  // The authenticated reviewer must inspect each distinct surface below.
  const readings=new Map<string,string>();
  for(const a of assets){
    // The derivative logo files already match a fresh rendering of the
    // approved paths byte-for-byte. Review their images, OCR the master once.
    if(a.path.startsWith("Production/"))continue;
    const bytes=inventory.get(a.id)!,key=hash(bytes);
    if(!readings.has(key)){
      let text:string;
      try{text=await recognize(bytes);}
      catch(error){throw error instanceof ArtworkRepairHold?error:new ArtworkRepairHold("studio_text_reader_failed");}
      if(typeof text!=="string")throw new ArtworkRepairHold("studio_text_reader_failed");
      readings.set(key,text);
    }
    const observed=readings.get(key)!;
    const edit=data.corrections?.at(-1);
    if(edit&&a.path==="Pages/"+n(edit.page)+".jpg"&&key===edit.result){
      const words=(v:string)=>v.normalize("NFC").replace(/\s+/gu," ").trim();
      // An absent or partial reading cannot retire a previously reported
      // problem. Require a positive match on the exact replacement page.
      if(words(observed).includes(words(edit.after))&&!copyConflicts(observed,{range,facts},caseContext))
        for(const held of issues)if(held.startsWith(a.path+" · "))issues.delete(held);
    }
    check(a.path,observed,true);
  }
  add("Case study.pdf",pdf,"pdf","reference");
  add("Brand guide.pdf",guide,"pdf","reference");
  add("Brand kit.zip",kit,"kit","reference");
  const proof:Inspection={assets,version:deliveryVersion(p,data),paths:[...archive.keys()],issues:[...issues],
    facts,range,fonts:p.fonts.map(f=>f.role+" · "+f.family+(f.weight===undefined?"":" "+f.weight))};
  if(adaptive){
    // The reviewer sees the actual reading order. Locate each full
    // application by its immutable source even when the sequence changes.
    const ids=files.pages.map(({digest},i)=>digestOf({path:"Pages/"+n(i)+".jpg",hash:digest}));
    if(!ids.every(id=>assets.some(a=>a.id===id&&a.kind==="image")))throw Error("invalid_case_pages");
    const applications=edition.applicationOrder.map((original,i)=>{
      const app=s.applications![original];
      const shot=edition.editorial?.shots.findIndex(x=>x.role==="application"&&x.application===original);
      const source=shot===undefined?app.asset.digest:data.media![shot]?.digest;
      const index=spreads.findIndex(page=>page.kind==="application"&&page.full&&page.image===source);
      if(!source||index<0)throw Error("invalid_case_application");
      return {id:ids[index],title:app.title,social:manifest.caseDirection.social.includes(i)};
    }).sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id));
    const selected=assets.find(a=>a.role==="reveal"&&a.kind==="image");
    if(!selected)throw Error("missing_selected_board");
    proof.creative={...(manifest.publication===3?{publication:3 as const}:{}),pages:ids,applications,core:manifest.core,
      moodboard:{id:selected.id,title:board.title,story:board.story},
      ...(manifest.design?{copyFields:copyFields(manifest.design)}:{}),
      ...(data.corrections?.length?{changedPages:[...new Set(data.corrections.map(e=>e.page+1))]}:{}),
      colours:p.colours.map(c=>c.name+" "+c.hex.toUpperCase())};
  }
  return {proof};
}

// A thumbnail request must never run the renderer for the whole kit. Look up
// the exact preview ID within this locked edition. The initial inspection and
// approval still re-render every page, independently of preview requests.
export async function deliveryPreview(p:Project,data:RunData,read:Read,id:string){
  const {state,files}=data;
  if(!files||!state?.pdf||!/^[0-9a-f]{64}$/.test(id))return;
  const raw=async(ref:Asset)=>{
    const bytes=await read(ref);
    if(hash(bytes)!==ref.digest)throw Error("changed_asset");
    return bytes;
  };
  const source=[["Case study.pdf",state.pdf.asset,"application/pdf"],
    ["Brand guide.pdf",files.guide,"application/pdf"],["Brand kit.zip",files.kit,"application/zip"]] as const;
  for(const [path,ref,mime] of source){
    if(digestOf({path,hash:ref.digest})===id)return {bytes:await raw(ref),mime};
  }
  const images=state.boards.flatMap((b,i)=>b.id===state.selectedBoardId?[]:[{path:"Moodboard / "+n(i),ref:b.asset}]);
  if(data.openingArt)images.push({path:"Opening artwork",ref:data.openingArt});
  const picture=(bytes:Uint8Array)=>({bytes,mime:bytes[0]===255?"image/jpeg":"image/png"});
  for(const {path,ref} of images)if(digestOf({path,hash:ref.digest})===id)return picture(await raw(ref));
  const kit=readStudioKit(await raw(files.kit),p.svg,p.mark);
  for(const [path,bytes] of kit.files){
    if(!/\.(png|jpg|webp|pdf)$/i.test(path)||digestOf({path,hash:hash(bytes)})!==id)continue;
    if(path.endsWith(".pdf"))return {bytes,mime:"application/pdf"};
    if(path.endsWith(".webp"))return {bytes,mime:"image/webp"};
    return picture(bytes);
  }
  for(const [i,bytes] of kit.guidePages.entries())if(digestOf({path:"Brand guide / "+n(i),hash:hash(bytes)})===id)
    return picture(bytes);
}
