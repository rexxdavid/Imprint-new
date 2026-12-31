import {createHash} from "node:crypto";
import sharp from "sharp";
import type {MobileSpread} from "./contract";
import type {Spread,StudioExportInput} from "./studio-export";
import {headingRole,localFace} from "./studio-type";
import {directCase,families} from "./sequence-legacy";

const key=(a:{image:Uint8Array})=>createHash("sha256").update(a.image).digest("hex");
const number=(i:number)=>String(i).padStart(2,"0");
const src=(bytes:Uint8Array)=>sharp(bytes,{limitInputPixels:16777216,failOn:"warning"});
const tone=(hex:string)=>{
  const v=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
  return .299*v[0]+.587*v[1]+.114*v[2];
};

// Supporting details may be cropped. A full application is always placed
// with Spread.image (contain) and the immutable master is never re-lettered.
async function crop(p:Spread,a:{image:Uint8Array},x:number,y:number,w:number,h:number,zoom=1,cx=.5,cy=.5){
  const source=src(a.image);
  const {width,height}=await source.metadata();
  if(!width||!height)throw Error("invalid_publication_image");
  const scale=Math.min(width/w,height/h)/zoom;
  const cw=Math.max(1,Math.floor(scale*w)),ch=Math.max(1,Math.floor(scale*h));
  const left=Math.min(width-cw,Math.max(0,Math.round(cx*width-cw/2)));
  const top=Math.min(height-ch,Math.max(0,Math.round(cy*height-ch/2)));
  const input=await source.extract({left,top,width:cw,height:ch}).resize(w,h,{fit:"fill"}).png().toBuffer();
  p.layers.push({input,left:x,top:y});
}

export async function renderCaseBook(input:StudioExportInput,palette:{paper:string;ink:string;ground:string},
  page:(bg:string)=>Spread,passages:(text:string)=>string[]){
  const {paper,ink,ground}=palette;
  const {name,story,core,logo,media,applications,fonts,colours}=input;
  const [opening,detail,first,second,third,portrait,gesture]=media;
  const {display,print,sequence,quote,note,roles}=directCase(input);
  const reverse=ground===paper?ink:paper;
  const pages:Uint8Array[]=[],spreads:MobileSpread[]=[];
  const seal=await src(logo).trim({threshold:1}).png().toBuffer();
  const faceGroups=families(fonts);
  const hero=key(opening),macro=key(detail);
  const add=async(p:Spread,spread:MobileSpread)=>{
    pages.push(await p.jpeg());
    spreads.push({...spread,publication:true});
  };
  // The recurring section device comes from the approved material or
  // rhythm. Only the master stands on the closing page.
  async function section(p:Spread,title:string,x:number,y:number,fg:string){
    if(print){
      p.block(fg,x,y+2,78,5);p.block(fg,x,y+13,78,5);p.block(fg,x,y+24,78,5);
      await p.text(number(pages.length+1)+"   /   "+title.toUpperCase(),x+105,y,545,44,27,fg);
    }else{
      await crop(p,detail,x,y,83,34,1.55,.47,.37);
      await p.text(number(pages.length+1)+"     "+title,x+110,y+2,536,50,29,fg);
    }
  }
  // The cover pairs the complete photograph with its actual wordmark.
  // Nothing is placed over a printed label or across the subject.
  {
    const p=page(ground);
    if(print){
      // Place the graphic band in its own margin, never over the photograph.
      p.block(reverse,0,0,1800,1200);
      await p.image(opening.image,360,0,1440,960);
      p.block(ground,0,960,1800,240);
      await p.image(seal,61,998,575,158);
      await p.text(display,1035,998,678,160,86,reverse,true,true);
      await crop(p,detail,0,0,360,960,1.32,.57,.52);
    }else{
      await p.image(opening.image,476,158,1275,850);
      await p.image(seal,64,180,360,227);
      await p.text(display,69,686,358,312,90,reverse,true);
      await crop(p,detail,0,1104,1800,96,1.15,.5,.36);
      await p.text("01    Brand identity",72,57,550,54,29,reverse);
    }
    await add(p,{kind:"cover",image:hero,title:display,copy:opening.purpose,ground});
  }

  // Keep the original story in order. A short memory becomes the opening
  // headline, not a paraphrase attributed to the founder.
  for(const [index,copy] of passages(story).entries()){
    const p=page(print?ink:paper),fg=print?paper:ink;
    const visual=portrait??detail;
    const x=print?975:90,photoX=print?0:953;
    await crop(p,visual,photoX,0,847,1200);
    await section(p,"The story",x,82,fg);
    const pull=!index&&quote&&copy.includes(quote)?quote:undefined;
    const openingParagraph=copy.split(/\n\s*\n/u)[0];
    const title=pull&&openingParagraph.length<=152&&openingParagraph.includes(pull)?openingParagraph:!index?display:name;
    const body=title===openingParagraph?copy.slice(title.length).trim():copy;
    await p.text(title,x,219,738,357,90,fg,true);
    if(body)await p.text(body,x,644,719,488,37,fg);
    await add(p,{kind:"story",image:key(visual),title,copy});
  }

  for(const part of sequence){
    if(part==="wordmark"){
      const p=page(ground);
      await section(p,"Wordmark",88,82,reverse);
      if(print){
        await p.image(seal,135,220,1530,438);
        await crop(p,detail,0,766,1800,434,1.22,.5,.58);
      }else{
        await p.image(seal,97,292,878,560);
        await crop(p,first,1060,0,740,1200,1.62,.36,.59);
      }
      await add(p,{kind:"logo",image:key(print?detail:first),ground});
    }
    if(part==="colour")for(let start=0;start<colours.length;start+=6){
      const p=page(paper),group=colours.slice(start,start+6);
      const photo=print?portrait??third:detail;
      const wide=print&&group.length<=3;
      if(wide)await crop(p,photo,0,0,1800,625,1,.5,.36);
      else await crop(p,photo,0,0,780,1200,1.02,.53,.47);
      const x=wide?0:780,w=wide?Math.floor(1800/group.length):1020;
      const h=wide?575:Math.floor(1200/group.length);
      for(const [i,c] of group.entries()){
        const l=x+(wide?i*w:0),t=wide?625:i*h;
        const fg=tone(c.hex)>.53?ink:paper;
        p.block(c.hex,l,t,w,h);
        await p.text(c.name,l+64,t+Math.floor(h*.23),w-130,Math.floor(h*.43),94,fg,true);
        await p.text(c.hex.toUpperCase(),l+68,t+Math.floor(h*.74),w-136,Math.floor(h*.22),34,fg);
      }
      await add(p,{kind:"colour",start,image:key(photo),title:"Colour"});
    }
    if(part==="type")for(let start=0;start<faceGroups.length;start+=4){
      const p=page(print?paper:ink),fg=print?ink:paper;
      const group=faceGroups.slice(start,start+4);
      const slab=print?344:382;
      const sample=print?detail:gesture??detail;
      await crop(p,sample,1800-slab,0,slab,1200,print?1.3:1,.47,.49);
      await section(p,"Typography",90,75,fg);
      const step=Math.floor(940/group.length);
      for(const [index,f] of group.entries()){
        const y=198+step*index;
        const bold=f.roles.some(headingRole);
        const face=await localFace(f.family,bold,fonts.find(role=>role.family===f.family&&headingRole(role.role)===bold)?.weight);
        if(!face)throw Error("studio_missing_title_weight");
        const word=bold?display:note;
        await p.text(f.family,88,y,750,67,46,fg,bold,false,face);
        await p.text(f.roles.join("   /   "),851,y+7,460,62,29,fg);
        await p.text(word,84,y+Math.floor(step*.26),1250,Math.floor(step*.63),bold?175:74,fg,bold,false,face);
        if(index<group.length-1)p.block(fg,90,y+step-54,1234,2);
      }
      await add(p,{kind:"type",start,image:key(sample),title:display,copy:note});
    }
  }

  for(const [index,copy] of passages(core).entries()){
    const p=page(print?ink:paper),fg=print?paper:ink;
    const x=print?99:1280;
    await p.image(detail.image,print?645:0,print?276:190,print?1155:1215,print?770:810);
    await section(p,"Core elements",print?99:82,83,fg);
    await p.text(copy,x,print?349:346,print?480:458,600,57,fg,true);
    if(print)for(let i=0;i<3;i++)p.block(fg,96,1036+i*23,480,8);
    else await p.text(detail.purpose,82,1050,1142,91,33,fg);
    await add(p,{kind:"core",copy,...(!index?{image:macro,caption:detail.purpose}:{})});
  }
  if(gesture){
    // A single uninterrupted frame changes the scale from material to use.
    const p=page(ink);
    await p.image(gesture.image,0,0,1800,1200);
    await add(p,{kind:"feature",image:key(gesture),title:display,copy:note});

    // A visual contents page drawn entirely from the actual photographs.
    const index=page(print?paper:ink),fg=print?ink:paper;
    if(print){
      await section(index,"In use",85,75,fg);
      await index.text(opening.purpose,85,192,1460,329,113,fg,true);
      for(const [i,photo] of [first,second,third].entries()){
        const x=86+i*552;
        await crop(index,photo,x,590,526,400,1.18);
        await index.text(number(i+1)+"   "+applications[i].title,x,1030,521,110,39,fg);
      }
    }else{
      await crop(index,third,997,0,803,1200,1.82,.495,.55);
      await section(index,"In use",86,89,fg);
      await index.text(opening.purpose,86,243,799,416,79,fg,true);
      for(const [i,a] of applications.entries()){
        const y=747+124*i;
        index.block(fg,87,y,801,2);
        await index.text(number(i+1),87,y+33,86,53,31,fg);
        await index.text(a.title,194,y+26,696,86,49,fg,true);
      }
    }
    await add(index,{kind:"feature",image:key(print?first:third),title:"In use",copy:opening.purpose});
  }
  for(const [i,a] of applications.entries()){
    const photo=media[2+i],role=roles[i];
    const p=page(role==="foot"?ink:paper),fg=role==="foot"?paper:ink;
    const label="Application   /   "+number(i+1);
    if(role==="side"){
      await p.image(photo.image,0,155,1230,820);
      await section(p,label,83,63,fg);
      await p.text(a.title,1294,222,440,361,109,fg,true);
      await p.text(a.purpose,1295,684,413,291,40,fg);
      if(print)for(let j=0;j<4;j++)p.block(fg,0,1045+23*j,1230,9);
      else await crop(p,detail,0,1072,1230,128,1.2,.64,.76);
    }else if(role==="foot"){
      await p.image(photo.image,165,0,1470,980);
      await p.text(a.title,162,1022,683,150,77,fg,true);
      await p.text(a.purpose,906,1031,733,143,36,fg);
    }else{
      await section(p,label,77,64,fg);
      await p.text(a.title,74,128,1020,150,98,fg,true);
      await p.text(a.purpose,1122,83,600,177,38,fg);
      await p.image(photo.image,0,282,1377,918);
      await crop(p,detail,1402,282,398,918,1.12,print?.51:.41,.45);
    }
    await add(p,{kind:"application",title:a.title,copy:a.purpose,image:key(photo)});
  }
  const end=page(ground);
  await end.image(seal,310,285,1180,630);
  await add(end,{kind:"logo",ground});
  return {pages,spreads};
}
