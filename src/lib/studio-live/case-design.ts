// A signed editorial manuscript controls the reading order. The press uses the
// master, the actual type and the commissioned images; it has no brand lookup.
import sharp from "sharp";
import {createHash} from "node:crypto";
import type {StudioExportInput,Spread} from "./studio-export";
import type {MobileSpread} from "./contract";
import type {Essay,ArtNotes,Composition,DetailWindow} from "./case-notes";
import {readDesignNotes} from "./case-notes";
import {surveyCase} from "./case-book";
import {typeGroups,viewOf} from "./case-sequence";
import {localFace} from "./studio-type";

type Palette={ink:string;paper:string;ground:string};
type R=[number,number,number,number];
const W=1800,H=1200;
const hash=(b:Uint8Array)=>createHash("sha256").update(b).digest("hex");
const im=(bytes:Uint8Array)=>sharp(bytes,{limitInputPixels:16777216,failOn:"warning"});
const n=(i:number)=>String(i).padStart(2,"0");
const round=Math.round;
const clamp=(a:number,lo:number,hi:number)=>Math.max(lo,Math.min(a,hi));
const svg=(w:number,h:number,e:string)=>Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'">'+e+'</svg>');
const draw=(p:Spread,s:string)=>p.layers.push({input:svg(W,H,s),left:0,top:0});
const disk=(x:number,y:number,r:number)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'"/>';
const inkOn=(x:string,p:Palette)=>{
  const L=(s:string)=>[1,3,5].reduce((a,k,i)=>{
    const b=parseInt(s.slice(k,k+2),16)/255;
    return a+[.2126,.7152,.0722][i]*(b<.04045?b/12.92:((b+.055)/1.055)**2.4);
  },.05);
  return L(x)**2>L(p.ink)*L(p.paper)?p.ink:p.paper;
};

// Smooth interpolation through the editor's measured offsets. This is
// supporting art. It is never added to the primary mark or a photographed pack.
function spine(v:number[],x:number,y:number,w:number,h:number){
  // Preserve a round outline when the samples describe a half ellipse.
  if(v.length>=5&&v.every((u,i)=>Math.abs(u-100*(1-Math.sqrt(1-(2*i/(v.length-1)-1)**2)))<7))
    return "M"+x+" "+(y+h)+" A"+w/2+" "+h+" 0 0 1 "+(x+w)+" "+(y+h);
  const step=w/(v.length-1),at=(i:number)=>y+h*v[clamp(i,0,v.length-1)]/100;
  let d="M"+x+" "+at(0);
  for(let i=1;i<v.length;i++){
    d+=" C"+[x+step*(i-2/3),at(i-1)+(at(i)-at(i-2))/6,x+step*(i-1/3),
      at(i)-(at(i+1)-at(i-1))/6,x+step*i,at(i)].join(" ");
  }
  return d;
}
function brush(p:Spread,v:number[],fg:string,y:number,h:number,weight=2,x=0,w=W){
  if(v.length)draw(p,'<path d="'+spine(v,x,y,w,h)+'" stroke="'+fg+'" fill="none" stroke-width="'+weight+'"/>');
}

// Only crops for windows and detail proofs go through here. The principal
// photographic view is also placed intact with Spread.image.
async function windowArt(p:Spread,image:Uint8Array,[x,y,w,h]:R,cx=.5,cy=.5,zoom=1,shape=""){
  const meta=await im(image).metadata();
  const width=meta.width!,height=meta.height!,r=Math.min(width/w,height/h)/zoom;
  const a=Math.max(1,Math.floor(w*r)),b=Math.max(1,Math.floor(h*r));
  const rect={width:a,height:b,left:clamp(round(width*cx-a/2),0,width-a),top:clamp(round(height*cy-b/2),0,height-b)};
  const source=im(image).extract(rect).resize(w,h,{fit:"fill"}).ensureAlpha();
  if(shape)source.composite([{input:svg(w,h,shape),blend:"dest-in"}]);
  p.layers.push({left:x,top:y,input:await source.png().toBuffer()});
}

// All visible text uses the approved local families. Measure each line to
// position the next block rather than assuming a fixed number of lines.
type Face=Spread["type"]["copy"];
async function text(p:Spread,s:string,box:R,size:number,fg:string,bold=false,
  align:"left"|"mid"|"right"="left",vertical=0,face?:Face){
  const [x,y,w,h]=box;
  if(!s)return y;
  if(x<0||y<0||w<1||h<1||x+w>W||y+h>H)throw Error("invalid_design_bounds");
  // Test the setting at its final size. A title that leaves one short
  // word on a line is reset with the two halves balanced.
  const set=async(value:string)=>p.text(value,x,y,w,h,Math.floor(size),fg,bold,align==="mid",face);
  await set(s);
  if(bold&&s.length<=61&&s.split(" ").length>=4&&h>=size*1.6&&w>=size*5){
    const part=s.split(" ");
    const layer=p.layers.at(-1)!;
    const meta=await im(layer.input as Buffer).metadata();
    if(meta.height!>size*1.45&&meta.height!<size*2.38){
      const choices=part.slice(1).map((_,i)=>[part.slice(0,i+1).join(" "),part.slice(i+1).join(" ")]);
      const penalty=(pair:string[])=>Math.abs(pair[0].length-pair[1].length)+
        (/\b(?:a|an|the|to|of|for|by|with|and)$/i.test(pair[0])?5:0);
      const best=choices.sort((a,b)=>penalty(a)-penalty(b))[0];
      p.layers.pop();
      await set(best.join("\n"));
    }
  }
  const layer=p.layers.at(-1)!;
  const meta=await im(layer.input as Buffer).metadata();
  if(!meta.width||!meta.height||meta.width>w||meta.height>h)throw Error("invalid_design_type");
  layer.left=x+round((w-meta.width)*(align==="mid"?.5:align==="right"?1:0));
  layer.top=y+round((h-meta.height)*vertical);
  return layer.top+meta.height;
}
function words(s:Essay){return [s.body,...s.details].join("\n\n");}
async function article(p:Spread,e:Essay,[x,y,w,h]:R,fg:string,scale=117,centre=false,all=true){
  const align=centre?"mid":"left";
  const copy=all?words(e):e.body;
  const cap=round(h*clamp(.42+(e.title.length-22)*.006-(copy.length-135)*.0005,.3,.54));
  const line=await text(p,e.title,[x,y,w,cap],scale,fg,true,align);
  const start=line+round(clamp(h*.063,32,66));
  await text(p,copy,[x,start,w,y+h-start],w>840?48:42,fg,false,align);
}
const kinds:Record<Essay["kind"],string>={brief:"The name",mark:"Wordmark",type:"Typography",colour:"Colour",
  core:"Core elements",use:"Application",experience:"In use",variation:"In detail",idea:"The idea"};
type Reading={kind:MobileSpread["kind"];title:string;copy:string;source?:number;full?:boolean;start?:number};
interface Task{essay?:Essay;kind:Reading["kind"];source?:number;first?:boolean;last?:boolean;start?:number}

// The list of decisions need not match the list of images. Match uses by
// original index even after a photo editor has changed the shooting order.
function assignments(input:StudioExportInput,essays:Essay[],arch:boolean,directed=false){
  const photo=!!input.casePhotos,media=input.media;
  const tasks:Task[]=[];
  const hasPortrait=photo&&media.length>=6;
  const hasGesture=photo&&media.length>=7;
  // In a people-led story the portrait can open the book. The product still
  // appears in full alongside the introduction. A motif never selects a shot.
  const peopleFirst=hasPortrait&&(input.direction?.intimacy??0)>=65;
  const lead=directed?(peopleFirst?5:undefined):arch&&hasPortrait?5:hasGesture?6:undefined;
  const secondary=photo?0:media.length?0:undefined;
  const onlyArt=secondary===undefined;
  const featured=onlyArt?-(1+(input.direction?.connections[0]??0)):secondary;
  const intro=lead??featured;
  tasks.push({kind:"cover",source:intro,first:true});
  const kind={brief:"story",mark:"logo",type:"type",colour:"colour",core:"core",use:"application",
    experience:"feature",variation:"core",idea:"story"} as const;
  for(const e of essays){
    let source:number|undefined;
    if(e.kind==="brief")source=lead===5?0:hasPortrait?5:undefined;
    if(e.kind==="core"&&media.length>1)source=1;
    if(e.kind==="experience"&&hasGesture)source=6;
    if(e.kind==="use"){
      const pos=input.applications.findIndex((a,i)=>(a.layout??i)===e.index);
      if(pos<0)throw Error("unbound_design_application");
      source=photo?pos+2:-pos-1;
    }
    const count=e.kind==="type"?Math.ceil(typeGroups(input).length/2):
      e.kind==="colour"?Math.ceil(input.colours.length/5):1;
    for(let j=0;j<count;j++)tasks.push({kind:source===0&&photo?"cover":source===undefined&&e.kind==="experience"?"story":kind[e.kind],source,essay:e,
      ...(e.kind==="type"||e.kind==="colour"?{start:j*(e.kind==="type"?2:5)}:{})});
    if(e.kind==="brief"&&lead!==undefined&&lead!==5)tasks.push({kind:"cover",source:0});
  }
  if(lead===5)tasks[0].kind="story";
  if(lead===6)tasks[0].kind="feature";
  for(const i of media.keys()){
    if(tasks.some(t=>t.source===i))continue;
    if(!photo&&input.applications.some(a=>hash(a.image)===hash(media[i].image)))continue;
    const related=input.direction?.frames[i]?.related;
    const near=related===undefined?-1:tasks.findIndex(t=>t.essay?.kind==="use"&&
      (input.applications[related]?.layout??related)===t.essay.index);
    tasks.splice(near<0?tasks.length:near+1,0,{kind:i===6&&photo?"feature":"media",source:i});
  }
  tasks.push({kind:"logo",last:true});
  return tasks;
}


// Divide the trim in the editor's chosen direction. The headline share
// responds to copy length. No contour or category decides the reading axis.
function divide([x,y,w,h]:R,edge:Composition["edge"],amount:number):[R,R]{
  const dx=round(w*amount),dy=round(h*amount);
  switch(edge){
    case "left":return [[x,y,dx,h],[x+dx,y,w-dx,h]];
    case "right":return [[x+w-dx,y,dx,h],[x,y,w-dx,h]];
    case "top":return [[x,y,w,dy],[x,y+dy,w,h-dy]];
    case "bottom":return [[x,y+h-dy,w,dy],[x,y,w,h-dy]];
  }
}
function margin([x,y,w,h]:R,a:number,b=a):R{return [x+a,y+b,w-2*a,h-2*b];}

function pageGround(c:Composition,palette:Palette,prior:string,input:StudioExportInput){
  if(c.tone==="carry")return prior||palette.ground;
  if(c.tone!=="brand")return palette[c.tone];
  const permitted=input.colours.filter(x=>x.proportion!==0);
  return (permitted.find(x=>/primary|signature|brand/i.test(x.role))??
    permitted.find(x=>/accent/i.test(x.role))??permitted[0]).hex;
}

// The same page is used by the printed book, mobile reader and archive replay.
// A secondary detail may run off the trim. The main proof always fits in full.
async function directedPage(input:StudioExportInput,p:Spread,palette:Palette,t:Task,c:Composition,
  seal:Uint8Array,markAspect:number,reading:Reading){
  const {essay:e,source}=t;
  const {edge,focusX,focusY,emphasis,echo}=c;
  const design=input.design!,cue=design.art!;
  const lateral=edge==="left"||edge==="right";
  const scale=emphasis/100,fx=focusX/100,fy=focusY/100;
  const foreground=inkOn(p.background,palette);
  const headline=e?.title??(t.first?design.headline:design.close);
  const density=clamp(reading.copy.length/800,0,1);
  const share=lateral ? .305+scale*.118+density*.135 : .232+scale*.11+density*.204;
  const [copy,art]=divide([0,0,W,H],edge,share);
  const [x,y,w,h]=margin(copy,lateral?62:76,lateral?85:50);
  const main=source===undefined?undefined:viewOf(input,source).image;
  const gesture=echo==="gesture";
  const detail=echo==="detail";
  const mark=async(box:R,pad:number)=>{
    if(p.background!==palette.ground)p.block(palette.ground,...box);
    await p.image(seal,...margin(box,pad));
  };
  const wordsBlock=async(caption:string,point=76+scale*97)=>{
    if(gesture)brush(p,cue.contour,foreground,y+h-55,54,3,x,w);
    const end=h-(gesture?76:0);
    if(lateral){
      const titleHeight=caption?round(end*clamp(.62-caption.length*.00046,.27,.61)):end;
      const line=await text(p,headline,[x,y,w,titleHeight],point,foreground,true,"left",caption ? .45 : .5);
      if(caption)await text(p,caption,[x,line+36,w,y+end-line-36],44,foreground);
    }else{
      const titleWidth=caption?round(w*(.42+scale*.10-density*.128)):w;
      await text(p,headline,[x,y,titleWidth,end],point,foreground,true,"left",.5);
      if(caption)await text(p,caption,[x+titleWidth+55,y,w-titleWidth-55,end],42,foreground,false,"left",.5);
    }
  };
  const accentSource=(slot:DetailWindow["slot"],fallback:Uint8Array)=>{
    const selected=cue.windows?.find(a=>a.slot===slot&&(slot!=="use"||a.index===source));
    return async(box:R)=>selected?
      windowArt(p,input.media[selected.index].image,box,selected.x/100,selected.y/100,selected.zoom/100):
      windowArt(p,fallback,box,fx,fy,1.45+scale);
  };

  if(t.last){
    reading.title=headline;
    await wordsBlock("",107+82*scale);
    const surface=input.casePhotos&&input.media[1]?.image;
    if(detail&&surface){
      const [strip,master]=divide(art,lateral?"bottom":"right",.28);
      await accentSource("core",surface)(strip);
      await mark(master,97);
    }else await mark(art,120);
    return;
  }
  if(t.first){
    reading.title=headline;reading.copy=cue.subject;
    if(lateral){
      await mark([x,y,Math.min(w,360),171],24);
      await text(p,headline,[x,y+216,w,h-423],106+scale*104,foreground,true,"left",.50);
      if(gesture)brush(p,cue.contour,foreground,y+h-166,64,3,x,w);
      await text(p,cue.subject,[x,y+h-86,w,86],36,foreground);
    }else{
      const logoWidth=round(w*.20);
      await mark([x,y,logoWidth,Math.min(h,177)],24);
      const left=x+logoWidth+61;
      await text(p,headline,[left,y,865,h],96+scale*75,foreground,true,"left",.5);
      await text(p,cue.subject,[left+926,y,w-logoWidth-987,h],36,foreground,false,"left",.5);
      if(gesture)brush(p,cue.contour,foreground,y+h+5,40,3,x,w);
    }
    if(source!<0)reading.full=false;
  }else if(!e){
    // A wordless interlude follows the visual's own prominence. It keeps
    // the preceding ground, and never repeats the opening headline.
    const frame=input.direction?.frames[source!];
    const gap=frame?round(160*(1-frame.weight/100)):0;
    await p.image(main!,...margin([0,0,W,H],gap));
    return;
  }else if(e.kind==="type"){
    const offset=t.start??0;
    const types=typeGroups(input).sort((a,b)=>Number(b.bold)-Number(a.bold));
    const group=types.slice(offset,offset+2);
    const caption=[e.body,...e.details.slice(Math.max(2,types.length))].join(" ");
    await wordsBlock(caption);
    const field=margin(art,55,54);
    // Display and practical copy are two different messages even where
    // the identity uses a single family. Preserve each approved cut.
    const samples=types.length===1?[types[0],types[0]]:group;
    const cells=samples.length===1?[field]:divide(field,lateral?"top":"left",.51+scale*.12);
    reading.copy=caption;
    for(const [j,g] of samples.entries()){
      const face=await localFace(g.family,g.bold,g.weight);
      const [left,top,width,height]=margin(cells[j],19,18);
      const name=g.family+(g.weight?" · "+g.weight:"");
      const phrase=cue.specimen[offset+j]??cue.specimen[g.bold?0:1];
      const note=e.details[offset+j];
      const foot=note?186:63;
      await text(p,phrase,[left,top,width,height-foot-16],j?72+34*scale:113+113*scale,
        foreground,g.bold,"left",.55,face);
      await text(p,name,[left,top+height-foot,width,54],37,foreground,g.bold,"left",.5,face);
      if(note)await text(p,note,[left,top+height-125,width,125],32,foreground);
      reading.copy+="\n"+[phrase,name,note].filter(Boolean).join("\n");
    }
    return;
  }else if(e.kind==="colour"){
    await wordsBlock(reading.copy);
    const colours=input.colours.slice(t.start!,t.start!+5);
    const proportions=colours.map(a=>a.proportion??0),sum=proportions.reduce((a,b)=>a+b,0);
    const scaled=colours.every(a=>a.proportion!==undefined);
    // Swatches use the registered proportions, never a sampled photograph.
    // Set names separately so even a small accent stays true to its area.
    let sample=art;
    if(detail&&input.casePhotos){
      const [surface,swatches]=divide(art,lateral?"top":"right",.31);
      await accentSource("colour",input.media[1].image)(surface);
      sample=swatches;
    }
    const [legend,field]=divide(sample,"bottom",Math.min(.42,175/sample[3]));
    let covered=0;
    for(const [i,a] of colours.entries()){
      const portion=scaled?proportions[i]/(sum||1):1/colours.length;
      const start=round(covered*field[2]);covered+=portion;
      const width=round(covered*field[2])-start;
      if(width>0)p.block(a.hex,field[0]+start,field[1],width,field[3]);
      const name=a.name+(a.proportion===undefined?"":" · "+a.proportion+"%");
      const hex=a.hex.toUpperCase();
      reading.copy+="\n"+name+"   "+hex;
      const col=Math.floor(legend[2]/colours.length);
      const at=legend[0]+i*col+20;
      if(scaled)p.block(a.hex,at,legend[1]+13,Math.min(col-40,83),8);
      await text(p,name,[at,legend[1]+19,col-40,legend[3]-91],41,foreground,true,"left",.6);
      await text(p,hex,[at,legend[1]+legend[3]-60,col-40,41],31,foreground);
    }
    return;
  }else if(e.kind==="mark"){
    await wordsBlock(reading.copy);
    if(!detail||!cue.lenses.length)await mark(art,94);
    else{
      const [studies,complete]=divide(art,lateral?"bottom":"right",.32);
      await mark(complete,78);
      if(p.background!==palette.ground)p.block(palette.ground,...studies);
      const [left,top,width,height]=studies;
      const span=Math.floor(width/cue.lenses.length),side=Math.min(span-26,height-48,340);
      for(const [j,lens] of cue.lenses.entries()){
        await windowArt(p,seal,[left+span*j+round((span-side)/2),top+round((height-side)/2),side,side],
          lens.x/100,lens.y/100,Math.max(1,100/(markAspect*lens.span)));
      }
    }
    return;
  }else if(!main){
    // A pause or idea can be led entirely by the approved type system.
    await wordsBlock("",110+scale*90);
    await text(p,reading.copy,margin(art,86),67,foreground,false,"left",.5);
    return;
  }else await wordsBlock(reading.copy);

  if(detail){
    const cut=lateral?(fy<.5?"top":"bottom"):(fx<.5?"left":"right");
    const [strip,rest]=divide(art,cut,.18+.095*(1-scale));
    await accentSource(e?.kind==="use"?"use":"core",main!)(strip);
    await p.image(main!,...rest);
  }else if(input.casePhotos&&(source===5||source===6)){
    // Only the unbranded contextual photographs may bleed across the trim.
    await windowArt(p,main!,art,fx,fy);
  }else await p.image(main!,...art);
}

// Preserve the old contour-based press for signed pre-direction books only.
export async function renderDesignBook(input:StudioExportInput,palette:Palette,
  page:(bg:string)=>Spread,_passages:(s:string)=>string[]){
  const {ink,paper,ground}=palette;
  const notes=readDesignNotes(input.design,input);
  const {seal,markAspect,art:survey}=await surveyCase(input);
  const cue:ArtNotes=notes.art??{subject:"",specimen:[],lenses:[],contour:[]};
  const v=cue.contour;
  const directed=!!cue.opening;
  const arch=!directed&&v.length>3&&v[0]>65&&v.at(-1)!>65&&Math.min(...v)<24;
  const thread=!directed&&!arch&&v.length>0;
  const media=input.media,photo=!!input.casePhotos;
  const windows=cue.windows??[];
  const inset=async(p:Spread,box:R,f:typeof windows[number])=>
    windowArt(p,media[f.index].image,box,f.x/100,f.y/100,f.zoom/100);
  const texture=photo?media[1].image:undefined;
  const plan=assignments(input,notes.essays,arch,directed);
  const pages:Uint8Array[]=[],spreads:MobileSpread[]=[];
  const cols=typeGroups(input).sort((a,b)=>Number(b.bold)-Number(a.bold));
  const mark=async(p:Spread,x:number,y:number,w:number,h:number)=>p.image(seal,x,y,w,h);
  const emit=async(p:Spread,r:Reading)=>{
    const body=await p.jpeg();
    const id=r.source===undefined?undefined:hash(viewOf(input,r.source).image);
    if(!id&&["cover","application","feature","media"].includes(r.kind))throw Error("missing_design_art");
    const reading={publication:true,edition:2,ground:p.background,title:r.title,copy:r.copy,kind:r.kind,
      ...(id?{image:id,...(r.full!==false?{full:true}:{})}:{}),page:hash(body),
      ...(r.kind==="colour"||r.kind==="type"?{start:r.start??0}:{})} as MobileSpread;
    pages.push(body);spreads.push(reading);
  };
  async function folio(p:Spread,label:string,i:number,x=84,y=68,end=1716){
    const fg=inkOn(p.background,palette),width=Math.min(180,round(markAspect*55));
    if(ground===p.background)await mark(p,x,y,width,58);
    else await text(p,input.name,[x,y,Math.max(190,width),55],37,fg,true,"left",.5);
    await text(p,label.toUpperCase(),[x+Math.max(190,width)+41,y+6,Math.max(60,end-x-353),42],27,fg,false,"left",.5);
    if(arch&&end-x>930){
      const top=y+15;
      for(let j=0;j<3;j++)p.block(fg,end-118,top+9*j,46,4);
    }
    await text(p,n(i),[end-60,y,60,55],33,fg,false,"right",.5);
  }
  const label=(e:Essay)=>{
    if(e.kind==="use")return input.applications.find((a,i)=>(a.layout??i)===e.index)!.title;
    return e.kind==="mark"&&cue.lenses.length===0?"The mark":kinds[e.kind];
  };
  let previous="";
  const seen=new Set<string>();
  let usage=0;
  for(const [idx,t] of plan.entries()){
    const {essay:e,source,kind}=t,i=idx+1;
    if(directed){
      const c=t.first?cue.opening!:t.last?cue.closing!:e?.composition??cue.opening!;
      const sheet=!t.first&&!t.last&&!e?previous:pageGround(c,palette,previous,input);
      const p=page(sheet);
      const reading:Reading={kind,source,title:e?.title??"",copy:e?words(e):"",start:t.start};
      await directedPage(input,p,palette,t,c,seal,markAspect,reading);
      await emit(p,reading);
      previous=sheet;
      continue;
    }
    const asset=source!==undefined?viewOf(input,source).image:undefined;
    const position=source!==undefined?source<0?-1-source:source-2:-1;
    const frame=position>=0?input.direction?.frames[source!]??input.direction?.applications?.[position]:undefined;
    const height=source===undefined?0:survey.get(source)!.aspect;
    const hasSource=!!asset&&seen.has(hash(asset));
    const warm=ground===paper;
    const opposite=warm?ink:paper;
    const darkSheet=e&&(e.kind==="type"&&!arch||e.kind==="core"&&arch||e.kind==="variation"||
       e.kind==="use"&&previous===ground&&((frame?.contrast??35)>=45||usage>0));
    const sheet=darkSheet?opposite:ground;
    const p=page(sheet),fg=inkOn(sheet,palette);
    const reading:Reading={kind,source,title:e?.title??"",copy:e?words(e):"",start:t.start};
    const record=async()=>{
      if(asset)seen.add(hash(asset));
      await emit(p,reading);previous=sheet;
    };
    if(t.first){
      reading.title=notes.headline;reading.copy=cue.subject;
      const lifestyle=photo&&(source===5||source===6);
      if(lifestyle&&arch){
        // Raise the photo through the same profile as the motif. Cut only
        // the lower unlettered part of the human scene into narrow bands.
        const shape='<path d="'+spine(v,0,0,1100,570)+' L1100 890 H0Z"/>'+
          [920,965,1007,1047,1085].map((y,k)=>'<rect x="0" y="'+y+'" width="1100" height="'+(31-k*3)+'"/>').join("");
        await windowArt(p,asset!,[700,90,1100,1110],.46,.45,1,shape);
        await mark(p,85,86,448,127);
        await text(p,notes.headline,[85,282,618,656],162,fg,true,"left",.45);
        await text(p,cue.subject.toUpperCase(),[90,1054,579,69],30,fg);
      }else if(lifestyle&&thread){
        const clip='<path d="M126 0 C272 343 -25 717 94 1200 H1200 V0Z"/>';
        await windowArt(p,asset!,[600,0,1200,1200],.50,.49,1,clip);
        await mark(p,97,96,264,132);
        await text(p,notes.headline,[91,320,595,512],158,fg,true,"left",.54);
        brush(p,v,fg,858,154,3,0,722);
        await text(p,cue.subject.toUpperCase(),[97,1039,550,83],29,fg);
      }else{
        await mark(p,85,107,440,180);
        await text(p,notes.headline,[85,342,510,509],120,fg,true,"left",.5);
        await text(p,cue.subject,[85,945,475,140],40,fg);
        await p.image(asset!,630,0,1170,H);
        if(source!<0)reading.full=false;
      }
    }else if(t.last){
      reading.title=notes.close;
      if(arch&&texture){
        const clip='<path d="'+spine(v,0,0,1800,450)+'V470H0Z"/>';
        await windowArt(p,texture,[0,730,1800,470],.5,.69,1,clip);
        await text(p,notes.close,[129,110,1542,315],152,fg,true,"mid",.9);
        await mark(p,612,525,576,150);
      }else{
        if(thread)brush(p,v,fg,371,320,3);
        await text(p,notes.close,[100,118,1600,315],121,fg,true,"mid",.8);
        await mark(p,400,650,1000,387);
      }
    }else if(!e){
      await p.image(asset!,0,0,W,H);
    }else if(e.kind==="brief"){
      if(arch&&asset){
        // Full product silhouette and the words that explain its two halves.
        await folio(p,label(e),i);
        await article(p,e,[80,249,549,846],fg,96);
        await p.image(asset,696,247,1104,736);
        for(let j=0;j<3;j++)p.block(fg,696,1005+j*19,1104,clamp(9-j*2,2,9));
      }else if(asset){
        await folio(p,label(e),i,87,72,906);
        if(thread){
          const clip='<path d="M112 0 C-115 364 167 780 20 1200 H870 V0Z"/>';
          await windowArt(p,asset,[930,0,870,1200],.52,.48,1,clip);
          brush(p,v,fg,1008,141,2,0,984);
        }else await windowArt(p,asset,[951,0,849,1200],.48,.5);
        await article(p,e,[87,231,752,784],fg,122);
      }else{
        await folio(p,label(e),i);
        await text(p,e.title,[93,257,920,668],176,fg,true);
        await text(p,words(e),[1070,312,618,671],53,fg);
      }
    }else if(e.kind==="mark"){
      await folio(p,label(e),i);
      const detail=e.details;
      const stop=detail.length?1117:1710;
      await text(p,e.title,[80,194,stop-90,237],109,fg,true);
      await mark(p,70,462,stop-110,428);
      await text(p,e.body,[86,928,stop-134,219],40,fg);
      const step=Math.floor(965/Math.max(1,detail.length));
      for(const [j,line] of detail.entries()){
        const lens=cue.lenses[j];
        const y=178+j*step;
        const side=Math.min(245,round(step*.47));
        const left=1189;
        if(lens){
          const cut=arch?"":disk(side/2,side/2,side/2);
          if(!arch)draw(p,'<circle cx="'+(left+side/2)+'" cy="'+(y+side/2)+'" r="'+(side/2+1)+'" stroke="'+fg+'" stroke-width="1.5" fill="none"/>');
          await windowArt(p,seal,[left,y,side,side],lens.x/100,lens.y/100,
            Math.max(1,100/(markAspect*lens.span)),cut);
        }
        await text(p,n(j+1),[lens?left+side+38:left,y+4,111,70],44,fg,true);
        const top=y+(lens?side+26:83);
        await text(p,line,[left,top,525,y+step-top-15],36,fg);
      }
      if(!detail.length&&thread)brush(p,v,fg,833,78);

    }else if(e.kind==="colour"){
      const colours=input.colours.slice(t.start!,t.start!+5),total=colours.length;
      reading.copy+="\n"+colours.map(c=>c.name+"   "+c.hex.toUpperCase()).join("\n");
      const captions=async(c:typeof colours[number],x:number,y:number,w:number,h:number)=>{
        const ink=inkOn(c.hex,palette);
        await text(p,c.name,[x,y,w,h-63],58,ink,true,"left",1);
        await text(p,c.hex.toUpperCase(),[x,y+h-44,w,40],32,ink);
      };
      const swatch=async(c:typeof colours[number],box:R)=>{
        p.block(c.hex,...box);
        await captions(c,box[0]+31,box[1]+box[3]-174,box[2]-62,135);
      };
      if(arch&&photo&&total===2){
        await folio(p,label(e),i);
        await article(p,e,[80,222,604,820],fg,105);
        // Let the silhouette of the supporting form carry exact colour,
        // without sampling inks from the photographed paper.
        const first=colours[0].hex===ground?colours[1]:colours[0];
        const second=colours.find(c=>c!==first)!;
        const x=727,w=1073;
        p.block(first.hex,x,172,w,1028);
        draw(p,'<path d="'+spine(v,x+94,258,w-188,442)+' V700 H'+(x+94)+'Z" fill="'+second.hex+'"/>');
        for(let j=0;j<4;j++)p.block(second.hex,x+40,721+j*44,w-80,32-j*5);
        await captions(first,x+60,959,445,141);
        p.block(second.hex,x+527,907,w-527,293);
        await captions(second,x+570,959,465,141);
      }else{
        await folio(p,label(e),i);
        const sample=windows.find(f=>f.slot==="colour");
        const start=sample?748:0;
        if(sample)await inset(p,[0,568,start,632],sample);
        await text(p,e.title,[83,182,838,314],107,fg,true,"left",.35);
        await text(p,words(e),[972,207,730,318],43,fg);
        for(const [j,c] of colours.entries()){
          const w=Math.floor((W-start)/total);
          await swatch(c,[start+j*w,568,j===total-1?W-start-j*w:w,632]);
        }
        if(thread&&total===2){
          const mid=(W+start)/2;
          brush(p,v,inkOn(colours[0].hex,palette),610,214,3,start,mid-start);
          brush(p,v,inkOn(colours[1].hex,palette),610+214*(v.at(-1)!-v[0])/100,214,3,mid,W-mid);
        }
      }
    }else if(e.kind==="type"){
      await folio(p,label(e),i);
      const group=cols.slice(t.start!,t.start!+2);
      const specimens=cue.specimen.length?cue.specimen:[input.name,input.applications[0].title];
      const samples=group.map((_,j)=>specimens[j]??input.name);
      reading.copy=[e.body,...group.flatMap((g,j)=>[g.family,samples[j]]),...e.details].join("\n");
      const members=await Promise.all(group.map(g=>localFace(g.family,g.bold,g.weight)));
      const supplemental=e.details.slice(group.length);
      const body=[e.body,...supplemental].join(" ");
      if(arch){
        await text(p,e.title,[84,195,948,245],112,fg,true);
        await text(p,body,[1092,201,623,220],39,fg);
        const step=Math.floor(680/group.length);
        for(const [j,g] of group.entries()){
          const y=466+step*j;
          p.block(fg,84,y,1632,3);
          await text(p,samples[j],[83,y+47,897,step-94],j?72:157,fg,g.bold,"left",.4,members[j]);
          await text(p,g.family,[1074,y+43,605,62],44,fg,g.bold,"left",0,members[j]);
          await text(p,e.details[j]??"",[1075,y+124,613,step-145],37,fg);
        }
      }else{
        await text(p,e.title,[84,195,975,225],112,fg,true);
        await text(p,body,[1100,196,580,201],40,fg);
        if(thread)brush(p,v,fg,723,132,2);
        const band=round(1610/group.length);
        for(const [j,g] of group.entries()){
          const x=85+j*band;
          await text(p,samples[j],[x,428,band-59,282],j?73:183,fg,g.bold,"left",.55,members[j]);
          await text(p,g.family,[x,861,band-42,63],44,fg,g.bold,"left",.2,members[j]);
          await text(p,e.details[j]??"",[x,958,band-62,196],37,fg);
        }
      }
    }else if(e.kind==="core"&&asset){
      // Give the detail a full placement. Compare to a different scale
      // elsewhere in the actual set without manufacturing additional artwork.
      if(arch){
        await folio(p,label(e),i,78,67,787);
        await article(p,e,[78,231,677,875],fg,123);
        const pair=windows.filter(f=>f.slot==="core");
        await p.image(asset,814,pair.length?36:72,986,pair.length?659:1056);
        if(pair.length){
          const h=pair.length===1?461:240;
          for(const [j,f] of pair.entries())await inset(p,[814,711+j*(h+12),986,h],f);
        }
      }else if(thread){
        await folio(p,label(e),i);
        await text(p,e.title,[81,177,890,173],106,fg,true);
        await p.image(asset,0,435,1146,764);
        await text(p,words(e),[1220,462,490,664],43,fg);
        brush(p,v,fg,281,145,3);
      }else{
        await folio(p,label(e),i);
        await article(p,e,[82,259,552,865],fg);
        await p.image(asset,708,163,1092,930);
      }
    }else if(e.kind==="use"&&asset){
      const order=usage++;
      // Distribute the main plate, inscription and optional detail along
      // different axes. Fit to aspect, content length and the preceding cut.
      const weight=(frame?.weight??60)/100;
      const aspect=clamp(height,.4,3);
      const fullHeight=aspect<1.12;
      const annotated=photo&&order>0&&weight>.58&&aspect>1.3&&!hasSource;
      const more=words(e).length;
      const wide=!fullHeight&&(more>225||(!annotated&&weight>.55&&previous!==opposite));
      // Compare the evidence demands of the three uses. Reserve the
      // largest image for a scene with handling, a detail strip for
      // a surface study, and a quieter treatment for the longest caption.
      const linked=!!input.direction?.frames.some((f,j)=>j>=5&&f.related===position);
      const talk=notes.essays.filter(a=>a.kind==="use").sort((a,b)=>words(b).length-words(a).length);
      const detail=windows.find(f=>f.slot==="use"&&f.index===source);
      if(arch&&photo&&linked&&detail){
        await p.image(asset,0,0,1320,880);
        await inset(p,[1333,0,467,880],detail);
        await text(p,label(e).toUpperCase(),[78,935,765,44],28,fg);
        await text(p,e.title,[73,994,760,160],91,fg,true);
        await text(p,words(e),[926,935,701,206],40,fg);
        await text(p,n(i),[1660,935,66,44],32,fg);
      }else if(arch&&photo&&!fullHeight&&e===talk[0]){
        await folio(p,label(e),i);
        await p.image(asset,635,230,1164,776);
        await article(p,e,[86,270,477,749],fg,110);
        for(let j=0;j<3;j++)p.block(fg,635,1030+21*j,1165,11-j*2);
      }else if(arch&&photo&&!fullHeight&&detail){
        await p.image(asset,0,0,1344,896);
        await text(p,n(i),[1602,67,115,69],48,fg,false,"right");
        await text(p,label(e).toUpperCase(),[1409,197,330,144],37,fg);
        // A measured slice of the printing surface replaces a second
        // large rendering of the whole pack.
        await inset(p,[1359,372,441,524],detail);
        await text(p,e.title,[77,932,747,213],98,fg,true,"left",.5);
        await text(p,words(e),[900,934,812,204],43,fg,false,"left",.5);
      }else if(wide){
        const bh=clamp(round(239+more*.38),262,415);
        const wh=H-bh;
        const ww=Math.min(W,round(wh*aspect));
        const left=detail?W-ww:round((W-ww)/2);
        await p.image(asset,left,0,ww,wh);
        const gutter=W-ww;
        if(gutter>160&&photo&&detail){
          await inset(p,[0,0,gutter-13,wh],detail);
        }
        await text(p,label(e).toUpperCase(),[75,wh+38,719,48],29,fg);
        await text(p,n(i),[1652,wh+44,77,45],31,fg,false,"right");
        await text(p,e.title,[72,wh+107,755,bh-143],87,fg,true);
        await text(p,words(e),[887,wh+51,695,bh-91],40,fg);
      }else if(annotated&&!arch){
        const left=order%2===1;
        const width=round(1080+140*weight),h=round(width/aspect);
        const x=left?0:W-width,col=left?width+68:73;
        const cw=W-width-131;
        await p.image(asset,x,round((H-h)/2),width,h);
        await folio(p,label(e),i,82,54,1710);
        await article(p,e,[col,round((H-h)/2)+18,cw,h-32],fg,90);
        if(thread)brush(p,v,fg,1070,111,2);
      }else{
        const width=clamp(round(H*aspect),790,1080);
        const left=arch?order!==2:order===1;
        const x=left?0:W-width,col=left?width+79:79,cw=W-width-154;
        await folio(p,label(e),i);
        if(photo&&arch&&aspect>1.21){
          const bh=Math.min(770,round(width/aspect));
          const k=media[0].image;
          await p.image(asset,x,176,width,bh);
          const by=176+bh+16;
          await windowArt(p,k,[x,by,width,1198-by],.52,.64,1.7);
        }else await p.image(asset,x,169,width,971);
        await article(p,e,[col,294,cw,799],fg,113);
      }
    }else if(e.kind==="experience"&&asset){
      if(arch){
        await windowArt(p,asset,[0,0,W,H]);
        // A clean, unbranded scene may have no safe surface for words.
        // Keep the caption on a paper strip rather than printing on the cup.
        p.block(sheet,0,933,W,267);
        await text(p,e.title,[77,974,902,186],79,fg,true,"left",.5);
        await text(p,words(e),[1081,974,635,186],46,fg,false,"left",.5);
      }else{
        // Bring a touch, the message and the physical material into one
        // continuous composition. The bands carry one line between panels.
        if(texture&&thread){
          await windowArt(p,texture,[0,0,513,1200],.13,.43,1.08);
          await windowArt(p,asset,[1216,0,584,1200],.495,.595,1.24);
          await mark(p,751,117,230,110);
          await text(p,e.title,[572,298,594,380],93,fg,true,"mid",.65);
          await text(p,words(e),[603,847,527,253],39,fg,false,"mid");
          brush(p,v,fg,658,177,3);
        }else{
          await folio(p,label(e),i);
          await article(p,e,[82,285,617,841],fg,111);
          await windowArt(p,asset,[764,185,1036,954],.55,.63,1.3);
        }
      }
    }else{
      await folio(p,label(e),i);
      await text(p,e.title,[102,216,1496,402],157,fg,true);
      await text(p,words(e),[583,700,1054,418],57,fg);
      if(thread)brush(p,v,fg,535,138,2);
    }
    await record();
  }
  return {pages,spreads};
}
