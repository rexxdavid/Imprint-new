import {createHash} from "node:crypto";
import sharp,{type OverlayOptions} from "sharp";
import {deliveryCopyIssue,assertPublicCopy} from "./publication";
import type {StudioExportInput} from "./studio-export";
import {editorialType,outlinedText,type EditorialType} from "./studio-type";

export type SocialCopy={bio:string;posts:{headline:string;line:string;source:number}[]};
type Rect=[number,number,number,number];
type Panel=OverlayOptions[];
type Post=SocialCopy["posts"][number];
const W=1080,H=1350;
const image=(b:Uint8Array)=>sharp(b,{limitInputPixels:16_777_216,failOn:"warning"});
const surface=(width:number,height:number,background:string)=>
  sharp({create:{width,height,channels:3,background}});
const vector=(w:number,h:number,s:string)=>
  Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'">'+s+'</svg>');
function requireArt(ok:unknown):asserts ok{if(!ok)throw Error("invalid_social_art");}

function checkedCopy(input:StudioExportInput,copy:SocialCopy){
  const clean=(s:string,n:number)=>typeof s==="string"&&s.trim()===s&&s.length>0&&s.length<=n&&
    !/[\p{Cc}\p{Cf}]|\b(?:followers?|views|reviews|engagement|stockists?|launching|discounts?|promo code|sold out)\b|\d+\s*(?:%|[km]?\s*likes?\b)/iu.test(s);
  requireArt(copy&&clean(copy.bio,75)&&!deliveryCopyIssue(copy)&&Array.isArray(copy.posts)&&copy.posts.length>=1&&copy.posts.length<=4);
  const shots=new Set<string>(),jobs=new Set<string>();
  for(const p of copy.posts){
    requireArt(p&&clean(p.headline,35)&&(p.line===""||clean(p.line,55))&&Number.isInteger(p.source)&&
      p.source>=0&&p.source<input.media.length&&input.media[p.source].image?.length);
    shots.add(createHash("sha256").update(input.media[p.source].image).digest("hex"));
    jobs.add(p.headline.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,""));
  }
  requireArt(shots.size===copy.posts.length&&jobs.size===copy.posts.length&&!jobs.has(""));
  const context={brandName:input.name,brief:input.story,purpose:"case-study" as const};
  assertPublicCopy(copy.bio,{source:"social-bio"},context);
  for(const [index,post] of copy.posts.entries())for(const field of ["headline","line"] as const)
    assertPublicCopy(post[field],{source:`social-${index}-${field}`},context);
}

const light=(hex:string)=>[1,3,5].reduce((v,k,i)=>{
  const x=parseInt(hex.slice(k,k+2),16)/255;
  return v+[.2126,.7152,.0722][i]*(x<.04045?x/12.92:((x+.055)/1.055)**2.4);
},0);
async function palette(input:StudioExportInput){
  const colours=input.colours.map(c=>c.hex);
  requireArt(colours.length>=2&&colours.every(c=>/^#[\da-f]{6}$/i.test(c)));
  const [ink,...others]=colours.sort((a,b)=>light(a)-light(b)),paper=others.at(-1)!;
  requireArt((light(paper)+.05)/(light(ink)+.05)>=4.5);
  const mark=await image(input.logo).ensureAlpha().trim({threshold:1}).png().toBuffer();
  const p=await image(mark).resize(32,32,{fit:"inside"}).toColourspace("srgb").ensureAlpha().raw().toBuffer();
  let sum=0,mass=0;
  for(let i=0;i<p.length;i+=4){
    sum+=light("#"+p.subarray(i,i+3).toString("hex"))*p[i+3];
    mass+=p[i+3];
  }
  requireArt(mass>0);
  const pale=(sum/mass+.05)**2<(light(paper)+.05)*(light(ink)+.05);
  return {mark,ink,paper,ground:pale?paper:ink,contrast:pale?ink:paper};
}

async function words(layers:Panel,face:EditorialType["copy"],colour:string,text:string,
  [left,top,w,h]:Rect,size:number,center:boolean,align=.5){
  requireArt(face);
  for(let px=size;px>=14;px-=Math.max(1,Math.floor(px/20))){
    const r=await outlinedText(face,text,colour,w,h,px,center,true);
    if(!r)continue;
    layers.push({input:r.data,left:left+(center?Math.round((w-r.info.width)/2):0),top:top+Math.round((h-r.info.height)*align)});
    return layers.at(-1)!.top!+r.info.height;
  }
  throw Error("social_copy_does_not_fit");
}

// Product proofs, particularly seal and lettering at the edges, stay complete.
// Reserve the full bleed for secondary material and human photographs.
async function fit(layers:Panel,src:Uint8Array,[x,y,w,h]:Rect){
  const r=await image(src).resize(w,h,{fit:"inside"}).png().toBuffer({resolveWithObject:true});
  layers.push({input:r.data,left:x+Math.round((w-r.info.width)/2),top:y+Math.round((h-r.info.height)/2)});
}
const bleed=(src:Uint8Array,w:number,h:number)=>image(src).resize(w,h,{fit:"cover"}).png().toBuffer();

// Project the approved gesture onto the print boundary, never the wordmark.
function cut(contour:number[],y:number,h:number,colour:string,above:boolean){
  requireArt(contour.length>=4&&contour.length<=9&&contour.every(v=>Number.isInteger(v)&&v>=0&&v<=100));
  const steps=contour.length-1,dy=(i:number)=>y+h*contour[Math.max(0,Math.min(i,steps))]/100;
  const arc=contour.every((v,i)=>Math.abs(v-100*(1-Math.sqrt(1-(2*i/steps-1)**2)))<7);
  let d="M0 "+dy(0);
  if(arc)d+=" A"+W/2+" "+h+" 0 0 1 "+W+" "+dy(steps);
  else for(let i=1;i<=steps;i++){
    const x=W/steps;
    d+=" C"+[x*(i-2/3),dy(i-1)+(dy(i)-dy(i-2))/6,x*(i-1/3),
      dy(i)-(dy(i+1)-dy(i-1))/6,x*i,dy(i)].join(" ");
  }
  return vector(W,H,'<path fill="'+colour+'" d="'+d+' V'+(above?0:H)+' H0Z"/>');
}

export async function socialArt(input:StudioExportInput,copy:SocialCopy,backdrop:Uint8Array):
  Promise<{page:Buffer;posts:Buffer[];profile:Buffer}>{
  checkedCopy(input,copy);
  const type=await editorialType(input.fonts);
  requireArt(type.heading&&type.copy);
  const {ink,paper,mark,ground,contrast}=await palette(input);
  const contour=input.design?.art?.contour??[];
  const source=(p:Post)=>input.media[p.source].image;
  const gesture=copy.posts.find(p=>p.source===5||p.source===6)??copy.posts.find(p=>p.source===1);
  const poster=copy.posts.filter(p=>p!==gesture).sort((a,b)=>a.headline.length-b.headline.length)[0];
  const story=gesture??copy.posts.find(p=>p!==poster);
  const posts:Buffer[]=[];
  for(const p of copy.posts){
    const layers:Panel=[];
    const field=p===poster?contrast:ground;
    if(p===story){
      const bottom=p.source===5;
      // Anchor the copy clear of the portrait or the hands.
      const mask='<defs><linearGradient id="tone" x1="0" x2="0" y1="'+(bottom?1:0)+'" y2="'+(bottom?0:1)+'">'+
        [0,25,53].map((v,i)=>'<stop offset="'+v+'%" stop-color="'+ink+'" stop-opacity="'+[.92,.72,0][i]+'"/>').join("")+
        '</linearGradient></defs><rect width="100%" height="100%" fill="url(#tone)"/>';
      layers.push({input:await bleed(p===gesture?source(p):backdrop,W,H),left:0,top:0},{input:vector(W,H,mask),left:0,top:0});
      if(!gesture)await fit(layers,source(p),[70,601,W-140,676]);
      const y=bottom?809:63;
      const edge=await words(layers,type.heading,paper,p.headline,[61,y,955,p.line?310:440],p.line?169:198,false,bottom?1:0);
      if(p.line)await words(layers,type.copy,paper,p.line,[64,edge+43,945,118],52,false,0);
    }else if(p===poster){
      await fit(layers,source(p),[0,0,W,720]);
      if(contour.length){
        // The inked edge of the photograph extends into the headline. Both
        // masks stay in the margin so the printer never trims the actual pack.
        const texture=await bleed(input.media[1].image,W,H);
        layers.unshift({input:await image(texture).ensureAlpha().composite([
          {input:cut(contour,732,124,contrast,true),blend:"dest-in"}
        ]).png().toBuffer(),left:0,top:0});
      }
      const end=await words(layers,type.heading,ground,p.headline,[38,875,1004,p.line?244:414],243,true,p.line?1:.5);
      if(p.line)await words(layers,type.copy,ground,p.line,[68,end+41,944,117],52,true,0);
    }else{
      const texture=await bleed(backdrop,W,H);
      layers.push({input:await image(texture).composite([{
        input:vector(W,H,'<rect width="100%" height="100%" fill="'+ground+'" opacity=".82"/>')
      }]).png().toBuffer(),left:0,top:0});
      if(contour.length){
        const stripe=await image(texture).ensureAlpha().composite([
          {input:cut(contour,503,118,contrast,false),blend:"dest-in"}
        ]).png().toBuffer();
        layers.push({input:stripe,left:0,top:0});
      }
      await fit(layers,source(p),[0,630,W,720]);
      await fit(layers,mark,[400,58,280,99]);
      const edge=await words(layers,type.heading,contrast,p.headline,[56,179,968,p.line?180:305],161,true,p.line?1:.5);
      if(p.line)await words(layers,type.copy,contrast,p.line,[72,edge+32,936,108],48,true,0);
    }
    posts.push(await surface(W,H,field).composite(layers).png().toBuffer());
  }
  // A profile is its own flat asset. The photographs are miniature highlights
  // from the same shoot. The profile has no simulated controls or statistics.
  const details:Panel=[];
  await fit(details,mark,[48,34,386,145]);
  await words(details,type.copy,contrast,copy.bio,[516,28,614,157],46,false);
  const disc=vector(132,132,'<circle cx="66" cy="66" r="66"/>');
  for(const [i,index] of [5,1,6].entries()){
    const photo=input.media[index]?.image;
    if(!photo)continue;
    const crop=await image(await bleed(photo,132,132)).ensureAlpha().composite([{input:disc,blend:"dest-in"}]).png().toBuffer();
    details.push({input:crop,left:1170+i*151,top:42});
  }
  const profile=await surface(1644,216,ground).composite(details).png().toBuffer();
  const print:Panel=[];
  const w=532,h=665,y=358;
  const shadow=await sharp(vector(1800,1200,[0,1,2].map(i=>
    '<rect x="'+(83+i*556)+'" y="'+(y+16)+'" width="'+w+'" height="'+h+'" fill="'+ink+'" fill-opacity="0.46"/>'
  ).join(""))).blur(18).png().toBuffer();
  print.push({input:shadow,left:0,top:0});
  for(const [i,p] of posts.entries())print.push({input:await image(p).resize(w,h).png().toBuffer(),left:78+i*556,top:y});
  const veil=vector(1800,1200,'<defs><linearGradient id="fade" x2="0" y2="1">'+
    '<stop offset="0%" stop-color="'+ground+'" stop-opacity=".97"/><stop offset="25%" stop-color="'+ground+'" stop-opacity=".97"/>'+
    '<stop offset="44%" stop-color="'+ground+'" stop-opacity="0"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#fade)"/>');
  const page=await image(backdrop).resize(1800,1200,{fit:"cover"}).toColourspace("srgb").removeAlpha()
    .composite([{input:veil,left:0,top:0},...details.map(d=>({...d,left:d.left!+78,top:d.top!+92})),...print])
    .jpeg({quality:95,chromaSubsampling:"4:4:4"}).toBuffer();
  return {page,posts,profile};
}
