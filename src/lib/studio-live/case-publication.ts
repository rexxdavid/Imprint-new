// Compile the chosen public manuscript and its individual placements once.
// The renderer never makes editorial decisions and never retrieves new assets.
import {createHash} from "node:crypto";
import {canonicalJson} from "../identity-engine/digest";
import sharp from "sharp";
import type {StudioExportInput} from "./studio-export";
import type {MobileSpread} from "./contract";
import {readDesignNotes} from "./case-notes";
import {assertStudioMaster} from "./master";
import {renderPublication,approvePublicationFallbacks} from "./publication-render";
import {validatePublication,publicationBytes,publicationText,resourceDigest,stripControlledPublicationFallbacks,
  type PublicationDocument,type PublicationFontAssets,type PublicationNode,type PublicationResource,type PublicationAssets} from "./publication-document";

const W=1800,H=1200;
const hash=(value:unknown)=>createHash("sha256").update("imprint:publication-source:v1\0"+canonicalJson(value)).digest("hex");
function check(value:unknown,code="invalid_native_case"):asserts value{if(!value)throw Error(code);}
export function caseTextSources(input:StudioExportInput){
  const design=input.design;check(design?.version===2&&design.layout);
  const values=new Map<string,string>([["name",input.name],["headline",design.headline],["close",design.close],
    ["story",input.story],["core",input.core]]);
  design.essays.forEach((essay,i)=>{
    values.set(`essay-${i}-title`,essay.title);values.set(`essay-${i}-body`,essay.body);
    essay.details.forEach((s,j)=>values.set(`essay-${i}-detail-${j}`,s));
  });
  design.art?.specimen.forEach((s,i)=>values.set(`specimen-${i}`,s));
  input.fonts.forEach((font,i)=>{values.set(`font-${i}-family`,font.family);values.set(`font-${i}-role`,font.role);});
  input.colours.forEach((colour,i)=>{
    values.set(`colour-${i}-name`,colour.name);values.set(`colour-${i}-value`,colour.hex);values.set(`colour-${i}-role`,colour.role);
  });
  input.applications.forEach((app,i)=>{
    values.set(`application-${app.layout??i}-title`,app.title);values.set(`application-${app.layout??i}-purpose`,app.purpose);
  });
  return values;
}

export async function compileNativeCase(input:StudioExportInput){
  check(input.publication===3);
  const copyContext={brandName:input.name,brief:input.story,purpose:"case-study" as const};
  const design=readDesignNotes(input.design,input);check(design.version===2&&design.layout&&design.art);
  const copy=caseTextSources({...input,design});
  const resources:PublicationResource[]=[],assets=new Map<string,Uint8Array>();
  async function image(id:string,kind:PublicationResource["kind"],bytes:Uint8Array){
    check(!assets.has(id));
    const info=await sharp(bytes,{limitInputPixels:16777216,failOn:"warning"}).metadata();
    check((info.format==="png"||info.format==="jpeg")&&info.width&&info.height,"native_image_format");
    resources.push({id,kind,digest:resourceDigest(bytes),mime:info.format==="png"?"image/png":"image/jpeg",width:info.width,height:info.height});
    assets.set(id,bytes);
  }
  await image("master","master",input.logo);
  await image("board","board",input.board.image);
  if(design.layout.pages.some(page=>page.nodes.some(node=>node.type==="image"&&node.source==="mark"))){
    check(input.mark,"native_approved_mark_missing");assertStudioMaster(input.mark);
    // This is a deterministic format conversion of the supplied approved SVG,
    // never a traced, regenerated or inferred secondary mark.
    await image("mark","mark",await sharp(Buffer.from(input.mark),{limitInputPixels:16777216,failOn:"warning"}).png().toBuffer());
  }
  for(const [i,a] of input.applications.entries())await image(`application-${a.layout??i}`,"application",a.image);
  for(const [i,m] of input.media.entries())await image(`visual-${i}`,input.casePhotos&&i>=2&&i<5?"application":"visual",m.image);
  const sourceDigest=hash({version:1,name:input.name,story:input.story,core:input.core,fonts:input.fonts,colours:input.colours,
    guideRules:input.guideRules,namingCulture:input.namingCulture,design,casePhotos:input.casePhotos,
    svg:resourceDigest(Buffer.from(input.svg)),mark:input.mark===undefined?undefined:resourceDigest(Buffer.from(input.mark)),
    board:{title:input.board.title,story:input.board.story},
    applications:input.applications.map((a,i)=>({index:a.layout??i,title:a.title,purpose:a.purpose})),
    media:input.media.map(m=>m.purpose),resources});
  const fonts=input.fonts.map((f,i)=>{
    check(typeof f.weight==="number"&&Number.isInteger(f.weight),"native_approved_font_weight_required");
    return {id:`font-${i}`,family:f.family,weight:f.weight,role:f.role};
  });
  const colours=[...new Set(input.colours.map(c=>c.hex.toUpperCase()))];
  const colour=(i:number)=>{check(input.colours[i],"native_colour_reference");return input.colours[i].hex.toUpperCase();};
  const usedText=new Set<string>(),full=new Set<string>();let master=false;
  const pages=design.layout.pages.map((page,i)=>{
    const nodes=page.nodes.map((n,j):PublicationNode=>{
      const id=`layer-${j+1}`,box={x:n.x*W/1000,y:n.y*H/1000,width:n.width*W/1000,height:n.height*H/1000};
      if(n.type==="field")return {id,type:"rect",...box,fill:colour(n.colour)};
      if(n.type==="image"){
        check(assets.has(n.source),"native_image_reference");
        if(n.source==="master"&&n.wordmarkRole!=="graphic")master=true;
        return {id,type:"image",...box,asset:n.source,fit:n.fit,focusX:n.focusX/1000,focusY:n.focusY/1000,
          ...(n.wordmarkRole===undefined||n.wordmarkRole==="none"?{}:{wordmarkRole:n.wordmarkRole}),
          ...(n.wordmarkRole==="graphic"&&n.opacity!==undefined?{opacity:n.opacity/1000}:{})};
      }
      const text=copy.get(n.source);check(text&&fonts[n.font],"native_text_reference");usedText.add(n.source);
      return {id,type:"text",...box,text,font:fonts[n.font].id,size:n.size*W/1000,lineHeight:n.lineHeight*W/1000,
        fill:colour(n.colour),align:n.align};
    });
    const title=page.title?copy.get(page.title):"";check(title!==undefined,"native_page_title_reference");
    if(page.full)full.add(page.subject);
    return {id:`page-${String(i+1).padStart(2,"0")}`,kind:page.kind,title,background:colour(page.background),nodes,
      ...(page.subject?{subject:page.subject,full:page.full}:{})};
  });
  check(master,"native_master_missing");
  // Page count and geometry remain free. Required explanation and approved
  // application evidence still have to survive into the finished document.
  for(const [i,essay] of design.essays.entries())if(!["idea","variation","experience"].includes(essay.kind))
    check(usedText.has(`essay-${i}-title`)||usedText.has(`essay-${i}-body`),"native_system_coverage");
  for(const [i,app] of input.applications.entries()){
    check(full.has(`application-${app.layout??i}`)||(input.casePhotos&&full.has(`visual-${i+2}`)),"native_application_coverage");
  }
  if(input.casePhotos){
    const roles=["cover","core","application","application","application",...(input.media.length>5?["story","feature"]:[])];
    check(input.media.length===5||input.media.length===7,"native_shoot_inventory");
    roles.forEach((kind,i)=>check(pages.some(p=>p.kind===kind&&p.subject===`visual-${i}`&&p.full),"native_shoot_coverage"));
    check(pages.every(p=>!p.subject||["master","mark","board"].includes(p.subject)||/^visual-\d+$/.test(p.subject)),"native_primary_photo_required");
  }else{
    input.media.forEach((_,i)=>check(full.has(`visual-${i}`),"native_visual_coverage"));
    input.applications.forEach((a,i)=>check(pages.some(p=>p.kind==="application"&&p.subject===`application-${a.layout??i}`&&p.full),"native_application_coverage"));
  }
  const document:PublicationDocument={version:1,publication:3,title:input.name,width:W,height:H,sourceDigest,colours,fonts,resources,pages};
  validatePublication(document,assets,copyContext);
  return {document,assets:assets as PublicationAssets};
}

export async function buildNativeCase(input:StudioExportInput,replay?:{document:PublicationDocument;fontAssets:PublicationFontAssets}){
  const compiled=await compileNativeCase(input);
  const copyContext={brandName:input.name,brief:input.story,purpose:"case-study" as const};
  let document=compiled.document;
  if(replay){
    validatePublication(replay.document,compiled.assets,copyContext);
    // An archive pins original approved font bytes. Every other source and
    // placement must recompile identically from the authenticated manuscript.
    const unpinned={...replay.document,fonts:stripControlledPublicationFallbacks(replay.document.fonts)};
    check(publicationBytes(unpinned).equals(publicationBytes(document)),"native_document_changed");
    check(replay.document.fonts.every(f=>f.sources?.length),"native_font_sources_missing");
    document=replay.document;
  }else document=await approvePublicationFallbacks(document,undefined,copyContext);
  const rendered=await renderPublication(document,compiled.assets,replay?.fontAssets,copyContext);
  document=rendered.document;
  const resources=new Map(document.resources.map(r=>[r.id,r]));
  const spreads=document.pages.map((page,i):MobileSpread=>{
    const text=publicationText(page),title=page.title;
    const copy=title&&text.startsWith(title+"\n\n")?text.slice(title.length+2):text===title?"":text;
    const primary=page.subject?resources.get(page.subject)!:undefined;
    const evidence=primary&&!['master','mark','board'].includes(primary.kind)?primary:undefined;
    const reading={publication:true as const,edition:3 as const,page:resourceDigest(rendered.pages[i]),ground:page.background,title,copy,
      ...(evidence?{image:evidence.digest,full:page.full}:{} )};
    if(page.kind==="colour"||page.kind==="type")return {...reading,kind:page.kind,start:0};
    if(["cover","application","media","feature"].includes(page.kind)){
      if(primary&&(primary.kind==="master"||primary.kind==="mark")&&page.kind==="cover")return {...reading,kind:"logo"};
      check(evidence,"native_primary_image_missing");
      return {...reading,image:evidence.digest,kind:page.kind as "cover"|"application"|"media"|"feature"};
    }
    return {...reading,kind:page.kind as "story"|"logo"|"core"};
  });
  return {document,rendered,spreads};
}
