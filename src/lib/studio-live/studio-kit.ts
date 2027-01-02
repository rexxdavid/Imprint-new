import {createHash} from "node:crypto";
import {productionPaths} from "./production-artwork";
import {crc32} from "../identity-engine/logo-case-zip";
import {validCulture} from "../naming-culture";
import {assertStudioMaster} from "./master";
import {assertPublicCopy,deliveryCopyIssue,privateStudioCopy,validMarkUse} from "./publication";
import type {StudioExportInput} from "./studio-export";
import {caseLength} from "./sequence-legacy";
import {validateDirection} from "./case-sequence";
import {readDesignNotes} from "./case-notes";
import {publicationBytes,publicationDigest,publicationFallbackLinks,publicationWordmarkPlacements,validatePublication,
  type PublicationDocument,type PublicationFontProof,type PublicationWordmarkPlacement,type RenderedPublication} from "./publication-document";

const number=(n:number)=>String(n).padStart(2,"0");
const decoder=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true});
function check(test:unknown):asserts test{
  if(!test)throw Error("invalid_studio_kit");
}

// This is deliberately limited to the exact, uncompressed ZIP32 format
// produced by caseZip. Never extract a client-supplied path to disk.
function storedFiles(kit:Uint8Array){
  const zip=Buffer.from(kit.buffer,kit.byteOffset,kit.byteLength),tail=zip.length-22;
  check(tail>0&&zip.readUInt32LE(tail)===0x06054b50&&zip.readUInt32LE(tail+4)===0&&zip.readUInt16LE(tail+20)===0);
  const count=zip.readUInt16LE(tail+10),start=zip.readUInt32LE(tail+16);
  check(count>0&&count<65535&&zip.readUInt16LE(tail+8)===count&&start+zip.readUInt32LE(tail+12)===tail);
  const files=new Map<string,Buffer>();
  let pos=0,central=start;
  for(let n=0;n<count;n++){
    check(pos+30<=start&&central+46<=tail&&zip.readUInt32LE(pos)===0x04034b50&&
      zip.readUInt16LE(pos+4)===20&&zip.readUInt16LE(pos+6)===0x0800&&zip.readUInt16LE(pos+8)===0&&
      zip.readUInt32LE(pos+10)===0x00210000&&zip.readUInt16LE(pos+28)===0&&
      zip.readUInt32LE(central)===0x02014b50&&zip.readUInt16LE(central+4)===20&&
      zip.readUInt32LE(central+42)===pos&&zip.subarray(central+30,central+42).every(x=>x===0)&&
      zip.subarray(pos+4,pos+28).equals(zip.subarray(central+6,central+30)));
    const size=zip.readUInt32LE(pos+18),length=zip.readUInt16LE(pos+26),offset=pos+30+length,end=offset+size;
    check(size>0&&size===zip.readUInt32LE(pos+22)&&end<=start&&length>0&&central+46+length<=tail);
    const path=zip.subarray(pos+30,offset),name=decoder.decode(path);
    check(!files.has(name)&&zip.subarray(central+46,central+46+length).equals(path));
    const data=zip.subarray(offset,end);
    check(crc32(data)===zip.readUInt32LE(pos+14));
    files.set(name,data);
    pos=end;central+=46+length;
  }
  check(pos===start&&central===tail);
  return files;
}

type Manifest=Pick<StudioExportInput,"name"|"story"|"core"|"fonts"|"colours"|"guideRules"|"namingCulture"|"casePhotos"|"publication">&{
  direction:{title:string;story:string};
  caseDirection?:StudioExportInput["direction"];
  design?:StudioExportInput["design"];
  edition?:{count:number;digest:number[]};
  applications:{title:string;purpose:string;inUse:string;layoutSketch:string;layout?:number}[];
  visuals:{purpose:string}[];
  layoutNote:string;
  productionCount?:number;
  native?:NativePublicationRecord;
};

// Native editions retain a portable source inventory. Hash bytes remain an
// array in the public manifest, just like the existing edition proof.
export type NativePublicationRecord={
  version:1;document:number[];
  sources:{name:string;digest:number[]}[];
  fonts:(Omit<PublicationFontProof,"files">&{files:{name:string;digest:number[]}[]})[];
  /** New editions record every role; older archives retain implicit official roles. */
  wordmarks?:PublicationWordmarkPlacement[];
};
const hashBytes=(bytes:Uint8Array|string)=>Array.from(createHash("sha256").update(bytes).digest());
const hashArray=(value:unknown):value is number[]=>Array.isArray(value)&&value.length===32&&
  value.every(n=>Number.isInteger(n)&&n>=0&&n<=255);
const sameHash=(bytes:Uint8Array|string,expected:number[])=>hashBytes(bytes).every((n,i)=>n===expected[i]);
const sourcePath=(name:string)=>name.length<220&&/^(?:Pages\/\d{2}-[a-z][a-z0-9-]{0,79}\.svg|Fonts\/[a-z0-9-]+\/(?:[a-z0-9-]+-\d{3,4}-[a-f0-9]{16}\.(?:woff2|ttf|otf)|LICENSE\.txt))$/.test(name);
export function nativePublicationRecord(rendered:RenderedPublication,recordWordmarks=true):NativePublicationRecord{
  check(rendered.digest===publicationDigest(rendered.document));
  return {version:1,document:hashBytes(publicationBytes(rendered.document)),
    sources:rendered.sources.map(({name,data})=>({name,digest:hashBytes(data)})),
    fonts:rendered.fonts.map(({id,family,weight,embedded,files,fallbackFor})=>({id,family,weight,embedded,
      ...(fallbackFor?{fallbackFor}:{}),
      files:files.map(({name,digest})=>({name,digest:Array.from(Buffer.from(digest,"hex"))}))})),
    ...(recordWordmarks?{wordmarks:publicationWordmarkPlacements(rendered.document)}:{})};
}
function validFallbackProof(value:PublicationFontProof["fallbackFor"]){
  return value===undefined||!!value&&keys(value,["font","graphemes"])&&text(value.font,80)&&
    Array.isArray(value.graphemes)&&value.graphemes.length>0&&value.graphemes.length<=8192&&
    value.graphemes.every(g=>g&&keys(g,["text","reason"])&&text(g.text,200)&&
      (g.text==="₦"||/^[\p{Script=Latin}\p{Mark}]+$/u.test(g.text))&&
      (g.reason==="missing-glyph"||g.reason==="unsupported-shaping"))&&
    new Set(value.graphemes.map(g=>g.text)).size===value.graphemes.length;
}
function validNativeRecord(record:NativePublicationRecord|undefined){
  // At most 32 pages and 16 declared cuts with eight portions plus a licence.
  return !!record&&keys(record,["version","document","sources","fonts",...(record.wordmarks===undefined?[]:["wordmarks"])])&&record.version===1&&hashArray(record.document)&&
    (record.wordmarks===undefined||Array.isArray(record.wordmarks)&&record.wordmarks.length>0&&record.wordmarks.length<=2000&&
      record.wordmarks.every(mark=>mark&&keys(mark,["page","layer","asset","role","opacity"])&&text(mark.page,80)&&
        text(mark.layer,80)&&text(mark.asset,80)&&(mark.role==="official"||mark.role==="graphic")&&
        typeof mark.opacity==="number"&&Number.isFinite(mark.opacity)&&mark.opacity>=0&&mark.opacity<=1))&&
    Array.isArray(record.sources)&&record.sources.length>0&&record.sources.length<=176&&
    record.sources.every(s=>s&&keys(s,["name","digest"])&&typeof s.name==="string"&&sourcePath(s.name)&&hashArray(s.digest))&&
    new Set(record.sources.map(s=>s.name)).size===record.sources.length&&
    Array.isArray(record.fonts)&&record.fonts.length<=16&&record.fonts.every(f=>f&&keys(f,["id","family","weight","embedded","files",
      ...(f.fallbackFor===undefined?[]:["fallbackFor"])])&&validFallbackProof(f.fallbackFor)&&
      text(f.id,80)&&text(f.family,150)&&Number.isInteger(f.weight)&&f.weight>=100&&f.weight<=1000&&f.embedded===true&&
      Array.isArray(f.files)&&f.files.length>0&&f.files.length<=8&&f.files.every(s=>s&&keys(s,["name","digest"])&&
        typeof s.name==="string"&&sourcePath(s.name)&&/\.(?:woff2|ttf|otf)$/.test(s.name)&&hashArray(s.digest)))&&
    new Set(record.fonts.map(f=>f.id)).size===record.fonts.length;
}

// Adaptive editions have no fixed page formula. Bind the page inventory to
// the public decisions, approved artwork and actual rendered files. Keep the
// digest as bytes, never as a text field that could resemble contact details.
// This is an integrity check. inspectKit independently recomposes the book
// and inspectDelivery verifies the decisions against the approved project.
export function editionProof(manifest:Omit<Manifest,"edition">,count:number,
  files:Iterable<readonly [string,Uint8Array|string]>){
  const parts=[];
  for(const [name,bytes] of files){
    if(name!=="Identity/Identity.json")parts.push([name,createHash("sha256").update(bytes).digest("hex")]);
  }
  const digest=createHash("sha256").update(JSON.stringify([manifest.publication===3?"studio-book-v3":"studio-book-v2",manifest,count,parts])).digest();
  return {count,digest:Array.from(digest)};
}

export function distinctPhotographs({media,logo,applications,board,publication}:StudioExportInput){
  const hash=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");
  const hashes=new Set(media.map(m=>hash(m.image)));
  return hashes.size===media.length&&((publication!==2&&publication!==3)||!hashes.has(hash(logo)))&&
    ![...applications,board].some(a=>hashes.has(hash(a.image)));
}

// A design essay points to its original review index even when the editor
// has chosen a different order. Every source needs exactly one position.
export function validLayouts(applications:readonly {layout?:number}[]){
  const positions=Array.from(applications,a=>a?.layout);
  return positions.every(i=>i!==undefined&&Number.isInteger(i)&&i>=0&&i<positions.length)&&
    new Set(positions).size===positions.length;
}
export const layoutNote="Each layout sketch is a concept preview for reference. Confirm dimensions with your supplier before printing.";
const keys=(value:object,expected:string[])=>Object.keys(value).length===expected.length&&expected.every(k=>Object.hasOwn(value,k));
const text=(value:string,max:number)=>typeof value==="string"&&!!value.trim()&&value.length<=max;
// Earlier editions omitted these fields. When present they describe every
// role, including a zero-share accent, and never select a substitute cut.
export function validStyleDetails(fonts:Manifest["fonts"],colours:Manifest["colours"]){
  if(fonts.some(f=>f.weight!==undefined)&&!fonts.every(({weight})=>typeof weight==="number"&&
    Number.isInteger(weight)&&weight>=100&&weight<=1000))return false;
  return !colours.some(c=>c.proportion!==undefined)||(colours.every(({proportion})=>typeof proportion==="number"&&
    Number.isInteger(proportion)&&proportion>=0&&proportion<=100)&&colours.reduce((n,c)=>n+c.proportion!,0)===100);
}
export function validGuideRules(rules:Manifest["guideRules"],hasMark:boolean){
  if(rules===undefined)return true;
  return !!rules&&keys(rules,["smallSizeUse","graphics",...(rules.markUse===undefined?[]:["markUse"])])&&
    (rules.markUse===undefined||hasMark&&validMarkUse(rules.markUse))&&
    (hasMark?["use_icon","review_icon"]:["icon_required","unavailable"]).includes(rules.smallSizeUse)&&
    Array.isArray(rules.graphics)&&rules.graphics.every(g=>g&&keys(g,["device","role","variation","limit"])&&
      text(g.device,160)&&text(g.role,130)&&text(g.variation,130)&&text(g.limit,130))&&
    new Set(rules.graphics.map(g=>g.device)).size===rules.graphics.length&&!deliveryCopyIssue(rules);
}
function parseManifest(bytes:Buffer){
  const source=decoder.decode(bytes);
  const m=JSON.parse(source) as Manifest;
  // The writer always emits pretty-printed UTF-8. Reject duplicate JSON keys,
  // extra fields and malformed values before deriving the expected inventory.
  check(JSON.stringify(m,null,2)===source&&!privateStudioCopy(m.publication===3?{...m,native:undefined}:m)&&
    keys(m,["name","story","core","fonts","colours","direction","applications","layoutNote","visuals",
      ...(m.casePhotos===true?["casePhotos"]:[]),...(m.guideRules===undefined?[]:["guideRules"]),
      ...((m.publication===2||m.publication===3)?["publication","edition",...(m.caseDirection===undefined?[]:["caseDirection"]),
        ...(m.design===undefined?[]:["design"]),...(m.publication===3?["native"]:[])]:
        m.publication===1&&m.casePhotos?["publication"]:[]),
      ...(m.namingCulture===undefined?[]:["namingCulture"]),...(m.productionCount===undefined?[]:["productionCount"])])&&
    (m.productionCount===undefined||Number.isSafeInteger(m.productionCount)&&m.productionCount>7)&&
    (m.namingCulture===undefined||validCulture(m.namingCulture))&&
    text(m.name,150)&&text(m.story,5000)&&text(m.core,1400)&&m.layoutNote===layoutNote&&
    keys(m.direction,["title","story"])&&text(m.direction.title,100)&&text(m.direction.story,500)&&
    Array.isArray(m.fonts)&&m.fonts.length>0&&m.fonts.every(f=>keys(f,["family","role",...(f.weight===undefined?[]:["weight"])])&&text(f.family,150)&&text(f.role,150))&&
    Array.isArray(m.colours)&&m.colours.length>0&&m.colours.every(c=>keys(c,["name","role","hex",...(c.proportion===undefined?[]:["proportion"])])&&
      text(c.name,150)&&text(c.role,150)&&/^#[\da-f]{6}$/i.test(c.hex))&&
    validStyleDetails(m.fonts,m.colours)&&Array.isArray(m.applications)&&m.applications.length===3&&m.applications.every(a=>
      keys(a,["title","purpose","inUse","layoutSketch",...(m.design===undefined?[]:["layout"])])&&
      text(a.title,100)&&text(a.purpose,500))&&
    Array.isArray(m.visuals)&&(!m.casePhotos||((m.publication===2||m.publication===3)?m.visuals.length>=5:
      m.visuals.length===5||m.publication===1&&m.visuals.length===7))&&
    m.visuals.every(v=>keys(v,["purpose"])&&text(v.purpose,500)));
  if(m.publication===2||m.publication===3){
    if(m.design!==undefined)check(validLayouts(m.applications));
    const {edition}=m;
    check(edition&&keys(edition,["count","digest"])&&Number.isSafeInteger(edition.count)&&edition.count>0&&
      Array.isArray(edition.digest)&&edition.digest.length===32&&
       edition.digest.every(n=>Number.isInteger(n)&&n>=0&&n<=255)&&
       !deliveryCopyIssue({...m,name:undefined,story:undefined,design:undefined,native:undefined}));
  }
  const context={brandName:m.name,brief:m.story,purpose:"case-study" as const};
  assertPublicCopy(m.name,{source:"name"},context);
  assertPublicCopy(m.story,{source:"story"},context);
  if(m.publication===3)check(m.design?.version===2&&validNativeRecord(m.native));
  return m;
}

const png=Buffer.from("89504e470d0a1a0a","hex"),endPng=Buffer.from("0000000049454e44ae426082","hex");
function signature(name:string,bytes:Buffer){
  if(name.endsWith(".png"))check(bytes.subarray(0,8).equals(png)&&bytes.subarray(-12).equals(endPng));
  if(name.endsWith(".jpg"))check(bytes.readUInt16BE(0)===0xffd8&&bytes.readUInt16BE(bytes.length-2)===0xffd9);
}

export function readKitArchive(kit:Uint8Array,svg:string,mark:string|undefined,passages:(value:string)=>string[]){
  const files=storedFiles(kit);
  const expected=new Set<string>();
  function file(name:string){
    const bytes=files.get(name);
    check(bytes&&!expected.has(name));
    expected.add(name);
    signature(name,bytes);
    return bytes;
  }
  const image=(stem:string)=>file(stem+(files.has(stem+".png")?".png":".jpg"));
  function vector(name:string,approved:string){
    assertStudioMaster(approved);
    check(file(name).equals(Buffer.from(approved)));
  }
  vector("Identity/Logo.svg",svg);
  if(mark!==undefined)vector("Identity/Mark.svg",mark);
  const m=parseManifest(file("Identity/Identity.json"));
  check(validGuideRules(m.guideRules,!!mark));
  const logo=image("Identity/Logo");
  const board={...m.direction,image:image("Direction/Moodboard")};
  const media=m.visuals.map((v,i)=>({...v,image:image("Visuals/"+number(i+1))}));
  const applications=m.applications.map((a,i)=>{
    const stem="Applications/"+number(i+1);
    check([stem+".jpg",stem+".png"].includes(a.inUse)&&a.layoutSketch===stem+" Layout sketch.jpg");
    file(a.layoutSketch);
    return {title:a.title,purpose:a.purpose,image:file(a.inUse),...(m.design===undefined?{}:{layout:a.layout})};
  });
  const identityPages=1+Math.ceil(m.colours.length/6)+Math.ceil(m.fonts.length/4)+passages(m.core).length;
  const extraPages=m.casePhotos?0:Math.max(media.length-2,0);
  const count=m.publication===2||m.publication===3?m.edition!.count:m.publication===1?caseLength(m,passages):
    2+passages(m.story).length+identityPages+applications.length+extraPages;
  check(count<files.size);
  const pages=Array.from({length:count},(_,i)=>file("Pages/"+number(i+1)+".jpg"));
  const pdf=file("Case study.pdf"),guide=file("Brand guide.pdf");
  let native:PublicationDocument|undefined;
  if(m.publication===3){
    const record=m.native!,bytes=file("Publication/Document.json");
    native=validatePublication(JSON.parse(decoder.decode(bytes)),undefined,{brandName:m.name,brief:m.story,purpose:"case-study"});
    check(publicationBytes(native).equals(bytes)&&sameHash(bytes,record.document)&&native.pages.length===count);
    const pageNames=native.pages.map((p,i)=>"Pages/"+number(i+1)+"-"+p.id+".svg");
    check(pageNames.every((name,i)=>record.sources[i]?.name===name)&&
      record.sources.filter(s=>s.name.startsWith("Pages/")).length===count);
    for(const source of record.sources)check(sameHash(file("Publication/"+source.name),source.digest));
    const fontFiles=record.sources.filter(s=>/\.(?:woff2|ttf|otf)$/.test(s.name));
    const pinned=new Set(native.fonts.flatMap(f=>(f.sources??[]).map(s=>s.digest)));
    check(native.fonts.every(f=>f.sources?.length)&&pinned.size===new Set(fontFiles.map(f=>Buffer.from(f.digest).toString("hex"))).size&&
      fontFiles.every(f=>pinned.has(Buffer.from(f.digest).toString("hex"))));
    const used=new Map<string,Set<string>>(),graphemes=new Intl.Segmenter("und",{granularity:"grapheme"});
    let explicitWordmarkUse=false;
    const visit=(nodes:PublicationDocument["pages"][number]["nodes"])=>{for(const node of nodes){
      if(node.type==="text"){
        const values=used.get(node.font)??new Set<string>();
        for(const item of graphemes.segment(node.text.normalize("NFC")))values.add(item.segment);
        used.set(node.font,values);
      }else if(node.type==="group")visit(node.children);
      else if(node.type==="image"&&(node.wordmarkRole!==undefined||node.opacity!==undefined))explicitWordmarkUse=true;
    }};
    for(const page of native.pages)visit(page.nodes);
    check(record.wordmarks===undefined?!explicitWordmarkUse&&!native.resources.some(r=>r.kind==="mark"):
      JSON.stringify(record.wordmarks)===JSON.stringify(publicationWordmarkPlacements(native)));
    const links=publicationFallbackLinks(native.fonts),embedded=new Set(record.fonts.map(f=>f.id));
    // A text role can paint entirely in its approved fallback, or in both
    // cuts. Receipts describe actual ink; unused declared fonts stay archived.
    check([...used.keys()].every(id=>embedded.has(id)||!!native!.fonts.find(f=>f.id===id&&f.fallback&&embedded.has(f.fallback))));
    check(record.fonts.every(f=>{
      const font=native!.fonts.find(font=>font.id===f.id),primary=links.get(f.id);
      return font&&font.family===f.family&&font.weight===f.weight&&
        (primary?f.fallbackFor?.font===primary&&used.has(primary)&&
          f.fallbackFor.graphemes.every(g=>used.get(primary)!.has(g.text)):
          used.has(f.id)&&f.fallbackFor===undefined)&&
        f.files.every(part=>font.sources!.some(source=>source.digest===Buffer.from(part.digest).toString("hex"))&&
          record.sources.some(source=>source.name===part.name&&source.digest.every((n,i)=>n===part.digest[i])));
    }));
  }
  // Derive every path independently of the received file listing.
  const plan=productionPaths({svg,mark,colours:m.colours,productionCount:m.productionCount});
  check(plan.length===(m.productionCount??0));
  for(const name of plan)file(name);
  check(expected.size===files.size);
  const input:StudioExportInput={name:m.name,story:m.story,core:m.core,namingCulture:m.namingCulture,
    ...(m.casePhotos?{casePhotos:true}:{}),...(m.guideRules?{guideRules:m.guideRules}:{}),
    ...(m.publication?{publication:m.publication}:{}),
    ...(m.caseDirection===undefined?{}:{direction:m.caseDirection}),
    colours:m.colours,fonts:m.fonts,svg,mark,logo,board,applications,media,productionCount:m.productionCount};
  if(m.publication===2||m.publication===3){
    const {edition,...source}=m;
    const expected=editionProof(source,count,files).digest;
    check(edition!.digest.every((n,i)=>n===expected[i])&&(!m.casePhotos||distinctPhotographs(input)));
    check(JSON.stringify(validateDirection(m.publication===3?{...input,publication:2}:input))===JSON.stringify(m.caseDirection));
    if(m.design!==undefined){
      // Revalidate against these exact assets even for a re-packed archive
      // with freshly calculated CRCs and a new edition digest.
      input.design=readDesignNotes(m.design,input);
      check(JSON.stringify(input.design)===JSON.stringify(m.design));
    }
  }
  return {files,input,pages,pdf,guide,native,guideCount:identityPages+1+Math.ceil((m.guideRules?.graphics.length??0)/3)};
}
