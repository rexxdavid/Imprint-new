import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import sharp from "sharp";
import {printCollection,type RegistrationSet} from "../src/lib/studio-live/case-press";
import type {StudioExportInput} from "../src/lib/studio-live/studio-export";
import type {Commission} from "../src/lib/studio-live/case-edition";
import {fullStudy,type Role,type Sequence} from "../src/lib/studio-live/case-commission";

const hash=(b:Uint8Array|string)=>createHash("sha256").update(b).digest("hex");
const asset=(b:Uint8Array)=>({id:hash(b),digest:hash(b)});
const palette={ground:"#FFFFFF",paper:"#FFFFFF",ink:"#111111"};
const negative=(tone:number,width=1536)=>sharp({create:{width,height:width*2/3,channels:3,
  background:{r:tone,g:tone,b:tone}}}).png().toBuffer();
const mean=async(page:Buffer,left:number,top:number,width=50,height=50)=>{
  const data=await sharp(page).extract({left,top,width,height}).greyscale().raw().toBuffer();
  return data.reduce((a,b)=>a+b,0)/data.length;
};

// All source pixels are synthetic. The mark is a solid, non-square rectangle
// so a shifted centre, aspect distortion or stray imprint is easy to detect.
async function edition(roles:Role[]=["opening","showcase","signature"]){
  const ink=palette.ink,name="Foldline",core="The dog-ear on a notebook.";
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="300" height="150"><rect x="30" y="45" width="240" height="60" fill="'+ink+'"/></svg>';
  const logo=await sharp(Buffer.from(svg)).png().toBuffer();
  const colours=[{name:"Paper",hex:palette.paper,role:"canvas"},{name:"Ink",hex:ink,role:"ink"}];
  const fonts=[{role:"display",family:"Fraunces"},{role:"body",family:"Atkinson Hyperlegible"}];
  const media=await Promise.all(["Pair","Paper","Binding","Counter","Note","Writer","Pen"].map(async(purpose,i)=>
    ({purpose,image:await negative(100+i*9,300)})));
  const applications=await Promise.all(["Notebook","Writing pad","Desk card"].map(async(title,i)=>
    ({title,purpose:title,image:await negative(140+i,300)})));
  const input:StudioExportInput={name,core,logo,svg,colours,fonts,applications,media,story:"Paper for writers.",
    board:{image:media[0].image,title:"Corners",story:"Follow the fold."}};
  const heroes=["Notebook","Writing pad"];
  const c:Commission={board:{id:"chosen",title:input.board.title,story:input.board.story,asset:asset(input.board.image),pixelDigest:hash(input.board.image),lock:{sessionId:"local",projectId:"paper",identityDigest:hash(svg),coreDigest:hash(core)}},roles,revision:"revision",applications:applications.map(a=>asset(a.image)),photos:media.map(m=>asset(m.image)),
    brief:{name,core,logo:asset(logo),publicTopic:"Stationery",story:input.story,identity:core,
      lock:{identityDigest:hash(svg),coreDigest:hash(core),projectId:"books",sessionId:"press"},
      photoEvidence:{range:{heroes,proposals:[]},facts:[]}},
    world:{name,heroes,colours,fonts,core,meaning:"A fresh page",mark:["Fold"],direction:"Paper in sunlight.",avoid:"Gloss"},
    editorial:{research:"Bookmaking",evidence:{},applications:applications.map(a=>a.title),sources:media.map(m=>m.purpose)}};
  const plan:Sequence={idea:"The next page",world:"A writing desk",
    pages:roles.slice(0,-1).map((role,i)=>({title:role==="campaign"?"Next page":role==="showcase"||role==="social"?"":role,
      body:role==="showcase"||role==="social"?"":"A fold guides the eye.",scene:"On the desk, "+role,
      handoff:"A folded corner",source:i%7,field:{left:12,top:16,width:60,height:72,ink:"dark"}})),
    social:{bio:"Stationery for writers.",posts:[{headline:"Next page",line:"",source:2},
      {headline:"A desk",line:"",source:5},{headline:"Together",line:"",source:0}]}};
  const plates=await Promise.all(plan.pages.map((_,i)=>negative(240-i)));
  const print=(regs:RegistrationSet={})=>printCollection(input,c,plan,plates,palette,regs);
  return {input,plates,print,plan,c};
}

test("The full book prints one page per role, three separate social artworks and the exact closing mark",async()=>{
  const {print}=await edition([...fullStudy]);
  const {pages,social}=await print();
  assert.equal(pages.length,12);
  assert.equal(new Set(pages.map(hash)).size,12);
  assert.ok(social);
  assert.deepEqual(social.page,pages[fullStudy.indexOf("social")]);
  assert.equal(new Set(social.posts.map(hash)).size,3);
  for(const page of pages){
    const {format,width,height}=await sharp(page).metadata();
    assert.deepEqual([format,width,height],["jpeg",1800,1200]);
  }
  const logo=pages.at(-1)!;
  assert.ok(await mean(logo,875,575)<25);
  assert.ok(await mean(logo,875,400)>250);
  assert.ok(await mean(logo,250,575)>250);
});

test("An ink registration changes only the intended area on its own plate, including after rotation",async()=>{
  const {plates,print}=await edition();
  const plate=hash(plates[1]);
  const plain=await print();
  const registered=await print({1:{plate,print:[{source:"logo",rect:[400,360,400,240],angle:10}]}});
  assert.deepEqual(registered.pages[0],plain.pages[0]);
  assert.deepEqual(registered.pages[2],plain.pages[2]);
  assert.ok(await mean(plain.pages[1],575,455)>230);
  assert.ok(await mean(registered.pages[1],575,455)<25);
  assert.equal(await mean(plain.pages[1],1300,100),await mean(registered.pages[1],1300,100));
  assert.equal(hash(plates[1]),plate);
  const mark:RegistrationSet={1:{plate,print:[{source:"logo",rect:[400,360,400,240]}]}};
  plates[1]=await negative(210);
  await assert.rejects(print(mark),/invalid_page_art/);
});

test("Registration rejects off-sheet ink and cannot turn a signature into another generated page",async()=>{
  const {plates,print}=await edition();
  const plate=hash(plates[1]);
  for(const [x,y,angle] of [[-1,20,0],[20,1150,0],[1650,0,0],[300,300,-31],[300,300,31]])
    await assert.rejects(print({1:{plate,print:[{source:"logo",rect:[x,y,300,150],angle}]}}),/invalid_page_art/);
  await assert.rejects(print({2:{plate}}),/invalid_page_art/);
});

test("A registration can restore a confirmed product but cannot insert new copy or redirect the imprint",async()=>{
  const {plates,print}=await edition();
  const plate=hash(plates[1]),rect:[number,number,number,number]=[400,400,600,140];
  const job=(text:string):RegistrationSet=>({1:{plate,print:[{source:"product",text,rect}]}});
  const approved=await print(job("NOTEBOOK"));
  assert.ok(await mean(approved.pages[1],400,400,600,140)<230);
  for(const text of ["","Calendar","New in stock","person@example.invalid"])
    await assert.rejects(print(job(text)),/invalid_page_art/);
  for(const bad of [
    {0:{plate:hash(plates[0]),print:[{source:"logo",rect}]}},
    {1:{plate,print:[{source:"logo",text:"Replacement",rect}]}},
    {1:{plate,print:[{source:"title",rect}]}},
    {1:{plate,focus:1.5}},{1:{plate,size:-2}},{99:{plate}}
  ] as RegistrationSet[])await assert.rejects(print(bad),/invalid_page_art/);
});

test("The press rejects wrong-size, missing or duplicated negatives and substituted brand assets",async()=>{
  const {input,plates,print}=await edition();
  const second=plates.pop()!;
  await assert.rejects(print(),/invalid_page_art/);
  plates.push(plates[0]);
  await assert.rejects(print(),/invalid_page_art/);
  plates[1]=await negative(222,768);
  await assert.rejects(print(),/invalid_page_art/);
  plates[1]=second;
  for(const patch of [{name:"Another brand"},{core:"Something else"},{logo:second},{svg:input.svg+" "},
    {media:[...input.media].reverse()},{applications:[...input.applications].reverse()},
    {colours:[...input.colours].reverse()},{fonts:[...input.fonts].reverse()}]){
    const original={...input};
    Object.assign(input,patch);
    await assert.rejects(print(),/invalid_page_art/);
    Object.assign(input,original);
  }
});

test("A directed edition reprints just the changed type page and rejects a swapped board",async()=>{
  const {print,plan,input}=await edition(["opening","colour","typography","campaign","signature"]);
  plan.route={alternative:"Paper folds",reason:"Show the light on ink",signature:"Ink",exclusions:"No flourishes"};
  for(const [i,page] of plan.pages.entries()){
    page.composition={edge:"left",emphasis:63,focusX:80,focusY:50,echo:"none",tone:"paper"};
    page.purpose="Show "+page.title;
  }
  plan.social.posts.forEach(post=>post.job=post.headline);
  const first=await print();
  plan.pages[2].title="Fold the page.";
  const revised=await print();
  assert.deepEqual(first.pages.flatMap((p,i)=>hash(p)===hash(revised.pages[i])?[]:[i]),[2]);
  input.board.image=input.media[2].image;
  await assert.rejects(print(),/invalid_page_art/);
});
