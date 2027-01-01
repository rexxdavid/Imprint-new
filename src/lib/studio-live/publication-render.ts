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
  pushGraphicsState,popGraphicsState,concatTransformationMatrix,
  rectangle,clip,endPath,fill,setFillingRgbColor,drawObject,
  moveTo,lineTo,appendBezierCurve,closePath,PDFOperator,PDFOperatorNames,endMarkedContent,
} from "pdf-lib";
import sharp from "sharp";
import {lookupCatalogueFont} from "../identity-engine/font-catalogue";
import {localFace} from "./studio-type";
import {
  validatePublication,publicationDigest,resourceDigest,
  type PublicationDocument,type PublicationAssets,type RenderedPublication,
  type PublicationFont,type PublicationFontProof,type PublicationText,
  type PublicationNode,type PublicationBox,type PublicationResource,type PublicationFile,
  type PublicationFontAssets,type PublicationFontSource,
} from "./publication-document";

type Matrix=[number,number,number,number,number,number];
type Point={x:number;y:number};
type FontPart={
  key:string;name:string;bytes:Buffer;embeddingBytes:Buffer;face:Font;transportFace:Font;
  encoder:EmbeddingFont;source:PublicationFontSource;
  pdf?:PDFFont;pdfKey?:PDFName;used:boolean;
};
type LoadedFont={choice:PublicationFont;slug:string;parts:FontPart[]};
type Segment={part:FontPart;text:string;run:GlyphRun;x:number};
type ShapedLine={text:string;segments:Segment[];advance:number;left:number;right:number;top:number;bottom:number};
type TextLine=ShapedLine&{x:number;baseline:number};
type TextLayout={lines:TextLine[];scale:number};
type ClipRegion={matrix:Matrix;box:PublicationBox};
type ImageVisibility={opaque:boolean;bounds?:PublicationBox};
type Paint={polygon:Point[];opaque:boolean;required:boolean};
const identity:Matrix=[1,0,0,1,0,0];
const subsets=["latin","latin-ext","vietnamese"] as const;
const graphemes=new Intl.Segmenter("und",{granularity:"grapheme"});
// Pinned, local Google WOFF2 decoder. The original font bytes remain the source;
// only their lossless sfnt transport is supplied to the PDF font embedder.
const {decompress}=require("wawoff2") as {decompress(input:Uint8Array):Promise<Uint8Array>};
const epsilon=1e-5;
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

// This rejects zero-visible evidence, not artistic overlap. Only actually
// opaque fields/images remove coverage; native text and translucent imagery
// may overlap a photo without pretending to replace the required evidence.
function checkEvidenceVisibility(document:PublicationDocument,images:Map<string,ImageVisibility>){
  const resources=new Map(document.resources.map(resource=>[resource.id,resource]));
  const pageClip=corners({x:0,y:0,width:document.width,height:document.height});
  for(const page of document.pages){
    const paints:Paint[]=[];
    const visit=(nodes:PublicationNode[],matrix:Matrix,clips:Point[][])=>{for(const node of nodes){
      if(node.type==="group"){
        const transformMatrix=multiply(matrix,node.matrix);
        visit(node.children,transformMatrix,node.clip?
          [...clips,corners(node.clip).map(p=>transform(transformMatrix,p))]:clips);
        continue;
      }
      if(node.type!=="rect"&&node.type!=="image")continue;
      let box:PublicationBox=node,opaque=true,required=false;
      const localClips=[...clips];
      if(node.type==="image"){
        const resource=resources.get(node.asset)!,visibility=images.get(node.asset)!;
        required=resource.kind==="master"||!!(page.full&&page.subject===node.asset&&node.fit==="contain");
        check(!required||visibility.bounds,"publication_evidence_invisible");
        if(!visibility.bounds)continue;
        box=imageBox(node,resource);opaque=visibility.opaque;
        localClips.push(corners(node).map(p=>transform(matrix,p)));
        if(!opaque){
          const bounds=visibility.bounds;
          box={x:box.x+bounds.x/resource.width*box.width,y:box.y+bounds.y/resource.height*box.height,
            width:bounds.width/resource.width*box.width,height:bounds.height/resource.height*box.height};
        }
      }
      let polygon=corners(box).map(p=>transform(matrix,p));
      for(const mask of localClips)polygon=intersectPolygon(polygon,mask);
      check(!required||polygon.length>0,"publication_evidence_invisible");
      if(polygon.length)paints.push({polygon,opaque,required});
    }};
    visit(page.nodes,identity,[pageClip]);
    for(let i=0;i<paints.length;i++){
      if(!paints[i].required)continue;
      let visible=[paints[i].polygon];
      for(let j=i+1;j<paints.length&&visible.length;j++){
        const paint=paints[j];
        if(!paint.opaque)continue;
        visible=visible.flatMap(piece=>polygonsOverlap(piece,paint.polygon)?subtractPolygon(piece,paint.polygon):[piece]);
        // Keep fragmented union coverage bounded and conservative; subsequent
        // whole-covering layers must still be checked after the reset.
        if(visible.length>256)visible=[paints[i].polygon];
      }
      check(visible.length>0,"publication_evidence_occluded");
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
  return {choice,slug,parts};
}

/** Actual ink/advance metrics for importing existing, baseline-positioned work. */
export async function publicationTextMeasurer(choices:PublicationFont[],fontAssets?:PublicationFontAssets){
  const fonts=new Map<string,LoadedFont>();
  for(const choice of choices)fonts.set(choice.id,await loadFont(choice,fontAssets));
  return (id:string,text:string,size:number)=>{
    const font=fonts.get(id);check(font&&Number.isFinite(size)&&size>0,"publication_font_mismatch");
    const shaped=shape(font,text.normalize("NFC"));
    const scale=size/font.parts[0].face.unitsPerEm;
    return {left:shaped.left*scale,right:shaped.right*scale,top:shaped.top*scale,
      bottom:shaped.bottom*scale,advance:shaped.advance*scale};
  };
}

function shape(font:LoadedFont,text:string):ShapedLine{
  const runs:{part:FontPart;text:string}[]=[];
  for(const item of graphemes.segment(text)){
    const part=font.parts.find(p=>Array.from(item.segment).every(c=>p.face.hasGlyphForCodePoint(c.codePointAt(0)!)));
    check(part,"publication_missing_glyph");
    const previous=runs.at(-1);
    if(previous?.part===part)previous.text+=item.segment;
    else runs.push({part,text:item.segment});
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
    segments.push({...item,run,x});
    let y=0;
    for(const [i,glyph] of run.glyphs.entries()){
      const pos=run.positions[i];
      check([pos.xAdvance,pos.yAdvance,pos.xOffset,pos.yOffset].every(Number.isFinite),"publication_font_shaping_mismatch");
      if(glyph.path.commands.length){
        left=Math.min(left,x+pos.xOffset+glyph.bbox.minX);
        right=Math.max(right,x+pos.xOffset+glyph.bbox.maxX);
        top=Math.max(top,y+pos.yOffset+glyph.bbox.maxY);
        bottom=Math.min(bottom,y+pos.yOffset+glyph.bbox.minY);
      }
      x+=pos.xAdvance;y+=pos.yAdvance;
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
export async function renderPublication(raw:PublicationDocument,assets:PublicationAssets,fontAssets?:PublicationFontAssets):Promise<RenderedPublication>{
  validatePublication(raw,assets);
  const document=validatePublication(normalize(raw),assets);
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
    let opaque=true,bounds:PublicationBox|undefined={x:0,y:0,width:resource.width,height:resource.height};
    if(meta.hasAlpha){
      let minX=resource.width,minY=resource.height,maxX=-1,maxY=-1;
      const channels=decoded.info.channels;
      for(let y=0;y<resource.height;y++)for(let x=0;x<resource.width;x++){
        const alpha=decoded.data[(y*resource.width+x)*channels+channels-1];
        if(alpha!==255)opaque=false;
        if(alpha){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}
      }
      bounds=maxX<0?undefined:{x:minX,y:minY,width:maxX-minX+1,height:maxY-minY+1};
    }
    imageVisibility.set(resource.id,{opaque,bounds});
  }
  const fonts=new Map<string,LoadedFont>();
  for(const choice of document.fonts){
    const loaded=await loadFont(choice,fontAssets);fonts.set(choice.id,loaded);
    choice.sources=loaded.parts.map(part=>part.source);
  }
  const digest=publicationDigest(document);
  const layouts=new Map<string,TextLayout>();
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
        for(const line of layout.lines)for(const segment of line.segments)segment.part.used=true;
      }else if(node.type==="image"&&resources.get(node.asset)!.kind==="master"){
        const points=corners(imageBox(node,resources.get(node.asset)!)).map(p=>transform(matrix,p));
        check(regions.every(region=>contained(points,region)),"publication_master_clipped");
      }
    }};
    visit(page.nodes,identity,[{matrix:identity,box:{x:0,y:0,width:document.width,height:document.height}}]);
  }
  checkEvidenceVisibility(document,imageVisibility);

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
        const box=imageBox(node,resources.get(node.asset)!);
        page.pushOperators(concatTransformationMatrix(box.width,0,0,-box.height,box.x,box.y+box.height),drawObject(imageNames.get(node.asset)!),popGraphicsState());
        const uri=`data:${resources.get(node.asset)!.mime};base64,${buffer(assets.get(node.asset)!).toString("base64")}`;
        const item=`<g clip-path="url(#${clipId})"><image id="${node.id}" data-asset="${node.asset}" x="${number(box.x)}" y="${number(box.y)}" width="${number(box.width)}" height="${number(box.height)}" preserveAspectRatio="none" xlink:href="${uri}"/></g>`;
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
      files:used.map(part=>({name:part.name,digest:resourceDigest(part.bytes)}))});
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
function pathOperators(d:string):PDFOperator[]{
  const tokens=d.match(/[MLCZmlcz]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g)??[];
  check(tokens.join("")===d.replace(/[\s,]+/g,"")&&/^[Mm]$/.test(tokens[0]??""),"publication_invalid_path");
  const ops:PDFOperator[]=[];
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
    if(upper==="M"){
      ops.push(moveTo(values[0],values[1]));sx=values[0];sy=values[1];cmd=relative?"l":"L";
    }else if(upper==="L")ops.push(lineTo(values[0],values[1]));
    else ops.push(appendBezierCurve(...values as [number,number,number,number,number,number]));
    x=values[count-2];y=values[count-1];
  }
  return ops;
}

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
      const {part,run}=segment;parts.add(part);
      const encoded=part.pdf!.encodeText(segment.text).asString();
      check(encoded.length===run.glyphs.length*4,"publication_font_shaping_mismatch");
      page.pushOperators(setFontAndSize(part.pdfKey!,node.size));
      const runX=line.x+segment.x*layout.scale;
      native.push(`<tspan font-family="${part.key}" font-weight="${part.face["OS/2"].usWeightClass}" x="${number(runX)}" y="${number(line.baseline)}">${xml(segment.text)}</tspan>`);
      let x=segment.x,y=0;
      for(const [i,glyph] of run.glyphs.entries()){
        const pos=run.positions[i];
        const gx=line.x+(x+pos.xOffset)*layout.scale,gy=line.baseline-(y+pos.yOffset)*layout.scale;
        page.pushOperators(setTextMatrix(1,0,0,-1,gx,gy),showText(PDFHexString.of(encoded.slice(i*4,i*4+4))));
        const path=glyph.path.toSVG();
        if(path)outline.push(`<path transform="translate(${number(gx)} ${number(gy)}) scale(${number(layout.scale)} ${number(-layout.scale)})" d="${path}"/>`);
        x+=pos.xAdvance;y+=pos.yAdvance;
      }
    }
    page.pushOperators(endMarkedContent());
  }
  outline.push("</g>");native.push("</text>");page.pushOperators(endText());
}
