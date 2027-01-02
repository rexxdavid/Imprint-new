// Server-only native publication renderer. Model output never supplies paths,
// font programs or PDF operators. The validated document describes layout;
// immutable image bytes and verified local font cuts provide the artwork.
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {create,type Font,type GlyphRun} from "fontkit";
import fontkit,{type Font as EmbeddingFont} from "@pdf-lib/fontkit";
import {
  PDFDocument,PDFHexString,PDFName,type PDFPage,type PDFFont,type PDFImage,
  beginText,endText,setFontAndSize,setTextMatrix,showText,
  pushGraphicsState,popGraphicsState,concatTransformationMatrix,setGraphicsState,
  rectangle,clip,endPath,fill,setFillingRgbColor,drawObject,
  moveTo,lineTo,appendBezierCurve,closePath,PDFOperator,PDFOperatorNames,endMarkedContent,
} from "pdf-lib";
import sharp from "sharp";
import {lookupCatalogueFont} from "../identity-engine/font-catalogue";
import {localFace} from "./studio-type";
import type {PublicationCopyContext} from "./publication-copy";
import {
  validatePublication,publicationDigest,resourceDigest,controlledPublicationFallback,publicationFallbackLinks,publicationWordmarkRole,
  type PublicationDocument,type PublicationAssets,type RenderedPublication,
  type PublicationFont,type PublicationFontProof,type PublicationText,
  type PublicationNode,type PublicationBox,type PublicationResource,type PublicationFile,
  type PublicationFontAssets,type PublicationFontSource,type PublicationFallbackGlyph,
} from "./publication-document";

type Matrix=[number,number,number,number,number,number];
type Point={x:number;y:number};
type FontPart={
  key:string;name:string;bytes:Buffer;embeddingBytes:Buffer;face:Font;transportFace:Font;
  encoder:EmbeddingFont;source:PublicationFontSource;
  pdf?:PDFFont;pdfKey?:PDFName;used:boolean;
};
type LoadedFont={choice:PublicationFont;slug:string;parts:FontPart[];fallback?:LoadedFont;
  coverage:Map<string,{part?:FontPart;reason?:PublicationFallbackGlyph["reason"]}>};
type Segment={part:FontPart;text:string;run:GlyphRun;x:number;unitScale:number;fallbackUses:PublicationFallbackGlyph[]};
type ShapedLine={text:string;segments:Segment[];advance:number;left:number;right:number;top:number;bottom:number};
type TextLine=ShapedLine&{x:number;baseline:number};
type TextLayout={lines:TextLine[];scale:number};
type ClipRegion={matrix:Matrix;box:PublicationBox};
type ImageVisibility={opaque:boolean;minimumAlpha:number;bounds?:PublicationBox;coverage?:string;blocking?:string};
type Paint={polygon:Point[];opaque:boolean;required:boolean;master:boolean;evidence:string;blocker:string};
const identity:Matrix=[1,0,0,1,0,0];
const subsets=["latin","latin-ext","vietnamese"] as const;
const graphemes=new Intl.Segmenter("und",{granularity:"grapheme"});
// Pinned, local Google WOFF2 decoder. The original font bytes remain the source;
// only their lossless sfnt transport is supplied to the PDF font embedder.
const {decompress}=require("wawoff2") as {decompress(input:Uint8Array):Promise<Uint8Array>};
const epsilon=1e-5;
const minimumMasterVisibility=.95,blockingAlpha=.85,visibilityResolution=1024;
const buffer=(bytes:Uint8Array)=>Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
const xml=(s:string)=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
  .replaceAll('"',"&quot;").replaceAll("'","&apos;");
const number=(n:number)=>String(Math.abs(n)<1e-10?0:Number(n.toFixed(8)));
const colour=(hex:string):[number,number,number]=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255) as [number,number,number];
function check(value:unknown,code:string):asserts value{if(!value)throw Error(code);}

function multiply(a:Matrix,b:Matrix):Matrix{
  return [a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],
    a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],
    a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
}
const transform=(m:Matrix,p:Point):Point=>({x:m[0]*p.x+m[2]*p.y+m[4],y:m[1]*p.x+m[3]*p.y+m[5]});
function inverse(m:Matrix):Matrix{
  const det=m[0]*m[3]-m[1]*m[2];
  check(Math.abs(det)>1e-16,"publication_invalid_transform");
  return [m[3]/det,-m[1]/det,-m[2]/det,m[0]/det,
    (m[2]*m[5]-m[3]*m[4])/det,(m[1]*m[4]-m[0]*m[5])/det];
}
const corners=(box:PublicationBox):Point[]=>[
  {x:box.x,y:box.y},{x:box.x+box.width,y:box.y},
  {x:box.x+box.width,y:box.y+box.height},{x:box.x,y:box.y+box.height},
];
function contained(points:Point[],region:ClipRegion){
  const inv=inverse(region.matrix),b=region.box;
  return points.every(point=>{
    const p=transform(inv,point);
    return p.x>=b.x-epsilon&&p.y>=b.y-epsilon&&
      p.x<=b.x+b.width+epsilon&&p.y<=b.y+b.height+epsilon;
  });
}

function polygonArea(points:Point[]){
  return points.reduce((area,p,i)=>{
    const next=points[(i+1)%points.length];return area+p.x*next.y-next.x*p.y;
  },0)/2;
}
function halfPlane(points:Point[],a:Point,b:Point,orientation:number,inside:boolean):Point[]{
  const direction=inside?orientation:-orientation;
  const distance=(p:Point)=>direction*((b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x));
  const output:Point[]=[];
  for(let i=0;i<points.length;i++){
    const from=points[i],to=points[(i+1)%points.length],d0=distance(from),d1=distance(to);
    const keepFrom=d0>=-epsilon,keepTo=d1>=-epsilon;
    if(keepFrom)output.push(from);
    if(keepFrom!==keepTo){
      const t=d0/(d0-d1);output.push({x:from.x+t*(to.x-from.x),y:from.y+t*(to.y-from.y)});
    }
  }
  return output.length>=3&&Math.abs(polygonArea(output))>epsilon?output:[];
}
function intersectPolygon(subject:Point[],mask:Point[]):Point[]{
  const orientation=polygonArea(mask)>=0?1:-1;
  let remaining=subject;
  for(let i=0;i<mask.length&&remaining.length;i++)remaining=halfPlane(remaining,mask[i],mask[(i+1)%mask.length],orientation,true);
  return remaining;
}
function subtractPolygon(subject:Point[],mask:Point[]):Point[][]{
  const orientation=polygonArea(mask)>=0?1:-1,outside:Point[][]=[];
  let remaining=subject;
  for(let i=0;i<mask.length&&remaining.length;i++){
    const a=mask[i],b=mask[(i+1)%mask.length];
    const piece=halfPlane(remaining,a,b,orientation,false);
    if(piece.length)outside.push(piece);
    remaining=halfPlane(remaining,a,b,orientation,true);
  }
  return outside;
}
function polygonsOverlap(a:Point[],b:Point[]){
  const bounds=(points:Point[])=>({x0:Math.min(...points.map(p=>p.x)),x1:Math.max(...points.map(p=>p.x)),
    y0:Math.min(...points.map(p=>p.y)),y1:Math.max(...points.map(p=>p.y))});
  const aa=bounds(a),bb=bounds(b);
  return aa.x0<bb.x1&&bb.x0<aa.x1&&aa.y0<bb.y1&&bb.y0<aa.y1;
}

// A master must retain 95% of its painted ink, rather than an arbitrary sliver
// of its transparent bounding box. Photographs may keep intentional overlays.
// Exact convex subtraction bounds the cheap geometry check; bounded alpha
// masks account for nonrectangular paths, glyphs and nearly opaque pixels.
async function checkEvidenceVisibility(document:PublicationDocument,images:Map<string,ImageVisibility>,layouts:Map<string,TextLayout>){
  const resources=new Map(document.resources.map(resource=>[resource.id,resource]));
  const pageClip=corners({x:0,y:0,width:document.width,height:document.height});
  for(const page of document.pages){
    const paints:Paint[]=[];
    let clipIndex=0;
    const wrap=(content:string,matrix:Matrix,clips:Point[][])=>{
      if(!content)return "";
      let body=`<g transform="matrix(${matrix.map(number).join(" ")})">${content}</g>`;
      const defs:string[]=[];
      for(const polygon of clips){
        const id="visibility-"+clipIndex++;
        defs.push(`<clipPath id="${id}"><polygon points="${polygon.map(p=>number(p.x)+","+number(p.y)).join(" ")}"/></clipPath>`);
        body=`<g clip-path="url(#${id})">${body}</g>`;
      }
      return "<defs>"+defs.join("")+"</defs>"+body;
    };
    const rect=(box:PublicationBox)=>`<rect x="${number(box.x)}" y="${number(box.y)}" width="${number(box.width)}" height="${number(box.height)}" fill="white"/>`;
    const image=(box:PublicationBox,uri:string)=>`<image x="${number(box.x)}" y="${number(box.y)}" width="${number(box.width)}" height="${number(box.height)}" preserveAspectRatio="none" href="${uri}"/>`;
    const visit=(nodes:PublicationNode[],matrix:Matrix,clips:Point[][])=>{for(const node of nodes){
      if(node.type==="group"){
        const transformMatrix=multiply(matrix,node.matrix);
        visit(node.children,transformMatrix,node.clip?
          [...clips,corners(node.clip).map(p=>transform(transformMatrix,p))]:clips);
        continue;
      }
      let box:PublicationBox,opaque=true,required=false,master=false,evidence="",blocker="";
      const localClips=[...clips];
      if(node.type==="rect"){box=node;evidence=blocker=rect(box);}
      else if(node.type==="path"){
        const parsed=pathData(node.d);
        const xs=parsed.points.map(p=>p.x),ys=parsed.points.map(p=>p.y);
        box={x:Math.min(...xs),y:Math.min(...ys),width:Math.max(...xs)-Math.min(...xs),height:Math.max(...ys)-Math.min(...ys)};
        opaque=false;blocker=`<path d="${xml(node.d)}" fill="white"/>`;
      }else if(node.type==="text"){
        box=node;opaque=false;
        const layout=layouts.get(page.id+":"+node.id)!;
        const paths:string[]=[];
        for(const line of layout.lines)for(const segment of line.segments){
          let x=segment.x,y=0;
          for(const [i,glyph] of segment.run.glyphs.entries()){
            const pos=segment.run.positions[i],scale=layout.scale*segment.unitScale;
            const gx=line.x+(x+pos.xOffset*segment.unitScale)*layout.scale,gy=line.baseline-(y+pos.yOffset*segment.unitScale)*layout.scale;
            const d=glyph.path.toSVG();if(d)paths.push(`<path d="${d}" transform="translate(${number(gx)} ${number(gy)}) scale(${number(scale)} ${number(-scale)})" fill="white"/>`);
            x+=pos.xAdvance*segment.unitScale;y+=pos.yAdvance*segment.unitScale;
          }
        }
        blocker=paths.join("");
      }else if(node.type==="image"){
        const resource=resources.get(node.asset)!,visibility=images.get(node.asset)!;
        const role=publicationWordmarkRole(node,resource),opacity=node.opacity??1;
        master=role==="official";required=master||!role&&!!(page.full&&page.subject===node.asset&&node.fit==="contain");
        check(!required||visibility.bounds,"publication_evidence_invisible");
        if(!visibility.bounds)continue;
        box=imageBox(node,resource);opaque=visibility.minimumAlpha*opacity>=blockingAlpha;
        evidence=visibility.coverage?image(box,visibility.coverage):rect(box);
        blocker=opaque?rect(box):visibility.coverage?image(box,visibility.coverage):rect(box);
        if(opacity!==1)blocker=`<g opacity="${number(opacity)}">${blocker}</g>`;
        localClips.push(corners(node).map(p=>transform(matrix,p)));
        if(!opaque){
          const bounds=visibility.bounds;
          box={x:box.x+bounds.x/resource.width*box.width,y:box.y+bounds.y/resource.height*box.height,
            width:bounds.width/resource.width*box.width,height:bounds.height/resource.height*box.height};
        }
      }else continue;
      let polygon=corners(box).map(p=>transform(matrix,p));
      for(const mask of localClips)polygon=intersectPolygon(polygon,mask);
      check(!required||polygon.length>0,"publication_evidence_invisible");
      if(polygon.length)paints.push({polygon,opaque,required,master,
        evidence:required?wrap(evidence,matrix,localClips):"",blocker:wrap(blocker,matrix,localClips)});
    }};
    visit(page.nodes,identity,[pageClip]);
    for(let i=0;i<paints.length;i++){
      if(!paints[i].required)continue;
      let visible=[paints[i].polygon];
      for(let j=i+1;j<paints.length&&visible.length;j++){
        const paint=paints[j];
        if(!paint.opaque)continue;
        visible=visible.flatMap(piece=>polygonsOverlap(piece,paint.polygon)?subtractPolygon(piece,paint.polygon):[piece]);
        check(visible.length<=256,"publication_visibility_complexity");
      }
      check(visible.length>0,"publication_evidence_occluded");
      const target=paints[i],later=paints.slice(i+1).filter(paint=>paint.blocker&&polygonsOverlap(target.polygon,paint.polygon));
      if(!later.length)continue;
      const xs=target.polygon.map(p=>p.x),ys=target.polygon.map(p=>p.y);
      const box={x:Math.min(...xs),y:Math.min(...ys),width:Math.max(...xs)-Math.min(...xs),height:Math.max(...ys)-Math.min(...ys)};
      const size=Math.max(box.width,box.height),width=Math.max(8,Math.round(box.width/size*visibilityResolution)),height=Math.max(8,Math.round(box.height/size*visibilityResolution));
      const mask=async(body:string)=>sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${[box.x,box.y,box.width,box.height].map(number).join(" ")}">${body}</svg>`),{limitInputPixels:visibilityResolution**2,failOn:"warning"})
        .ensureAlpha().extractChannel("alpha").raw().toBuffer();
      const [ink,cover]=await Promise.all([mask(target.evidence),mask(later.map(paint=>paint.blocker).join(""))]);
      let total=0,remaining=0;
      // The blocking threshold applies after source-over composition. Several
      // individually translucent layers can together hide the original ink.
      for(let n=0;n<ink.length;n++){total+=ink[n];if(cover[n]/255<blockingAlpha)remaining+=ink[n];}
      check(total>epsilon,"publication_evidence_invisible");
      check(target.master?remaining/total+1e-4>=minimumMasterVisibility:remaining>epsilon,"publication_evidence_occluded");
    }
  }
}

async function loadFont(choice:PublicationFont,fontAssets?:PublicationFontAssets):Promise<LoadedFont>{
  // localFace is the existing licensing/family/weight gate. No OS fallback,
  // remote font lookup, unapproved cut or synthetic emboldening is permitted.
  const faces=await localFace(choice.family,false,choice.weight);
  check(faces?.length,"publication_missing_approved_font");
  const catalogue=lookupCatalogueFont(choice.family)!;
  const slug=catalogue.family.toLowerCase().replaceAll(" ","-");
  const available=new Map<string,{bytes:Buffer;face:Font;source:PublicationFontSource}>();
  let faceIndex=0;
  for(const subset of subsets){
    const filename=`${slug}-${subset}-${choice.weight}-normal.woff2`;
    const bytes=await readFile(join(process.cwd(),"node_modules","@fontsource",slug,"files",filename))
      .catch((error:NodeJS.ErrnoException)=>{if(error.code!=="ENOENT")throw error;});
    if(!bytes)continue;
    const face=faces[faceIndex++];
    check(face&&face["OS/2"].usWeightClass===choice.weight,"publication_font_mismatch");
    const source:PublicationFontSource={digest:resourceDigest(bytes),format:"woff2",
      licence:catalogue.licence.type==="Apache"?"Apache-2.0":"OFL-1.1"};
    available.set(source.digest,{bytes,face,source});
  }
  check(faceIndex===faces.length,"publication_font_mismatch");
  const selected=choice.sources??[...available.values()].map(part=>part.source);
  const parts:FontPart[]=[];
  for(const source of selected){
    const supplied=fontAssets?.get(source.digest),local=available.get(source.digest);
    const bytes=supplied?buffer(supplied):local?.bytes;
    check(bytes&&bytes.length<=8*1024*1024&&resourceDigest(bytes)===source.digest,"publication_missing_approved_font");
    const face=supplied?create(bytes):local!.face;
    check(face.type==="TTF"||face.type==="WOFF2","publication_font_mismatch");
    const actualFormat=face.type==="WOFF2"?"woff2":bytes.toString("ascii",0,4)==="OTTO"?"opentype":"truetype";
    check(actualFormat===source.format&&(face.familyName===catalogue.family||face.familyName.startsWith(catalogue.family+" "))&&
      face["OS/2"].usWeightClass===choice.weight&&face.italicAngle===0&&
      source.licence===(catalogue.licence.type==="Apache"?"Apache-2.0":"OFL-1.1")&&
      (!parts.length||parts[0].face.unitsPerEm===face.unitsPerEm),"publication_font_mismatch");
    if(source.format==="woff2")check(bytes.length>=48&&bytes.readUInt32BE(16)<=32*1024*1024,"publication_font_limit");
    const embeddingBytes=source.format==="woff2"?Buffer.from(await decompress(bytes)):bytes;
    if(source.format==="woff2")check(embeddingBytes.length===bytes.readUInt32BE(16),"publication_font_transport_mismatch");
    const transportFace=create(embeddingBytes);
    check(transportFace.type==="TTF"&&transportFace.familyName===face.familyName&&
      transportFace["OS/2"].usWeightClass===choice.weight&&transportFace.italicAngle===face.italicAngle&&
      transportFace.unitsPerEm===face.unitsPerEm&&transportFace.numGlyphs===face.numGlyphs&&
      JSON.stringify(transportFace.characterSet)===JSON.stringify(face.characterSet),"publication_font_transport_mismatch");
    const encoder=fontkit.create(embeddingBytes);
    check(encoder.unitsPerEm===face.unitsPerEm&&encoder.postscriptName===face.postscriptName,"publication_font_mismatch");
    const suffix=source.format==="woff2"?"woff2":source.format==="opentype"?"otf":"ttf";
    parts.push({key:`${choice.id}-${source.digest.slice(0,16)}`,
      name:`Fonts/${slug}/${slug}-${choice.weight}-${source.digest.slice(0,16)}.${suffix}`,
      bytes,embeddingBytes,face,transportFace,encoder,source,used:false});
  }
  return {choice,slug,parts,coverage:new Map()};
}

/** This bounded fallback is for Latin names, Yorùbá marks and Nigerian currency. */
export const controlledFallbackGrapheme=(text:string)=>text==="₦"||/^[\p{Script=Latin}\p{Mark}]+$/u.test(text);

function primaryPart(font:LoadedFont,text:string):{part?:FontPart;reason?:PublicationFallbackGlyph["reason"]}{
  const cached=font.coverage.get(text);if(cached)return cached;
  let covered=false;
  for(const part of font.parts){
    if(!Array.from(text).every(c=>part.face.hasGlyphForCodePoint(c.codePointAt(0)!)))continue;
    covered=true;
    const run=part.face.layout(text);
    if(run.glyphs.some(g=>g.id===0))continue;
    // A combining mark can exist in a font yet be painted after its base when
    // the shaping tables do not attach it. Measure the actual glyph run: a
    // zero-advance mark wholly outside the base's ink is not valid attachment.
    // No inferred centering, changed outlines or xOffset==0 heuristic is used.
    let detached=false;
    if(controlledFallbackGrapheme(text)&&/\p{Mark}/u.test(text.normalize("NFD"))){
      let x=0,baseLeft=Infinity,baseRight=-Infinity;
      const marks:{left:number;right:number}[]=[];
      for(const [i,glyph] of run.glyphs.entries()){
        const position=run.positions[i],left=x+position.xOffset+glyph.bbox.minX,right=x+position.xOffset+glyph.bbox.maxX;
        if(glyph.path.commands.length){
          if(Math.abs(position.xAdvance)<epsilon&&
            (!glyph.codePoints.length||glyph.codePoints.every(cp=>/\p{Mark}/u.test(String.fromCodePoint(cp)))))marks.push({left,right});
          else if(position.xAdvance>epsilon){baseLeft=Math.min(baseLeft,left);baseRight=Math.max(baseRight,right);}
        }
        x+=position.xAdvance;
      }
      detached=Number.isFinite(baseLeft)&&marks.some(mark=>mark.left>=baseRight-epsilon||mark.right<=baseLeft+epsilon);
    }
    if(!detached){const result={part};font.coverage.set(text,result);return result;}
  }
  const result={reason:covered?"unsupported-shaping" as const:"missing-glyph" as const};
  font.coverage.set(text,result);return result;
}

function inspectFontText(font:LoadedFont,text:string){
  const unsupported:PublicationFallbackGlyph[]=[],seen=new Set<string>();
  for(const item of graphemes.segment(text.normalize("NFC"))){
    if(/[\r\n\t]/.test(item.segment)||seen.has(item.segment))continue;
    seen.add(item.segment);
    const result=primaryPart(font,item.segment);
    if(!result.part)unsupported.push({text:item.segment,reason:result.reason!});
  }
  return {unsupported};
}

/** Exact local-cut coverage for approval, including actual mark attachment. */
export async function inspectPublicationFontText(choice:PublicationFont,text:string,fontAssets?:PublicationFontAssets){
  check(typeof text==="string"&&text.length<=120000,"publication_text_limit");
  return inspectFontText(await loadFont(choice,fontAssets),text);
}

async function resolveFontText(font:LoadedFont,text:string,candidate:PublicationFont,fontAssets?:PublicationFontAssets){
  const primaryUnsupported=inspectFontText(font,text).unsupported;
  if(!primaryUnsupported.some(issue=>controlledFallbackGrapheme(issue.text)))return {unsupported:primaryUnsupported,primaryUnsupported};
  const fallback=await loadFont(candidate,fontAssets);
  const unsupported=primaryUnsupported.filter(issue=>!controlledFallbackGrapheme(issue.text)||!primaryPart(fallback,issue.text).part);
  return {unsupported,primaryUnsupported,fallback};
}

/** Approval and publication share the same byte validation and cluster checks. */
export async function inspectApprovedPublicationFontText(choice:PublicationFont,text:string,fontAssets?:PublicationFontAssets){
  check(typeof text==="string"&&text.length<=120000,"publication_text_limit");
  const primary=await loadFont(choice,fontAssets),candidate=controlledPublicationFallback(choice);
  const result=await resolveFontText(primary,text,candidate,fontAssets);
  return {unsupported:result.unsupported,primaryUnsupported:result.primaryUnsupported,
    ...(result.fallback?{fallback:{...candidate,sources:result.fallback.parts.map(part=>part.source)}}:{})};
}

/** Explicit provisioning for new editions/corrections; ordinary replay never calls this. */
export async function approvePublicationFallbacks(raw:PublicationDocument,fontAssets?:PublicationFontAssets,copyContext?:PublicationCopyContext):Promise<PublicationDocument>{
  validatePublication(raw,undefined,copyContext);
  const document=structuredClone(raw),copy=new Map<string,string[]>();
  const visit=(nodes:PublicationNode[])=>{for(const node of nodes){
    if(node.type==="group")visit(node.children);
    else if(node.type==="text"){const values=copy.get(node.font)??[];values.push(node.text);copy.set(node.font,values);}
  }};
  for(const page of document.pages)visit(page.nodes);
  const byId=new Map(document.fonts.map(font=>[font.id,font]));
  for(const [id,values] of copy){
    const primary=byId.get(id)!;
    const candidate=primary.fallback?byId.get(primary.fallback)!:controlledPublicationFallback(primary);
    const result=await resolveFontText(await loadFont(primary,fontAssets),values.join("\n"),candidate,fontAssets);
    check(!result.unsupported.length,"publication_missing_glyph");
    if(!result.fallback)continue;
    check(primary.fallback||!byId.has(candidate.id),"publication_fallback_invalid");
    if(!primary.fallback){
      candidate.sources=result.fallback.parts.map(part=>part.source);
      primary.fallback=candidate.id;primary.fallbackPolicy="class-matched-v1";
      document.fonts.push(candidate);byId.set(candidate.id,candidate);
    }
  }
  return validatePublication(document,undefined,copyContext);
}

function connectFallbacks(fonts:Map<string,LoadedFont>){
  publicationFallbackLinks([...fonts.values()].map(font=>font.choice));
  for(const font of fonts.values())if(font.choice.fallback)font.fallback=fonts.get(font.choice.fallback);
}

/** Actual ink/advance metrics for importing existing, baseline-positioned work. */
export async function publicationTextMeasurer(choices:PublicationFont[],fontAssets?:PublicationFontAssets){
  const fonts=new Map<string,LoadedFont>();
  for(const choice of choices)fonts.set(choice.id,await loadFont(choice,fontAssets));
  connectFallbacks(fonts);
  return (id:string,text:string,size:number)=>{
    const font=fonts.get(id);check(font&&Number.isFinite(size)&&size>0,"publication_font_mismatch");
    const shaped=shape(font,text.normalize("NFC"));
    const scale=size/font.parts[0].face.unitsPerEm;
    return {left:shaped.left*scale,right:shaped.right*scale,top:shaped.top*scale,
      bottom:shaped.bottom*scale,advance:shaped.advance*scale};
  };
}

function shape(font:LoadedFont,text:string):ShapedLine{
  const runs:{part:FontPart;text:string;fallbackUses:PublicationFallbackGlyph[]}[]=[];
  for(const item of graphemes.segment(text)){
    const primary=primaryPart(font,item.segment);
    let part=primary.part;
    if(!part){
      check(font.fallback&&controlledFallbackGrapheme(item.segment),
        primary.reason==="unsupported-shaping"?"publication_unsupported_shaping":"publication_missing_glyph");
      part=primaryPart(font.fallback,item.segment).part;
      check(part,"publication_missing_glyph");
    }
    const fallbackUses=primary.part?[]:[{text:item.segment,reason:primary.reason!}];
    const previous=runs.at(-1);
    if(previous?.part===part){previous.text+=item.segment;previous.fallbackUses.push(...fallbackUses);}
    else runs.push({part,text:item.segment,fallbackUses});
  }
  let x=0,left=0,right=0,top=0,bottom=0;
  const segments:Segment[]=[];
  for(const item of runs){
    const run=item.part.face.layout(item.text);
    const transportRun=item.part.transportFace.layout(item.text);
    const encodedRun=item.part.encoder.layout(item.text);
    // The official adapter subsets WOFF2. Its encoded glyph order must match
    // our single Fontkit 2 positioning/outline source before native text paints.
    check(run.glyphs.length===encodedRun.glyphs.length&&run.glyphs.length===transportRun.glyphs.length&&
      run.glyphs.every((g,i)=>g.id!==0&&g.id===encodedRun.glyphs[i].id&&g.id===transportRun.glyphs[i].id&&
        g.advanceWidth===transportRun.glyphs[i].advanceWidth&&g.path.toSVG()===transportRun.glyphs[i].path.toSVG())&&
      JSON.stringify(run.positions)===JSON.stringify(transportRun.positions),"publication_font_shaping_mismatch");
    const unitScale=font.parts[0].face.unitsPerEm/item.part.face.unitsPerEm;
    segments.push({...item,run,x,unitScale});
    let y=0;
    for(const [i,glyph] of run.glyphs.entries()){
      const pos=run.positions[i];
      check([pos.xAdvance,pos.yAdvance,pos.xOffset,pos.yOffset].every(Number.isFinite),"publication_font_shaping_mismatch");
      if(glyph.path.commands.length){
        left=Math.min(left,x+(pos.xOffset+glyph.bbox.minX)*unitScale);
        right=Math.max(right,x+(pos.xOffset+glyph.bbox.maxX)*unitScale);
        top=Math.max(top,y+(pos.yOffset+glyph.bbox.maxY)*unitScale);
        bottom=Math.min(bottom,y+(pos.yOffset+glyph.bbox.minY)*unitScale);
      }
      x+=pos.xAdvance*unitScale;y+=pos.yAdvance*unitScale;
    }
  }
  return {text,segments,advance:x,left,right:Math.max(right,x),top,bottom};
}

function layoutText(node:PublicationText,font:LoadedFont):TextLayout{
  const scale=node.size/font.parts[0].face.unitsPerEm,available=node.width/scale;
  const cache=new Map<string,ShapedLine>();
  const shaped=(text:string)=>{
    let value=cache.get(text);
    if(!value){value=shape(font,text);cache.set(text,value);}
    return value;
  };
  const lines:ShapedLine[]=[];
  for(const paragraph of node.text.split("\n")){
    if(!paragraph){lines.push(shaped(""));continue;}
    let line="";
    // Whitespace is preserved within a line; only the boundary at a soft wrap
    // is omitted. An unbroken word is never silently shortened or squashed.
    for(const token of paragraph.match(/[^ \t]+|[ \t]+/gu)??[]){
      if(/^[ \t]+$/.test(token)){line+=token;continue;}
      const next=line+token,measure=shaped(next);
      if(measure.right-measure.left<=available+epsilon){line=next;continue;}
      check(line.trim().length>0,"publication_text_overflow");
      lines.push(shaped(line.trimEnd()));
      line=token;
      const word=shaped(line);
      check(word.right-word.left<=available+epsilon,"publication_text_overflow");
    }
    lines.push(shaped(line.trimEnd()));
  }
  const top=Math.max(0,...lines.map(l=>l.top)),bottom=Math.min(0,...lines.map(l=>l.bottom));
  const height=(top-bottom)*scale+(lines.length-1)*node.lineHeight;
  check(height<=node.height+epsilon,"publication_text_overflow");
  return {scale,lines:lines.map((line,i)=>{
    const width=(line.right-line.left)*scale;
    const extra=node.align==="center"?(node.width-width)/2:node.align==="right"?node.width-width:0;
    return {...line,x:node.x+extra-line.left*scale,baseline:node.y+top*scale+i*node.lineHeight};
  })};
}

function imageBox(node:Extract<PublicationNode,{type:"image"}>,resource:PublicationResource):PublicationBox{
  const scale=node.fit==="contain"?Math.min(node.width/resource.width,node.height/resource.height):
    Math.max(node.width/resource.width,node.height/resource.height);
  const width=resource.width*scale,height=resource.height*scale;
  return {x:node.x+(node.width-width)*node.focusX,y:node.y+(node.height-height)*node.focusY,width,height};
}

function normalize(document:PublicationDocument):PublicationDocument{
  const copy=structuredClone(document);
  copy.title=copy.title.normalize("NFC");
  const visit=(nodes:PublicationNode[])=>{for(const node of nodes){
    if(node.type==="text")node.text=node.text.normalize("NFC").replace(/\r\n?/g,"\n").replaceAll("\t","    ");
    if(node.type==="group")visit(node.children);
  }};
  for(const page of copy.pages){page.title=page.title.normalize("NFC");visit(page.nodes);}
  return copy;
}

function fontCss(parts:FontPart[],weight:number){
  return parts.map(part=>{
    const mime=part.source.format==="woff2"?"font/woff2":part.source.format==="opentype"?"font/otf":"font/ttf";
    return `@font-face{font-family:"${part.key}";src:url("data:${mime};base64,${part.bytes.toString("base64")}") format("${part.source.format}");font-weight:${weight};font-style:normal;font-display:block;}`;
  }).join("");
}

/** Render approved artwork with native, embedded Unicode text and editable SVG. */
export async function renderPublication(raw:PublicationDocument,assets:PublicationAssets,fontAssets?:PublicationFontAssets,copyContext?:PublicationCopyContext):Promise<RenderedPublication>{
  validatePublication(raw,assets,copyContext);
  const document=validatePublication(normalize(raw),assets,copyContext);
  check([...assets.values()].reduce((n,v)=>n+v.byteLength,0)<=256*1024*1024,"publication_asset_limit");
  const resources=new Map(document.resources.map(r=>[r.id,r]));
  const imageVisibility=new Map<string,ImageVisibility>();
  // Full decode catches truncated data, mismatched dimensions and disguised
  // formats before either export path accepts an immutable resource.
  for(const resource of document.resources){
    const bytes=assets.get(resource.id)!;
    const source=sharp(bytes,{limitInputPixels:16_777_216,failOn:"warning"});
    const meta=await source.metadata();
    check(meta.width===resource.width&&meta.height===resource.height&&
      meta.format===(resource.mime==="image/png"?"png":"jpeg")&&(!meta.pages||meta.pages===1)&&
      (!meta.orientation||meta.orientation===1),"publication_image_mismatch");
    const decoded=await source.raw().toBuffer({resolveWithObject:true});
    let opaque=true,minimumAlpha=1,bounds:PublicationBox|undefined={x:0,y:0,width:resource.width,height:resource.height};
    let coverage:string|undefined,blocking:string|undefined;
    if(meta.hasAlpha){
      let minX=resource.width,minY=resource.height,maxX=-1,maxY=-1;
      const channels=decoded.info.channels;
      const alpha=Buffer.alloc(resource.width*resource.height*2);
      let fullAlpha=true;
      for(let y=0;y<resource.height;y++)for(let x=0;x<resource.width;x++){
        const i=y*resource.width+x,value=decoded.data[i*channels+channels-1],blocks=value/255>=blockingAlpha;
        alpha[i*2]=255;alpha[i*2+1]=value;
        minimumAlpha=Math.min(minimumAlpha,value/255);
        if(value!==255)fullAlpha=false;
        if(!blocks)opaque=false;
        if(value){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}
      }
      bounds=maxX<0?undefined:{x:minX,y:minY,width:maxX-minX+1,height:maxY-minY+1};
      const uri=async(pixels:Buffer)=>"data:image/png;base64,"+(await sharp(pixels,{raw:{width:resource.width,height:resource.height,channels:2}}).png().toBuffer()).toString("base64");
      if(!fullAlpha&&bounds)coverage=await uri(alpha);
      // Preserve below-threshold alpha too: stacked layers must be tested as
      // one composite, not discarded before their cumulative opacity is known.
      if(!opaque)blocking=coverage;
    }
    imageVisibility.set(resource.id,{opaque,minimumAlpha,bounds,coverage,blocking});
  }
  const fonts=new Map<string,LoadedFont>();
  for(const choice of document.fonts){
    const loaded=await loadFont(choice,fontAssets);fonts.set(choice.id,loaded);
    choice.sources=loaded.parts.map(part=>part.source);
  }
  connectFallbacks(fonts);
  const digest=publicationDigest(document);
  const layouts=new Map<string,TextLayout>();
  const fallbackUses=new Map<string,{font:string;graphemes:PublicationFallbackGlyph[]}>();
  let textCount=0;
  for(const page of document.pages){
    const visit=(nodes:PublicationNode[],matrix:Matrix,regions:ClipRegion[])=>{for(const node of nodes){
      if(node.type==="group"){
        const combined=multiply(matrix,node.matrix);
        visit(node.children,combined,node.clip?[...regions,{matrix:combined,box:node.clip}]:regions);
      }else if(node.type==="text"){
        textCount+=node.text.length;
        check(textCount<=120000,"publication_text_limit");
        const layout=layoutText(node,fonts.get(node.font)!);
        layouts.set(page.id+":"+node.id,layout);
        for(const line of layout.lines)for(const segment of line.segments){
          segment.part.used=true;
          if(segment.fallbackUses.length){
            const id=fonts.get(node.font)!.choice.fallback!;
            const use=fallbackUses.get(id)??{font:node.font,graphemes:[]};
            for(const glyph of segment.fallbackUses)if(!use.graphemes.some(g=>g.text===glyph.text&&g.reason===glyph.reason))use.graphemes.push(glyph);
            fallbackUses.set(id,use);
          }
        }
      }else if(node.type==="image"&&publicationWordmarkRole(node,resources.get(node.asset)!)==="official"){
        const points=corners(imageBox(node,resources.get(node.asset)!)).map(p=>transform(matrix,p));
        check(regions.every(region=>contained(points,region)),"publication_master_clipped");
      }
    }};
    visit(page.nodes,identity,[{matrix:identity,box:{x:0,y:0,width:document.width,height:document.height}}]);
  }
  await checkEvidenceVisibility(document,imageVisibility,layouts);

  const pdf=await PDFDocument.create({updateMetadata:false});
  pdf.registerFontkit(fontkit);
  pdf.setTitle(document.title);
  pdf.setCreator("IMPRINT publication renderer");
  pdf.setProducer("IMPRINT native publication 1");
  const epoch=new Date("2000-01-01T00:00:00.000Z");
  pdf.setCreationDate(epoch);pdf.setModificationDate(epoch);
  let fontIndex=0;
  for(const font of fonts.values())for(const part of font.parts){
    if(!part.used)continue;
    const subsetTag=Array.from(part.source.digest.slice(0,6),c=>String.fromCharCode(65+parseInt(c,16))).join("");
    part.pdf=await pdf.embedFont(part.embeddingBytes,{subset:true,customName:`${subsetTag}+${font.slug}-${font.choice.weight}-${part.key}`});
    part.pdfKey=PDFName.of("F"+fontIndex++);
  }
  const pdfImages=new Map<string,PDFImage>();
  for(const resource of document.resources){
    const bytes=assets.get(resource.id)!;
    pdfImages.set(resource.id,resource.mime==="image/png"?await pdf.embedPng(bytes):await pdf.embedJpg(bytes));
  }
  const sources:PublicationFile[]=[],pages:Uint8Array[]=[];
  const svgOpen=(title:string)=>`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${document.width}" height="${document.height}" viewBox="0 0 ${document.width} ${document.height}"><title>${xml(title)}</title>`;
  for(const [pageIndex,sourcePage] of document.pages.entries()){
    const page=pdf.addPage([document.width,document.height]);
    for(const font of fonts.values())for(const part of font.parts)if(part.used)page.node.setFontDictionary(part.pdfKey!,part.pdf!.ref);
    const imageNames=new Map<string,PDFName>();
    for(const [i,resource] of document.resources.entries()){
      const key=PDFName.of("I"+i);page.node.setXObject(key,pdfImages.get(resource.id)!.ref);imageNames.set(resource.id,key);
    }
    page.pushOperators(pushGraphicsState(),concatTransformationMatrix(1,0,0,-1,0,document.height));
    page.pushOperators(setFillingRgbColor(...colour(sourcePage.background)),rectangle(0,0,document.width,document.height),fill());
    const bg=`<rect width="${document.width}" height="${document.height}" fill="${sourcePage.background}"/>`;
    const defs:string[]=[],native:string[]=[bg],outline:string[]=[bg];
    const pageParts=new Set<FontPart>();
    const opacityNames=new Map<number,PDFName>();
    let clipIndex=0;
    const addClip=(box:PublicationBox)=>{
      const id="clip-"+clipIndex++;
      defs.push(`<clipPath id="${id}" clipPathUnits="userSpaceOnUse"><rect x="${number(box.x)}" y="${number(box.y)}" width="${number(box.width)}" height="${number(box.height)}"/></clipPath>`);
      page.pushOperators(rectangle(box.x,box.y,box.width,box.height),clip(),endPath());
      return id;
    };
    const paint=(nodes:PublicationNode[])=>{for(const node of nodes){
      if(node.type==="group"){
        page.pushOperators(pushGraphicsState(),concatTransformationMatrix(...node.matrix));
        const transform=`matrix(${node.matrix.map(number).join(" ")})`;
        native.push(`<g id="${node.id}" transform="${transform}">`);outline.push(`<g transform="${transform}">`);
        if(node.clip){const id=addClip(node.clip);native.push(`<g clip-path="url(#${id})">`);outline.push(`<g clip-path="url(#${id})">`);}
        paint(node.children);
        if(node.clip){native.push("</g>");outline.push("</g>");}
        native.push("</g>");outline.push("</g>");page.pushOperators(popGraphicsState());
      }else if(node.type==="path"){
        page.pushOperators(setFillingRgbColor(...colour(node.fill)),...pathOperators(node.d),fill());
        const item=`<path id="${node.id}" d="${xml(node.d)}" fill="${node.fill}"/>`;
        native.push(item);outline.push(item);
      }else if(node.type==="rect"){
        page.pushOperators(setFillingRgbColor(...colour(node.fill)),rectangle(node.x,node.y,node.width,node.height),fill());
        const item=`<rect id="${node.id}" x="${number(node.x)}" y="${number(node.y)}" width="${number(node.width)}" height="${number(node.height)}" fill="${node.fill}"/>`;
        native.push(item);outline.push(item);
      }else if(node.type==="image"){
        page.pushOperators(pushGraphicsState());const clipId=addClip(node);
        if(node.opacity!==undefined&&node.opacity!==1){
          let opacityName=opacityNames.get(node.opacity);
          if(!opacityName){
            opacityName=PDFName.of("GS"+opacityNames.size);
            page.node.setExtGState(opacityName,pdf.context.register(pdf.context.obj({Type:"ExtGState",ca:node.opacity,CA:node.opacity})));
            opacityNames.set(node.opacity,opacityName);
          }
          page.pushOperators(setGraphicsState(opacityName));
        }
        const box=imageBox(node,resources.get(node.asset)!);
        page.pushOperators(concatTransformationMatrix(box.width,0,0,-box.height,box.x,box.y+box.height),drawObject(imageNames.get(node.asset)!),popGraphicsState());
        const uri=`data:${resources.get(node.asset)!.mime};base64,${buffer(assets.get(node.asset)!).toString("base64")}`;
        const role=node.wordmarkRole===undefined?"":` data-wordmark-role="${node.wordmarkRole}"`;
        const opacity=node.opacity===undefined?"":` opacity="${number(node.opacity)}"`;
        const item=`<g clip-path="url(#${clipId})"${opacity}><image id="${node.id}" data-asset="${node.asset}"${role} x="${number(box.x)}" y="${number(box.y)}" width="${number(box.width)}" height="${number(box.height)}" preserveAspectRatio="none" xlink:href="${uri}"/></g>`;
        native.push(item);outline.push(item);
      }else{
        const layout=layouts.get(sourcePage.id+":"+node.id)!;
        paintText(page,node,layout,native,outline,pageParts);
      }
    }};
    paint(sourcePage.nodes);page.pushOperators(popGraphicsState());
    let css="";
    for(const font of fonts.values())css+=fontCss(font.parts.filter(part=>pageParts.has(part)),font.choice.weight);
    const definitions="<defs>"+defs.join("")+"</defs>";
    const nativeSvg=svgOpen(sourcePage.title)+definitions+"<style>"+css+"</style>"+native.join("")+"</svg>";
    const previewSvg=svgOpen(sourcePage.title)+definitions+outline.join("")+"</svg>";
    sources.push({name:`Pages/${String(pageIndex+1).padStart(2,"0")}-${sourcePage.id}.svg`,data:nativeSvg});
    pages.push(await sharp(Buffer.from(previewSvg),{limitInputPixels:16_777_216,failOn:"warning"})
      .removeAlpha().toColourspace("srgb").jpeg({quality:94,chromaSubsampling:"4:4:4"}).toBuffer());
  }

  const proofs:PublicationFontProof[]=[],licences=new Set<string>();
  for(const font of fonts.values()){
    const used=font.parts.filter(part=>part.used);
    if(used.length)proofs.push({id:font.choice.id,family:font.choice.family,weight:font.choice.weight,embedded:true,
      files:used.map(part=>({name:part.name,digest:resourceDigest(part.bytes)})),
      ...(fallbackUses.has(font.choice.id)?{fallbackFor:fallbackUses.get(font.choice.id)!}:{})});
    // Keep every pinned source for replay, including unused character portions.
    for(const part of font.parts)if(!sources.some(file=>file.name===part.name))sources.push({name:part.name,data:part.bytes});
    licences.add(font.slug);
  }
  for(const slug of licences){
    const licence=await readFile(join(process.cwd(),"node_modules","@fontsource",slug,"LICENSE"));
    sources.push({name:`Fonts/${slug}/LICENSE.txt`,data:licence});
  }
  return {document,digest,pdf:await pdf.save({useObjectStreams:false,addDefaultPage:false,objectsPerTick:100}),pages,sources,fonts:proofs};
}

// A deliberately small parser for the contract's existing M/L/C/Z vector art.
// It validates command arity instead of handing malformed input to a drawing API.
function pathData(d:string):{operators:PDFOperator[];points:Point[]}{
  const tokens=d.match(/[MLCZmlcz]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g)??[];
  check(tokens.join("")===d.replace(/[\s,]+/g,"")&&/^[Mm]$/.test(tokens[0]??""),"publication_invalid_path");
  const ops:PDFOperator[]=[],points:Point[]=[];
  let i=0,cmd="",x=0,y=0,sx=0,sy=0;
  while(i<tokens.length){
    if(/^[MLCZmlcz]$/.test(tokens[i]))cmd=tokens[i++];
    check(!!cmd,"publication_invalid_path");
    const upper=cmd.toUpperCase(),relative=cmd!==upper;
    if(upper==="Z"){ops.push(closePath());x=sx;y=sy;cmd="";continue;}
    const count=upper==="C"?6:2;
    const values=tokens.slice(i,i+count).map(Number);
    check(values.length===count&&values.every(Number.isFinite),"publication_invalid_path");i+=count;
    for(let n=0;n<count;n+=2)if(relative){values[n]+=x;values[n+1]+=y;}
    for(let n=0;n<count;n+=2)points.push({x:values[n],y:values[n+1]});
    if(upper==="M"){
      ops.push(moveTo(values[0],values[1]));sx=values[0];sy=values[1];cmd=relative?"l":"L";
    }else if(upper==="L")ops.push(lineTo(values[0],values[1]));
    else ops.push(appendBezierCurve(...values as [number,number,number,number,number,number]));
    x=values[count-2];y=values[count-1];
  }
  return {operators:ops,points};
}
const pathOperators=(d:string)=>pathData(d).operators;

function paintText(page:PDFPage,node:PublicationText,layout:TextLayout,native:string[],outline:string[],parts:Set<FontPart>){
  page.pushOperators(setFillingRgbColor(...colour(node.fill)),beginText());
  native.push(`<text id="${node.id}" fill="${node.fill}" font-size="${number(node.size)}" xml:space="preserve" style="font-synthesis:none">`);
  outline.push(`<g fill="${node.fill}">`);
  for(const line of layout.lines){
    // Exact Unicode spans preserve combining accents and spaces when a line
    // crosses licensed font portions. The visible content remains native text.
    page.pushOperators(PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence,
      [PDFName.of("Span"),`<< /ActualText ${PDFHexString.fromText(line.text)} >>`]));
    for(const segment of line.segments){
      const {part,run,unitScale}=segment;parts.add(part);
      const encoded=part.pdf!.encodeText(segment.text).asString();
      check(encoded.length===run.glyphs.length*4,"publication_font_shaping_mismatch");
      page.pushOperators(setFontAndSize(part.pdfKey!,node.size));
      const runX=line.x+segment.x*layout.scale;
      native.push(`<tspan font-family="${part.key}" font-weight="${part.face["OS/2"].usWeightClass}" x="${number(runX)}" y="${number(line.baseline)}">${xml(segment.text)}</tspan>`);
      let x=segment.x,y=0;
      for(const [i,glyph] of run.glyphs.entries()){
        const pos=run.positions[i];
        const gx=line.x+(x+pos.xOffset*unitScale)*layout.scale,gy=line.baseline-(y+pos.yOffset*unitScale)*layout.scale;
        page.pushOperators(setTextMatrix(1,0,0,-1,gx,gy),showText(PDFHexString.of(encoded.slice(i*4,i*4+4))));
        const path=glyph.path.toSVG();
        if(path)outline.push(`<path transform="translate(${number(gx)} ${number(gy)}) scale(${number(layout.scale*unitScale)} ${number(-layout.scale*unitScale)})" d="${path}"/>`);
        x+=pos.xAdvance*unitScale;y+=pos.yAdvance*unitScale;
      }
    }
    page.pushOperators(endMarkedContent());
  }
  outline.push("</g>");native.push("</text>");page.pushOperators(endText());
}
