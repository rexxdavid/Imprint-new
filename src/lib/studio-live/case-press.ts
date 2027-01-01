// The press composites real type, real palette values and the selected
// vector master onto independently commissioned photographic negatives.
import sharp from "sharp";
import {checkSequence,readField,type Field,type Role,type Sequence,type VisualRead} from "./case-commission";
import type {Commission} from "./case-edition";
import {Spread,type StudioExportInput} from "./studio-export";
import {socialArt} from "./case-social";
import {editorialType,outlinedText,type EditorialType} from "./studio-type";
import {deliveryCopyIssue} from "./publication";
import {readDesignNotes} from "./case-notes";
import {digestOf} from "../identity-engine/digest";
import {createHash} from "node:crypto";

type Rect=[number,number,number,number];
type Palette={paper:string;ink:string;ground:string};
const W=1800,H=1200;
const {round,max,min}=Math;
const hash=(b:Uint8Array)=>createHash("sha256").update(b).digest("hex");
const image=(b:Uint8Array)=>sharp(b,{limitInputPixels:16777216,failOn:"warning"});
const svg=(w:number,h:number,d:string)=>Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'">'+d+'</svg>');
function must(condition:unknown):asserts condition{if(!condition)throw Error("invalid_page_art");}
function box(f:Field):Rect{
  readField(f);
  const x=max(82,round(f.left*18)),y=max(64,round(f.top*12));
  return [x,y,min(W-82,round((f.width+f.left)*18))-x,min(H-64,round((f.height+f.top)*12))-y];
}
type Face=EditorialType["heading"];
async function makeType(face:Face,ink:string,copy:string,w:number,h:number,size:number,center:boolean){
  must(face&&w>0&&h>0);
  for(let px=round(size);px>=(h<=70?13:23);px-=max(1,Math.floor(px/24))){
    const r=await outlinedText(face,copy,ink,w,h,px,center,true);
    if(r)return r;
  }
  throw Error("field_too_small_for_copy");
}
async function set(p:Spread,s:string,[x,y,w,h]:Rect,ink:string,size:number,bold=false,center=false,align=0){
  if(!s)return y;
  const run=await makeType(bold?p.type.heading:p.type.copy,ink,s,round(w),round(h),size,center);
  const top=round(y+align*(h-run.info.height));
  p.layers.push({input:run.data,top,left:round(x+(center?(w-run.info.width)/2:0))});
  return top+run.info.height;
}
async function photo(p:Spread,b:Uint8Array){
  const md=await image(b).metadata();
  must(md.width===1536&&md.height===1024&&md.format==="png");
  const base=await image(b).resize(W,H).removeAlpha().png().toBuffer();
  p.layers.push({input:base,left:0,top:0});
  return base;
}
function placeSeal(p:Spread,seal:Buffer,[x,y,w,h]:Rect,centre:boolean){
  return image(seal).resize(round(w),round(h),{fit:"inside"}).png().toBuffer({resolveWithObject:true}).then(r=>{
    const top=round(y+(h-r.info.height)/2);
    p.layers.push({input:r.data,top,left:round(x+(centre?(w-r.info.width)/2:0))});
    return top+r.info.height;
  });
}
const titles:Partial<Record<Role,string>>={origin:"Introduction",lettering:"Wordmark",colour:"Colour",typography:"Typography",
  elements:"Core elements",packaging:"Packaging",experience:"In use",campaign:"Campaign",social:"Social identity"};


// Real press corrections are per negative. A coordinate cannot silently
// transfer to a replacement photograph.
export type Registration={
  plate:string;field?:Field;focus?:number;size?:number;inset?:number;
  print?:{source:"logo"|"title"|"product"|"note";rect:Rect;text?:string;angle?:number}[];
};
export type RegistrationSet=Record<number,Registration>;
function stamp(p:Spread,x:number,y:number,w:number,h:number,d:string){
  p.layers.push({input:svg(w,h,d),left:x,top:y});
}
async function expose(p:Spread,b:Uint8Array,[x,y,w,h]:Rect,cx=.5,cy=.5,z=1,mask=""){
  const {width:sw,height:sh}=await image(b).metadata();
  must(sw&&sh&&x>=0&&y>=0&&x+w<=W&&y+h<=H&&z>=1);
  const scale=min(sw/w,sh/h)/z,a=Math.floor(scale*w),c=Math.floor(scale*h);
  const source=image(b).extract({width:a,height:c,left:max(0,min(sw-a,round(cx*sw-a/2))),
    top:max(0,min(sh-c,round(cy*sh-c/2)))}).resize(w,h,{fit:"fill"}).ensureAlpha();
  if(mask)source.composite([{input:svg(w,h,mask),blend:"dest-in"}]);
  p.layers.push({input:await source.png().toBuffer(),top:y,left:x});
}
function isArch(samples:number[]){
  return samples.length>=4&&samples[0]>75&&samples.at(-1)!>75&&Math.min(...samples)<20;
}
// Use the same piece of stock as an edge between facing images. Across
// a fold the original silhouette repeats, but the material changes.
function cutEdge(v:number[],w:number,h:number,fromLeft:boolean){
  const x=(n:number)=>round(fromLeft?w*n:w*(1-n));
  if(!v.length)return "";
  let s="M"+x(0)+" 0 L"+x(.91)+" 0";
  if(isArch(v))s+=" Q"+x(1.08)+" "+h/2+" "+x(.91)+" "+h;
  else for(let i=0;i<v.length;i++){
    const p=x(.84+v[i]*.002),y=h*i/(v.length-1);
    s+=" Q"+p+" "+round(y-h/(v.length*2))+" "+p+" "+round(y);
  }
  return '<path d="'+s+' L'+x(0)+' '+h+'Z"/>';
}
async function registerInk(p:Spread,seal:Buffer,plan:Sequence,page:number,job:Registration,ink:string){
  for(const a of job.print??[]){
    const [x,y,w,h]=a.rect;
    must(a.rect.length===4&&a.rect.every(Number.isInteger)&&x>=0&&y>=0&&x+w<=W&&y+h<=H&&w>0&&h>0&&
      Number.isFinite(a.angle??0)&&Math.abs(a.angle??0)<=30);
    if(a.source==="logo")await placeSeal(p,seal,a.rect,true);
    else await set(p,a.source==="title"?plan.pages[page].title:a.text!,a.rect,ink,h*.86,
      a.source==="title"||a.source==="note",true,.5);
    const layer=p.layers.at(-1)!;
    layer.blend="multiply";
    if(a.angle){
      const t=await image(layer.input as Buffer).rotate(a.angle,{background:"#00000000"}).png().toBuffer({resolveWithObject:true});
      layer.input=t.data;layer.left=round(x+(w-t.info.width)/2);layer.top=round(y+(h-t.info.height)/2);
      must(layer.left>=0&&layer.top>=0&&layer.left+t.info.width<=W&&layer.top+t.info.height<=H);
    }
  }
}
async function label(p:Spread,role:Role,i:number,palette:Palette,stock:Uint8Array,arch:boolean,x=0,y=56){
  const {paper,ink}=palette;
  const title=titles[role];
  if(!title)return;
  const w=round(179+title.length*17.5),h=82;
  const face=arch?ink:paper,fg=arch?paper:ink;
  const tag=new Spread(face,p.type,true);
  const grain=await image(stock).resize(w,h,{fit:"cover",position:"left"}).toColourspace("srgb")
    .removeAlpha().ensureAlpha(arch?.07:.29).png().toBuffer();
  tag.layers.push({input:grain,left:0,top:0});
  await set(tag,String(i+1).padStart(2,"0"),[38,17,61,48],fg,38,true,false,.5);
  await set(tag,title,[116,20,w-138,44],fg,31,false,false,.5);
  const end=arch?'<path d="M0 0 H'+w+' l-18 41 18 41 H0 Z"/>':
    '<path d="M0 0 H'+(w-4)+' l3 6 -3 11 3 8 -3 9 1 11 -2 13 4 19 -2 5 H0 Z"/>';
  const inner=arch?'<path d="M96 19 V63" stroke="'+fg+'" stroke-width="2"/>':
    '<path d="M98 11V71" stroke="'+fg+'" stroke-width="2" stroke-dasharray="3 5"/>';
  const paperTag=sharp({create:{width:w,height:h,channels:3,background:face}}).ensureAlpha()
    .composite([...tag.layers,{input:svg(w,h,inner)},{input:svg(w,h,end),blend:"dest-in"}]);
  const shape=await paperTag.png().toBuffer();
  const shadow=await sharp(svg(w+42,h+40,'<g transform="translate(0,13)" opacity=".24">'+end+'</g>')).blur(7).png().toBuffer();
  p.layers.push({input:shadow,left:x+4,top:y-4},{input:shape,left:x,top:y});
}
function tone(p:Spread,colour:string,a:number){
  stamp(p,0,0,W,H,'<rect width="100%" height="100%" fill="'+colour+'" opacity="'+a+'"/>');
}
async function sheetStock(p:Spread,stock:Uint8Array,colour:string,amount:number){
  await expose(p,stock,[0,0,W,H]);
  tone(p,colour,amount);
}
function sentence(s:string){return s.replace(/;\s*(\p{Ll})/gu,(_,letter:string)=>". "+letter.toUpperCase())
  .replace(/\s+([.,!?])/g,"$1").replace(/\s+/g," ").trim();}
function roundel(arch:boolean,d:number,ink:string){
  const r=d/2;
  return arch?'<path fill="'+ink+'" d="M0 '+r+' A'+r+' '+r+' 0 0 1 '+d+' '+r+'Z"/>'+
    [0,1,2,3].map(j=>'<rect x="0" y="'+round(r+d*(.036+.086*j))+'" width="'+d+'" height="'+round(d*(.06-.006*j))+'" fill="'+ink+'"/>').join(""):
    '<path fill="'+ink+'" d="M0 0 Q'+r+' '+d*.18+' '+d+' 0 V'+d*.85+' Q'+r+' '+d+' 0 '+d*.85+'Z"/>';
}
function approvedTone(c:string,palette:Palette){
  const n=parseInt(c.substring(1),16);
  return ((n>>16)*.2126+((n>>8)&255)*.7152+(n&255)*.0722)>135?palette.ink:palette.paper;
}


// Current commissioned artwork is already composed to trim. Preserve it
// edge to edge, and typeset only within the photographed or inspected field.
// Never infer a page treatment from the outline of the logo.
async function directedPlate(p:Spread,role:Role,plan:Sequence,i:number,field:Field,
  input:StudioExportInput,seal:Buffer,palette:Palette,job?:Registration){
  const page=plan.pages[i],c=page.composition!;
  const [x,y,w,h]=box(field),{ink,paper}=palette;
  const fg=field.ink==="dark"?ink:paper;
  const factor=c.emphasis/100;
  const side=c.edge==="left"||c.edge==="right";
  const title=page.title.trim(),body=page.body.trim();
  const align=c.edge==="bottom"?1:c.edge==="top"?0:.5;
  const unit=(v:number)=>round(h*v);
  const line=(copy:string,at:number,height:number,size:number,bold=false,center=false)=>
    set(p,copy,[x,y+unit(at),w,unit(height)],fg,size,bold,center,align);
  if(job?.print)await registerInk(p,seal,plan,i,job,ink);
  if(role==="showcase")return;
  if(role==="opening"||role==="lettering"){
    const share=role==="opening"?.54+factor*.15:.47;
    const start=c.edge==="bottom"?1-share:0;
    // Never invert or recolour the master. The press ground is chosen
    // against the exact artwork by Studio's contrast checks.
    const mark:Rect=[x,y+unit(start),w,unit(share)];
    p.block(palette.ground,...mark);
    const pad=round(min(w,unit(share))*.085);
    await placeSeal(p,seal,[x+pad,mark[1]+pad,w-pad*2,mark[3]-pad*2],true);
    const top=start?0:share+.04,room=1-share-.04;
    const headline=role==="opening"&&title===input.name?"":title;
    const head=body?(headline?room*.53:0):room;
    await line(headline,top,head,62+factor*80,true);
    await line(body,top+head,room-head,40);
    return;
  }
  if(role==="colour"){
    const colours=input.colours;
    must(colours.length>0&&colours.length<=8);
    await line(title,0,.20,65+factor*60,true);
    const rows=colours.length;
    const row=unit(.53)/rows;
    const total=colours.reduce((sum,k)=>sum+(k.proportion??0),0);
    for(const [index,k] of colours.entries()){
      const top=y+unit(.23)+round(row*index);
      // Keep even a small secondary ink legible. Never invent usage ratios.
      const length=round(w*.39*(total&&k.proportion!==undefined?k.proportion/Math.max(...colours.map(a=>a.proportion??0)):1));
      if(length>0)p.block(k.hex,x,top,length,round(row*.80));
      await set(p,k.name+"  "+k.hex.toUpperCase(),[x+round(w*.42),top,round(w*.58),round(row*.8)],fg,38,false,false,.5);
    }
    await line(body,.79,.21,39);
    return;
  }
  if(role==="typography"){
    const display=input.fonts.find(a=>a.role==="display")??input.fonts[0];
    const reading=input.fonts.find(a=>a.role==="body")??input.fonts.at(-1)!;
    const credit=(font:typeof display)=>[font.family,font.weight].filter(Boolean).join(" ");
    const scale=.36+factor*.17;
    await line(title,0,scale,100+factor*128,true);
    await line(credit(display),scale+.012,.093,36,true);
    await line(body,scale+.16,.71-scale,56);
    await line(credit(reading),.91,.09,33);
    return;
  }
  // Keep the campaign in the actual scene. Its headline belongs to the
  // composition, never an automatically appended sidebar.
  const head=body?.34+.30*factor:1;
  const size=job?.size??(role==="campaign"?122+factor*100:72+factor*79);
  await line(title,0,head,size,true,!side&&c.emphasis>=75);
  if(body)await line(body,head+.05,1-head-.05,46,false,!side&&c.emphasis>=75);
}

export async function printCollection(input:StudioExportInput,c:Commission,plan:Sequence,plates:Uint8Array[],
  palette:Palette,regs:RegistrationSet={},proof?:VisualRead){
  const {roles,brief}=c;
  must(hash(input.board.image)===c.board.asset.digest&&input.board.title===c.board.title&&input.board.story===c.board.story&&
    digestOf(input.colours)===digestOf(c.world.colours)&&digestOf(input.fonts)===digestOf(c.world.fonts)&&
    input.name===brief.name&&hash(input.logo)===brief.logo.digest&&input.core===c.world.core&&
    hash(Buffer.from(input.svg))===brief.lock.identityDigest&&roles.length===plates.length+1&&
    input.media.length===c.photos.length&&input.media.every((m,i)=>hash(m.image)===c.photos[i].digest)&&
    input.applications.length===c.applications.length&&input.applications.every((a,i)=>hash(a.image)===c.applications[i].digest));
  plan=checkSequence(plan,roles,input.media.length,brief);
  const unique=new Set(plates.map(hash));
  must(unique.size===plates.length);
  for(const [key,entry] of Object.entries(regs)){
    const i=Number(key);
    must(Number.isInteger(i)&&String(i)===key&&i>=0&&i<plates.length&&entry&&hash(plates[i])===entry.plate);
    if(entry.field)readField(entry.field);
    if(entry.inset!==undefined)must(roles[i]==="experience"&&Number.isInteger(entry.inset)&&
      entry.inset>=0&&entry.inset<input.media.length);
    if(entry.focus!==undefined)must(Number.isFinite(entry.focus)&&entry.focus>=0&&entry.focus<=1);
    if(entry.size!==undefined)must(Number.isInteger(entry.size)&&entry.size>=13&&entry.size<=360);
    if(entry.print!==undefined){
      must(["typography","showcase"].includes(roles[i])&&Array.isArray(entry.print)&&entry.print.length<=12);
      for(const mark of entry.print){
        if(mark.source==="logo"||mark.source==="title"){
          must(mark.text===undefined&&(mark.source==="logo"||plan.pages[i].title.trim()));
        }else{
          const txt=mark.text;
          must((mark.source==="product"||mark.source==="note")&&typeof txt==="string"&&txt.trim()&&
            !deliveryCopyIssue(txt)&&c.world.heroes.some(h=>h.toLowerCase()===txt.toLowerCase()||
              h.toLowerCase()===txt.toLowerCase()+"s"));
        }
      }
    }
  }
  for(const b of plates){
    const md=await image(b).metadata();
    must(md.width===1536&&md.height===1024&&md.format==="png");
  }
  const type=await editorialType(input.fonts);
  must(type.heading&&type.copy);
  const {paper,ink,ground}=palette;
  const seal=await image(input.logo).ensureAlpha().trim({threshold:1}).png().toBuffer();
  const stock=plates[roles.indexOf("lettering")]??input.media[1].image;
  const design=input.design?readDesignNotes(input.design,input):undefined;
  const notes=(kind:string)=>design?.essays.find(e=>e.kind===kind);
  const v=design?.art?.contour??[],arch=isArch(v);
  const pages:Buffer[]=[];
  let social:Awaited<ReturnType<typeof socialArt>>|undefined;
  for(const [i,role] of roles.entries()){
    const negative=plates[i];
    const job=Object.hasOwn(regs,i)?regs[i]:undefined;

    const p=new Spread(ground,type,true);
    const record=plan.pages[i];
    if(role==="signature"){
      await placeSeal(p,seal,[385,341,1030,518],true);
      pages.push(await p.jpeg());continue;
    }
    const f=job?.field??proof?.pages[i]?.field??record.field;
    const [x,y,w,h]=box(f),title=sentence(record.title),body=sentence(record.body);
    const focus=job?.focus??.5;
    const tag=async(left=0,top=56)=>label(p,role,i,palette,stock,arch,left,top);
    if(record.composition&&role!=="social"){
      await photo(p,negative);
      await directedPlate(p,role,plan,i,f,input,seal,palette,job);
      pages.push(await p.jpeg());continue;
    }
    if(role==="opening"){
      await photo(p,negative);
      const small=title.toLowerCase()===input.name.toLowerCase()?body:title;
      // A deep, busy cover needs a printable foreground. Use the approved
      // half-round and cut bands as a single shape, with the street visible.
      if(arch){
        const edge=min(694,w+110);
        stamp(p,0,0,edge,657,'<path d="M0 0H'+edge+'V220 Q'+edge+' 487 '+(edge-275)+' 487 H0Z" fill="'+paper+'"/>'+
          [0,1,2].map(k=>'<rect y="'+(505+k*28)+'" width="'+(edge-242-k*62)+'" height="'+(15-3*k)+'" fill="'+paper+'"/>').join(""));
        await placeSeal(p,seal,[58,81,edge-136,178],false);
        await set(p,small,[62,294,edge-201,125],ink,49,false);
      }else{
        const width=min(w,720);
        await placeSeal(p,seal,[x,y,width,round(h*.55)],false);
        const coverBottom=await set(p,small,[x,y+h*.62,width,h*.32],ink,job?.size??65,true,false);
        if(body&&small!==body&&coverBottom<876){
          const panel=min(780,max(width,630));
          const start=x<900?0:W-panel-78;
          const sx=start?start+64:x;
          const height=158;
          await expose(p,stock,[start,H-height,panel+78,height],.2,.33);
          stamp(p,start,H-height,panel+78,height,'<rect width="100%" height="100%" fill="'+paper+'" opacity=".58"/>');
          await set(p,body,[sx,H-height+17,panel-63,height-34],ink,39,false,false,.5);
        }
      }
    }else if(role==="origin"){
      // The stock introduced on this page becomes the full surface of
      // the following one. The exposure runs back under its cut edge.
      const right=f.left+f.width/2>=50,side=min(920,max(727,w+130));
      const a=right?0:side-103;
      const area=W-side+103;
      await expose(p,negative,[a,0,area,H],focus);
      await expose(p,stock,[right?W-side:0,0,side,H],.27,.45,1.1,cutEdge(v,side,H,!right));
      const col=right?W-side+141:75,wide=side-217;
      const shade=cutEdge(v,side,H,!right).replace("<path ",'<path fill="'+paper+'" opacity="'+(arch?.17:.61)+'" ');
      if(shade)stamp(p,right?W-side:0,0,side,H,shade);
      await tag();
      const lead=body.match(/^.+?[.!?](?=\s|$)/u)?.[0]??body;
      const briefNote=notes("brief");
      const rationale=briefNote?.details.find(d=>!/[“”]|\b(?:from|in) [A-Z][a-z]{2,}\b/u.test(d));
      const rest=rationale??body.slice(lead.length).trim();
      const bottom=await set(p,briefNote?.title??title,[col,209,wide,306],ink,job?.size??101,true,false,.67);
      const end=await set(p,lead,[col,bottom+64,wide,rest?314:482],ink,rest?55:48,true);
      if(rest)await set(p,rest,[col,end+51,wide,H-end-133],ink,43);
    }else if(role==="lettering"){
      await photo(p,negative);
      if(!arch)tone(p,paper,.28);
      await tag();
      const heroWidth=min(w,1230);
      const markBottom=await placeSeal(p,seal,[x,y+82,heroWidth,h*.51],true);
      p.layers.at(-1)!.blend="multiply";
      const top=max(markBottom+56,round(y+h*.63));
      const y2=await set(p,title,[x,top,heroWidth,97],ink,63,true,true,.4);
      const letter=notes("mark");
      const detail=letter?.details.at(-1);
      const caption=letter&&detail&&letter.body.length+detail.length<=270?letter.body+" "+detail:body;
      await set(p,caption,[x+58,y2+30,heroWidth-116,min(218,H-y2-94)],ink,42,false,true);
    }else if(role==="colour"){
      await photo(p,negative);
      await tag();
      const colours=input.colours;
      must(colours.length>1&&colours.length<=6);
      const desc=(notes("colour")?.body??body).replace(/\s*#[a-f0-9]{6}\b/gi,"");
      const dark=arch,fg=dark?paper:ink;
      if(arch){
        // Let the print photographs meet the measured ink samples.
        // The folded ink sheet uses the same full-height stock as page 3.
        const area=round(W*.434);
        await expose(p,stock,[W-area,0,area,H],.4);
        stamp(p,W-area,0,area,H,'<rect width="100%" height="100%" fill="'+ink+'" opacity=".957"/>');
      }
      const top=arch?113:y,col=arch?W-707:x,width=arch?632:w;
      const bottom=await set(p,title,[col,top,width,242],fg,arch?105:99,true);
      const n=colours.length,step=Math.floor(width/n),d=min(319,step-51);
      const ty=arch?bottom+95:bottom+55;
      for(const [j,k] of colours.entries()){
        const left=round(col+j*step+(step-d)/2);
        const sheet=arch&&k.hex===ink?paper:undefined;
        if(sheet)stamp(p,left-18,ty-18,d+36,d+36,`<rect width="100%" height="100%" fill="${sheet}" rx="8"/>`);
        const shadow=await sharp(svg(d+40,d+40,'<g transform="translate(15 20)" opacity=".36">'+roundel(arch,d,"#211609")+'</g>')).blur(10).png().toBuffer();
        p.layers.push({input:shadow,left:left-10,top:ty-5});
        stamp(p,left,ty,d,d,roundel(arch,d,k.hex));
        const local=arch?fg:approvedTone(k.hex,palette);
        const y1=arch?ty+d+14:ty+round(d*.28);
        await set(p,k.name,[col+j*step+7,y1,step-14,round(d*.21)],local,50,true,true,.5);
        await set(p,k.hex.toUpperCase(),[col+j*step+4,y1+round(d*.22),step-8,round(d*.18)],local,35,false,true,.5);
      }
      const by=ty+d+(arch?197:43);
      await set(p,desc,[col,by,width,H-by-46],fg,42,false,arch);
    }else if(role==="typography"){
      const families=[input.fonts.find(a=>a.role==="display")??input.fonts[0],
        input.fonts.find(a=>a.role==="body")??input.fonts.at(-1)!];
      const sample=body.split(families[0].family)[0].trim();
      const temp=new Spread(ground,type,true);
      await photo(temp,negative);
      if(job?.print)await registerInk(temp,seal,plan,i,job,ink);
      const proofImage=await temp.jpeg();
      const width=arch?1140:1200,height=round(width*2/3);
      const ox=arch?W-width:0,tx=arch?75:width+51,tw=W-width-106;
      await sheetStock(p,stock,paper,.68);
      await expose(p,proofImage,[ox,arch?0:H-height,width,height]);
      const ty=arch?height+16:0;
      const fx=ox+63;
      await set(p,title,[fx,ty+(arch?22:179),width-112,arch?205:168],ink,135,true,false,.42);
      await set(p,sample,[fx,ty+(arch?259:322),width-122,69],ink,49,false,false,.3);
      const band=arch?0:width;
      stamp(p,band,0,W-width,H,'<rect height="100%" width="100%" fill="'+ink+'" opacity=".968"/>');
      await set(p,"Aa",[tx,178,tw,321],paper,315,true,false,.7);
      await set(p,families[0].family,[tx,553,tw,84],paper,69,true);
      const reasons=notes("type")?.details??[];
      const explain=(j:number,fallback:string)=>{
        const note=reasons.find(s=>s.includes(families[j].family));
        return note?.match(/^.+?[.!?](?=\s|$)/u)?.[0]??fallback;
      };
      await set(p,explain(0,"Display"),[tx,649,tw,122],paper,34);
      await set(p,"Aa  0123",[tx,805,tw,123],paper,131);
      await set(p,families[1].family,[tx,953,tw,77],paper,55);
      await set(p,explain(1,"Body and detail"),[tx,1049,tw,127],paper,34);
      await tag(arch?W-width:0);

    }else if(role==="elements"){
      const detail=input.media[1].image;
      const left=arch?0:623,right=arch?1232:70;
      const length=1177;
      await sheetStock(p,stock,paper,.77);
      const top=arch?0:415;
      await expose(p,negative,[left,top,length,785]);
      await expose(p,detail,[left,arch?797:0,length,403],.52,.47);
      await tag();
      const textY=arch?110:215;
      const end=await set(p,title,[right,textY,496,320],ink,105,true,false,.35);
      const last=await set(p,body,[right,end+42,484,1034-end],ink,45);
      if(last<974)await placeSeal(p,seal,[right,last+62,234,109],false);
    }else if(role==="packaging"){
      if(!arch){
        await expose(p,negative,[0,0,W,H-123],.5,.48);
        await expose(p,stock,[0,H-123,W,123],.5,.2);
        stamp(p,0,H-123,W,123,'<rect width="100%" height="100%" fill="'+paper+'" opacity=".65"/>');
        await set(p,title,[58,H-105,465,86],ink,58,true,false,.5);
        await set(p,body,[570,H-103,1170,82],ink,42,false,false,.5);
        await tag();
      }else{
        const width=1260;
        await sheetStock(p,stock,paper,.68);
        await expose(p,negative,[0,H-840,width,840]);
        await expose(p,input.media[0].image,[width+12,0,W-width-12,460],.47,.5);
        const detail=input.media[record.source].image;
        await expose(p,detail,[width+12,472,W-width-12,728],.441,.295,1.69);
        await tag();
        await set(p,title,[54,163,width-105,149],ink,95,true);
        // The shopper sees the name on the package. An internal
        // application title describes a layout and can be different.
        let caption=body;
        for(const a of input.applications){
          const products=c.world.heroes.filter(h=>a.purpose.toLowerCase().includes(h.toLowerCase()));
          if(products.length===1&&a.title&&a.title!==products[0])caption=caption.replaceAll(a.title,()=>products[0]);
        }
        await set(p,caption,[60,270,width-110,82],ink,37);
      }
    }else if(role==="experience"){
      if(arch){
        await expose(p,negative,[0,0,W,995],.5,.484);
        stamp(p,0,995,W,205,'<rect width="100%" height="100%" fill="'+ink+'"/>');
        await set(p,title,[61,1030,693,132],paper,69,true,false,.5);
        await set(p,body,[816,1020,923,152],paper,42,false,false,.5);
        await tag();
      }else{
        await sheetStock(p,stock,paper,.55);
        await expose(p,negative,[0,0,1194,796]);
        const more=input.media,idx=job?.inset??record.source;
        await expose(p,more[5]?.image??more[0].image,[1206,0,594,652],.59,.38);
        await expose(p,more[idx].image,[1206,664,594,536],job?.inset!==undefined ? .27 : .45,.5);
        const end=await set(p,title,[58,854,1086,152],ink,85,true);
        await set(p,body,[61,end+29,1060,H-end-70],ink,42);
        await tag();
      }
    }else if(role==="campaign"){
      // The message lives in the print itself, with full bleed right to
      // the edge. Do not superimpose a pretend advertising interface.
      const coverWidth=min(1230,round(W-w*.82));
      const side=W-coverWidth;
      const left=f.left<50,fieldX=left?0:coverWidth;
      await sheetStock(p,stock,paper,.51);
      if(arch){
        stamp(p,0,0,W,H,'<rect width="100%" height="100%" fill="'+ink+'" opacity=".974"/>');
      }
      const fg=arch?paper:ink;
      const start=left?side:0;
      await expose(p,negative,[start,0,coverWidth,H],focus,.5,1,cutEdge(v,coverWidth,H,!left));
      const ax=fieldX+(left?65:7);
      const base=await set(p,title,[ax,161,side-92,660],fg,job?.size??162,true,false,.78);
      await set(p,body,[ax,base+54,side-109,min(260,H-base-115)],fg,49);
      await tag();
    }else if(role==="social"){
      const bio=plan.social.bio.replace(/^(?:[^.!?]*\b(?:in|from) [\p{Lu}][\p{L} -]+[.!?]\s+)(?=.{10})/u,"");
      social=await socialArt(input,{...plan.social,bio},negative);
      p.layers.push({input:social.page,left:0,top:0});
      if(!record.composition)await tag(0,24);
      social.page=await p.jpeg();
      pages.push(social.page);continue;
    }else if(role==="showcase"){
      await photo(p,negative);
      if(job?.print)await registerInk(p,seal,plan,i,job,ink);
    }else throw Error("unknown_page_role");
    pages.push(await p.jpeg());
  }
  return {pages,social};
}
