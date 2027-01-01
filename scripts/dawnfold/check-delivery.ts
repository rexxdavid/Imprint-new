// Run after studio-assets.ts. Read only the local test edition, apply the
// production review rules, and save visual evidence outside the worktree.
// This exercise never submits or signs a real delivery decision.
import {strict as assert} from "node:assert";
import {createHash} from "node:crypto";
import {mkdir,readFile} from "node:fs/promises";
import sharp from "sharp";
import {copyConflicts,reviewIssues,type Inspection,type InspectionAsset,type DeliveryReview,type Scene}
  from "../../src/lib/studio-live/delivery-policy";
import {readStudioKit} from "../../src/lib/studio-live/studio-export";

const home="../work/dawnfold/studio/", output="../work/dawnfold/logs/";
const hash=(b:Uint8Array)=>createHash("sha256").update(b).digest("hex");
const file=(name:string)=>readFile(home+name);

// The annotations describe this edition's actual compositions. Reference
// sketches cannot earn credit for giving a product its own application.
function annotation({path,id}:InspectionAsset,heroes:string[]):Scene{
  const none=path==="Identity/Logo.png"||/^Pages\/(02|04|05|06|07)\.jpg$/.test(path);
  const solo=/^(?:Applications\/0[12]|Pages\/(?:09|10)\.)/.test(path);
  const second=/^(?:Applications\/02|Pages\/10\.)/.test(path);
  const lead=heroes[second?1:0];
  return {id,lead:none?null:lead,shown:none?[]:solo?[lead]:heroes.slice()};
}

async function sheet(name:string,images:Uint8Array[],cols:number){
  const width=612,height=408,gap=12;
  const tiles=await Promise.all(images.map(async (bytes,i)=>({
    input:await sharp(bytes).resize(width,height,{fit:"contain",background:"#eceae5"}).png().toBuffer(),
    left:(i%cols)*(width+gap),top:Math.floor(i/cols)*(height+gap)
  })));
  await sharp({create:{width:(width+gap)*cols-gap,height:(height+gap)*Math.ceil(tiles.length/cols)-gap,
    channels:3,background:"#eceae5"}}).composite(tiles).jpeg({quality:92,chromaSubsampling:"4:4:4"}).toFile(output+name+".jpg");
  console.log(output+name+".jpg",images.length,"images");
}

async function check(){
  const kit=await file("verified.zip");
  const signed=JSON.parse((await file("verification.json")).toString());
  const svg=await file("Logo.svg");
  assert.equal(hash(kit),signed.zipDigest);
  assert.equal(hash(svg),signed.vector);
  const {input,files,pages,guidePages,pdf,guide}=readStudioKit(kit,svg.toString());
  assert.equal(input.name,"Dawnfold");
  assert.ok(pdf.equals(await file("case.pdf"))&&guide.equals(await file("guide.pdf")));
  assert.equal(hash(input.logo),signed.approvedLogo);
  assert.equal(files.size,76);
  assert.equal([...files.keys()].filter(p=>p.startsWith("Production/")).length,51);
  assert.equal(pages.length,11);
  assert.equal(guidePages.length,6);
  assert.deepEqual(input.applications.map(a=>a.title),["Morning roast","Drip bags","Café counter card"]);
  assert.doesNotMatch(files.get("Identity/Identity.json")!.toString(),/cold brew|Ìlérí|Yorùbá|Port Harcourt/i);
  const assets:InspectionAsset[]=[];
  for(const [path,bytes] of files){
    if(path.startsWith("Production/")||!/[.](jpg|png|pdf)$/.test(path))continue;
    assets.push({path,id:hash(bytes),kind:path.endsWith(".pdf")?"pdf":"image",
      role:path==="Pages/01.jpg"?"cover":path==="Visuals/01.jpg"?"reveal":path.includes("Layout")?"reference":"scene"});
  }
  const version=hash(kit);
  assets.push({path:"verified.zip",id:version,kind:"kit",role:"reference"});
  const proof:Inspection={
    version,assets,issues:[],paths:[...files.keys()],fonts:input.fonts.map(f=>f.family),
    facts:["launch · We are launching in Abuja.","Future reach · We plan to add stockists in Jos later."],
    range:{heroes:["Whole beans","Drip bags"],proposals:[{name:"Cold brew",reason:"Offer a chilled option for the bus ride",
      category:"Ready to drink coffee",priceLevel:"Same tier as drip bags",materials:"A returnable glass bottle with a sunrise stripe",
      story:"Take the sisters’ first cup on the road"}]}
  };
  const scenes=assets.filter(a=>a.kind==="image").map(a=>annotation(a,proof.range.heroes));
  const decision:DeliveryReview={version,reviewer:"Local test",promised:proof.paths,checkedAssets:assets.map(a=>a.id),scenes,
    facts:true,clean:true,master:true,typography:true,concepts:true};
  // This is a positive fixture plus five negative policy checks on its scene
  // annotations, and four checks against the actual launch and proposal copy.
  assert.deepEqual(reviewIssues(proof,decision),[]);
  assert.equal(copyConflicts(input.story,proof),undefined);
  assert.equal(copyConflicts("Cold brew is on sale.",proof),"an extension must be labelled as a proposal without unsupported claims");
  assert.equal(copyConflicts("We are launching in Jos.",proof),"a planned location is presented as a current market");
  assert.equal(copyConflicts("Cold brew is a proposed extension.",proof),undefined);
  function reject(reason:string,change:(copy:DeliveryReview)=>void){
    const copy=structuredClone(decision);
    change(copy);
    assert.ok(reviewIssues(proof,copy).includes(reason),"Failed to reject "+reason);
  }
  reject("A proposed extension cannot lead.",d=>{
    const scene=d.scenes.find(s=>s.lead==="Whole beans")!;
    scene.shown.push("Cold brew");scene.lead="Cold brew";
  });
  reject("Every confirmed offer must appear and lead in the final work.",d=>{
    for(const scene of d.scenes)if(scene.lead==="Drip bags")scene.lead=null;
  });
  reject("The archive differs from the promised file list.",d=>{d.promised.pop()});
  reject("Inspect each image, PDF and ZIP for this edition.",d=>{d.checkedAssets.pop()});
  reject("The files have changed. Open the current version.",d=>{d.version="changed"});
  console.log("10/10 delivery policy checks passed,",assets.length,"records,",scenes.length,"image scenes.");
  console.log("ZIP",files.size,"files,",kit.length,"bytes,",version);
  await mkdir(output,{recursive:true});
  await sheet("case-sheet",pages,3);
  await sheet("guide-sheet",guidePages,2);
  const fixture=JSON.parse((await file("fixtures.json")).toString());
  const bytes=Buffer.from(fixture.content,"base64");
  const asset=(key:string)=>{
    const {start,length}=fixture.index[key];
    const image=bytes.subarray(start,start+length);
    assert.equal(hash(image),key);
    return image;
  };
  const directions=fixture.boards.map(({image}:{image:string})=>asset(image));
  const applications=input.applications.map(a=>a.image);
  const visuals=[input.media[0].image,asset(fixture.boards[0].openingImage),input.media[1].image];
  await sheet("art-sheet",[...directions,...applications,...visuals],3);
}

check().catch(error=>{console.error(error);process.exitCode=1});
