import {createHash} from "node:crypto";
import sharp from "sharp";
import type {MobileSpread} from "./contract";
import type {Spread,StudioExportInput} from "./studio-export";
import {localFace} from "./studio-type";
import {noteRepair} from "../repair-log";
import {planCase,typeGroups,viewOf,type Plate,type Scene,type Survey} from "./case-sequence";

const W=1800,H=1200;
type Rect={x:number;y:number;w:number;h:number};
type Palette={ink:string;paper:string;ground:string};
const rect=(x:number,y:number,w:number,h:number):Rect=>({x:Math.round(x),y:Math.round(y),w:Math.round(w),h:Math.round(h)});
const bounds=({x,y,w,h}:Rect):[number,number,number,number]=>[x,y,w,h];
const inset=(r:Rect,x:number,y=x)=>rect(r.x+x,r.y+y,r.w-2*x,r.h-2*y);
const clamp=(n:number,lo=0,hi=1)=>Math.max(lo,Math.min(hi,n));
const hash=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");
const src=(b:Uint8Array)=>sharp(b,{limitInputPixels:16777216,failOn:"warning"});
const paperArea=rect(0,0,W,H);
function bright(colour:string){
  return [1,3,5].reduce((sum,k,i)=>{
    const n=parseInt(colour.slice(k,k+2),16)/255;
    return sum+[.2126,.7152,.0722][i]*(n<.04045?n/12.92:((n+.055)/1.055)**2.4);
  },0);
}
function foreground(ground:string,{paper,ink}:Palette){
  return (bright(ground)+.05)**2>(bright(paper)+.05)*(bright(ink)+.05)?ink:paper;
}

// A small luminance scan provides visual weight and a compositional centre
// without sending artwork to another service or interpreting photographed text.
async function measure(bytes:Uint8Array):Promise<Plate>{
  const {width,height}=await src(bytes).metadata();
  if(!width||!height)throw Error("invalid_publication_image");
  const luma=Array.from(await src(bytes).flatten({background:"#fff"}).resize(48,32,{fit:"fill"}).greyscale().raw().toBuffer());
  let mass=0,mx=0,my=0;
  for(let y=1;y<32;y++)for(let x=1;x<48;x++){
    const i=48*y+x;
    const weight=Math.abs(luma[i]-luma[i-1])+Math.abs(luma[i]-luma[i-48]);
    mass+=weight;mx+=x*weight;my+=y*weight;
  }
  return {aspect:width/height,energy:clamp(mass/(luma.length*62)),
    centreX:mass?mx/(48*mass):.5,centreY:mass?my/(32*mass):.5,luma};
}
export async function surveyCase(input:StudioExportInput){
  const mark=await src(input.logo).ensureAlpha().trim({threshold:1}).png().toBuffer({resolveWithObject:true});
  const art=new Map<number,Plate>();
  for(let i=input.casePhotos?0:-input.applications.length;i<input.media.length;i++){
    art.set(i,await measure(viewOf(input,i).image));
  }
  return {art,seal:mark.data,markAspect:mark.info.width/mark.info.height};
}

// Only secondary material samples and unbranded human moments may run
// beyond the trim. Every principal product, service and logo stays complete.
async function bleed(p:Spread,bytes:Uint8Array,r:Rect,x=.5,y=.5,zoom=1){
  const {width,height}=await src(bytes).metadata();
  if(!width||!height)throw Error("invalid_publication_image");
  const scale=Math.min(width/r.w,height/r.h)/zoom;
  const w=Math.max(1,Math.floor(r.w*scale)),h=Math.max(1,Math.floor(r.h*scale));
  const crop={left:clamp(Math.round(width*x-w/2),0,width-w),top:clamp(Math.round(height*y-h/2),0,height-h),width:w,height:h};
  const input=await src(bytes).extract(crop).resize(r.w,r.h,{fit:"fill"}).png().toBuffer();
  p.layers.push({left:r.x,top:r.y,input});
}

type Axis="left"|"right"|"above"|"below"|"bleed";
type Placement={side:Axis;image:Rect;type:Rect;reserve?:Rect;area:number;score:number};
const vertical=(side:Axis)=>side==="left"||side==="right";
const scoreFit=(s:string,w:number,h:number,cap:number)=>{
  if(!s)return 1;
  const chars=Array.from(s).length;
  const widest=Math.max(...s.split(/\s+/u).map(word=>word.length));
  return clamp(Math.min(Math.sqrt(w*h/(.68*chars)),w/(widest*.56),h)/cap);
};

// Search edge, dimension and alignment together. No brand identifiers, page
// numbers or category switches. The remaining area can hold a material sample
// or stay quiet. Penalise similar consecutive silhouettes across the book.
export function compose(scene:Scene,survey:Survey,history:Placement[],pace:number,focus?:number):Placement{
  const plate=survey.art.get(scene.source!)!;
  const isCover=scene.job==="opening",portrait=scene.job==="origin";
  if(!scene.title&&!scene.copy&&!isCover)return {image:paperArea,type:paperArea,side:"bleed",area:1,score:1};
  const {title,copy}=scene;
  const target=isCover?.68+pace*.045:portrait?.46:
    clamp(.26+.54*scene.strength-(copy.length+title.length)/1250,.29,.82);
  const textWeight=title.length+copy.length*.65;
  const previous=history.at(-1);
  const pool:Placement[]=[];
  const bias=(plate.centreX-.5)*3+((focus??50)-50)/150;
  for(const side of ["left","right","above","below"] as const){
    const across=vertical(side),first=side==="left"||side==="above";
    // A landscape may sit on any edge. Move inward until the words, master
    // and physical object can share the sheet at their natural proportions.
    for(let cut=0;cut<=22;cut++){
      const fraction=.39+cut*.022;
      const edge=Math.round((across?W:H)*fraction);
      const region=across?rect(first?0:W-edge,0,edge,H):rect(0,first?0:H-edge,W,edge);
      const other=across?rect(first?edge:0,0,W-edge,H):rect(0,first?edge:0,W,H-edge);
      const pad=Math.round(clamp(Math.min(other.w,other.h)*.13,35,94));
      const type=inset(other,across?pad:82,across?80:pad);
      const aspect=portrait?region.w/region.h:plate.aspect;
      const w=Math.max(1,Math.round(Math.min(region.w,region.h*aspect)));
      const h=Math.max(1,Math.round(Math.min(region.h,region.w/aspect)));
      const area=w*h/(W*H);
      const gap=across?H-h:W-w;
      const paired=scene.companion!==undefined;
      if(paired&&(across||gap<385||gap>700))continue;
      const aligned=paired||isCover&&gap>110;
      const far=Boolean((plate.centreY<.48)!==first);
      const image=rect(region.x+(region.w-w)*(across||!aligned?.5:far?1:0),
        region.y+(region.h-h)*(!across||!aligned?.5:far?1:0),w,h);
      const reserve=aligned?(across?rect(region.x,far?0:h,region.w,gap):rect(far?0:w,region.y,gap,region.h)):undefined;
      const small=across?type.w:type.h;
      if(small<142||area<.17)continue;
      let score=-Math.abs(target-area)*3.4+.19*area;
      const available=type.h*(isCover?.45:copy&&title?.56:1);
      score+=scoreFit(title,type.w,available,isCover?146:115)*.76+scoreFit(copy,type.w,type.h- (title?available:0),48)*.75;
      if(isCover){
        const size=Math.min(type.w/survey.markAspect,type.h*.44);
        score+=clamp(size/240)*1.15+clamp(size*survey.markAspect/600)*.65;
        score+=across?1.55-survey.markAspect*.43:0;
      }
      if(portrait)score+=across?1.1:-1;
      if(portrait&&across)score+=first?(pace-.5)*3:(.5-pace)*3;
      if(across&&textWeight>35&&type.w<490)score-=1.7;
      if(across&&textWeight>85&&type.w<570)score-=.75;
      if(across&&title.length>3&&type.w<370)score-=1;
      if(!across&&type.h<210&&title.length>20)score-=.8;
      if(textWeight>100&&!across)score-=.6;
      if(!across&&textWeight<=52)score+=.26;
      if(isCover&&area<.42)score-=1;
      if(scene.job==="use"&&(scene.near??0)>.5&&across)score+=.52;
      if(scene.job==="material"&&across)score+=.52;
      if(scene.job==="use"&&title.length+copy.length>70&&across&&pace>.5)score+=.6;
      if(across)score+=first?bias:-bias;
      if(previous){
        if(previous.side===side)score-=1.1;
        if(vertical(previous.side)===across)score-=.26;
        if(Math.abs(previous.area-area)<.08)score-=.21;
      }
      score-=history.filter(x=>x.side===side).length*.19;
      if(reserve&&reserve.w*reserve.h>W*H*.23)score-=.36;
      if(isCover&&first)score-=.2;
      if(isCover&&across&&type.w<562)score-=.8;
      pool.push({side,score,area,type,image,reserve});
    }
  }
  // Very tall or panoramic art is safer centred on a clean sheet.
  return pool.sort((a,b)=>b.score-a.score)[0]??{
    side:"above",image:rect(0,0,W,715),type:rect(90,760,1620,395),area:.55,score:0};
}

// Fit exact brand faces first, then use the measured glyph bounds to stack
// display type and smaller copy. This avoids pre-sized empty caption slots.
type TextRun={s:string;size:number;bold:boolean;face?:Spread["type"]["copy"];colour?:string};
async function setType(p:Spread,r:Rect,runs:TextRun[],fg:string,center=false,gravity=.5){
  const rows=runs.filter(x=>x.s);
  if(!rows.length)return;
  const gap=Math.floor(clamp(.06*r.h,18,55));
  const need=rows.map(row=>Math.min(5,Math.max(1,Math.ceil(row.s.length*row.size*.5/r.w)))*row.size);
  const desired=need.map(n=>Math.max(.19,n/need.reduce((a,b)=>a+b,0)));
  const available=r.h-gap*(rows.length-1);
  const layers=[];
  let height=0;
  for(const [i,row] of rows.entries()){
    const h=Math.floor(available*desired[i]/desired.reduce((a,b)=>a+b,0));
    const temp=p.layers.length;
    let copy=row.s,size=row.size,layer:typeof p.layers[number]|undefined,width=0,actual=0;
    for(let attempt=0;attempt<8;attempt++){
      await p.text(copy,0,0,r.w,h,size,row.colour??fg,row.bold,center,row.face);
      layer=p.layers.splice(temp,1)[0];
      const measured=await sharp(layer.input as Buffer).metadata();
      width=measured.width??0;actual=measured.height??0;
      if(width&&actual&&width<=r.w&&actual<=h)break;
      if(size>12){size=Math.max(12,size-2);layer=undefined;continue;}
      const sentence=Math.max(copy.lastIndexOf(". "),copy.lastIndexOf("? "),copy.lastIndexOf("! "));
      const next=sentence>=12?copy.slice(0,sentence+1).trim():copy.slice(0,Math.max(8,Math.floor(copy.length*0.8))).replace(/\s+\S*$/,"").trim();
      if(next&&next!==copy){copy=next;noteRepair("case-book","Trimmed copy after type could not shrink further");}
      layer=undefined;
    }
    if(!layer||!width||!actual||width>r.w||actual>h)throw Error("studio_editorial_overflow");
    layers.push({...layer,left:r.x+(center?Math.floor((r.w-width)/2):0),top:height});
    height+=actual+gap;
  }
  const offset=r.y+Math.round((r.h-height+gap)*gravity);
  for(const row of layers)p.layers.push({...row,top:offset+row.top});
}
const display=(s:string,size=135):TextRun=>({s,size,bold:true});
const body=(s:string,size=47):TextRun=>({s,size,bold:false});

function readPage(scene:Scene,page:Uint8Array,ground:string,image?:string):MobileSpread{
  const base={publication:true as const,edition:2 as const,page:hash(page),ground,title:scene.title,copy:scene.copy,
    ...(image?{image,...(scene.job==="opening"&&scene.source!<0?{}:{full:true as const})}:{})};
  switch(scene.kind){
    case "cover":case "application":case "media":case "feature":
      if(!image)throw Error("missing_case_asset");
      return {...base,kind:scene.kind,image};
    case "colour":case "type":return {...base,kind:scene.kind,start:scene.start??0};
    default:return {...base,kind:scene.kind};
  }
}

// A title and an actual mark share the negative space in proportion to
// their natural widths. The logo remains an untouched, uniformly scaled PNG.
async function lockup(p:Spread,r:Rect,scene:Scene,seal:Buffer,aspect:number,fg:string){
  const wide=r.w>2*r.h&&scene.title.length<65;
  const large=scene.close||!scene.title;
  if(!scene.title&&!scene.copy)return p.image(seal,...bounds(inset(r,20)));
  if(wide){
    const split=Math.round(r.w*clamp(.44+.04*(aspect-2),.42,.7));
    await p.image(seal,r.x,r.y,split-40,r.h);
    await setType(p,rect(r.x+split+30,r.y,r.w-split-30,r.h),[display(scene.title,136),body(scene.copy)],fg,true);
  }else{
    const h=Math.round(r.h*(large?.54:.42));
    const gap=Math.min(90,Math.round(.06*r.h));
    const mark=rect(r.x,r.y+(large?r.h-h:0),r.w,h);
    const words=rect(r.x,r.y+(large?0:h+gap),r.w,r.h-h-gap);
    await p.image(seal,...bounds(inset(mark,Math.round(.04*r.w),0)));
    await setType(p,words,[display(scene.title,large?clamp(Math.floor(1.75*words.w/Math.max(1,scene.title.length)),68,131):117),body(scene.copy,48)],fg,true,large?.66:.22);
  }
}

async function swatches(p:Spread,r:Rect,colours:StudioExportInput["colours"],palette:Palette){
  const across=r.w>=r.h*1.8;
  for(const [i,c] of colours.entries()){
    const lo=Math.floor((across?r.w:r.h)*i/colours.length);
    const hi=Math.floor((across?r.w:r.h)*(i+1)/colours.length);
    const sample=across?rect(r.x+lo,r.y,hi-lo,r.h):rect(r.x,r.y+lo,r.w,hi-lo);
    p.block(c.hex,...bounds(sample));
    const fg=foreground(c.hex,palette);
    const pad=Math.round(clamp(Math.min(sample.h,sample.w)*.2,18,67));
    const inner=inset(sample,pad);
    if(inner.w>300&&inner.h>114){
      await setType(p,inner,[display(c.name,75),body(c.hex.toUpperCase(),31)],fg,false,.7);
    }else await p.text(c.name+"   "+c.hex.toUpperCase(),...bounds(inner),36,fg,true,true);
  }
}


// A material contour derived from the supplied macro. Strong horizontal
// transitions allow an actual band of the surface to continue the reading
// line. Smooth or irregular surfaces retain one uninterrupted sample.
function contour(plate:Plate){
  const means=Array.from({length:32},(_,y)=>plate.luma.slice(y*48,(y+1)*48).reduce((s,n)=>s+n,0)/48);
  const cuts=means.map((v,i)=>({y:i,delta:Math.abs(v-means[Math.max(0,i-1)])}))
    .filter(a=>a.delta>26).sort((a,b)=>b.delta-a.delta);
  const rows:number[]=[];
  for(const c of cuts)if(!rows.some(y=>Math.abs(c.y-y)<2))rows.push(c.y);
  return {peak:(rows[0]??16)/32,rhythm:rows.slice(0,4).sort((a,b)=>a-b)};
}

async function letterpress(p:Spread,scene:Scene,input:StudioExportInput,fg:string,
  texture:Uint8Array|undefined,art:Map<number,Plate>){
  const groups=typeGroups(input).slice(scene.faces!,scene.faces!+3);
  const sample=Array.from(input.name.normalize("NFC")).filter(c=>/\p{L}/u.test(c));
  const first=sample[0]??"A";
  const glyphs=first.toUpperCase()+first.toLowerCase();
  const textured=texture&&art.has(1);
  const tempo=(input.direction?.pace??50)/100;
  const band=textured?Math.round(112+tempo*86):0;
  const strip=textured?contour(art.get(1)!):undefined;
  const sideways=!!strip&&strip.rhythm.length<3;
  if(textured)await bleed(p,texture,sideways?rect(0,0,band,H):rect(0,H-band,W,band),.5,strip!.peak,1.55);
  const room=inset(rect(sideways?band:0,0,W-(sideways?band:0),H-(sideways?0:band)),94,83);
  const names:string[]=[];
  // Letterforms, a message and a small-use specimen employ the actual
  // selected weights. Face names are aligned with their own examples.
  const span=Math.round(room.w*clamp(.36+tempo*.13,.34,.52));
  const reverse=tempo<.5;
  const width=room.w-span-100;
  const left=reverse?room.x+width+100:room.x;
  const right=reverse?room.x:room.x+span+100;
  const x=reverse?left-50:left+span+50;
  const heading=groups.find(f=>f.bold)??groups[0];
  const other=groups.filter(f=>f!==heading);
  const face=await localFace(heading.family,heading.bold,heading.weight);
  const mainText=heading.family;
  if(scene.comparisons&&other.length===1){
    const support=other[0],small=await localFace(support.family,support.bold,support.weight);
    const rows=scene.comparisons;
    const longest=Math.max(...rows.map(r=>r.label.length));
    const measure=Math.round(room.w*clamp(.33+longest/68,.39,.61));
    const rowH=Math.floor((room.h-116)/rows.length);
    const rightX=room.x+measure+50;
    const rightW=room.w-measure-50;
    for(const [i,item] of rows.entries()){
      const y=room.y+i*rowH;
      const size=clamp(1.74*measure/longest,69,149);
      await setType(p,rect(room.x,y,measure-16,rowH-8),[{...display(item.label,size),face}],fg);
      await setType(p,rect(rightX,y,rightW,rowH-8),[{...body(item.description,65),face:small}],fg);
      p.block(fg,room.x,y+rowH,room.w,2);
    }
    await p.text(mainText,room.x,room.y+room.h-79,measure,72,42,fg,heading.bold,false,face);
    await p.text(support.family,rightX,room.y+room.h-79,rightW,72,40,fg,support.bold,false,small);
    return [mainText,support.family];
  }
  const glyphHeight=Math.min(room.h*.65,span*.8);
  await p.text(glyphs,left,room.y+49,span,Math.floor(glyphHeight),580,fg,heading.bold,true,face);
  const alphabet=sample.slice(0,18).join("");
  const letterline=alphabet.length>=5?Array.from(alphabet).join("  "):"A B C D E F G H I J K L M";
  await p.text(letterline,left,room.y+room.h-225,span,77,56,fg,false,true,face);
  await p.text(mainText,left,room.y+room.h-104,span,73,44,fg,heading.bold,true,face);
  names.push(mainText);
  p.block(fg,x,room.y,2,room.h);
  const zone=other.length?Math.round(.43*room.h):room.h-(scene.copy?205:0);
  if(scene.title)await setType(p,rect(right,room.y,width,zone-33),
    [{...display(scene.title,157),face}],fg);
  if(!other.length){
    if(scene.copy)await p.text(scene.copy,right,room.y+room.h-190,width,190,38,fg,false,false,face);
  }else for(const [i,g] of other.entries()){
    const font=await localFace(g.family,g.bold,g.weight);
    const span=Math.floor((room.h-zone)/other.length);
    const y=room.y+zone+span*i;
    p.block(fg,right,y,width,2);
    const copy=i===0&&scene.copy?scene.copy:input.name;
    const rows=[{...body(copy,58),face:font},{...body(g.family,34),face:font}];
    await setType(p,rect(right,y+23,width,span-42),rows,fg);
    names.push(g.family);
  }
  return names;
}


// Locate disconnected details in the signed artwork. Zoom only if the
// count and spacing also agree with the written name. No path is isolated,
// redrawn or delivered as a second mark. The full master stays beside it.
async function accentEvidence(name:string,seal:Buffer){
  const letters=Array.from(name.normalize("NFC")).filter(c=>/\p{M}/u.test(c.normalize("NFD")));
  if(letters.length<2||letters.length>4)return;
  const {data,info}=await src(seal).ensureAlpha().resize(360,360,{fit:"inside"})
    .extractChannel("alpha").raw().toBuffer({resolveWithObject:true});
  const {width:w,height:h}=info;
  const regions:{x:number;y:number;span:number}[]=[];
  for(let k=0;k<data.length;k++){
    if(data[k]<100)continue;
    const stack=[k];
    let minX=w,maxX=0,minY=h,maxY=0,mass=0;
    while(stack.length){
      const n=stack.pop()!;
      if(!data[n]||data[n]<100)continue;
      data[n]=0;
      const x=n%w,y=Math.floor(n/w);
      minX=Math.min(x,minX);maxX=Math.max(x,maxX);minY=Math.min(y,minY);maxY=Math.max(y,maxY);
      mass++;
      if(x>0)stack.push(n-1);
      if(x<w-1)stack.push(n+1);
      if(y>0)stack.push(n-w);
      if(y<h-1)stack.push(n+w);
    }
    if(mass>15&&maxY<h*.5&&maxX-minX<w*.22&&maxY-minY<h*.26){
      regions.push({x:(minX+maxX)/2/w,y:(minY+maxY)/2/h,span:Math.max(maxX-minX,maxY-minY)/w});
    }
  }
  if(regions.length!==letters.length)return;
  regions.sort((a,b)=>a.x-b.x);
  if(regions.some((r,i)=>i&&r.x-regions[i-1].x<.13))return;
  return regions.map((r,i)=>({...r,letter:letters[i]}));
}

// The master and its colour references inherit proportions from the actual
// mark. Let the photograph supply texture; never recolour or trace the mark.
async function signature(p:Spread,scene:Scene,input:StudioExportInput,
  survey:Survey&{seal:Buffer},palette:Palette,texture?:Uint8Array){
  const {seal,markAspect,art}=survey;
  const group=scene.colours===undefined?[]:input.colours.slice(scene.colours,scene.colours+5);
  const band=texture?contour(art.get(1)!):undefined;
  const accents=await accentEvidence(input.name,seal);
  const width=accents?440:band&&band.rhythm.length>2?Math.round(W*clamp(.18+.19*band.peak,.2,.35)):0;
  const right=markAspect<3;
  const height=group.length?Math.round(clamp(210+markAspect*42,276,364)):0;
  const r=rect(right?0:width,0,W-width,H-height);
  if(texture&&width&&!accents)await bleed(p,texture,rect(right?W-width:0,0,width,H),.5,.5,1.04);
  const margin=Math.round(clamp(r.w*.117,76,160));
  const w=r.w-2*margin;
  const h=Math.round(Math.min(r.h-2*margin,w/markAspect));
  const top=Math.round((r.h-h)/2);
  await p.image(seal,r.x+margin,top,w,h);
  const fg=foreground(p.background,palette);
  if(accents){
    const x=right?W-width:0;
    p.block(fg,right?x:x+width-1,0,1,H);
    const step=Math.floor(H/accents.length);
    const size=Math.min(269,step-35);
    for(const [i,detail] of accents.entries()){
      if(i)p.block(fg,x,step*i,width,1);
      const y=i*step+Math.round((step-size)/2);
      // A crop of the original, including the start of the letter below.
      await bleed(p,seal,rect(x+28,y,size,size),detail.x,detail.y,Math.max(1,1/(markAspect*detail.span*1.54)));
      await p.text(detail.letter,x+size+42,y,width-size-66,size,77,fg,false,true);
    }
  }
  // Hairline registration ticks bracket the actual visible bounds.
  const line=Math.round(margin*.44);
  for(const y of [top,top+h]){
    p.block(fg,r.x+29,y,line,2);
    p.block(fg,r.x+r.w-29-line,y,line,2);
  }
  if(group.length){
    p.block(fg,r.x,r.h-1,r.w,1);
    await swatches(p,rect(r.x,r.h,r.w,height),group,palette);
  }
  return [...(accents?[accents.map(a=>a.letter).join("  ")]:[]),...group.map(c=>c.name+"   "+c.hex.toUpperCase())];
}

// A cover can use the unprinted border of a high-key still. Inspect every
// cell across the proposed margin and keep the lockup fully inside it. The
// underlying master and product files remain unchanged. Busy scenes always
// reserve a separate paper field outside the photograph.
function openSpace(plate:Plate,fg:string,ground:string,aspect:number){
  if(Math.abs(plate.aspect-1.5)>.004||plate.energy<.16||aspect>3.6)return;
  const light=bright(ground)>bright(fg);
  const choices=[];
  for(const right of [false,true]){
    let best=0;
    for(let i=0;i<16;i++){
      const x=right?47-i:i;
      const strip=Array.from({length:23},(_,y)=>plate.luma[y*48+x]);
      if((light?Math.min(...strip)<185:Math.max(...strip)>68)||
         Math.max(...strip)-Math.min(...strip)>65)break;
      best++;
    }
    if(best>=11)choices.push({right,best});
  }
  const first=choices.sort((a,b)=>b.best-a.best)[0];
  if(first){
    const w=Math.floor(first.best*W/48)-113;
    return rect(first.right?W-w-52:52,66,w,720);
  }
}
export async function renderCaseBook(input:StudioExportInput,palette:Palette,
  page:(bg:string)=>Spread,passages:(s:string)=>string[]){
  const {ink,paper,ground}=palette;
  const survey=await surveyCase(input);
  const {seal,art,markAspect}=survey;
  const plan=planCase(input,survey,passages);
  const history:Placement[]=[];
  const pace=(input.direction?.pace??50)/100;
  const pages:Uint8Array[]=[],spreads:MobileSpread[]=[];
  let last="";
  const texture=input.casePhotos?input.media[1].image:undefined;
  const reverse=foreground(ground,palette);
  const seen=new Set<string>();
  // Reusable artwork can be commissioned more than once by older workers.
  // Preserve each actual application. Don't give duplicate visuals new pages.
  const proofs=new Set(input.applications.map(a=>hash(a.image)));
  for(const step of plan){
    const scene={...step};
    let {source}=scene;
    if(!input.casePhotos&&source!==undefined&&source>=0){
      const id=hash(input.media[source].image);
      if(scene.job!=="opening"&&(seen.has(id)||proofs.has(id))){
        if(scene.job==="experience")continue;

        source=undefined;
      }
    }
    const photo=source===undefined?undefined:viewOf(input,source).image;
    const image=photo&&hash(photo);
    if(image)seen.add(image);
    const frame=source===undefined?undefined:source<0?input.direction?.applications?.[-source-1]:input.direction?.frames[source];
    const sheet=scene.mark?ground:scene.job==="voice"||scene.intimate&&pace>.45&&last!==ink||
      last===paper&&scene.strength>.59&&!scene.intimate?ink:paper;
    const p=page(sheet),fg=foreground(sheet,palette);
    let captions:string[]=[];
    const region=paperArea;
    const quiet=photo&&scene.job==="opening"&&input.casePhotos&&scene.title.length<=32?
      openSpace(art.get(source!)!,fg,sheet,markAspect):undefined;
    if(quiet&&photo){
      await p.image(photo,0,0,W,H);
      await p.image(seal,quiet.x,quiet.y,quiet.w,Math.min(195,Math.round(quiet.w/markAspect)));
      if(scene.title)await setType(p,rect(quiet.x,quiet.y+255,quiet.w,448),[display(scene.title,108)],fg,true,.85);
    }else if(scene.job==="signature"){
      captions=await signature(p,scene,input,survey,palette,texture);
    }else if(scene.faces!==undefined){
      captions=await letterpress(p,scene,input,fg,texture,art);
    }else if(scene.colours!==undefined){
      const group=input.colours.slice(scene.colours,scene.colours+5);
      const side=texture?682:0;
      if(texture)await bleed(p,texture,rect(0,0,side,H));
      await swatches(p,rect(side,0,W-side,H),group,palette);
      captions=group.map(c=>c.name+"   "+c.hex.toUpperCase());
    }else if(source!==undefined&&photo){
      const fit=compose(scene,survey,history,pace,frame?.focusX);
      const {image:box,type,reserve}=fit;
      const plate=art.get(source)!;
      if(scene.intimate){
        const centre=plate.centreX*.6+.4*(frame?.focusX??50)/100;
        await bleed(p,photo,box,centre,plate.centreY*.5+.25);
      }else await p.image(photo,...bounds(box));
      const landscape=vertical(fit.side);
      if(reserve&&texture&&source!==1&&scene.job==="opening"){
        const sample=input.direction?.frames[1];
        await bleed(p,texture,reserve,(sample?.focusX??50)/100,(sample?.focusY??50)/100,1.08);
      }else if(scene.companion!==undefined){
        if(!reserve)throw Error("studio_missing_paired_view");
        const cut=art.get(scene.companion)!;
        await bleed(p,input.media[scene.companion].image,reserve,cut.centreX,cut.centreY,1.08);
      }
      if(scene.mark)await lockup(p,type,scene,seal,markAspect,reverse);
      else if(scene.title||scene.copy){
        if(!landscape&&type.w>1050&&scene.title&&scene.copy){
          const frac=clamp(.40+(scene.title.length-scene.copy.length*.4)/260,.34,.63);
          const width=Math.round(type.w*frac);
          await setType(p,rect(type.x,type.y,width-39,type.h),[display(scene.title,141)],fg);
          await setType(p,rect(type.x+width+39,type.y,type.w-width-39,type.h),[body(scene.copy,55)],fg);
        }else{
          const titleSize=scene.title.length<31?144:90;
          const copySize=scene.job==="origin"?66:scene.title?49:74;
          const human=scene.job==="origin"&&scene.copy.length>0&&scene.copy.length<=130;
          await setType(p,type,human?[body(scene.title,45),display(scene.copy,87)]:
            [display(scene.title,titleSize),body(scene.copy,copySize)],fg,
            !landscape||scene.job==="material");
        }
      }
      history.push(fit);
    }else if(scene.mark){
      const r=inset(region,Math.round(W*(.085+.06*(1-pace))),125);
      await lockup(p,r,scene,seal,markAspect,fg);
    }else if(scene.title||scene.copy){
      const r=inset(region,138,scene.faces===undefined?140:180);
      await setType(p,r,[display(scene.title,211),body(scene.copy,65)],fg,scene.copy.length<210);
    }
    if(captions.length)scene.copy=[scene.copy,...captions].filter(Boolean).join("\n");
    const bytes=await p.jpeg();
    pages.push(bytes);
    const spread=readPage(scene,bytes,sheet,image);
    if(scene.companion!==undefined)spread.companion=hash(input.media[scene.companion].image);
    spreads.push(spread);
    last=sheet;
  }
  return {pages,spreads};
}
