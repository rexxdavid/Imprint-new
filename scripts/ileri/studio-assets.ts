// Run from the worktree with node --import tsx scripts/ileri/studio-assets.ts.
// The browser imports the resulting offline archive. No build-time network,
// sessions, environment credentials or generation providers are involved.
import sharp from "sharp";
import {createHash} from "node:crypto";
import {readFile,writeFile} from "node:fs/promises";
import {strict as assert} from "node:assert";
import {buildStudioExport,inspectKit} from "../../src/lib/studio-live/studio-export";
import {draw,ink,paper} from "./studio-art";
import {copyConflicts} from "../../src/lib/studio-live/delivery-policy";

const home="../work/studio/";
const hash=(value:string|Uint8Array)=>createHash("sha256").update(value).digest("hex");
async function prepare(){
  // Use the SVG actually reviewed and approved in the identity replay.
  // The initial direction was an untraced image and is no longer the master.
  const proofs=await Promise.all([1366,390].map(async width=>{
    const screen=await readFile("../work/compare/identity-"+width+"/identity-studio.html","utf8");
    for(const field of ["Continue to Core elements","Fraunces","Atkinson Hyperlegible","Porcelain","Graphite","Ìlérí"])
      assert.ok(screen.includes(field),"Missing approval evidence for "+field);
    const src=screen.match(/src="data:image\/svg\+xml;charset=utf-8,([^"]+)"/)?.[1];
    assert.ok(src,"Missing approved vector");
    return decodeURIComponent(src);
  }));
  const [svg]=proofs;
  assert.equal(svg,proofs[1],"Different identities were approved");
  assert.equal(svg,await readFile(home+"Logo.svg","utf8"),"Approval differs from the supplied master");
  const logo=await readFile(home+"Logo.png");
  const {colours,fonts,name}=JSON.parse(await readFile(home+"Identity.json","utf8")) as {
    colours:{name:string;role:string;hex:string}[];fonts:{role:string;family:string}[];name:string
  };
  assert.deepEqual(colours.map(c=>c.hex),[paper,ink]);
  assert.deepEqual(fonts.map(f=>f.family),["Fraunces","Fraunces",...Array(4).fill("Atkinson Hyperlegible")]);
  assert.equal(name,"Ìlérí");
  const art=await draw(logo);
  const pixels=await Promise.all(art.boards.map(async b=>hash(await sharp(b).raw().toBuffer())));
  const boards=[
    {title:"A quiet ritual",copy:"A band of raw linen catches the morning light on the amber glass.",opening:"A moment to yourself.",openingImage:hash(art.opening)},
    {title:"First light",copy:"Sunlight brings out the amber in the oil bottle and the balm jar.",opening:"A little light before the day."},
    {title:"After dusk",copy:"Warm light picks out the two shapes against graphite.",opening:"At the close of the day."}
  ].map((b,i)=>({...b,id:"board-"+(i+1),image:hash(art.boards[i])}));
  const applications=[
    {title:"The daily pair",copy:"The tall body oil and the low jar of shea-baobab balm are easy to tell apart."},
    {title:"Counter card",copy:"Customers can compare the two products on the shelf in Port Harcourt."},
    {title:"Linen wrap",copy:"The bottle and jar sit side by side in a linen-lined box."}
  ].map((a,i)=>({...a,id:"application-"+(i+1),image:hash(art.applications[i])}));
  const revision={...applications[1],image:hash(art.revision),copy:"The larger balm name is easier to read across the counter."};
  const core="A strip of raw linen wraps the amber glass. The same pale band crosses the box and the counter card.";
  const story=[
    "I grew up in Lagos. My family’s Yorùbá tradition of caring for skin inspired this business.",
    "We make lightweight body oils and shea-baobab balms for young urban professionals in humid coastal weather. We wrap amber apothecary glass in raw linen.",
    "We are launching in Port Harcourt. We plan to add stockists in Calabar later."
  ].join("\n\n");
  const facts=["launch · We are launching in Port Harcourt.","Future reach · We plan to add stockists in Calabar later.",
    "difference · We wrap amber apothecary glass in raw linen."];
  const range={heroes:["Body oils","Shea-baobab balms"],proposals:[]};
  assert.equal(copyConflicts(story,{facts,range}),undefined);
  const board=boards[0];
  const quantities=await Promise.all([1366,390].map(async width=>{
    const screen=await readFile("../work/compare/identity-"+width+"/identity-production.html","utf8");
    return Number(screen.match(/Planned files <span>(\d+)<\/span>/)?.[1]);
  }));
  const productionCount=quantities[0];
  assert.ok(productionCount===51&&productionCount===quantities[1],"Missing or inconsistent production promise");
  const input={name,svg,logo,colours,fonts,core,story,productionCount,namingCulture:"Yorùbá",
    board:{title:board.title,story:board.copy,image:art.boards[0]},
    applications:[applications[0],revision,applications[2]].map((a,i)=>({title:a.title,purpose:a.copy,
      image:i===1?art.revision:art.applications[i]})),media:art.media.slice(0,2).map((image,i)=>({image,purpose:[
      "Body oils and shea-baobab balms in amber glass, wrapped in raw linen.",
      "Light catches the threads against the amber glass."][i]}))};
  const {kit,pdf,guide,pages,spreads}=await buildStudioExport(input);
  const {fontProof,files}=await inspectKit(kit,pdf,guide,svg,undefined,pages,fonts,name,productionCount);
  assert.equal([...files.keys()].filter(path=>path.startsWith("Production/")).length,productionCount);
  assert.ok(fontProof.every(f=>f.specimen==="available"));
  // Reference the actual bytes already in the checked ZIP. Retain only
  // alternate moodboards, the close-up and the superseded proof separately.
  const archive=Buffer.from(kit),extra:Buffer[]=[];
  const index:Record<string,{start:number;length:number;mime:string}>={};
  function keep(bytes:Uint8Array,mime="image/jpeg"){
    const id=hash(bytes);
    let start=archive.indexOf(bytes);
    if(start<0){
      start=archive.length+extra.reduce((n,a)=>n+a.length,0);
      extra.push(Buffer.from(bytes));
    }
    index[id]={start,length:bytes.length,mime};
    return id;
  }
  const delivery={story,kitFileCount:files.size,pages:pages.map(p=>keep(p)),spreads,
    pdf:keep(pdf,"application/pdf"),guide:keep(guide,"application/pdf"),kit:keep(kit,"application/zip")};
  [art.opening,...art.media.slice(0,2),...art.boards,...art.applications,art.revision].forEach(b=>keep(b));
  const study={name,colours,fonts,productionCount,logo:keep(logo,"image/png"),core,namingCulture:input.namingCulture,
    version:hash(svg),proof:hash(JSON.stringify([name,colours,fonts,hash(svg)])),identityRevision:5};
  const bundle=Buffer.concat([archive,...extra]);
  for(const [key,{start,length}] of Object.entries(index))assert.equal(hash(bundle.subarray(start,start+length)),key);
  await writeFile(home+"verified.zip",archive);
  await writeFile(home+"verification.json",JSON.stringify({name,story,fonts,vector:hash(svg),approvedLogo:hash(logo),
    productionCount,zipDigest:hash(archive),zipBytes:archive.length,kitFileCount:files.size,casePages:pages.length},null,2));
  await writeFile(home+"fixtures.json",JSON.stringify({study,boards,pixels,applications,revision,delivery,index,content:bundle.toString("base64")}));
  console.log({pages:pages.length,files:files.size,kitBytes:archive.length,bytes:bundle.length,fonts:fontProof});
}
prepare().catch(error=>{console.error(error);process.exitCode=1;});
