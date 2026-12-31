import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {create, type Font} from "fontkit";
import sharp from "sharp";
import {lookupCatalogueFont} from "../identity-engine/font-catalogue";

// Decode only locally installed, licensed faces. No OS font registration,
// mutable fontconfig settings, customer paths or remote lookups.
type Face = readonly Font[];
type Choice = {family:string;role:string;weight?:number};
export const headingRole=(role:string)=>/^(display|heading|headline|title)$/i.test(role.trim());
export async function localFace(request:string,bold=false,approvedWeight?:number):Promise<Face|undefined>{
  const item=lookupCatalogueFont(request);
  const requested=request.trim().toLowerCase().replace("extra bold","extrabold");
  const extra=requested==="bricolage grotesque extrabold";
  if(!item||item.commercial||!item.licence.verified||!item.licence.redistribution_allowed||
    (!extra&&requested!==item.family.toLowerCase()))return;
  // Legacy editions chose a title face by role. A registered cut always wins
  // and may never silently fall back to the regular or bold file.
  if(extra&&approvedWeight!==undefined&&approvedWeight!==800)return;
  const weight=approvedWeight??(extra?800:bold&&item.weights.includes(700)?700:400);
  if(!item.weights.includes(weight))return;
  const slug=item.family.toLowerCase().replaceAll(" ","-");
  const portions:Font[]=[];
  for(const subset of ["latin","latin-ext","vietnamese"]){
    const path=join(process.cwd(),"node_modules","@fontsource",slug,"files",slug+"-"+subset+"-"+weight+"-normal.woff2");
    const bytes=await readFile(path).catch((error:NodeJS.ErrnoException)=>{
      if(error.code!=="ENOENT")throw error;
    });
    if(!bytes){
      if(subset==="latin")return;
      continue;
    }
    const font=create(bytes);
    // Fontsource retains optical size or style suffixes in some name tables.
    if(font.type!=="WOFF2"||!(font.familyName===item.family||font.familyName.startsWith(item.family+" "))||
       font["OS/2"].usWeightClass!==weight||font.italicAngle!==0||
       (portions.length&&portions[0].unitsPerEm!==font.unitsPerEm))throw Error("studio_font_mismatch");
    portions.push(font);
  }
  return portions;
}

export async function editorialType(fonts:readonly Choice[]){
  const title=fonts.find(f=>/^(display|headline|title)$/i.test(f.role))??
    fonts.find(f=>/^heading$/i.test(f.role))??fonts[0];
  const body=fonts.find(f=>/^body$/i.test(f.role))??fonts.find(f=>/^caption$/i.test(f.role))??title;
  const [heading,copy]=await Promise.all([localFace(title.family,true,title.weight),localFace(body.family,false,body.weight)]);
  if((title.weight!==undefined&&!heading)||(body.weight!==undefined&&!copy))throw Error("studio_missing_approved_weight");
  // A regular specimen alone must never clear a missing title weight.
  if(!heading&&await localFace(title.family))throw Error("studio_missing_title_weight");
  return {heading,copy};
}
export type EditorialType=Awaited<ReturnType<typeof editorialType>>;

// Compute advances and paths from the same shaped glyphs. Coordinates stay in
// native font units until final rasterization. String content never enters SVG.
function shape(faces:Face,text:string){
  const runs:{font:Font;text:string}[]=[];
  for(const symbol of text){
    const font=faces.find(f=>f.hasGlyphForCodePoint(symbol.codePointAt(0)!));
    if(!font)throw Error("studio_missing_glyph");
    const last=runs.at(-1);
    if(last?.font===font)last.text+=symbol;
    else runs.push({font,text:symbol});
  }
  let x=0,left=0,right=0,top=0,bottom=0;
  const paths:string[]=[];
  for(const part of runs){
    const run=part.font.layout(part.text);
    for(const [i,glyph] of run.glyphs.entries()){
      if(glyph.id===0)throw Error("studio_missing_glyph");
      const pos=run.positions[i],tx=x+pos.xOffset,ty=pos.yOffset;
      const path=glyph.path.toSVG();
      if(path){
        left=Math.min(left,tx+glyph.bbox.minX);
        right=Math.max(right,tx+glyph.bbox.maxX);
        top=Math.max(top,ty+glyph.bbox.maxY);
        bottom=Math.min(bottom,ty+glyph.bbox.minY);
        paths.push('<path transform="translate('+tx+' '+ty+')" d="'+path+'"/>');
      }
      x+=pos.xAdvance;
    }
  }
  return {advance:x,left,right:Math.max(x,right),top,bottom,paths:paths.join("")};
}

export async function outlinedText(face:Face,text:string,colour:string,width:number,height:number,size:number,center=false,wholeWords=false){
  if(!/^#[a-f0-9]{6}$/i.test(colour))throw Error("invalid_specimen_colour");
  const space=face[0].layout(" ").advanceWidth;
  const words=new Map<string,ReturnType<typeof shape>>();
  function word(value:string){
    if(!words.has(value))words.set(value,shape(face,value));
    return words.get(value)!;
  }
  const paragraphs=text.normalize("NFC").split("\n").map(p=>p.split(" ").filter(Boolean));
  const scale=size/face[0].unitsPerEm;
  const available=(width-2)/scale;
  const leading=Math.ceil(size*1.25);
  const lines:{left:number;right:number;paths:string}[]=[];
  let top=0,bottom=0;
  for(const paragraph of paragraphs){
    let line={left:0,right:0,paths:""},x=0;
    for(const value of paragraph){
      const whole=word(value);
      // The publication renderer will try a smaller size before breaking a
      // product name or a word in the middle. Keep historical kits identical.
      if(wholeWords&&whole.right-whole.left>available)return;
      // A single long unbroken word must still fit inside the text box.
      const parts=whole.right-whole.left>available?Array.from(value,word):[whole];
      if(x)x+=space;
      for(const piece of parts){
        if(x+piece.right-line.left>available&&x){
          lines.push(line);
          line={left:0,right:0,paths:""};
          x=0;
        }
        line.left=Math.min(line.left,x+piece.left);
        line.right=Math.max(line.right,x+piece.right);
        line.paths+='<g transform="translate('+x+' 0)">'+piece.paths+'</g>';
        top=Math.max(top,piece.top);
        bottom=Math.min(bottom,piece.bottom);
        x+=piece.advance;
      }
    }
    lines.push(line);
  }
  const w=Math.ceil(Math.max(...lines.map(l=>l.right-l.left))*scale)+2;
  const h=Math.ceil((top-bottom)*scale)+(lines.length-1)*leading+2;
  if(w>width||h>height||(lines.length>1&&(top-bottom)*scale>leading))return;
  const paths=lines.map((line,i)=>{
    const dx=(center?(w-(line.right-line.left)*scale)/2:1)-line.left*scale;
    const dy=1+top*scale+i*leading;
    return '<g transform="translate('+dx+' '+dy+') scale('+scale+' '+(-scale)+')">'+line.paths+'</g>';
  }).join("");
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" fill="'+colour+'">'+paths+'</svg>';
  return sharp(Buffer.from(svg)).png().toBuffer({resolveWithObject:true});
}
