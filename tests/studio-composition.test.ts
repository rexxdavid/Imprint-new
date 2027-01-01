import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import sharp from "sharp";
import {buildStudioExport,checkStudioExport,inspectKit,readStudioKit,type StudioExportInput} from "../src/lib/studio-live/studio-export";
import {legacyDesignSchema,readManuscript,type Composition,type DesignNotes} from "../src/lib/studio-live/case-notes";
import {pageTranscript,publicationReading} from "../src/lib/studio-live/contract";

const hash=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");
const compose=(edge:Composition["edge"],emphasis:number,tone:Composition["tone"],echo:Composition["echo"]="none"):Composition=>
  ({edge,emphasis,focusX:18,focusY:76,tone,echo});
function notes():DesignNotes{
  return {version:1,headline:"One more song.",close:"Back in tune.",art:{
      subject:"Piano tuning",specimen:["One more song.","Your next tuning is in May."],lenses:[{x:48,y:50,span:35}],
      contour:[],opening:compose("bottom",30,"paper"),closing:compose("right",95,"brand")
    },essays:[
      {kind:"brief",title:"The first chord",body:"Some players hear the gap between two strings long before a concert.",details:[],index:-1,composition:compose("right",55,"carry")},
      {kind:"mark",title:"The cut",body:"A single gap in the bars separates two notes.",details:["The bars share one width."],index:-1,composition:compose("left",50,"paper","detail")},
      {kind:"colour",title:"Keys and felt",body:"Red marks the day of the visit. Ivory leaves room for the pianist to make a note.",details:[],index:-1,composition:compose("top",66,"ink","detail")},
      {kind:"type",title:"Two voices",body:"One line can reach the back row. The second sets a date beside a name.",details:["The invitation.","The date."],index:-1,composition:compose("right",86,"carry")},
      {kind:"core",title:"A rest",body:"A pause between two lines makes the appointment time easy to find.",details:[],index:-1,composition:compose("left",40,"brand")},
      {kind:"use",title:"At the door",body:"The visitor badge identifies the tuner.",details:[],index:2,composition:compose("bottom",14,"paper")},
      {kind:"use",title:"The next visit",body:"The appointment card goes beside the keys.",details:[],index:0,composition:compose("left",30,"carry","detail")},
      {kind:"use",title:"An invitation",body:"A poster names the venue.",details:[],index:1,composition:compose("top",80,"brand")}
    ]};
}
async function fixture(photos=false){
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 28"><path fill="#27242B" d="M8 1H16V27H8ZM24 1H32V27H24Z"/></svg>';
  const paint=(i:number)=>sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"><rect width="480" height="320" fill="#FFF8DF"/><rect x="0" width="'+(100+i*15)+'" height="320" fill="#CC4422"/></svg>')).png().toBuffer();
  const design=notes();
  const f:StudioExportInput={name:"Interval",publication:2,design,svg,logo:await sharp(Buffer.from(svg)).png().toBuffer(),
    story:"We tune pianos at home.",core:"One quiet gap between two lines.",board:{title:"At rest",story:"Red felt between ivory keys.",image:await paint(0)},
    colours:[{name:"Key",role:"ink",hex:"#27242B"},{name:"Ivory",role:"canvas",hex:"#FFF8DF"},{name:"Felt",role:"accent",hex:"#CC4422"}],
    fonts:[{family:"Fraunces",role:"Headline"},{family:"DM Sans",role:"Body"}],
    applications:await Promise.all([2,0,1].map(async layout=>({layout,title:["Card","Poster","Badge"][layout],purpose:"An internal source "+layout,image:await paint(layout+1)}))),
    media:photos?await Promise.all(Array.from({length:7},async(_,i)=>({purpose:"Internal view "+i,image:await paint(i+4)}))):[],
    ...(photos?{casePhotos:true}:{})};
  return {f,design};
}

test("Archived version-one direction retains complete compositions for each essay, opening and closing",()=>{
  const schema=legacyDesignSchema.properties as {essays:{items:{required:string[]}};art:{required:string[]}};
  assert.ok(schema.essays.items.required.includes("composition"));
  assert.ok(["opening","closing"].every(k=>schema.art.required.includes(k)));
  const d=notes(),read=()=>readManuscript(d,[2,0,1]);
  assert.deepEqual(read(),d);
  for(const wrong of [undefined,{edge:"centre"},{focusX:101},{focusY:0.5},{tone:"prompt"},{emphasis:-1},{instructions:"brand job"},{echo:"gesture"}]){
    d.essays[0].composition=wrong?{...compose("left",30,"ink"),...wrong} as Composition:undefined;
    assert.throws(read,/invalid_design_notes/);
  }
  d.essays[0].composition=compose("left",30,"ink");
  delete d.art!.closing;
  assert.throws(read,/invalid_design_notes/);
});

test("A service brand holds its selected page decisions through PDF, mobile and independent kit replay",async()=>{
  const {f,design}=await fixture();
  const a=await buildStudioExport(f);
  assert.equal(await checkStudioExport(a.pdf,a.pages),true);
  assert.deepEqual(readStudioKit(a.kit,f.svg).input.design,design);
  assert.deepEqual((await inspectKit(a.kit,a.pdf,a.guide,f.svg,undefined,a.pages,f.fonts,f.name)).spreads,a.spreads);
  assert.equal(a.spreads.length,design.essays.length+2);
  assert.equal(a.spreads[0].ground,"#FFF8DF");
  assert.equal(a.spreads[1].ground,a.spreads[0].ground);
  assert.equal(a.spreads[4].ground,a.spreads[3].ground);
  for(const [i,spread] of a.spreads.entries()){
    assert.equal(spread.page,hash(a.pages[i]));
    assert.equal(publicationReading(spread,{boards:[],applications:[]},new Set(),spread.page),spread);
  }
  assert.doesNotMatch(JSON.stringify(a.spreads),/internal source|composition|focusX/i);
  const type=pageTranscript(a.spreads[4])!;
  for(const line of design.art!.specimen)assert.ok(type.body?.includes(line));
  // Moving a single essay should not recompose any signed neighbour.
  design.essays[3].composition!.edge="bottom";
  const b=await buildStudioExport(f);
  const changes=(before:typeof a,after:typeof a)=>before.pages.flatMap((p,i)=>hash(p)===hash(after.pages[i])?[]:[i]);
  assert.deepEqual(changes(a,b),[4]);
  // A sampled curve alone does not authorise an ornament or force a different layout.
  design.art!.contour=[100,35,4,35,100];
  const c=await buildStudioExport(f);
  assert.deepEqual(changes(b,c),[]);
  design.essays[4].composition!.echo="gesture";
  const d=await buildStudioExport(f);
  assert.deepEqual(changes(c,d),[5]);
  design.essays[6].body="The card rests against the keys.";
  const e=await buildStudioExport(f);
  assert.deepEqual(changes(d,e),[7]);
});

test("Detail focus changes an inset while each inspected view and complete application remain attached",async()=>{
  const {f,design}=await fixture(true);
  const out=await buildStudioExport(f);
  for(const [i,m] of f.media.entries()){
    const views=out.spreads.filter(s=>s.full&&"image" in s&&s.image===hash(m.image));
    assert.equal(views.length,1);
    if(i>=2&&i<5)assert.equal(views[0].kind,"application");
  }
  const target=out.spreads.findIndex(s=>s.title==="The next visit");
  design.essays[6].composition!.focusX=90;
  const changed=await buildStudioExport(f);
  assert.deepEqual(out.spreads.flatMap((s,i)=>s.page===changed.spreads[i].page?[]:[i]),[target]);
});

test("The printed field keeps the exact approved ratios and both cuts of a single family",async()=>{
  const {f,design}=await fixture();
  f.fonts=[{family:"DM Sans",role:"Headline",weight:700},{family:"DM Sans",role:"Body",weight:400}];
  f.colours=f.colours.map((c,i)=>({...c,proportion:[72,20,8][i]}));
  f.guideRules={graphics:[],smallSizeUse:"unavailable"};
  design.art!.contour=[80,40,20,10,40,80];
  await assert.rejects(buildStudioExport(f),/invalid_design_notes/);
  design.art!.contour=[];
  const output=await buildStudioExport(f);
  const copy=pageTranscript(output.spreads[4])?.body;
  for(const line of ["DM Sans · 700","DM Sans · 400",...design.art!.specimen])assert.ok(copy?.includes(line));
  const colours=pageTranscript(output.spreads[3])?.body;
  for(const c of f.colours)assert.ok(colours?.includes(c.name+" · "+c.proportion+"%"));
  const row=await sharp(output.pages[3]).extract({left:0,top:900,width:1800,height:1}).raw().toBuffer();
  const sample=(percent:number)=>row.subarray(54*percent,54*percent+3);
  for(const [percent,index] of [[71,0],[73,1],[91,1],[93,2]]){
    const rgb=Buffer.from(f.colours[index].hex.slice(1),"hex");
    assert.ok(sample(percent).every((n,i)=>Math.abs(n-rgb[i])<=3));
  }
  assert.deepEqual((await inspectKit(output.kit,output.pdf,output.guide,f.svg,undefined,output.pages,f.fonts,f.name)).spreads,output.spreads);
});
