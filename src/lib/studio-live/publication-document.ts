// Canonical, public source for an editable edition. No model instructions,
// URLs or filesystem paths belong in this document. Bytes are supplied by the
// worker from its existing immutable assets, never fetched by the renderer.
import {createHash} from "node:crypto";
import {assertPublicCopy,privateStudioText} from "./publication";
import type {PublicationCopyContext} from "./publication-copy";
import {approvedFontFallbackFamily} from "../identity-engine/font-fallback";

export type PublicationBox={x:number;y:number;width:number;height:number};
export type PublicationFontSource={digest:string;format:"truetype"|"opentype"|"woff2";licence:"OFL-1.1"|"Apache-2.0"};
export type PublicationFont={id:string;family:string;weight:number;role:string;sources?:PublicationFontSource[];fallback?:string;
  fallbackPolicy?:"class-matched-v1"};
export type PublicationFallbackGlyph={text:string;reason:"missing-glyph"|"unsupported-shaping"};
export type PublicationResource={
  id:string;kind:"master"|"mark"|"application"|"visual"|"board"|"graphic";
  digest:string;mime:"image/png"|"image/jpeg";width:number;height:number;
};
type Layer={id:string};
export type PublicationText=Layer&PublicationBox&{
  type:"text";text:string;font:string;size:number;lineHeight:number;fill:string;
  align:"left"|"center"|"right";
};
export type PublicationImage=Layer&PublicationBox&{
  type:"image";asset:string;fit:"contain"|"cover";focusX:number;focusY:number;
  /** Omitted legacy wordmark placements remain official without source mutation. */
  wordmarkRole?:"official"|"graphic";
  /** Graphic toning keeps the exact approved source pixels and proportions. */
  opacity?:number;
};
export type PublicationRectangle=Layer&PublicationBox&{type:"rect";fill:string};
/** An existing approved vector detail, never model-authored ornament. */
export type PublicationPath=Layer&{type:"path";d:string;fill:string};
export type PublicationGroup=Layer&{
  type:"group";matrix:[number,number,number,number,number,number];
  clip?:PublicationBox;children:PublicationNode[];
};
export type PublicationNode=PublicationText|PublicationImage|PublicationRectangle|PublicationPath|PublicationGroup;
export type PublicationPage={
  id:string;kind:"cover"|"story"|"logo"|"colour"|"type"|"core"|"application"|"media"|"feature";
  title:string;background:string;nodes:PublicationNode[];
  /** Main evidence only. Incidental detail crops do not satisfy full coverage. */
  subject?:string;full?:boolean;
};
export type PublicationDocument={
  version:1;publication:3;title:string;width:number;height:number;
  /** Binds this composition to the exact approved export inputs. */
  sourceDigest:string;colours:string[];fonts:PublicationFont[];
  resources:PublicationResource[];pages:PublicationPage[];
};
export type PublicationAssets=ReadonlyMap<string,Uint8Array>;
/** Optional explicit font bytes, keyed by digest; no paths or network lookups. */
export type PublicationFontAssets=ReadonlyMap<string,Uint8Array>;
export type PublicationFile={name:string;data:Uint8Array|string};
export type PublicationFontProof={
  id:string;family:string;weight:number;embedded:true;
  files:{name:string;digest:string}[];
  /** Present only when this explicitly approved fallback actually paints text. */
  fallbackFor?:{font:string;graphemes:PublicationFallbackGlyph[]};
};
export type RenderedPublication={
  document:PublicationDocument;digest:string;pdf:Uint8Array;pages:Uint8Array[];
  /** Portable SVGs with native text, exact fonts, and original image bytes. */
  sources:PublicationFile[];fonts:PublicationFontProof[];
};

const hex=/^#[a-f\d]{6}$/i,digest=/^[a-f\d]{64}$/,identifier=/^[a-z][a-z0-9-]{0,79}$/;
const kinds=["cover","story","logo","colour","type","core","application","media","feature"];
function check(value:unknown,code="invalid_publication_document"):asserts value{if(!value)throw Error(code);}
function exact(value:unknown,keys:string[]):value is Record<string,unknown>{
  return !!value&&typeof value==="object"&&!Array.isArray(value)&&
    Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
}
const finite=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n);
const integer=(n:unknown,min:number,max:number):n is number=>finite(n)&&Number.isInteger(n)&&n>=min&&n<=max;
function words(value:unknown,max:number,empty=false):value is string{
  return typeof value==="string"&&(empty||!!value.trim())&&value.length<=max&&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\u007f]/u.test(value)&&!privateStudioText(value);
}
function box(v:Record<string,unknown>,width:number,height:number){
  check(["x","y","width","height"].every(k=>finite(v[k]))&&
    (v.width as number)>0&&(v.height as number)>0&&
    (v.width as number)<=width*4&&(v.height as number)<=height*4&&
    Math.abs(v.x as number)<=width*4&&Math.abs(v.y as number)<=height*4);
}
function canonical(value:unknown):unknown{
  if(Array.isArray(value))return value.map(canonical);
  if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value)
    .sort(([a],[b])=>a.localeCompare(b,"en")).map(([k,v])=>[k,canonical(v)]));
  return value;
}
export const publicationBytes=(document:PublicationDocument)=>Buffer.from(JSON.stringify(canonical(document),null,2));
export const publicationDigest=(document:PublicationDocument)=>createHash("sha256").update(publicationBytes(document)).digest("hex");
export const resourceDigest=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");

export function publicationWordmarkRole(node:PublicationImage,resource:PublicationResource){
  return resource.kind==="master"||resource.kind==="mark"?node.wordmarkRole??"official":undefined;
}
export type PublicationWordmarkPlacement={page:string;layer:string;asset:string;role:"official"|"graphic";opacity:number};
export function publicationWordmarkPlacements(document:PublicationDocument):PublicationWordmarkPlacement[]{
  const resources=new Map(document.resources.map(resource=>[resource.id,resource])),placements:PublicationWordmarkPlacement[]=[];
  for(const page of document.pages){
    const visit=(nodes:PublicationNode[])=>{for(const node of nodes){
      if(node.type==="group")visit(node.children);
      else if(node.type==="image"){
        const role=publicationWordmarkRole(node,resources.get(node.asset)!);
        if(role)placements.push({page:page.id,layer:node.id,asset:node.asset,role,opacity:node.opacity??1});
      }
    }};visit(page.nodes);
  }
  return placements;
}

/** One explicit, matching-weight fallback per primary; never an OS font stack. */
export function controlledPublicationFallback(primary:PublicationFont):PublicationFont{
  return {id:primary.id+"-fallback",family:approvedFontFallbackFamily(primary.family),weight:primary.weight,role:primary.role+" fallback"};
}
export function publicationFallbackLinks(fonts:PublicationFont[]){
  const byId=new Map(fonts.map(font=>[font.id,font])),links=new Map<string,string>();
  check(byId.size===fonts.length,"publication_fallback_invalid");
  for(const primary of fonts){
    check(primary.fallbackPolicy===undefined||(primary.fallbackPolicy==="class-matched-v1"&&!!primary.fallback),"publication_fallback_invalid");
    if(primary.fallback===undefined)continue;
    const fallback=byId.get(primary.fallback),expected=controlledPublicationFallback(primary);
    // Existing pinned documents keep their earlier, explicitly recorded Sans
    // fallback. New links carry the class-aware policy; replay never upgrades it.
    if(primary.fallbackPolicy===undefined)expected.family="Noto Sans";
    check(fallback&&fallback.id===expected.id&&fallback.family===expected.family&&fallback.weight===expected.weight&&
      fallback.role===expected.role&&fallback.sources?.length&&!fallback.fallback&&!fallback.fallbackPolicy&&!links.has(fallback.id),"publication_fallback_invalid");
    links.set(fallback.id,primary.id);
  }
  check(fonts.length-links.size<=8,"publication_fallback_invalid");
  return links;
}
/** Compiler equivalence may remove only this controlled metadata and exact pins. */
export function stripControlledPublicationFallbacks(fonts:PublicationFont[]):PublicationFont[]{
  const links=publicationFallbackLinks(fonts);
  return fonts.filter(font=>!links.has(font.id)).map(({sources:_,fallback:__,fallbackPolicy:___,...primary})=>primary);
}

export function publicationText(page:PublicationPage){
  const values:string[]=[];
  const visit=(nodes:PublicationNode[])=>{for(const node of nodes){
    if(node.type==="text")values.push(node.text);
    else if(node.type==="group")visit(node.children);
  }};
  visit(page.nodes);
  return values.join("\n\n");
}

export function validatePublication(raw:unknown,assets?:PublicationAssets,context?:PublicationCopyContext):PublicationDocument{
  // Imported copy is not evidence of an approved brand name. Callers supply
  // trusted context explicitly; a generated title cannot whitelist itself.
  // Native editions default to case studies. Other renderer uses require a
  // trusted runtime purpose; imported JSON cannot grant itself an exemption.
  const copyContext:PublicationCopyContext={...context,purpose:context?.purpose??"case-study"};
  if(raw&&typeof raw==="object"&&"title" in raw&&typeof raw.title==="string")assertPublicCopy(raw.title,{},copyContext);
  check(exact(raw,["version","publication","title","width","height","sourceDigest","colours","fonts","resources","pages"])&&
    raw.version===1&&raw.publication===3&&words(raw.title,200)&&integer(raw.width,300,4000)&&integer(raw.height,300,4000)&&
    typeof raw.sourceDigest==="string"&&digest.test(raw.sourceDigest));
  const width=raw.width,height=raw.height;
  check(Array.isArray(raw.colours)&&raw.colours.length>0&&raw.colours.length<=16&&
    raw.colours.every(c=>typeof c==="string"&&hex.test(c))&&new Set(raw.colours.map(c=>c.toLowerCase())).size===raw.colours.length);
  const colours=new Set(raw.colours.map(c=>c.toLowerCase()));
  const colour=(s:unknown)=>typeof s==="string"&&colours.has(s.toLowerCase());
  check(Array.isArray(raw.fonts)&&raw.fonts.length>0&&raw.fonts.length<=16);
  const fontIds=new Set<string>();
  for(const f of raw.fonts){
    check(exact(f,["id","family","weight","role",...(f&&typeof f==="object"&&"sources" in f?["sources"]:[]),...(f&&typeof f==="object"&&"fallback" in f?["fallback"]:[]),...(f&&typeof f==="object"&&"fallbackPolicy" in f?["fallbackPolicy"]:[])])&&typeof f.id==="string"&&identifier.test(f.id)&&!fontIds.has(f.id)&&
      words(f.family,150)&&words(f.role,80)&&integer(f.weight,100,1000));
    if(f.fallback!==undefined)check(typeof f.fallback==="string"&&identifier.test(f.fallback),"publication_fallback_invalid");
    if(f.fallbackPolicy!==undefined)check(f.fallbackPolicy==="class-matched-v1"&&typeof f.fallback==="string","publication_fallback_invalid");
    if(f.sources!==undefined)check(Array.isArray(f.sources)&&f.sources.length>0&&f.sources.length<=8&&f.sources.every(s=>
      exact(s,["digest","format","licence"])&&typeof s.digest==="string"&&digest.test(s.digest)&&
      ["truetype","opentype","woff2"].includes(s.format as string)&&["OFL-1.1","Apache-2.0"].includes(s.licence as string))&&
      new Set(f.sources.map(s=>(s as PublicationFontSource).digest)).size===f.sources.length);
    fontIds.add(f.id);
  }
  const fallbackLinks=publicationFallbackLinks(raw.fonts as PublicationFont[]);
  check(Array.isArray(raw.resources)&&raw.resources.length>0&&raw.resources.length<=64);
  const resources=new Map<string,PublicationResource>();
  for(const r of raw.resources){
    check(exact(r,["id","kind","digest","mime","width","height"])&&typeof r.id==="string"&&identifier.test(r.id)&&
      !resources.has(r.id)&&["master","mark","application","visual","board","graphic"].includes(r.kind as string)&&
      typeof r.digest==="string"&&digest.test(r.digest)&&(r.mime==="image/png"||r.mime==="image/jpeg")&&
      integer(r.width,1,16000)&&integer(r.height,1,16000)&&r.width*r.height<=16777216);
    resources.set(r.id,r as PublicationResource);
    if(assets){const bytes=assets.get(r.id);check(bytes&&resourceDigest(bytes)===r.digest,"publication_asset_changed");}
  }
  check([...resources.values()].some(r=>r.kind==="master"));
  if(assets)check(assets.size===resources.size,"publication_asset_inventory");
  check(Array.isArray(raw.pages)&&raw.pages.length>0&&raw.pages.length<=32);
  const pageIds=new Set<string>();let count=0,officialMasters=0;
  for(const p of raw.pages){
    if(p&&typeof p==="object"&&typeof p.title==="string")
      assertPublicCopy(p.title,{...(typeof p.id==="string"&&identifier.test(p.id)?{pageId:p.id}:{})},copyContext);
    check(exact(p,["id","kind","title","background","nodes",...("subject" in p?["subject"]:[]),...("full" in p?["full"]:[])])&&
      typeof p.id==="string"&&identifier.test(p.id)&&!pageIds.has(p.id)&&kinds.includes(p.kind as string)&&
      words(p.title,150,true)&&colour(p.background)&&Array.isArray(p.nodes)&&p.nodes.length>0);
    pageIds.add(p.id);
    if(p.subject!==undefined)check(typeof p.subject==="string"&&resources.has(p.subject));
    if(p.full!==undefined)check(typeof p.full==="boolean"&&p.subject!==undefined);
    const nodeIds=new Set<string>(),complete=new Set<string>();
    function visit(nodes:unknown[],depth:number){
      check(depth<=4&&nodes.length<=100);
      for(const n of nodes){
        check(n&&typeof n==="object"&&!Array.isArray(n));const v=n as Record<string,unknown>;
        check(++count<=2000&&typeof v.id==="string"&&identifier.test(v.id)&&!nodeIds.has(v.id));nodeIds.add(v.id);
        if(v.type==="group"){
          check(exact(v,["id","type","matrix","children",...("clip" in v?["clip"]:[])])&&Array.isArray(v.matrix)&&
            v.matrix.length===6&&v.matrix.every(finite)&&Array.isArray(v.children)&&v.children.length>0);
          const [a,b,c,d,e,f]=v.matrix;
          // Uniform scale and rotation only: an ancestor cannot distort a master.
          check(Math.abs(a-d)<1e-8&&Math.abs(b+c)<1e-8&&Math.hypot(a,b)>=.01&&Math.hypot(a,b)<=10&&
            Math.abs(e)<=width*4&&Math.abs(f)<=height*4);
          if(v.clip!==undefined){check(exact(v.clip,["x","y","width","height"]));box(v.clip,width,height);}
          visit(v.children,depth+1);continue;
        }
        if(v.type==="path"){
          check(exact(v,["id","type","d","fill"])&&typeof v.d==="string"&&v.d.length>0&&v.d.length<=12000&&
            /^[MLCZmlcz\d\s,.+eE-]+$/.test(v.d)&&colour(v.fill));
          const values=v.d.match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g)??[];
          check(values.length<=2000&&values.every(s=>Number.isFinite(Number(s))&&Math.abs(Number(s))<=Math.max(width,height)*8));
          continue;
        }
        box(v,width,height);
        if(v.type==="rect"){
          check(exact(v,["id","type","x","y","width","height","fill"])&&colour(v.fill));
        }else if(v.type==="image"){
          check(exact(v,["id","type","x","y","width","height","asset","fit","focusX","focusY",...("wordmarkRole" in v?["wordmarkRole"]:[]),...("opacity" in v?["opacity"]:[])])&&
            typeof v.asset==="string"&&resources.has(v.asset)&&(v.fit==="contain"||v.fit==="cover")&&
            finite(v.focusX)&&v.focusX>=0&&v.focusX<=1&&finite(v.focusY)&&v.focusY>=0&&v.focusY<=1);
          const resource=resources.get(v.asset)!;
          const wordmark=resource.kind==="master"||resource.kind==="mark",role=v.wordmarkRole??"official";
          if(v.wordmarkRole!==undefined)check(wordmark&&(role==="official"||role==="graphic"),"publication_wordmark_role_invalid");
          if(v.opacity!==undefined)check(wordmark&&role==="graphic"&&finite(v.opacity)&&v.opacity>=0&&v.opacity<=1,"publication_wordmark_role_invalid");
          if(wordmark&&role==="official"){
            check(v.fit==="contain","publication_master_distorted");
            if(resource.kind==="master")officialMasters++;
          }
          if(v.fit==="contain"&&depth===0&&(v.x as number)>=0&&(v.y as number)>=0&&
            (v.x as number)+(v.width as number)<=width&&(v.y as number)+(v.height as number)<=height&&(!wordmark||role==="official"))complete.add(v.asset);
        }else if(v.type==="text"){
          if(typeof v.text==="string")assertPublicCopy(v.text,{pageId:p.id as string,layerId:v.id as string},copyContext);
          check(exact(v,["id","type","x","y","width","height","text","font","size","lineHeight","fill","align"])&&
            words(v.text,6000)&&typeof v.font==="string"&&fontIds.has(v.font)&&!fallbackLinks.has(v.font)&&colour(v.fill)&&
            finite(v.size)&&v.size>=8&&v.size<=600&&finite(v.lineHeight)&&v.lineHeight>=v.size*.75&&v.lineHeight<=v.size*4&&
            ["left","center","right"].includes(v.align as string));
        }else check(false);
      }
    }
    visit(p.nodes,0);
    if(p.full)check(complete.has(p.subject as string),"publication_incomplete_subject");
  }
  check(officialMasters>0,"publication_official_master_missing");
  return raw as unknown as PublicationDocument;
}
