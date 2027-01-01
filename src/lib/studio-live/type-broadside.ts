// Letterpress study made entirely from the approved cuts and the publication
// copy. A material reference contributes only high-frequency surface texture.
import sharp,{type OverlayOptions} from "sharp";
import type {Screen} from "./contract";
import type {StudioBrief} from "./studio-director";
import {editorialType,outlinedText,type EditorialType} from "./studio-type";
import {boardCopy} from "./moodboard";

type Face=NonNullable<EditorialType["copy"]>;
type Text={headline:string;detail:string;caption:string};
const W=1536,H=1024;
function requirePrint(ok:unknown,reason="invalid_type_broadside"):asserts ok{
  if(!ok)throw Error(reason);
}
const rgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
const luminance=(hex:string)=>rgb(hex).reduce((sum,c,i)=>{
  const x=c/255;
  return sum+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
},0);

async function setting(b:StudioBrief){
  const {fonts,colours}=JSON.parse(b.identity) as Pick<Screen,"fonts"|"colours">;
  requirePrint(Array.isArray(fonts)&&Array.isArray(colours)&&colours.every(c=>/^#[a-f0-9]{6}$/i.test(c.hex)));
  const display=fonts.find(f=>/^(display|title|headline)$/i.test(f.role))??fonts.find(f=>/^heading$/i.test(f.role));
  const body=fonts.find(f=>/^body$/i.test(f.role))??fonts.find(f=>/^caption$/i.test(f.role));
  requirePrint(display&&body,"missing_broadside_roles");
  const {heading,copy}=await editorialType([display,body]);
  requirePrint(heading&&copy,"missing_broadside_cut");
  const paper=colours.find(c=>/^(canvas|paper|background)$/i.test(c.role))?.hex;
  const ink=colours.find(c=>/^(text|ink|foreground)$/i.test(c.role))?.hex;
  requirePrint(ink&&paper);
  const [lo,hi]=[luminance(ink),luminance(paper)].sort((a,b)=>a-b);
  requirePrint((hi+.05)/(lo+.05)>=4.5,"insufficient_type_contrast");
  const credit=(face:Face,family:string)=>family+"   "+face[0]["OS/2"].usWeightClass;
  return {heading,copy,paper,ink,display:credit(heading,display.family),body:credit(copy,body.family)};
}

async function fit(face:Face,text:string,ink:string,w:number,h:number,max:number,min:number){
  for(let px=max;px>=min;px-=Math.max(1,Math.floor((px-min)/6))){
    const print=await outlinedText(face,text,ink,w,h,px,false,true);
    if(print)return print;
  }
  throw Error("broadside_text_does_not_fit");
}

// Estimate every possible line break from the selected font's own advances.
// Prefer balanced lines with enough room for the ascenders and descenders.
function breaks(face:Face,text:string,w:number,h:number){
  const words=text.split(" ");
  const units=face[0].unitsPerEm;
  const widths=words.map(s=>face[0].layout(s).advanceWidth/units);
  const space=face[0].layout(" ").advanceWidth/units;
  let best=0,lines=[text];
  for(let count=1;count<=Math.min(words.length,5);count++){
    const target=(widths.reduce((x,y)=>x+y,0)+(words.length-count)*space)/count;
    const dp=new Map<number,{cost:number;parts:string[];longest:number}>();
    dp.set(0,{cost:0,parts:[],longest:0});
    for(let n=1;n<=count;n++){
      const last=new Map(dp);
      dp.clear();
      for(const [i,prev] of last){
        let len=0;
        for(let j=i;j<words.length-(count-n);j++){
          len+=widths[j]+(i===j?0:space);
          const cost=prev.cost+(len-target)**2;
          if(cost<(dp.get(j+1)?.cost??Infinity))dp.set(j+1,{
            cost,parts:[...prev.parts,words.slice(i,j+1).join(" ")],longest:Math.max(prev.longest,len)
          });
        }
      }
    }
    const found=dp.get(words.length)!;
    const size=Math.min(w/found.longest,h/(count*.85));
    const score=size/(1+Math.sqrt(found.cost/count)/target*.25);
    if(score>best){best=score;lines=found.parts;}
  }
  return {lines,px:Math.floor(best*1.08)};
}

async function displayLines(face:Face,text:string,colour:string,w:number,h:number){
  const {lines,px}=breaks(face,text,w,h);
  for(let size=Math.min(600,px);size>=48;size-=Math.max(1,Math.floor(size/35))){
    const run=await Promise.all(lines.map(s=>outlinedText(face,s,colour,w,h,size,false,true)));
    const gap=Math.round(size*.065);
    const total=run.reduce((v,r)=>v+(r?.info.height??Infinity),0)+(run.length-1)*gap;
    if(total<=h)return {lines:run.map(r=>r!),gap,total};
  }
  throw Error("broadside_headline_does_not_fit");
}

// Proof one enlarged form the reader can find again in the text. Preserve
// the face's own ligature, if there is one, instead of drawing a flourish.
function character(face:Face,headline:string,detail:string){
  const pair=headline.match(/ffi|ffl|fi|fl|ff/g)?.find(s=>face[0].layout(s).glyphs.length===1);
  if(pair)return pair;
  if((headline+detail).includes("&"))return "&";
  const letters=[...headline].filter(c=>/\p{L}/u.test(c));
  return letters.sort((l,r)=>face[0].glyphForCodePoint(r.codePointAt(0)!).path.commands.length-
    face[0].glyphForCodePoint(l.codePointAt(0)!).path.commands.length)[0];
}

// Convert a paper, cloth or photographic reference into the tooth of the
// enlarged printing ink. Discard the scene, its lettering and its colour.
async function impression(letter:Buffer,ink:string,paper:string,material?:Uint8Array){
  const {data,info:{width,height}}=await sharp(letter).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  let texture:Buffer|undefined;
  if(material){
    const picture=sharp(material,{limitInputPixels:16_777_216,failOn:"warning"});
    const m=await picture.metadata();
    requirePrint((m.format==="png"||m.format==="jpeg")&&(!m.pages||m.pages===1),"invalid_type_material");
    // Sample pairs of neighbouring fibres in a stable, dispersed order.
    // Their tonal differences survive without reproducing faces or lettering.
    const source=await picture.resize(960,640,{fit:"cover"}).removeAlpha().greyscale().raw().toBuffer();
    texture=Buffer.alloc(width*height);
    let state=1;
    for(let k=0;k<texture.length;k++){
      state=(Math.imul(state,1664525)+1013904223)>>>0;
      const pos=state%(source.length-961);
      texture[k]=Math.max(63,Math.min(193,128+source[pos]-source[pos+961]));
    }
  }
  const dark=rgb(ink),light=rgb(paper);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const k=y*width+x;
    if(!data[k*4+3])continue;
    const grain=texture?(texture[k]-128)/116:0;
    const amount=Math.min(1,Math.max(0,.16+.54*Math.sin(1.2*x/width+1.7*y/height)**2+grain*.81));
    for(let i=0;i<3;i++)data[k*4+i]=Math.round(dark[i]+(light[i]-dark[i])*amount);
  }
  return sharp(data,{raw:{width,height,channels:4}}).png().toBuffer();
}

export async function typeBroadside(b:StudioBrief,copy:Text,material?:Uint8Array):Promise<Buffer>{
  function read(value:string,limit:number){
    requirePrint(typeof value==="string"&&value.trim()&&value.length<=limit&&!/[<>\p{Cc}\p{Cf}]/u.test(value));
    return boardCopy(value.trim().normalize("NFC").replace(/\s+/g," "),b);
  }
  const headline=read(copy.headline,86),detail=read(copy.detail,110),caption=read(copy.caption,290);
  const a=await setting(b);
  const glyph=character(a.heading,headline,detail);
  requirePrint(glyph);
  const layers:OverlayOptions[]=[];
  const margin=60;
  const measure=Math.min(560,Math.max(454,Math.round(376+caption.length*.68)));
  const x=W-margin-measure;
  const width=x-margin-50;
  const note=await fit(a.copy,caption,a.paper,measure,245,26,19);
  const example=await fit(a.copy,detail,a.paper,measure,158,47,23);
  const credit=await fit(a.copy,a.body,a.paper,measure,42,23,17);
  let top=H-margin-note.info.height;
  layers.push({input:note.data,left:x,top});
  top-=example.info.height+32;
  layers.push({input:example.data,left:x,top});
  top-=credit.info.height+23;
  layers.push({input:credit.data,left:x,top});
  const big=await fit(a.heading,glyph,a.paper,measure*2,top+135,1450,160);
  const ink=await impression(big.data,a.ink,a.paper,material);
  const w=Math.min(W-x+10,big.info.width),h=Math.min(top-57,big.info.height);
  const crop=await sharp(ink).extract({left:0,top:big.info.height-h,width:w,height:h}).png().toBuffer();
  layers.push({input:crop,left:W-w,top:0});
  const first=await fit(a.heading,a.display,a.paper,width,52,32,20);
  const display=await displayLines(a.heading,headline,a.paper,width,H-margin*2-93);
  let y=Math.round((H-84-display.total)/2);
  for(const [i,line] of display.lines.entries()){
    const available=width-line.info.width;
    const shift=display.lines.length===1?0:i/(display.lines.length-1);
    layers.push({input:line.data,top:y,left:margin+Math.round(shift*available)});
    y+=line.info.height+display.gap;
  }
  layers.push({input:first.data,left:margin,top:H-margin-first.info.height});
  return sharp({create:{width:W,height:H,channels:3,background:a.ink}}).composite(layers).removeAlpha().png().toBuffer();
}
