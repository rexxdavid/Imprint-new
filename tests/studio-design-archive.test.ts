import test from "node:test";
import assert from "node:assert/strict";
import {PublicationCopyRejected} from "../src/lib/studio-live/publication";
import {createHash} from "node:crypto";
import sharp from "sharp";
import {caseZip} from "../src/lib/identity-engine/logo-case-zip";
import type {DesignNotes} from "../src/lib/studio-live/case-notes";
import {editionProof} from "../src/lib/studio-live/studio-kit";
import {
  buildStudioExport,inspectKit,readStudioKit,safeStudioKit,type StudioExportInput
} from "../src/lib/studio-live/studio-export";

// A service identity with a symbol and no commissioned shots. The physical
// applications appear in a different sequence from the original review.
async function workshop(){
  const paint=(background:string)=>sharp({create:{background,width:480,height:320,channels:3}}).png().toBuffer();
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 28"><path fill="#173325" d="M2 26 L20 2 L38 26 L20 18 Z"/></svg>';
  const titles=["Route map","Trail sign","Pocket card"];
  const use=[
    "A small green arrow points to the first turn on the route map.",
    "The trail sign enlarges the arrow so a walker can spot the turn across the field.",
    "The same shape sits in the corner of a pocket card beside the meeting time."
  ];
  const design:DesignNotes={version:1,headline:"A turn in the path",close:"Back to the trailhead",essays:[
    {kind:"brief",index:-1,title:"The first walk",body:"New walkers join Waypost for guided walks. The first decision they face is where to meet the group.",details:[]},
    {kind:"mark",index:-1,title:"One cut",body:"A notch at the base of the triangle turns the Waypost symbol into a directional arrow.",details:["The notch sits below the tip."]},
    {kind:"colour",index:-1,title:"From the path",body:"Pine holds the arrow against a light Chalk field. The contrast carries from the map to a distant sign.",details:[]},
    {kind:"type",index:-1,title:"Across the field",body:"Instrument Sans sets the destination in large letters. DM Sans carries meeting times at the smaller size.",details:[]},
    {kind:"core",index:-1,title:"The next turn",body:"The arrow rotates with each bend in the path. A row of arrows leads the walker back to the starting point.",details:[]},
    ...titles.map((title,index)=>({kind:"use" as const,index,title,body:use[index],details:[]}))
  ],art:{subject:"Guided walks",specimen:["The first turn","Saturday at the trailhead"],
    lenses:[{x:50,y:67,span:36}],contour:[]}};
  const f:StudioExportInput={
    name:"Waypost",publication:2,design,svg,logo:await sharp(Buffer.from(svg)).png().toBuffer(),
    story:"We lead weekend walks for beginners.\n\nWe are launching in Jos.",core:"A green arrow points to the next turn.",
    board:{title:"Bend in the path",story:"A green arrow on pale ground.",image:await paint("#183729")},
    colours:[{name:"Pine",role:"ink",hex:"#173325"},{name:"Chalk",role:"canvas",hex:"#FFFFE2"}],
    fonts:[{family:"Instrument Sans",role:"Headline"},{family:"DM Sans",role:"Body"}],
    applications:await Promise.all([2,0,1].map(async layout=>({title:titles[layout],purpose:use[layout],
      layout,image:await paint(["#B17833","#4E7524","#89583D"][layout])}))),
    media:[]
  };
  return {f,design};
}
const sha=(data:Uint8Array)=>createHash("sha256").update(data).digest("hex");
const path="Identity/Identity.json";

test("A design book replays its own approved copy, artwork order and page hashes offline",async()=>{
  const {f,design}=await workshop();
  const out=await buildStudioExport(f);
  const {files,input}=readStudioKit(out.kit,f.svg);
  assert.deepEqual(input.design,design);
  assert.equal(input.story,f.story);
  assert.doesNotMatch(JSON.stringify(out.spreads),/launching in Jos/);
  assert.deepEqual(input.applications.map(a=>a.layout),[2,0,1]);
  assert.deepEqual(out.spreads.map(s=>s.page),out.pages.map(sha));
  for(const item of input.applications){
    const use=out.spreads.find(s=>s.kind==="application"&&s.image===sha(item.image));
    const essay=design.essays.find(e=>e.kind==="use"&&e.index===item.layout);
    assert(use&&essay&&use.copy?.includes(essay.body));
  }
  const inspect=(kit:Uint8Array)=>inspectKit(kit,out.pdf,out.guide,f.svg,f.mark,out.pages,f.fonts,f.name);
  assert.deepEqual((await inspect(out.kit)).spreads,out.spreads);

  // Repacking with a new digest cannot add private fields, displace a
  // design decision or claim the old JPEGs illustrate new words.
  const {edition,...source}=JSON.parse(files.get(path)!.toString());
  const pack=async (changes:object)=>{
    const changed={...source,...changes};
    const manifest={...changed,edition:editionProof(changed,edition.count,files)};
    const archive=new Map(files).set(path,Buffer.from(JSON.stringify(manifest,null,2)));
    return new Uint8Array(await caseZip([...archive].map(([name,data])=>({name,data}))).arrayBuffer());
  };
  for(const invalid of [
    {design:{...design,internalReview:"discarded options"}},
    {design:{...design,close:"Contact test@example.org"}},
    {design:{...design,art:{...design.art,contour:[0,0,114,12]}}},
    {design:{...design,essays:design.essays.map(e=>e.kind==="brief"?{...e,body:f.story}:e)}},
    {design:{...design,essays:design.essays.slice(1)}},
    {design:undefined},
    {applications:source.applications.map((a:object)=>({...a,layout:1}))}
  ])assert.equal(safeStudioKit(await pack(invalid),f.svg),false);

  const changed=await pack({design:{...design,headline:"The path home"}});
  assert.equal(readStudioKit(changed,f.svg).input.design?.headline,"The path home");
  await assert.rejects(inspect(changed),/studio_render_mismatch/);

  const reordered=source.applications.map((a:{layout:number})=>({...a,layout:(a.layout+1)%3}));
  await assert.rejects(inspect(await pack({applications:reordered})),/studio_layout_mismatch/);
});

test("Unapproved notes, missing artwork associations and legacy settings fail before rendering",async()=>{
  const {f,design}=await workshop();
  await assert.rejects(buildStudioExport({...f,publication:undefined}),/invalid_studio_export/);
  await assert.rejects(buildStudioExport({...f,design:{...design,close:"Use the attached logo."}}),error=>{
    assert.ok(error instanceof PublicationCopyRejected);
    assert.equal(error.name,"PublicationCopyRejected");
    assert.equal(error.code,"publication_copy_rejected");
    assert.equal(error.message,"publication_copy_rejected");
    assert.equal(error.returnTo,"planner");
    return true;
  });
  await assert.rejects(buildStudioExport({...f,design:{...design,close:"We are launching in Jos."}}),/invalid_design_notes/);
  await assert.rejects(buildStudioExport({...f,applications:f.applications.map(a=>({...a,layout:0}))}),/invalid_layout/);
  await assert.rejects(buildStudioExport({...f,design:{...design,essays:design.essays.slice(0,-1)}}));
});
