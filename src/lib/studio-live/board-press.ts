// Studio owns all flat artwork. The photographic commission supplies context
// and material, never the master, campaign copy, colour keys or type specimens.
import sharp,{type OverlayOptions} from "sharp";
import type {BoardArt} from "./moodboard";
import type {StudioBrief} from "./studio-director";
import type {Screen} from "./contract";
import {localFace,outlinedText} from "./studio-type";

type Rect=[number,number,number,number];
type Face=NonNullable<Awaited<ReturnType<typeof localFace>>>;
type Layer=OverlayOptions[];
const W=1536,H=1024;
const open=(src:Uint8Array)=>sharp(src,{limitInputPixels:16_777_216,failOn:"warning"});
const sheet=(width:number,height:number,background:string)=>sharp({create:{width,height,channels:3,background}});
const clean=(s:unknown)=>typeof s==="string"&&s.trim()&&s.length<=160&&!/[<>\p{Cc}\p{Cf}]/u.test(s);
function need(value:unknown,reason="invalid_board_identity"):asserts value{
  if(!value)throw Error(reason);
}
function lum(hex:string){
  return [1,3,5].reduce((sum,p,i)=>{
    const n=parseInt(hex.slice(p,p+2),16)/255;
    return sum+[.2126,.7152,.0722][i]*(n<=.04045?n/12.92:((n+.055)/1.055)**2.4);
  },0);
}
const contrast=(a:number,b:number)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05);

async function identity(b:StudioBrief,art:BoardArt,master:Uint8Array){
  const {colours,fonts}=JSON.parse(b.identity) as Pick<Screen,"colours"|"fonts">;
  need(Array.isArray(colours)&&colours.length>=2&&colours.every(c=>c&&clean(c.name)&&/^#[\da-f]{6}$/i.test(c.hex)));
  need(Array.isArray(fonts)&&fonts.every(f=>f&&clean(f.role)&&clean(f.family)));
  need(clean(b.name)&&clean(art.headline)&&clean(art.support)&&(art.posts.length===0||(art.posts.length>=1&&art.posts.length<=4))&&
    art.posts.every(p=>clean(p.line)),"invalid_board_copy");
  const heading=fonts.find(f=>/^(display|title|headline)$/i.test(f.role))??fonts.find(f=>/^heading$/i.test(f.role));
  const body=fonts.find(f=>/^body$/i.test(f.role))??fonts.find(f=>/^caption$/i.test(f.role));
  need(heading&&body,"missing_board_type");
  const [title,copy]=await Promise.all([localFace(heading.family,true,heading.weight),localFace(body.family,false,body.weight)]);
  need(title&&copy,"missing_board_type");
  const source=open(master);
  const meta=await source.metadata();
  need(meta.format==="png"&&meta.hasAlpha&&!meta.pages,"invalid_board_master");
  const {data:mark,info}=await source.trim({threshold:1}).png().toBuffer({resolveWithObject:true});
  const pixels=await open(mark).resize(80,80,{fit:"inside"}).toColourspace("srgb").ensureAlpha().raw().toBuffer();
  let sum=0,mass=0;
  for(let i=0;i<pixels.length;i+=4){
    sum+=lum("#"+pixels.subarray(i,i+3).toString("hex"))*pixels[i+3];
    mass+=pixels[i+3];
  }
  need(mass>0,"invalid_board_master");
  const best=(l:number)=>colours.slice().sort((a,b)=>contrast(l,lum(b.hex))-contrast(l,lum(a.hex)))[0].hex;
  const paper=colours.find(c=>/^(canvas|paper|background)$/i.test(c.role))?.hex??best(sum/mass);
  const ink=colours.find(c=>/^(ink|text|foreground)$/i.test(c.role))?.hex??best(lum(paper));
  // Registration may approve a reverse or accent master. Keep its own
  // backing on the logo panel without changing the palette for body copy.
  const backing=b.boardPaper??paper;
  need(typeof backing==="string"&&colours.some(c=>c.hex.toLowerCase()===backing.toLowerCase()),"invalid_board_paper");
  need(contrast(lum(backing),sum/mass)>=2&&contrast(lum(ink),lum(paper))>=4.5,"board_contrast");
  const roles=[heading,body].map((f,i)=>({
    family:f.family,caption:f.role.charAt(0).toUpperCase()+f.role.slice(1)+"   "+(i?copy:title)[0]["OS/2"].usWeightClass
  }));
  return {title,copy,mark,aspect:info.width/info.height,paper,backing,ink,colours,roles};
}
type Identity=Awaited<ReturnType<typeof identity>>;

// Integrated artwork still requires an approved master, the actual font cuts
// and printable words. None of these checks should impose a press layout.
export async function prepareBoardIdentity(b:StudioBrief,art:BoardArt,master:Uint8Array){
  const {title,copy,roles,colours}=await identity(b,art,master);
  function glyphs(face:Face,lines:string[]){
    for(const char of new Set(lines.join("").normalize("NFC"))){
      need(face.some(font=>font.hasGlyphForCodePoint(char.codePointAt(0)!)),"studio_missing_glyph");
    }
  }
  glyphs(title,[art.headline,roles[0].family,...art.posts.map(p=>p.line)]);
  glyphs(copy,[art.support,roles[1].family,...colours.flatMap(c=>[c.name,c.hex])]);
}

// Pack the negative space around an uncropped 3:2 picture. Search both axes,
// split lengths and groupings. A tall mark, longer headline, extra swatches or
// a profile change the optimum instead of shrinking text into preset slots.
type Block="mark"|"story"|"type"|"colour"|"profile"|"posts";
function arrange(a:Identity,art:BoardArt){
  const items:{id:Block;ratio:number;minW:number;minH:number}[]=[
    {id:"mark",ratio:a.aspect,minW:215,minH:145},
    {id:"story",ratio:Math.max(.85,2.2-art.headline.length/48-art.support.length/180),minW:315,minH:210},
    {id:"type",ratio:1.8,minW:280,minH:164},
    {id:"colour",ratio:a.colours.length*.66,minW:248,minH:Math.ceil(a.colours.length/2)*74+22}
  ];
  if(art.posts.length)items.push({id:"profile",ratio:1.36,minW:290,minH:art.support.length>65?275:212},{id:"posts",ratio:2.4,minW:580,minH:210});
  let best=Infinity,result:{w:number;h:number;blocks:Map<Block,Rect>}|undefined;
  const dense=/\b(dense|collage|crowd|layered|montage|close[- ]?up)\b/i.test(art.composition);
  const intimate=/\b(quiet|intimate|close|people|exchange|faces|portrait|pause)\b/i.test(art.composition);
  const material=/\b(tactile|texture|surfaces?|macro|touch|contact|grain)\b/i.test(art.composition);
  const movement=/\b(motion|stride|speed|silhouette|flow|distance|distances)\b/i.test(art.composition);
  const target=(art.posts.length?360:300)+Math.max(0,a.colours.length-3)*11+
    (dense?-18:0)+(intimate?45:0)+(movement?-28:0);
  // Keep a tactile colour sample close to the object, a long gesture next
  // to a horizontal run of type, or an intimate story in a narrower measure.
  const vertical=/\b(vertical|column|downward|descending|upright)\b/i.test(art.composition);
  const prefersRail=(id:Block)=>id==="colour"&&material||id==="story"&&intimate;
  const prefersBand=(id:Block)=>id==="type"&&movement||id==="mark"&&a.aspect>3.5;
  if(material)items.sort((x,y)=>Number(y.id==="colour")-Number(x.id==="colour"));
  if(intimate)items.sort((x,y)=>Number(y.id==="story")-Number(x.id==="story"));
  for(let w=1089;w<=1260;w+=9){
    const h=w*2/3;
    for(const fullSide of [true,false]){
      for(let mask=1;mask<(1<<items.length)-1;mask++){
        const blocks=new Map<Block,Rect>();
        function flow(across:boolean,length:number,depth:number){
          // Compare a run across the page with a stack of portrait crops.
          // Let the same campaign turn the corner without rotating text.
          const list=items.filter((_,i)=>Boolean(mask&(1<<i))===across).map(item=>
            !across&&item.id==="posts"?{...item,ratio:1/3,minW:220,minH:605}:item);
          const ideal=list.map(item=>depth*(across?item.ratio:1/item.ratio));
          const minimum=list.map(item=>across?item.minW:item.minH);
          const sum=(v:number[])=>v.reduce((x,y)=>x+y,0);
          const extra=length-sum(minimum),total=sum(ideal);
          if(extra<0)return Infinity;
          let at=0,cost=0;
          for(const [j,item] of list.entries()){
            const span=j===list.length-1?length-at:minimum[j]+Math.round(extra*ideal[j]/total);
            const rect:Rect=across?[at,h,span,depth]:[w,at,depth,span];
            if(rect[2]<item.minW||rect[3]<item.minH)return Infinity;
            const weight=item.id==="posts"?4:item.id==="mark"?0.52:1;
            cost+=weight*Math.log(rect[2]/rect[3]/item.ratio)**2;
            if(across?prefersRail(item.id):prefersBand(item.id))cost+=1.5;
            if(item.id==="posts"){
              if(across&&(vertical||material))cost+=vertical?9:3;
              if(!across&&movement&&!vertical)cost+=3;
            }
            blocks.set(item.id,rect);
            at+=span;
          }
          return cost;
        }
        const cost=((W-w-target)/95)**2+flow(true,fullSide?w:W,H-h)+flow(false,fullSide?H:h,W-w);
        if(cost<best){best=cost;result={w,h,blocks};}
      }
    }
  }
  need(result,"board_content_does_not_fit");
  return result;
}

async function words(layer:Layer,face:Face,colour:string,text:string,[x,y,w,h]:Rect,
  size:number,min:number,center=false,align=.5){
  for(let px=size;px>=Math.min(min,12);px=Math.max(11,px-Math.max(1,Math.floor((px-Math.min(min,12))/5)))){
    const r=await outlinedText(face,text,colour,w,h,px,center,true);
    if(!r)continue;
    const top=y+Math.round((h-r.info.height)*align);
    layer.push({input:r.data,left:x+(center?Math.floor((w-r.info.width)/2):0),top});
    return top+r.info.height;
  }
  throw Error("board_copy_does_not_fit");
}
async function logo(layer:Layer,mark:Buffer,[x,y,w,h]:Rect){
  const {data,info}=await open(mark).resize(w,h,{fit:"inside"}).png().toBuffer({resolveWithObject:true});
  layer.push({input:data,left:x+Math.round((w-info.width)/2),top:y+Math.round((h-info.height)/2)});
}

async function palette(layer:Layer,a:Identity,[x,y,w,h]:Rect){
  const n=a.colours.length;
  const cols=Math.min(n,Math.floor(w/122),Math.max(1,Math.round(Math.sqrt(n*w/h*.7))));
  const rows=Math.ceil(n/cols);
  need(h/rows>=68,"board_palette_does_not_fit");
  for(const [i,c] of a.colours.entries()){
    const row=Math.floor(i/cols),col=i%cols,count=Math.min(cols,n-row*cols);
    const l=Math.round(w*col/count),t=Math.round(h*row/rows),cw=Math.round(w*(col+1)/count)-l,ch=Math.round(h*(row+1)/rows)-t;
    const high=[a.ink,a.paper].sort((p,q)=>contrast(lum(c.hex),lum(q))-contrast(lum(c.hex),lum(p)))[0];
    // When neither approved text colour reads over a midtone, keep the
    // chip and set its label separately on the approved canvas.
    const separate=contrast(lum(c.hex),lum(high))<4.5;
    const fg=separate?a.ink:high;
    layer.push({input:await sheet(cw,separate?ch-49:ch,c.hex).png().toBuffer(),left:x+l,top:y+t});
    const offset=separate?5:ch>110?20:9;
    await words(layer,a.copy,fg,c.name,[x+l+14,y+t+(separate?ch-49:6),cw-28,separate?20:ch-offset-30],21,15,false,1);
    await words(layer,a.copy,fg,c.hex,[x+l+14,y+t+ch-offset-19,cw-28,19],17,15);
  }
}
async function type(layer:Layer,a:Identity,[x,y,w,h]:Rect){
  const across=w/h>2.3&&w>=455;
  for(const [i,r] of a.roles.entries()){
    const width=(across?Math.floor(w/2):w),height=across?h:Math.floor(h/2);
    const l=x+22+(across?i*width:0),t=y+(across?0:i*height);
    await words(layer,i?a.copy:a.title,a.ink,r.family,[l,t+6,width-44,height-44],across?42:34,17,false,1);
    await words(layer,a.copy,a.ink,r.caption,[l,t+height-31,width-44,21],16,15,false,0);
  }
}
async function story(layer:Layer,a:Identity,art:BoardArt,[x,y,w,h]:Rect){
  const inset=Math.round(Math.min(w,h)*.1);
  layer.push({input:await sheet(w,h,a.ink).png().toBuffer(),left:x,top:y});
  const split=Math.round(h*(.64-Math.min(.12,art.support.length/900)));
  await words(layer,a.title,a.paper,art.headline,[x+inset,y+inset,w-2*inset,split-inset],78,22,false,1);
  await words(layer,a.copy,a.paper,art.support,[x+inset,y+split+15,w-2*inset,h-split-inset-15],23,15,false,0);
}

// Make the campaign from the same negative. A headline, a full-bleed detail
// and a photographic proof have different jobs. Their order follows the plan.
function postFrame([x,y,w,h]:Rect,i:number):Rect{
  const span=w>h?w:h;
  const start=Math.round(span*i/3),length=Math.round(span*(i+1)/3)-start;
  return w>h?[x+start,y,length,h]:[x,y+start,w,length];
}
async function campaign(a:Identity,art:BoardArt,src:Uint8Array,rect:Rect){
  const poster=art.posts.slice().sort((p,q)=>p.line.length-q.line.length)[0];
  const macro=art.posts.find(p=>p!==poster&&/\b(close|texture|detail|macro|crop)\b/i.test(p.visual));
  const feature=macro??art.posts.find(p=>p!==poster)!;
  return Promise.all(art.posts.map(async(p,i)=>{
    const [,,width,h]=postFrame(rect,i);
    const layer:Layer=[];
    const margin=Math.round(width*.08);
    if(p===poster){
      await words(layer,a.title,a.paper,p.line,[margin,margin,width-2*margin,h-2*margin],72,16,true);
      return sheet(width,h,a.ink).composite(layer).png().toBuffer();
    }
    // Two disjoint source regions. Never reverse or distort the master.
    const side=(feature===p)===/\bright\b/i.test(feature.visual);
    const left=side?W/2:0;
    const tight=p===macro,upper=/\b(top|upper)\b/i.test(p.visual);
    const crop=open(src).extract(tight
      ?{left:side?W*2/3:0,top:upper?0:H/2,width:W/3,height:H/2}
      :{left,top:0,width:W/2,height:H});
    if(p===feature){
      const light=lum(a.ink)>lum(a.paper)?a.ink:a.paper;
      const shade=light===a.ink?a.paper:a.ink;
      const veil=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+h+'">'+
        '<linearGradient id="v" x1="0" x2="0" y1="1" y2="0"><stop stop-color="'+shade+'" stop-opacity=".95"/>'+
        '<stop offset=".45" stop-color="'+shade+'" stop-opacity=".66"/><stop offset=".78" stop-color="'+shade+'" stop-opacity="0"/></linearGradient>'+
        '<rect width="100%" height="100%" fill="url(#v)"/></svg>');
      layer.push({input:veil,left:0,top:0});
      await words(layer,a.title,light,p.line,[margin,Math.floor(h/2),width-2*margin,Math.floor(h/2)-margin],35,15,false,1);
      // Protect heads on human-led features and retain the object under
      // the gesture on a detail. Explicit framing in the plan takes priority.
      const lower=/\b(bottom|low|lower)\b/i.test(p.visual)||tight&&!upper;
      return crop.resize(width,h,{fit:"cover",position:lower?"south":"north"}).composite(layer).png().toBuffer();
    }
    const base=Math.round(h*(p.line.length<22?0.71:0.60));
    layer.push({input:await crop.resize(width,base,{fit:"cover",position:sharp.strategy.attention}).png().toBuffer(),left:0,top:0});
    await words(layer,a.copy,a.ink,p.line,[margin,base+4,width-2*margin,h-base-8],24,15,true);
    return sheet(width,h,a.paper).composite(layer).png().toBuffer();
  }));
}

async function profile(layer:Layer,a:Identity,art:BoardArt,name:string,posts:Buffer[],[x,y,w,h]:Rect,src:Uint8Array){
  const pad=15,size=Math.floor(Math.min((w-2*pad-6)/3,h*.46));
  const t=y+h-pad-size;
  // A profile avatar is the only circular crop. It is part of the social
  // channel, never exported as an invented brand device or substitute mark.
  const diameter=Math.min(Math.round(w*.21),t-y-pad-10),r=diameter/2;
  const mask=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+diameter+'" height="'+diameter+'"><circle cx="'+r+'" cy="'+r+'" r="'+r+'"/></svg>');
  const avatar=await open(src).resize(diameter,diameter,{fit:"cover",position:sharp.strategy.attention})
    .ensureAlpha().composite([{input:mask,blend:"dest-in"}]).png().toBuffer();
  layer.push({input:avatar,left:x+pad,top:y+pad+Math.round((t-y-pad-10-diameter)/2)});
  const l=Math.round(w*.29);
  const bio:Layer=[];
  const end=await words(bio,a.title,a.ink,name,[x+l,y+pad,w-pad-l,29],26,16,false,0);
  const bottom=await words(bio,a.copy,a.ink,art.support,[x+l,end+6,w-pad-l,t-end-13],18,14,false,0);
  for(const title of bio)layer.push({...title,top:title.top!+Math.floor((t-bottom-10)/2)});
  for(const [i,p] of posts.entries()){
    const tile=await open(p).resize(size,size,{fit:"contain",background:a.paper}).png().toBuffer();
    layer.push({input:tile,left:x+Math.round((w-3*size-6)/2)+i*(size+3),top:t});
  }
}

async function layout(b:StudioBrief,art:BoardArt,master:Uint8Array){
  const a=await identity(b,art,master);
  const {w,h,blocks}=arrange(a,art);
  const layer:Layer=[];
  const [x,y,mw,mh]=blocks.get("mark")!;
  if(a.backing!==a.paper)layer.push({input:await sheet(mw,mh,a.backing).png().toBuffer(),left:x,top:y});
  await logo(layer,a.mark,[x+30,y+26,mw-60,mh-52]);
  await type(layer,a,blocks.get("type")!);
  await palette(layer,a,blocks.get("colour")!);
  await story(layer,a,art,blocks.get("story")!);
  return {a,w,h,blocks,layer};
}
async function finish(b:StudioBrief,art:BoardArt,master:Uint8Array,src:Uint8Array){
  const {a,w,h,blocks,layer}=await layout(b,art,master);
  if(art.posts.length){
    const area=blocks.get("posts")!;
    const posts=await campaign(a,art,src,area);
    await profile(layer,a,art,b.name,posts,blocks.get("profile")!,src);
    for(const [i,p] of posts.entries()){
      const [left,top]=postFrame(area,i);
      layer.push({input:p,left,top});
    }
  }
  return {a,w,h,blocks,layer};
}

export async function prepareBoardPress(b:StudioBrief,art:BoardArt,master:Uint8Array){
  // Shape every word before requesting the image. The disposable flat field
  // exercises identical crop bounds and type constraints, with no I/O.
  await finish(b,art,master,await sheet(W,H,"#ffffff").png().toBuffer());
}

export async function pressBoard(b:StudioBrief,art:BoardArt,master:Uint8Array,photography:Uint8Array):Promise<Buffer>{
  const source=open(photography),m=await source.metadata();
  need(m.format==="png"&&m.width===W&&m.height===H&&!m.pages,"invalid_board_photograph");
  const {a,w,h,blocks,layer}=await finish(b,art,master,photography);
  // Let the eye enter beside the calmer photographic edge. Translate whole
  // blocks, never mirror the lettering, swap the posts or cover the picture.
  const bytes=await source.clone().resize(48,32).removeAlpha().greyscale().raw().toBuffer();
  const energy=(x:number)=>Array.from({length:31},(_,i)=>Math.abs(bytes[48*i+x]-bytes[48*i+48+x])).reduce((n,v)=>n+v,0);
  const start=/\b(?:starting|start|opens?|begin|from) (?:on |at )?(?:the )?(left|right)\b/i.exec(art.composition)?.[1];
  const left=start?start.toLowerCase()==="right":energy(0)<energy(47);
  if(left){
    const side=Array.from(blocks.values()).filter(([x])=>x===w);
    const bottom=Math.max(...side.map(([,y,,sh])=>y+sh));
    for(const item of layer){
      if(item.top!<bottom)item.left=item.left!+(item.left!>=w?-w:W-w);
    }
  }
  const photo=await source.resize(w,h,{fit:"inside"}).png().toBuffer();
  layer.push({input:photo,left:left?W-w:0,top:0});
  return sheet(W,H,a.paper).composite(layer).png().toBuffer();
}
