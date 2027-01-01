import test from "node:test";
import assert from "node:assert/strict";
import {PublicationCopyRejected} from "../src/lib/studio-live/publication";
import sharp from "sharp";
import {caseZip} from "../src/lib/identity-engine/logo-case-zip";
import {editionProof} from "../src/lib/studio-live/studio-kit";
import {buildStudioExport,inspectKit,readStudioKit,safeStudioKit,type StudioExportInput} from "../src/lib/studio-live/studio-export";

// Synthetic images exercise the archive and reviewer. No commissioned assets
// or provider are necessary. V1 fixtures remain in studio-editorial-export.
async function project(photos=false):Promise<StudioExportInput>{
  const image=(background:string)=>sharp({create:{background,width:360,height:240,channels:3}}).png().toBuffer();
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 24"><path fill="#103624" d="M2 20 L20 3 L38 20 Z"/></svg>';
  const titles=photos?["The stem","The bouquet","Flower care"]:["Invitation","Programme","Score"];
  return {
    name:photos?"Pollen":"Duet",publication:2,
    story:photos?"We grow flowers. Our bouquets change with the seasons.":"I taught my first workshop in the round. Now two musicians teach a room to sing together.",
    core:"One short stroke joins the two halves.",svg,logo:await sharp(Buffer.from(svg)).png().toBuffer(),
    colours:[{role:"Ink",name:"Pine",hex:"#103624"},{role:"Paper",name:"Flour",hex:"#FFFFE2"}],
    fonts:[{family:"Instrument Sans",role:"Headline"},{family:"DM Sans",role:"Body"}],
    board:{title:photos?"In bloom":"Two voices",story:"Natural light and deep greens.",image:await image("#175948")},
    applications:await Promise.all(titles.map(async(title,i)=>({
      title,purpose:["A first look.","Choose from the collection.","Take it home."][i],layout:[1,2,0][i],
      image:await image(["#C74B22","#E87A19","#F9A241"][i]),research:"Calibration reference E405"
    }))),
    casePhotos:photos?true:undefined,
    media:photos?await Promise.all(["#411779","#652994","#952DC0","#BD45FF","#103623","#BC0A41"]
      .map(async(background,i)=>({image:await image(background),purpose:["In season.","The fold.",...titles,"At the farm."][i]}))):[]
  };
}

const pack=async(files:Map<string,Buffer>)=>new Uint8Array(await caseZip(
  [...files].map(([name,data])=>({name,data}))).arrayBuffer());
const path="Identity/Identity.json";

test("The guide and archive reproduce the registered cuts, balance and individual graphic rules",async()=>{
  const base=await project();
  const fonts=[{family:"Lora",role:"display",weight:600},{family:"Lora",role:"body",weight:500}];
  const colours=base.colours.map((c,i)=>({...c,proportion:i?73:27}));
  const guideRules={smallSizeUse:"icon_required" as const,graphics:[
    {device:"Join",role:"One phrase links the voices.",variation:"The stroke follows the length of the pause.",limit:"One per duet."}
  ]};
  const input={...base,fonts,colours,guideRules};
  const out=await buildStudioExport(input);
  const read=readStudioKit(out.kit,base.svg);
  assert.deepEqual(read.input.fonts,fonts);
  assert.deepEqual(read.input.colours,colours);
  assert.deepEqual(read.input.guideRules,guideRules);
  assert.equal(read.guidePages.length,6);
  const inspect=(approved:typeof fonts)=>inspectKit(out.kit,out.pdf,out.guide,input.svg,undefined,out.pages,approved,input.name);
  await inspect(fonts);
  await assert.rejects(inspect(fonts.map(f=>({...f,weight:400}))),/studio_identity_mismatch/);
  await assert.rejects(buildStudioExport({...input,colours:colours.map(c=>({...c,proportion:51}))}),/invalid_identity_style/);
  await assert.rejects(buildStudioExport({...input,guideRules:{...guideRules,smallSizeUse:"use_icon"}}),/invalid_identity_style/);
  await assert.rejects(buildStudioExport({...input,fonts:fonts.map(f=>({...f,weight:300}))}),/studio_missing_approved_weight/);
  const strip=await sharp(read.guidePages[1]).removeAlpha().extract({left:78,top:1008,width:1600,height:1}).raw().toBuffer();
  const red=(x:number)=>strip[x*3];
  assert.ok(red(427)<50&&red(437)>220,"the 27% changeover is visible in the rendered guide");
});

test("An adaptive service book needs no extra photographs and binds its variable inventory to source and pages",async()=>{
  const f=await project();
  const out=await buildStudioExport(f);
  const read=readStudioKit(out.kit,f.svg);
  assert.equal(read.input.publication,2);
  assert.equal(read.input.media.length,0);
  const m=JSON.parse(read.files.get(path)!.toString());
  assert.equal(m.edition.count,out.pages.length);
  assert.equal(m.edition.digest.length,32);
  assert(!Buffer.from(out.kit).includes("Calibration reference E405"));
  const inspect=(kit:Uint8Array)=>inspectKit(kit,out.pdf,out.guide,f.svg,f.mark,out.pages,f.fonts,f.name);
  assert.deepEqual((await inspect(out.kit)).spreads,out.spreads);
  // Fixed .json filenames are structural metadata, while any unrecognised
  // name or path traversal is still rejected by the exact archive inventory.
  assert.equal(safeStudioKit(await pack(new Map(read.files).set("Write a prompt.json",Buffer.from("{}"))),f.svg),false);
  await assert.rejects(pack(new Map(read.files).set("../Identity.json",Buffer.from("{}"))),/safe file and folder names/);
  const wrongLogo=await sharp(f.logo).negate().png().toBuffer();
  await assert.rejects(buildStudioExport({...f,logo:wrongLogo}),/studio_logo_mismatch/);
  const manifest=(value:unknown)=>pack(new Map(read.files).set(path,Buffer.from(JSON.stringify(value,null,2))));
  for(const invalid of [
    {...m,publication:1},
    {...m,edition:{...m.edition,count:m.edition.count-1}},
    {...m,edition:{...m.edition,digest:m.edition.digest.slice(1)}},
    {...m,direction:{...m.direction,title:"An unrelated direction"}},
    {...m,caseDirection:{research:"private benchmark"}}
  ])assert.equal(safeStudioKit(await manifest(invalid),f.svg),false);
  assert.equal(safeStudioKit(await pack(new Map(read.files).set("Applications/01.png",
    read.files.get("Applications/02.png")!)),f.svg),false);
  // A fresh ZIP checksum and new manifest digest still cannot prove that
  // stale rendered pages correspond to an altered story.
  const {edition,...source}=m;
  source.story="A different group now gathers by the river.";
  const changed=await manifest({...source,edition:editionProof(source,edition.count,read.files)});
  assert.equal(readStudioKit(changed,f.svg).input.story,source.story);
  await assert.rejects(inspect(changed),/studio_render_mismatch/);
});

test("A sixth commissioned view survives archival replay without opening a slot for duplicated or substituted images",async()=>{
  const f=await project(true);
  f.direction={frames:f.media.map((_,i)=>({focusX:45,focusY:56,weight:74,contrast:36,related:i>=2&&i<=4?i-2:-1})),
    pace:43,intimacy:58,connections:[0,2],social:[]};
  const out=await buildStudioExport(f);
  const {files,input}=readStudioKit(out.kit,f.svg);
  assert.equal(input.media.length,6);
  assert.deepEqual(input.direction,f.direction);
  assert.deepEqual(files.get("Visuals/06.png"),f.media[5].image);
  const verified=await inspectKit(out.kit,out.pdf,out.guide,f.svg,f.mark,out.pages,f.fonts,f.name);
  assert.deepEqual(verified.spreads,out.spreads);
  assert.equal(safeStudioKit(await pack(new Map(files).set("Visuals/06.png",files.get("Visuals/03.png")!)),f.svg),false);
  for(const image of [f.logo,f.board.image,f.applications[0].image,f.media[0].image]){
    await assert.rejects(buildStudioExport({...f,media:[...f.media.slice(0,5),{...f.media[5],image}]}),
      /studio_photographs_required/);
  }
  await assert.rejects(buildStudioExport({...f,media:f.media.slice(0,4)}),/invalid_studio_export/);
  await assert.rejects(buildStudioExport({...f,direction:{...f.direction,pace:101}}),/invalid_case_direction/);
  await assert.rejects(buildStudioExport({...f,direction:Object.assign({},f.direction,{benchmark:"private review"})}),
    /invalid_case_direction/);
  await assert.rejects(buildStudioExport({...f,story:"Use the attached logo."}),error=>{
    assert.ok(error instanceof PublicationCopyRejected);
    assert.equal(error.name,"PublicationCopyRejected");
    assert.equal(error.code,"publication_copy_rejected");
    assert.equal(error.message,"publication_copy_rejected");
    assert.equal(error.returnTo,"planner");
    return true;
  });
});

test("An adaptive page count cannot change the number or content of promised production files",async()=>{
  const f=await project();
  f.svg='<svg xmlns="http://www.w3.org/2000/svg" width="240" height="90" viewBox="0 0 240 90"><path fill="#103624" fill-rule="evenodd" d="M10 10L225 40L50 80Z"/></svg>';
  f.logo=await sharp(Buffer.from(f.svg)).resize(1400,900,{fit:"contain",background:"#ffffff00"}).png().toBuffer();
  f.colours=[{role:"canvas",hex:"#FFFFE2",name:"Flour"},{role:"ink",hex:"#103624",name:"Pine"}];
  f.productionCount=51;
  const {kit,guide,pdf,pages}=await buildStudioExport(f);
  assert(safeStudioKit(kit,f.svg,undefined,51));
  assert(!safeStudioKit(kit,f.svg,undefined,52));
  const {files}=await inspectKit(kit,pdf,guide,f.svg,undefined,pages,f.fonts,f.name,f.productionCount);
  assert.equal([...files.keys()].filter(p=>p.startsWith("Production/")).length,51);
  assert.equal(files.get("Production/art-logo/logo-103624.svg")!.toString(),f.svg);
  const icon="Production/icons/favicon.ico";
  const updated=new Map(files).set(icon,files.get("Production/icons/icon-16.png")!);
  assert(!safeStudioKit(await pack(updated),f.svg));
  updated.delete(icon);
  assert(!safeStudioKit(await pack(updated),f.svg));
});
