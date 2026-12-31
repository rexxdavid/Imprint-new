// Run from the worktree with node --import tsx scripts/dawnfold/studio-assets.ts.
// The browser imports the resulting offline archive. No build-time network,
// sessions, environment credentials or generation providers are involved.
import sharp from "sharp";
import {createHash} from "node:crypto";
import {readFile,writeFile} from "node:fs/promises";
import {strict as assert} from "node:assert";
import {buildStudioExport,inspectKit} from "../../src/lib/studio-live/studio-export";
import {draw,ink,paper} from "./studio-art";
import {copyConflicts} from "../../src/lib/studio-live/delivery-policy";

const home="../work/dawnfold/studio/";
const hash=(value:string|Uint8Array)=>createHash("sha256").update(value).digest("hex");
async function prepare(){
  // Use the SVG actually reviewed and approved in the identity replay.
  // The initial direction was an untraced image and is no longer the master.
  const proofs=await Promise.all([1366,390].map(async width=>{
    const screen=await readFile("../work/dawnfold/compare/identity-"+width+"/identity-studio.html","utf8");
    for(const field of ["Continue to Core elements","Fraunces","Atkinson Hyperlegible","Parchment","Roast","Dawnfold"])
      assert.ok(screen.includes(field),"Missing approval evidence for "+field);
    const src=screen.match(/src="data:image\/svg\+xml;charset=utf-8,([^"]+)"/)?.[1];
    assert.ok(src,"Missing approved vector");
    return decodeURIComponent(src);
  }));
  const [svg]=proofs;
  assert.equal(svg,proofs[1],"Different identities were approved");
  assert.match(svg,/fill="#392317"/i);
  const name="Dawnfold";
  const logo=await sharp(Buffer.from(svg)).resize(1400,900,{fit:"contain",background:"#ffffff00"}).png().toBuffer();
  const colours=[{role:"canvas",name:"Parchment",hex:paper},{role:"ink",name:"Roast",hex:ink}];
  const fonts=["display","heading","subheading","body","caption","ui"].map((role,i)=>({
    role,family:i<2?"Fraunces":"Atkinson Hyperlegible"
  }));
  const art=await draw(logo);
  const pixels=await Promise.all(art.boards.map(async b=>hash(await sharp(b).raw().toBuffer())));
  const boards=[
    {title:"First light",copy:"A sunrise stripe cuts across the coffee packs.",opening:"Before the first bus.",openingImage:hash(art.opening)},
    {title:"Coffee break",copy:"The open filter sets the pace for a pause between stops.",opening:"One cup at a time."},
    {title:"Night shift",copy:"Parchment labels stand out against the deep roast brown.",opening:"Set out for tomorrow."}
  ].map((b,i)=>({...b,id:"board-"+(i+1),image:hash(art.boards[i])}));
  const applications=[
    {title:"Morning roast",copy:"A tall pouch of whole beans carries the sunrise stripe across its front."},
    {title:"Drip bags",copy:"The squat box opens to individual filters that sit on a cup."},
    {title:"Café counter card",copy:"Whole beans and drip bags sit beside the menu at the Abuja counter."}
  ].map((a,i)=>({...a,id:"application-"+(i+1),image:hash(art.applications[i])}));
  const revision={...applications[1],image:hash(art.revision),copy:"A larger Drip bags label makes the box easier to spot."};
  const core="A sunrise stripe marks each roast level. The same rising curve frames the product name on the pouch, the filter box and the café card.";
  const story=[
    "I grew up in Enugu. I brewed coffee before the first bus with my sister.",
    "We roast coffee and sell whole beans and drip bags. A sunrise stripe marks each roast level. Our drip bags let commuters brew a cup without a machine.",
    "We are launching in Abuja. We plan to add stockists in Jos later."
  ].join("\n\n");
  const facts=["launch · We are launching in Abuja.","Future reach · We plan to add stockists in Jos later.",
    "difference · A sunrise stripe marks each roast level."];
  const range={heroes:["Whole beans","Drip bags"],proposals:[]};
  for(const text of [story,core,...applications.map(a=>a.copy),revision.copy]){
    assert.equal(copyConflicts(text,{facts,range}),undefined);
    assert.doesNotMatch(text,/cold brew/i,"Unapproved extension in public copy");
  }
  assert.match(story,/whole beans and drip bags/);
  assert.ok(copyConflicts("We are launching in Jos.",{facts,range}),"Future city appeared at launch");
  const board=boards[0];
  const quantities=await Promise.all([1366,390].map(async width=>{
    const screen=await readFile("../work/dawnfold/compare/identity-"+width+"/identity-production.html","utf8");
    return Number(screen.match(/Planned files <span>(\d+)<\/span>/)?.[1]);
  }));
  const productionCount=quantities[0];
  assert.ok(productionCount===51&&productionCount===quantities[1],"Missing or inconsistent production promise");
  const input={name,svg,logo,colours,fonts,core,story,productionCount,
    board:{title:board.title,story:board.copy,image:art.boards[0]},
    applications:[applications[0],revision,applications[2]].map((a,i)=>({title:a.title,purpose:a.copy,
      image:i===1?art.revision:art.applications[i]})),media:art.media.slice(0,2).map((image,i)=>({image,purpose:[
      "Whole beans for the kitchen. Drip bags for the first bus.",
      "The same sunrise stripe on both coffee packs."][i]}))};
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
  const study={name,colours,fonts,productionCount,logo:keep(logo,"image/png"),core,
    version:hash(svg),proof:hash(JSON.stringify([name,colours,fonts,hash(svg)])),identityRevision:5};
  const bundle=Buffer.concat([archive,...extra]);
  for(const [key,{start,length}] of Object.entries(index))assert.equal(hash(bundle.subarray(start,start+length)),key);
  assert.deepEqual(files.get("Identity/Logo.png"),logo);
  assert.equal(files.get("Identity/Logo.svg")?.toString(),svg);
  assert.deepEqual(files.get("Applications/02.jpg"),art.revision);
  assert.ok(!archive.includes(art.applications[1]),"Superseded mockup leaked into kit");
  assert.equal(spreads[0].kind,"cover");
  assert.equal(spreads.filter(s=>s.kind==="application").length,3);
  const outputs:Record<string,string|Uint8Array>={
    "Logo.svg":svg,"Logo.png":logo,"Identity.json":files.get("Identity/Identity.json")!,
    "case.pdf":pdf,"guide.pdf":guide,"verified.zip":archive
  };
  for(const [file,bytes] of Object.entries(outputs))await writeFile(home+file,bytes);
  await writeFile(home+"verification.json",JSON.stringify({name,story,fonts,vector:hash(svg),approvedLogo:hash(logo),
    productionCount,zipDigest:hash(archive),zipBytes:archive.length,kitFileCount:files.size,casePages:pages.length},null,2));
  await writeFile(home+"fixtures.json",JSON.stringify({study,boards,pixels,applications,revision,delivery,index,content:bundle.toString("base64")}));
  console.log({pages:pages.length,files:files.size,kitBytes:archive.length,bytes:bundle.length,fonts:fontProof});
}
prepare().catch(error=>{console.error(error);process.exitCode=1;});
