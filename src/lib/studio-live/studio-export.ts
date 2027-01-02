// Server-only. The worker supplies the approved revision and reads its immutable
// assets. This module never fetches, redraws or composites a logo onto a scene.
import {createHash} from "node:crypto";
import {validCulture} from "../naming-culture";
import {editorialType,headingRole,localFace,outlinedText,type EditorialType} from "./studio-type";
import type {GuideRules,MobileSpread} from "./contract";
import sharp, { type OverlayOptions } from "sharp";
import { caseZip } from "../identity-engine/logo-case-zip";
import {renderProduction,verifyProduction} from "./production-artwork";
import {validStyleDetails,validGuideRules,readKitArchive,layoutNote,editionProof,distinctPhotographs,validLayouts,nativePublicationRecord} from "./studio-kit";
import {validateDirection,type CaseDirection} from "./case-sequence";
import {readDesignNotes,type DesignNotes} from "./case-notes";
import {assertPublicCopy,deliveryCopyIssue,privateStudioCopy} from "./publication";
import { assertStudioMaster } from "./master";
import {publicationBytes,publicationFallbackLinks,stripControlledPublicationFallbacks,type RenderedPublication,type PublicationDocument,type PublicationFontAssets} from "./publication-document";

type Bytes = Uint8Array;
type Image = { image: Bytes };
export type StudioExportInput = {
  name: string;
  story: string;
  core: string;
  namingCulture?:string;
  guideRules?:GuideRules;
  logo: Bytes;
  svg: string;
  mark?:string;
  productionCount?:number;
  colours: readonly {name:string; hex:string; role:string; proportion?:number}[];
  fonts: readonly {family:string; role:string; weight?:number}[];
  board: Image & {title:string; story:string};
  applications: readonly (Image & {title:string; purpose:string;layout?:number})[];
  media: readonly (Image & {purpose:string})[];
  /** Cover, material detail and one photo per application in editorial order. */
  casePhotos?:true;
  /** Keep earlier approved books reproducible with their original renderer. */
  publication?:1|2|3;
  /** Only the public choices required to recompose an adaptive publication. */
  direction?:CaseDirection;
  /** Validated public design decisions. Absent in previously signed editions. */
  design?:DesignNotes;
};

const W=1800,H=1200;
const compact=(s:string)=>s.replace(/\s+/gu," ").trim();
const number=(i:number)=>String(i).padStart(2,"0");
// Preserve paragraphs in Pango as well as in the downloadable story and mobile view.
const paragraphs=(s:string)=>s.replace(/\r\n?/g,"\n").split(/\n(?:[ \t]*\n)+/)
  .map(compact).filter(Boolean).join("\n\n");
const escape=(s:string)=>paragraphs(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const raster=(b:Bytes)=>sharp(b,{limitInputPixels:16_777_216,failOn:"warning"});
const buffer=(b:Bytes)=>Buffer.from(b.buffer,b.byteOffset,b.byteLength);

function check(ok:unknown,code="invalid_studio_export"):asserts ok {
  if(!ok)throw new Error(code);
}

// One canonical, binary-safe PDF representation. Each page embeds its actual
// downloadable JPEG as the sole XObject. Content and xref lengths are bytes.
function documentParts(pages:readonly Bytes[]):Buffer[] {
  const chunks:Buffer[]=[],refs:number[]=[];
  let offset=0;
  const add=(data:string|Bytes)=>{
    const bytes=typeof data==="string"?Buffer.from(data,"latin1"):buffer(data);
    chunks.push(bytes);
    offset+=bytes.length;
  };
  const object=(body:string,data?:Bytes)=>{
    refs.push(offset);
    add(refs.length+" 0 obj\n"+body);
    if(data){add("\nstream\n");add(data);add("\nendstream");}
    add("\nendobj\n");
  };
  add("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
  object("<< /Type /Catalog /Pages 2 0 R >>");
  const kids=pages.map((_,i)=>(3+i*3)+" 0 R").join(" ");
  object("<< /Type /Pages /Count "+pages.length+" /Kids ["+kids+"] >>");
  const paint=Buffer.from("q\n864 0 0 576 0 0 cm\n/PageImage Do\nQ\n");
  for(const jpg of pages){
    const id=refs.length+1;
    object("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 864 576] /Resources << /XObject << /PageImage "+
      (id+1)+" 0 R >> >> /Contents "+(id+2)+" 0 R >>");
    object("<< /Type /XObject /Subtype /Image /Width "+W+" /Height "+H+
      " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+jpg.byteLength+" >>",jpg);
    object("<< /Length "+paint.byteLength+" >>",paint);
  }
  const start=offset;
  add("xref\n0 "+(refs.length+1)+"\n0000000000 65535 f \n");
  for(const pos of refs)add(String(pos).padStart(10,"0")+" 00000 n \n");
  add("trailer\n<< /Size "+(refs.length+1)+" /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n");
  return chunks;
}

// Canonical page order, stream lengths, paint commands, xref offsets and
// trailer are checked synchronously, including on subsequent downloads.
function samePdf(pdf:Buffer,pages:readonly Bytes[]){
  if(!pages.length)return false;
  let offset=0;
  for(const part of documentParts(pages)){
    if(!pdf.subarray(offset,offset+part.length).equals(part))return false;
    offset+=part.length;
  }
  return offset===pdf.length;
}

function readGuide(pdf:Buffer,count:number){
  const pages:Buffer[]=[];
  let offset=0;
  const marker="/Filter /DCTDecode /Length ";
  for(let i=0;i<count;i++){
    // Follow declared lengths, never look for PDF delimiters in JPEG data.
    const pos=pdf.indexOf(marker,offset);
    check(pos>=0);
    const start=pos+marker.length;
    const match=/^(\d{1,10}) >>\nstream\n/.exec(pdf.toString("latin1",start,start+24));
    check(match);
    const begin=start+match[0].length;
    offset=begin+Number(match[1]);
    check(offset<=pdf.length&&offset>begin&&pdf.readUInt16BE(begin)===0xffd8&&pdf.readUInt16BE(offset-2)===0xffd9);
    pages.push(pdf.subarray(begin,offset));
  }
  check(samePdf(pdf,pages));
  return pages;
}

async function decodeImage(bytes:Bytes,format:"png"|"jpeg",spread=false){
  const img=raster(bytes);
  const meta=await img.metadata();
  check(meta.format===format&&(!meta.pages||meta.pages===1)&&meta.width&&meta.height);
  if(spread)check(format==="jpeg"&&meta.width===W&&meta.height===H&&meta.channels===3&&meta.space==="srgb");
  // Reading the header alone cannot detect truncated or corrupt pixel data.
  const decoded=await img.raw().toBuffer({resolveWithObject:true});
  check(decoded.info.width===meta.width&&decoded.info.height===meta.height&&
    decoded.data.length===meta.width*meta.height*(spread?3:decoded.info.channels));
}

/** Structural verification for our own export format, not human visual approval. */
export async function checkStudioExport(bytes:Bytes,pages:readonly Bytes[]):Promise<boolean>{
  try{
    if(!samePdf(buffer(bytes),pages))return false;
    for(const jpeg of pages){
      if(jpeg[0]!==255||jpeg[1]!==216||jpeg.at(-2)!==255||jpeg.at(-1)!==217)return false;
      await decodeImage(jpeg,"jpeg",true);
    }
    return true;
  }catch{return false;}
}

function light(hex:string){
  const v=[1,3,5].map(i=>{
    const x=parseInt(hex.slice(i,i+2),16)/255;
    return x<.04045?x/12.92:((x+.055)/1.055)**2.4;
  });
  return v[0]*.2126+v[1]*.7152+v[2]*.0722;
}

export function readStudioKit(kit:Bytes,svg:string,mark?:string){
  const archive=readKitArchive(kit,svg,mark,passages);
  // Native documents are independently recompiled in inspectKit. Their PDF
  // cannot be checked by the historical one-JPEG-per-page representation.
  check(archive.input.publication===3?
    archive.pdf.subarray(0,8).toString("latin1").startsWith("%PDF-1.")&&/%%EOF\s*$/.test(archive.pdf.subarray(-32).toString("latin1")):
    samePdf(archive.pdf,archive.pages));
  return {...archive,guidePages:readGuide(archive.guide,archive.guideCount)};
}

export function safeStudioKit(kit:Bytes,svg:string,mark?:string,productionCount?:number):boolean{
  try{
    const {input}=readStudioKit(kit,svg,mark);
    return productionCount===undefined||input.productionCount===productionCount;
  }catch{return false;}
}
export function checkStudioKit(kit:Bytes,pdf:Bytes,guide:Bytes,svg:string,mark?:string):boolean{
  try{
    const archive=readStudioKit(kit,svg,mark);
    return archive.pdf.equals(buffer(pdf))&&archive.guide.equals(buffer(guide));
  }catch{return false;}
}

const on=(c:string)=>light(c)>.179?"#000000":"#ffffff";

// The original mark may be a light-on-dark variant. Pick a readable ground
// from the existing palette without altering a single pixel of the artwork.
async function logoGround(logo:Bytes,ink:string,paper:string) {
  const data=await raster(logo).resize(100,100,{fit:"inside"}).toColourspace("srgb").ensureAlpha().raw().toBuffer();
  let weight=0,total=0;
  for(let i=0;i<data.length;i+=4){
    const opacity=data[i+3]/255;
    weight+=opacity;
    total+=opacity*light("#"+data.subarray(i,i+3).toString("hex"));
  }
  check(weight>0,"studio_invisible_master");
  const mean=total/weight;
  const contrast=(x:number)=>(Math.max(x,mean)+.05)/(Math.min(x,mean)+.05);
  return contrast(light(paper))>=contrast(light(ink))?paper:ink;
}

export class Spread {
  layers:OverlayOptions[]=[];
  constructor(readonly background:string,readonly type:EditorialType,readonly publication=false){}
  block(colour:string,left:number,top:number,width:number,height:number){
    this.layers.push({input:{create:{width,height,channels:3,background:colour}},left,top});
  }
  async image(bytes:Bytes,left:number,top:number,width:number,height:number){
    // Preserve the entire approved image, including signage close to an edge.
    const {data,info}=await raster(bytes).rotate().resize({width,height,fit:"inside"}).png().toBuffer({resolveWithObject:true});
    this.layers.push({input:data,left:left+Math.floor((width-info.width)/2),top:top+Math.floor((height-info.height)/2)});
  }
  async text(s:string,left:number,top:number,width:number,height:number,size:number,colour=on(this.background),bold=false,center=false,override?:EditorialType["copy"]){
    const label=escape(s);
    check(label && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(label),"studio_export_copy");
    const face=override??(bold?this.type.heading:this.type.copy);
    // A missing or restricted face may produce a legible private review,
    // but its unavailable specimen still prevents release.
    const markup='<span foreground="'+colour+'">'+label+'</span>';
    for(let pixels=size;pixels>=12;pixels-=Math.max(1,Math.floor(pixels/12))){
      const result=face?await outlinedText(face,paragraphs(s),colour,width,height,pixels,center,this.publication&&pixels>19):
        await sharp({text:{text:markup,font:(bold?"Sans Bold ":"Sans ")+pixels,
          width,wrap:"word-char",align:center?"centre":"left",spacing:Math.floor(pixels*.12),rgba:true}})
          .png().toBuffer({resolveWithObject:true});
      if(!result)continue;
      const {data,info}=result;
      if(info.width<=width&&info.height<=height){
        this.layers.push({input:data,left:center?left+Math.floor((width-info.width)/2):left,
          top:center?top+Math.floor((height-info.height)/2):top});
        return;
      }
    }
    throw new Error("studio_export_copy_does_not_fit");
  }
  async jpeg(){
    return sharp({create:{width:W,height:H,channels:3,background:this.background}})
      .composite(this.layers).removeAlpha().toColourspace("srgb")
      .jpeg({quality:94,chromaSubsampling:"4:4:4"}).toBuffer();
  }
}

// The specimen and the pages use the same local decoding and shaping path.
async function specimen(face:EditorialType["copy"],ink:string){
  check(/^#[a-f0-9]{6}$/i.test(ink),"invalid_specimen_colour");
  if(face)return (await outlinedText(face,"Aa Bb Qq Rr 0123",ink,2300,180,96))?.data;
}
export async function typeSpecimen(family:string,ink:string,role="body"){
  return specimen(await localFace(family,headingRole(role)),ink);
}

// Mirror the three LayoutSketch grid arrangements. Use the original review
// position even when the case editor chooses a different editorial sequence.
async function sketch(item:StudioExportInput["applications"][number],index:number,
  logo:Bytes,colours:StudioExportInput["colours"],ground:string,type:EditorialType){
  const layout=item.layout??index;
  check(Number.isInteger(layout)&&layout>=0&&layout<=2,"invalid_layout");
  const brightness=(hex:string)=>[1,3,5].reduce((n,i,k)=>n+parseInt(hex.slice(i,i+2),16)*[.299,.587,.114][k],0);
  const palette=colours.map(c=>c.hex).sort((a,b)=>brightness(a)-brightness(b));
  const sheet=layout===1?palette[0]:palette.at(-1)!;
  const page=new Spread("#ebe9e1",type);
  type Box=[number,number,number,number];
  const grid:{paper:Box;logo:Box;photo:Box;title:Box}[]=[
    {paper:[432,78,936,1044],logo:[495,141,810,174],photo:[495,351,810,422],title:[495,809,810,250]},
    {paper:[216,114,1368,972],logo:[279,177,497,296],photo:[812,177,709,846],title:[279,509,497,514]},
    {paper:[90,258,1620,684],logo:[682,321,965,162],photo:[153,321,493,558],title:[682,519,965,360]},
  ];
  const boxes=grid[layout];
  page.block(sheet,...boxes.paper);
  page.block(ground,...boxes.logo);
  await page.image(logo,...boxes.logo);
  await page.image(item.image,...boxes.photo);
  await page.text(item.title,...boxes.title,81,on(sheet),true,true);
  return page.jpeg();
}

// Break long narratives at a sentence or word boundary instead of hiding copy.
function passages(value:string){
  let remaining=paragraphs(value);
  const result:string[]=[];
  while(remaining.length>720){
    const end=remaining.slice(0,720);
    const paragraph=end.lastIndexOf("\n\n");
    const stop=paragraph>340?paragraph:Math.max(end.lastIndexOf(". "),end.lastIndexOf("? "),end.lastIndexOf("! "));
    let cut=stop>340?stop+1:end.lastIndexOf(" ");
    if(cut<1)cut=720;
    if(/[\ud800-\udbff]/.test(remaining[cut-1]))cut--;
    result.push(remaining.slice(0,cut).trimEnd());
    remaining=remaining.slice(cut).trim();
  }
  if(remaining)result.push(remaining);
  return result;
}

async function checked(pages:Bytes[]){
  const pdf=Buffer.concat(documentParts(pages));
  check(await checkStudioExport(pdf,pages),"studio_pdf_failed_verification");
  return pdf;
}

// A commissioned proof can use the same publication machinery without
// creating a customer approval. Its private inputs never enter the archive.
type CommissionArt={
  commission:import("./case-edition").Commission;
  plan:import("./case-commission").Sequence;
  plates:Uint8Array[];
  register:import("./case-press").RegistrationSet;
  proof?:import("./case-commission").VisualRead;
};
export async function buildStudioExport(input:StudioExportInput){
  const {pdf,guide,kit,pages,spreads}=await assembleEdition(input);
  return {pdf,guide,kit,pages,spreads};
}

// A local copy correction preserves the inspected guide, proofs and exact
// font files. Only the native case document and its derived outputs change.
export async function reprintNativeCopy(kit:Bytes,svg:string,mark:string|undefined,design:DesignNotes){
  const archive=readStudioKit(kit,svg,mark),input={...archive.input,design};
  check(input.publication===3&&archive.native&&design.version===2,"invalid_publication_version");
  const {compileNativeCase,buildNativeCase}=await import("./case-publication");
  const {approvePublicationFallbacks}=await import("./publication-render");
  const compiled=await compileNativeCase(input);
  const fonts=archive.native.fonts;
  check(publicationBytes({...compiled.document,fonts:stripControlledPublicationFallbacks(fonts)})
    .equals(publicationBytes(compiled.document)),"native_font_identity_changed");
  const fontAssets=archivedFontAssets(archive.files);
  // The revised line may need its first supported fallback. Approve only the
  // controlled matching-class cut; every existing declared font remains pinned.
  const document=await approvePublicationFallbacks({...compiled.document,fonts},fontAssets,{brandName:input.name,brief:input.story,purpose:"case-study"});
  const replay={document,fontAssets};
  const {rendered,spreads}=await buildNativeCase(input,replay);
  check(rendered.pages.length===archive.pages.length,"unexpected_page_change");
  for(const prior of fonts){
    const next=rendered.document.fonts.find(font=>font.id===prior.id);
    check(next&&next.family===prior.family&&next.role===prior.role&&next.weight===prior.weight&&
      (!prior.fallback||(next.fallback===prior.fallback&&next.fallbackPolicy===prior.fallbackPolicy))&&next.sources?.length===prior.sources?.length&&
      prior.sources?.every((part,i)=>part.digest===next.sources![i].digest&&part.format===next.sources![i].format&&
        part.licence===next.sources![i].licence),"native_font_identity_changed");
  }
  const files=new Map(archive.files);
  const {edition,...source}=JSON.parse(files.get("Identity/Identity.json")!.toString("utf8"));
  const native=nativePublicationRecord(rendered);
  const previousSources=new Set<string>(source.native.sources.map((s:{name:string})=>s.name));
  const nextSources=new Set(native.sources.map(s=>s.name));
  check([...previousSources].every(name=>nextSources.has(name)),"native_source_inventory_changed");
  const fallbackIds=publicationFallbackLinks(rendered.document.fonts);
  const addedFonts=rendered.document.fonts.filter(font=>!fonts.some(prior=>prior.id===font.id));
  check(addedFonts.every(font=>fallbackIds.has(font.id)),"native_font_identity_changed");
  const addedSources=addedFonts.map(font=>({folder:"Fonts/"+font.family.toLowerCase().replaceAll(" ","-")+"/",
    digests:new Set((font.sources??[]).map(part=>part.digest))}));
  for(const item of rendered.sources)if(!previousSources.has(item.name)){
    const bytes=typeof item.data==="string"?Buffer.from(item.data):buffer(item.data);
    check(addedSources.some(source=>item.name.startsWith(source.folder)&&
      (item.name===source.folder+"LICENSE.txt"||source.digests.has(createHash("sha256").update(bytes).digest("hex")))),
      "native_source_inventory_changed");
  }
  files.set("Publication/Document.json",publicationBytes(rendered.document));
  for(const item of rendered.sources){
    const path="Publication/"+item.name,bytes=typeof item.data==="string"?Buffer.from(item.data):buffer(item.data);
    if(item.name.startsWith("Fonts/")&&files.has(path))check(files.get(path)!.equals(bytes),"native_font_bytes_changed");
    files.set(path,bytes);
  }
  const pdf=buffer(rendered.pdf);
  files.set("Case study.pdf",pdf);
  rendered.pages.forEach((bytes,i)=>files.set("Pages/"+number(i+1)+".jpg",buffer(bytes)));
  source.design=readDesignNotes(design,input);source.native=native;
  files.set("Identity/Identity.json",Buffer.from(JSON.stringify({...source,edition:editionProof(source,rendered.pages.length,files)},null,2)));
  const updated=new Uint8Array(await caseZip([...files].map(([name,data])=>({name,data}))).arrayBuffer());
  return {pdf,guide:archive.guide,kit:updated,pages:rendered.pages,spreads};
}

function archivedFontAssets(files:ReadonlyMap<string,Buffer>):PublicationFontAssets{
  return new Map([...files].filter(([path])=>path.startsWith("Publication/Fonts/")&&/\.(?:woff2|ttf|otf)$/.test(path))
    .map(([,bytes])=>[createHash("sha256").update(bytes).digest("hex"),bytes]));
}

async function assembleEdition(input:StudioExportInput,art?:CommissionArt){
  if(input.namingCulture!==undefined&&!validCulture(input.namingCulture))throw Error("unsafe_studio_request");
  const {name,story,core,logo,svg,colours,fonts,board,media}=input;
  const valid=(v:string,n:number)=>typeof v==="string"&&!!compact(v)&&v.length<=n;
  check(valid(name,150)&&valid(story,5000)&&valid(core,1400)&&valid(board.title,100)&&valid(board.story,500));
  check(input.applications.length===3&&input.applications.every(a=>valid(a.title,100)&&valid(a.purpose,500)));
  const native=input.publication===3;
  const adaptive=input.publication===2||native;
  check(adaptive||input.publication===undefined||input.publication===1&&input.casePhotos===true);
  check(adaptive||(input.direction===undefined&&input.design===undefined));
  check(native?input.design?.version===2&&!art:input.design?.version!==2,"invalid_publication_version");
  if(input.design!==undefined){
    const ordered=input.applications.map((a,i)=>({...a,layout:a.layout===undefined?i:a.layout}));
    check(validLayouts(ordered),"invalid_layout");
    input={...input,applications:ordered};
  }
  const {applications}=input;
  check(input.casePhotos===undefined||input.casePhotos===true&&(adaptive?media.length>=5:
    media.length===5||input.publication===1&&media.length===7));
  if(input.publication&&input.casePhotos)check(distinctPhotographs(input),"studio_photographs_required");
  check(media.every(a=>valid(a.purpose,500))&&colours.length&&fonts.length);
  check(colours.every(c=>/^#[\da-f]{6}$/i.test(c.hex)&&valid(c.name,150)&&valid(c.role,150)));
  check(fonts.every(f=>valid(f.family,150)&&valid(f.role,150)));
  check(validStyleDetails(fonts,colours)&&validGuideRules(input.guideRules,!!input.mark),"invalid_identity_style");
  // Recheck the complete input, including generated captions and optional
  // visuals, before rendering or packaging any part of a delivery.
  const copyContext={brandName:name,brief:story,purpose:"case-study" as const};
  assertPublicCopy(name,{source:"name"},copyContext);
  assertPublicCopy(story,{source:"story"},copyContext);
  // Manuscript copy has its own mandatory public boundary below. Private
  // direction metadata must not reclassify an already accepted public line.
  const copy=[core,input.namingCulture,colours,fonts,board,applications,media,input.direction];
  check(!(adaptive?deliveryCopyIssue(copy):privateStudioCopy(copy)),"unsafe_studio_copy");
  if(adaptive)input={...input,direction:validateDirection(native?{...input,publication:2}:input)};
  if(input.design!==undefined)input={...input,design:readDesignNotes(input.design,input)};
  // Only archive the worker's static vector proof. Do not parse it as a scene
  // or embed it in the markup passed to the text renderer.
  assertStudioMaster(svg);
  const files:{name:string;data:string|Bytes}[]=[{name:"Identity/Logo.svg",data:svg}];
  if(input.mark){
    assertStudioMaster(input.mark);
    files.push({name:"Identity/Mark.svg",data:input.mark});
  }
  async function include(path:string,data:Bytes){
    check(data.length<=16*1024*1024&&data.length>0,"studio_asset_size");
    const meta=await raster(data).metadata();
    check((meta.format==="png"||meta.format==="jpeg")&&(!meta.pages||meta.pages===1),"studio_image_type");
    files.push({name:path+(meta.format==="jpeg"?".jpg":".png"),data});
    return files.at(-1)!.name;
  }
  // Never lay out a new case study around a replacement raster. Legacy
  // editions retain their previous check during independent inspection.
  if(adaptive)await compareLogo(logo,svg);
  const production=await renderProduction(input);
  files.push(...production);
  await include("Identity/Logo",logo);
  await include("Direction/Moodboard",board.image);
  for(const [i,m] of media.entries())await include("Visuals/"+number(i+1),m.image);
  const palette=await studioPalette(logo,colours);
  const type=await editorialType(fonts);
  const views=[];
  for(const [i,a] of applications.entries()){
    const path="Applications/"+number(i+1);
    const inUse=await include(path,a.image);
    const layoutSketch=await include(path+" Layout sketch",await sketch(a,i,logo,colours,palette.ground,type));
    views.push({title:a.title,purpose:a.purpose,inUse,layoutSketch,...(input.design===undefined?{}:{layout:a.layout})});
  }
  const {pages,guidePages,spreads,social,native:publication}=await renderPages(input,palette,type,art);
  // The guide is a separate deliverable. Recheck only case-study reading copy,
  // including legacy captions, before any finished files can be returned.
  for(const [i,spread] of spreads.entries())for(const field of ["title","copy","caption"]){
    const value=(spread as unknown as Record<string,unknown>)[field];
    if(typeof value==="string")assertPublicCopy(value,{pageId:`page-${number(i+1)}`,layerId:field},copyContext);
  }
  const pdf=publication?buffer(publication.pdf):await checked(pages);
  const guide=await checked(guidePages);
  if(publication){
    files.push({name:"Publication/Document.json",data:publicationBytes(publication.document)},
      ...publication.sources.map(({name,data})=>({name:"Publication/"+name,data})));
  }
  const manifest={name,story,core,
    colours:adaptive?colours.map(({name,role,hex,proportion})=>({name,role,hex,...(proportion===undefined?{}:{proportion})})):colours,
    fonts:adaptive?fonts.map(({family,role,weight})=>({family,role,...(weight===undefined?{}:{weight})})):fonts,
    ...(input.namingCulture?{namingCulture:input.namingCulture}:{}),
    ...(input.guideRules?{guideRules:input.guideRules}:{}),
    ...(production.length?{productionCount:production.length}:{}),
    direction:{title:board.title,story:board.story},
    applications:views,layoutNote,
    casePhotos:input.casePhotos,publication:input.publication,caseDirection:input.direction,
    design:input.design,
    ...(publication?{native:nativePublicationRecord(publication)}:{}),
    visuals:media.map(({purpose})=>({purpose}))};
  files.push({name:"Case study.pdf",data:pdf},{name:"Brand guide.pdf",data:guide});
  const previews=pages.map((data,i)=>({name:"Pages/"+number(i+1)+".jpg",data}));
  const edition=adaptive?editionProof(manifest,pages.length,[...files,...previews].map(f=>[f.name,f.data] as const)):undefined;
  files.push({name:"Identity/Identity.json",data:JSON.stringify({...manifest,edition},null,2)},...previews);
  const kit=new Uint8Array(await caseZip(files).arrayBuffer());
  return {pdf,guide,kit,pages,spreads,social};
}

async function studioPalette(logo:Bytes,colours:StudioExportInput["colours"]){
  const order=colours.map(c=>c.hex).sort((a,b)=>light(a)-light(b));
  const paper=light(order.at(-1)!)>.7?order.at(-1)!:"#ffffff";
  const ink=light(order[0])<.13?order[0]:"#161715";
  const ground=await logoGround(logo,ink,paper);
  return {order,paper,ink,ground};
}

type NativeReplay={document:PublicationDocument;fontAssets:PublicationFontAssets};
async function renderPages(input:StudioExportInput,{order,paper,ink,ground}:Awaited<ReturnType<typeof studioPalette>>,type:EditorialType,art?:CommissionArt,replay?:NativeReplay){
  const {name,story,core,logo,colours,fonts,board,applications,media}=input;
  const strip=ground===paper?ink:paper;
  const accent=order[Math.floor(order.length/2)];
  const pages:Bytes[]=[],guidePages:Bytes[]=[],spreads:MobileSpread[]=[];
  const fontProof:{family:string;role:string;embedded:false;specimen:"available"|"unavailable"}[]=[];
  // Record the actual editorial order alongside its rendered pages. Reflow must
  // preserve story breaks, optional artwork and the selected application order.
  const imageKey=(a:Image)=>createHash("sha256").update(a.image).digest("hex");
  async function append(page:Spread,reading:MobileSpread){
    pages.push(await page.jpeg());
    spreads.push(reading);
  }
  async function heading(section:string,guide=false,bg=paper){
    const p=new Spread(bg,type);
    const fg=on(bg);
    await p.text(name,74,57,760,52,32,fg,true);
    await p.text(section,890,61,730,45,26,fg);
    await p.text(number((guide?guidePages:pages).length+1),1660,61,83,45,26,fg,true);
    p.block(fg,74,127,W-148,2);
    return p;
  }

  // The opening image is the selected direction's first commissioned visual.
  // If the direction needs no additional media, its first application leads.
  if(!input.publication){
  const lead=media[0]??applications[0];
  const cover=new Spread(ground,type);
  await cover.image(lead.image,0,0,1350,900);
  cover.block(strip,1350,0,450,900);
  await cover.text("Brand case study",1404,69,346,103,30,on(strip));
  await cover.text(board.title,1404,337,345,436,57,on(strip),true);
  await cover.image(logo,65,940,455,220);
  await cover.text(lead.purpose,598,958,1110,211,40,on(ground));
  await append(cover,{kind:"cover",image:imageKey(lead),title:board.title,copy:lead.purpose});

  for(const [index,paragraph] of passages(story).entries()){
    const p=await heading("The story");
    if(index===0)await p.text(board.story,76,244,620,757,75,on(paper),true);
    await p.text(paragraph,index===0?770:76,246,index===0?930:1620,814,49,on(paper));
    p.block(accent,74,1084,518,28);
    await append(p,{kind:"story",copy:paragraph});
  }
  // The board is already a single composition. It gets a full page.
  const overview=new Spread(paper,type);
  await overview.image(board.image,0,0,W,H);
  await append(overview,{kind:"board"});
  }

  async function identity(guide:boolean){
    async function save(page:Spread,reading:MobileSpread){
      if(guide)guidePages.push(await page.jpeg());
      else await append(page,reading);
    }
    const mark=await heading(guide?"Brand guide   /   Logo":"The logo",guide,ground);
    await mark.image(logo,227,205,1346,guide?(input.guideRules?.markUse?472:623):845);
    if(guide){
      const sizes={
        use_icon:"At 16 and 32 px, use the separate icon. Cropping the full logo changes the mark.",
        review_icon:"Check the icon at 16 and 32 px before use. Allow more space if the fine detail closes up.",
        icon_required:"The full logo loses detail at small sizes. Reserve more space until a separate icon is approved.",
        unavailable:"Allow room for the full logo. No separate icon was approved for 16 or 32 px."
      };
      const note=input.guideRules?"Keep the original proportions and spacing on a clear background. "+sizes[input.guideRules.smallSizeUse]:
        "Use the original artwork. Keep the proportions and spacing intact. Give the logo a clear background and check it at the size people will see.";
      if(input.guideRules?.markUse)await mark.text(input.guideRules.markUse,78,704,1644,180,32);
      await mark.text(note,78,906,1490,220,39);
    }
    await save(mark,{kind:"logo"});
    for(let start=0;start<colours.length;start+=6){
      const group=colours.slice(start,start+6);
      const p=await heading("Colour",guide);
      const step=Math.floor((guide?809:981)/group.length);
      for(const [i,c] of group.entries()){
        const y=178+step*i;
        if(guide){
          p.block(on(paper),75,y,650,step-7);
          p.block(c.hex,76,y+1,648,step-9);
          await p.text(c.name,772,y+22,363,step-33,40,on(paper),true);
          await p.text(c.hex.toUpperCase(),1168,y+22,206,step-33,31);
          await p.text(c.proportion===undefined?c.role:c.role+" · "+c.proportion+"%",1398,y+22,321,step-33,31);
        }else{
          p.block(c.hex,74,y,W-148,step);
          await p.text(c.name,125,y+Math.floor(step*.28),1086,Math.floor(step*.61),69,on(c.hex),true);
          await p.text(c.hex.toUpperCase(),1422,y+Math.floor(step*.32),264,Math.floor(step*.5),41,on(c.hex));
        }
      }
      if(guide&&colours[0].proportion!==undefined){
        // Show overall balance including accents, even when a colour is too
        // rare to carry a readable name inside the strip itself.
        let x=78;
        for(const c of colours){
          const width=16*c.proportion!;
          if(width)p.block(c.hex,x,995,width,31);
          x+=width;
        }
        await p.text("Follow this balance across the range. Use HEX on screen and check a printed sample on the final material.",78,1050,1582,110,31);
      }else if(guide)await p.text("Use these HEX values on screen. Check a printed sample on the intended material before a full run.",78,1050,1582,110,31);
      await save(p,{kind:"colour",start});
    }
    for(let start=0;start<fonts.length;start+=4){
      const group=fonts.slice(start,start+4);
      const p=await heading("Typography",guide,ink);
      const step=Math.floor((guide?789:941)/group.length);
      for(const [i,f] of group.entries()){
        const top=196+step*i;
        await p.text(f.weight===undefined?f.role:f.role+" · "+f.weight,76,top+22,435,step-56,36,on(ink));
        const face=await localFace(f.family,headingRole(f.role),f.weight);
        if(f.weight!==undefined&&!face)throw Error("studio_missing_approved_weight");
        await p.text(f.family,548,top+10,1154,Math.floor(step*.43),85,on(ink),headingRole(f.role),false,face);
        const example=await specimen(face,on(ink));
        if(guide)fontProof.push({family:f.family,role:f.role,embedded:false,specimen:example?"available":"unavailable"});
        const baseline=top+Math.floor(step*.53);
        if(example)await p.image(example,548,baseline,820,Math.floor(step*.34));
        else await p.text("Specimen unavailable",548,baseline,1154,Math.floor(step*.34),31,on(ink));
        p.block(on(ink),74,top+step-12,W-148,1);
      }
      if(guide)await p.text(input.publication===3?
        "Use the named families for the roles shown. The editable case study includes its used font files and licences. Check the licence before sharing.":
        "Use the named families for the roles shown. Check your licence before installing or sharing font files. Fonts are not included.",77,1040,1555,117,32);
      await save(p,{kind:"type",start});
    }
    for(const [index,paragraph] of passages(core).entries()){
      const p=await heading("Core elements",guide);
      const detail=guide?applications[0]:index===0?media[1]:undefined;
      await p.text(paragraph,80,223,detail?770:1530,855,detail?40:73);
      if(detail){
        await p.image(detail.image,917,205,805,608);
        await p.text(detail.purpose,917,862,805,256,30);
      }
      await save(p,{kind:"core",copy:paragraph,image:detail&&imageKey(detail),caption:detail?.purpose});
    }
  }
  let social:Awaited<ReturnType<typeof import("./case-press").printCollection>>["social"];
  let native:RenderedPublication|undefined;
  if(input.publication===3){
    check(!art&&input.design?.version===2,"invalid_publication_version");
    const {buildNativeCase}=await import("./case-publication");
    const book=await buildNativeCase(input,replay);
    check(book.rendered.pages.length===book.spreads.length&&book.rendered.pages.length>0,"studio_render_mismatch");
    native=book.rendered;
    pages.push(...native.pages);spreads.push(...book.spreads);
  }else if(art){
    check(input.publication===2&&art.plan.route,"missing_creative_route");
    const {printCollection}=await import("./case-press");
    const book=await printCollection(input,art.commission,art.plan,art.plates,{paper,ink,ground},art.register,art.proof);
    social=book.social;
    for(const [i,bytes] of book.pages.entries()){
      const role=art.commission.roles[i],record=art.plan.pages[i];
      const title=record?.title??input.name;
      // Use only text actually printed. A direction, reference, scene note
      // or internal social job can never become a mobile caption.
      const copy=role==="social"?[art.plan.social.bio,...art.plan.social.posts.flatMap(p=>[p.headline,p.line])].filter(Boolean).join("\n"):
        role==="showcase"?"":record?.body??"";
      const reading={publication:true as const,edition:2 as const,title:role==="showcase"?"":title,copy,page:imageKey({image:bytes})};
      spreads.push(role==="signature"?{...reading,kind:"logo"}:{...reading,kind:"story"});
      pages.push(bytes);
    }
  }else if(input.publication){
    // Never infer a new edition from the available assets. Independent
    // inspection must replay older signed books with their exact renderer.
    const render:typeof import("./case-book").renderCaseBook=
      input.design!==undefined?(await import("./case-design")).renderDesignBook:
      input.publication===2?(await import("./case-book")).renderCaseBook:
      (await import("./case-legacy")).renderCaseBook;
    const book=await render(input,{paper,ink,ground},bg=>new Spread(bg,type,true),passages);
    check(book.pages.length&&book.pages.length===book.spreads.length,"studio_render_mismatch");
    pages.push(...book.pages);
    spreads.push(...book.spreads);
  }else{
  await identity(false);
  for(const [i,a] of applications.entries()){
    // Only the editorial presentation changes. The guide, sketches and kit
    // application files still refer to the founder's approved originals.
    const view=input.casePhotos?media[i+2]:a;
    const p=await heading("Application   /   "+number(i+1),false,i%2?ink:paper);
    const x=i%2?76:1244;
    await p.image(view.image,i%2?591:74,180,1135,895);
    await p.text(a.title,x,235,478,289,76,on(p.background),true);
    await p.text(a.purpose,x,575,470,506,34);
    await append(p,{kind:"application",image:imageKey(view),title:a.title,copy:a.purpose});
  }
  for(const a of input.casePhotos?[]:media.slice(2)){
    const p=new Spread(ink,type);
    await p.image(a.image,0,0,W,990);
    await p.text(a.purpose,75,1015,1644,158,34);
    await append(p,{kind:"media",image:imageKey(a),title:name,copy:a.purpose});
  }
  }
  await identity(true);
  const graphics=input.guideRules?.graphics??[];
  for(let i=0;i<graphics.length;i+=3){
    const page=await heading("Supporting graphics",true);
    for(const [j,g] of graphics.slice(i,i+3).entries()){
      const y=185+j*315;
      await page.text(g.device,78,y,473,218,55,on(paper),true);
      await page.text(g.role,615,y,1088,84,37,on(paper),true);
      await page.text(g.variation,615,y+96,1088,80,33);
      await page.text(g.limit,615,y+186,1088,80,33);
    }
    guidePages.push(await page.jpeg());
  }
  const usage=await heading("Applications",true);
  for(const [i,a] of applications.entries()){
    const x=74+i*561;
    await usage.image(a.image,x,211,530,369);
    await usage.text(a.title,x,655,516,162,48,on(paper),true);
    await usage.text(a.purpose,x,846,512,290,29);
  }
  guidePages.push(await usage.jpeg());
  return {pages,guidePages,spreads,fontProof,social,native};
}

async function compareLogo(logo:Bytes,svg:string){
  const {data,info}=await raster(logo).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const master=raster(Buffer.from(svg));
  // The job uses a transparent 1400 × 900 canvas. A source-size export is
  // accepted only if the unscaled approved vector produces those exact pixels.
  if(info.width===1400&&info.height===900)master.resize(1400,900,{fit:"contain",background:"#ffffff00"});
  const expected=await master.ensureAlpha().raw().toBuffer({resolveWithObject:true});
  check(expected.info.width===info.width&&expected.info.height===info.height&&expected.data.equals(data),"studio_logo_mismatch");
}

/** Verify persisted files locally. No model requests, OCR or provider calls. */
export async function inspectKit(kit:Bytes,pdf:Bytes,guide:Bytes,svg:string,mark:string|undefined,
  pages:readonly Bytes[],fonts:StudioExportInput["fonts"],name:string,productionCount?:number,art?:CommissionArt){
  const archive=readStudioKit(kit,svg,mark);
  const {input,guidePages,files}=archive;
  check(productionCount===undefined||input.productionCount===productionCount,"studio_promise_mismatch");
  await verifyProduction(input,files);
  check(archive.pdf.equals(buffer(pdf))&&archive.guide.equals(buffer(guide))&&archive.pages.length===pages.length&&
    archive.pages.every((p,i)=>p.equals(buffer(pages[i]))),"studio_pdf_mismatch");
  check(name===input.name&&fonts.length===input.fonts.length&&fonts.every((f,i)=>
    f.family===input.fonts[i].family&&f.role===input.fonts[i].role&&f.weight===input.fonts[i].weight),"studio_identity_mismatch");
  for(const [path,bytes] of files){
    if(path.startsWith("Production/"))continue; // already verified byte for byte
    if(path.endsWith(".png"))await decodeImage(bytes,"png");
    if(path.endsWith(".jpg"))await decodeImage(bytes,"jpeg",path.startsWith("Pages/")||path.endsWith(" Layout sketch.jpg"));
  }
  for(const page of guidePages)await decodeImage(page,"jpeg",true);
  await compareLogo(input.logo,svg);
  if(mark)await raster(Buffer.from(mark)).raw().toBuffer();

  // The PDF order may differ from the three original layout positions.
  // Match each sketch once against its own application, approved logo and palette.
  const palette=await studioPalette(input.logo,input.colours);
  const type=await editorialType(input.fonts);
  const remaining=new Set([0,1,2]);
  for(const [i,item] of input.applications.entries()){
    const stored=files.get("Applications/"+number(i+1)+" Layout sketch.jpg")!;
    const count=remaining.size;
    for(const layout of remaining){
      if(item.layout!==undefined&&layout!==item.layout)continue;
      const sample=await sketch(item,layout,input.logo,input.colours,palette.ground,type);
      if(stored.equals(sample)){remaining.delete(layout);break;}
    }
    check(remaining.size<count,"studio_layout_mismatch");
  }
  // Independently render from the archived inputs. This catches stale artwork,
  // relabelled specimens and substituted guide pages even with recomputed CRCs.
  const replay=archive.native?{document:archive.native,fontAssets:archivedFontAssets(files)}:undefined;
  const rendered=await renderPages(input,palette,type,art,replay);
  check(archive.pages.length===rendered.pages.length&&guidePages.length===rendered.guidePages.length&&
    archive.pages.every((page,i)=>page.equals(rendered.pages[i]))&&
    guidePages.every((page,i)=>page.equals(rendered.guidePages[i])),"studio_render_mismatch");
  if(input.publication===3){
    const native=rendered.native;
    check(native&&archive.native&&buffer(native.pdf).equals(archive.pdf)&&
      publicationBytes(native.document).equals(files.get("Publication/Document.json")!),"studio_native_mismatch");
    const manifest=JSON.parse(files.get("Identity/Identity.json")!.toString("utf8"));
    check(JSON.stringify(nativePublicationRecord(native,manifest.native.wordmarks!==undefined))===JSON.stringify(manifest.native),"studio_native_mismatch");
    for(const source of native.sources){
      const bytes=typeof source.data==="string"?Buffer.from(source.data):buffer(source.data);
      check(files.get("Publication/"+source.name)?.equals(bytes),"studio_native_source_mismatch");
    }
  }
  return {files,guidePages,fontProof:rendered.fontProof,spreads:rendered.spreads,native:rendered.native};
}

// A private collection uses the very same master comparison, type drawing,
// JPEG encoder and verified PDF streams as Studio. This path cannot create a
// delivery record, grant a release or change an existing kit.
export async function buildCollectionProof(input:StudioExportInput,
  commission:import("./case-edition").Commission,plan:import("./case-commission").Sequence,
  plates:Uint8Array[],register:import("./case-press").RegistrationSet={},
  proof?:import("./case-commission").VisualRead){
  const art={commission,plan,plates,register,proof};
  const out=await assembleEdition(input,art);
  // Re-read actual kit bytes, including the PDF and guide, and independently
  // recompose every page from the same approved artwork and press decisions.
  const checked=await inspectKit(out.kit,out.pdf,out.guide,input.svg,input.mark,out.pages,
    input.fonts,input.name,input.productionCount,art);
  check(JSON.stringify(checked.spreads)===JSON.stringify(out.spreads),"invalid_mobile_edition");
  return {...out,release:false as const};
}

// A private proof accepts finished artwork, never a manuscript or a delivery
// record. There is no redraw, publication grant, ZIP or signature on this path.
async function proofPng(bytes:Bytes,master=false){
  check(bytes instanceof Uint8Array&&bytes.length>0&&bytes.length<=16*1024*1024,"invalid_artwork_png");
  const image=raster(bytes);
  const meta=await image.metadata();
  check(meta.format==="png"&&(!meta.pages||meta.pages===1)&&(!meta.orientation||meta.orientation===1)&&
    meta.depth==="uchar"&&(master?meta.hasAlpha:meta.width===1536&&meta.height===1024),"invalid_artwork_png");
  // Some decoders expose only the first frame of an animated PNG.
  const file=buffer(bytes);
  for(let pos=8;pos+8<=file.length;pos+=12+file.readUInt32BE(pos)){
    const tag=file.toString("latin1",pos+4,pos+8);
    check(tag!=="acTL","invalid_artwork_png");
    if(tag==="IDAT")break;
  }
  return image.toColourspace("srgb").ensureAlpha().raw().toBuffer({resolveWithObject:true});
}

async function signaturePage(logo:Bytes,paper:string){
  const {data,info:{width,height}}=await proofPng(logo,true);
  let x0=width,y0=height,x1=-1,y1=-1,clear=false;
  // Tight alpha bounds preserve disconnected accents and ignore hidden RGB.
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    if(!data[(y*width+x)*4+3]){clear=true;continue;}
    x0=Math.min(x,x0);x1=Math.max(x,x1);
    y0=Math.min(y,y0);y1=Math.max(y,y1);
  }
  check(clear&&x1>=x0&&y1>=y0,"invalid_artwork_master");
  const {data:mark,info}=await sharp(data,{raw:{width,height,channels:4}})
    .extract({left:x0,top:y0,width:x1-x0+1,height:y1-y0+1})
    .resize(W*.40,H*.48,{fit:"inside"}).png().toBuffer({resolveWithObject:true});
  // Assess the actual impression on the approved paper, including opacity.
  // A faint black mark must not pass on the strength of its source RGB alone.
  const ink=await raster(mark).flatten({background:paper}).raw().toBuffer();
  const alpha=await raster(mark).extractChannel("alpha").raw().toBuffer();
  const ground=light(paper);
  let mass=0,visible=0;
  for(let i=0;i<alpha.length;i++){
    if(!alpha[i])continue;
    const value=light("#"+ink.subarray(i*3,i*3+3).toString("hex"));
    mass+=alpha[i];
    if((Math.max(value,ground)+.05)/(Math.min(value,ground)+.05)>=3)visible+=alpha[i];
  }
  check(mass>0&&visible>=mass*.5,"studio_invisible_master");
  const closing=new Spread(paper,{heading:undefined,copy:undefined});
  closing.layers.push({input:mark,left:Math.floor((W-info.width)/2),top:Math.floor((H-info.height)/2)});
  return closing.jpeg();
}

export async function proofFromArtwork(input:{pages:readonly Uint8Array[];logo:Uint8Array;paper:string}){
  check(Array.isArray(input.pages)&&input.pages.length===11,"invalid_artwork_count");
  check(typeof input.paper==="string"&&/^#[\da-f]{6}$/i.test(input.paper),"invalid_artwork_paper");
  const plates=[...input.pages],closing=await signaturePage(input.logo,input.paper);
  const seen=new Set<string>(),pages:Buffer[]=[];
  // Decode one plate at a time. Normalize RGB and opaque RGBA to the same
  // pixels so a different compression level or metadata cannot hide a repeat.
  for(const plate of plates){
    const {data,info:{width,height}}=await proofPng(plate);
    for(let i=3;i<data.length;i+=4)if(data[i]!==255)throw Error("transparent_artwork_plate");
    const hash=createHash("sha256").update(data).digest("hex");
    check(!seen.has(hash),"duplicate_artwork_plate");
    seen.add(hash);
    pages.push(await sharp(data,{raw:{width,height,channels:4}}).removeAlpha().resize(W,H,{fit:"inside"})
      .jpeg({quality:94,chromaSubsampling:"4:4:4"}).toBuffer());
  }
  pages.push(closing);
  check(new Set(pages.map(page=>createHash("sha256").update(page).digest("hex"))).size===12,"duplicate_artwork_plate");
  return {pdf:await checked(pages),pages,release:false as const};
}
