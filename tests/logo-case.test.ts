import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { capture, casePackage, corePackage, initialCase, markVersions, sameChoice, tileSvg,
  type CaseRecord, type Link, type Study, type TypePreference } from "../src/lib/identity-engine/logo-case";
import { markSvg } from "../src/lib/identity-engine/mark-art";

const at="2026-12-25T12:00:00.000Z";
const choice={index:1,version:1};
const link:Link={...choice,mark:0,at,rules:"Use alone on the spine. Preserve the gap."};
const sha=(bytes:string|Buffer)=>createHash("sha256").update(bytes).digest("hex");
const image=(name:string)=>"data:image/png;base64,"+Buffer.from(name).toString("base64");
const sketch=(name:string)=>({image:image(name),at,model:"fixture",costUSD:0.01});

function fixture(){
  const start=initialCase({name:"Test Press",business:"Books",audience:"Readers",personality:"Quiet",
    use:"Spine",meaning:"Printing",positioning:"Hand stitched",research:"Bindery visit",avoid:"Ornaments",
    preference:"open",format:"open",secondary:"symbol"},"small press binding");
  const study:Study={findings:["A stitch holds the leaves together."],costUSD:0.04,explored:3,
    sources:[{title:"Binding",url:"https://example.org/binding",description:"A sewn spine"}],
    directions:["Fold","Stitch","Margin"].map((title,i)=>({
      title,source:1,idea:title+" as a gesture",construction:"Draw the "+title,rationale:"Works on a cloth cover",
      notes:{origin:title,revision:"Widen the opening",meaning:"A paired stroke",test:"Proof on cloth"},
      ...(i===1?{mark:{kind:"symbol" as const,story:"The seam echoes the lettering.",
        construction:"Cut out a square.",art:{paths:["M 10,10 H90 V90 H10Z M30 30V70H70V30Z"]}}}:{}),
    }))};
  const book={0:[sketch("fold")],1:[sketch("stitch"),{...sketch("stitch v2"),feedback:"Open the seam"}],2:[sketch("margin")]};
  const saved=capture(start,{study,book,marks:markVersions(study)},"Research and sketches saved");
  const selected=capture(saved,{choice},"Selected","The join holds at small size.");
  const linked=capture(selected,{core:link},"Mark approved",link.rules);
  return {start,study,saved,selected,linked};
}

test("capture preserves the brief, all three annotated directions and the versioned decision history",()=>{
  const {start,study,saved,linked}=fixture();
  assert.equal(start.revision,0);
  assert.deepEqual(start.book,{});
  assert.deepEqual(start.events,[]);
  assert.equal(linked.id,start.id);
  assert.equal(linked.created,start.created);
  assert.deepEqual(linked.brief,start.brief);
  assert.equal(linked.revision,3);
  assert.deepEqual(linked.study,study);
  assert.equal(linked.book[1][1].feedback,"Open the seam");
  assert.deepEqual(linked.events.map(e=>e.choice),[null,choice,choice]);
  assert.deepEqual(linked.events.map(e=>e.core),[undefined,undefined,link]);
  assert.equal(saved.events.length,1);
  assert.equal(saved.choice,null);
  // Only the second concept supplied independent artwork. Never substitute a primary.
  assert.deepEqual(Object.keys(saved.marks),["1"]);
  assert.equal(saved.marks[1][0].art.paths[0],"M10 10H90V90H10ZM30 30V70H70V30Z");
  assert.ok(study.directions[1].mark?.art.paths[0].startsWith("M 10,10"));
  const bad=structuredClone(study);
  bad.directions[1].mark!.art.paths=["<svg/>"];
  assert.throws(()=>markVersions(bad),/invalid_mark_art/);
});

test("a mark belongs to one saved direction and sketch version, and changing either releases it",async()=>{
  const {saved,selected,linked}=fixture();
  assert.throws(()=>capture(saved,{choice:{index:1,version:2}},"Select"),/saved sketch/);
  assert.throws(()=>capture(saved,{core:link},"Approve"),/selected sketch/);
  assert.throws(()=>capture(selected,{core:{...link,mark:1}},"Approve"),/Missing mark/);
  await assert.rejects(corePackage(selected),/confirm/);
  for(const replacement of [{index:2,version:0},{index:1,version:0},null]){
    assert.equal(sameChoice(replacement,choice),false);
    if(replacement)assert.throws(()=>capture(selected,{core:{...link,...replacement}},"Approve"),/selected sketch/);
    const next=capture(linked,{choice:replacement},"Changed choice");
    assert.equal(next.core,undefined);
    assert.deepEqual(next.events[2].core,link);
    assert.equal(next.events[3].core,undefined);
    await assert.rejects(corePackage({...linked,choice:replacement}),/confirm/);
    assert.equal(capture(next,{choice},"Reselect").core,undefined);
  }
  assert.deepEqual(linked.core,link);
});

const typePick:TypePreference={logo:choice,display:"Playfair Display",weight:700,body:"Instrument Sans",at,
  rationale:"Fine strokes recall the stitched seam."};

test("a type preference belongs to one sketch version and preserves its history independently of the mark",async()=>{
  const {saved,selected,linked}=fixture();
  assert.throws(()=>capture(saved,{typography:typePick},"Prefer type"),/selected sketch/);
  const paired=capture(linked,{typography:typePick},"Prefer type");
  assert.deepEqual(await corePackage(paired),await corePackage(linked));
  assert.deepEqual(capture(paired,{choice:{...choice},core:undefined},"Release mark").typography,typePick);
  for(const replacement of [{index:2,version:0},{index:1,version:0},null]){
    if(replacement)assert.throws(()=>capture(selected,{typography:{...typePick,logo:replacement}},"Mismatch"),/selected sketch/);
    const changed=capture(paired,{choice:replacement},"Change choice");
    assert.equal(changed.typography,undefined);
    assert.deepEqual(changed.events[3].typography,typePick);
    assert.equal(changed.events[4].typography,undefined);
    assert.equal(capture(changed,{choice},"Reselect").typography,undefined);
  }
  const second=capture(paired,{typography:{...typePick,display:"Fraunces"}},"New pairing");
  assert.equal(second.typography?.display,"Fraunces");
  assert.deepEqual(second.events[3].typography,typePick);
  assert.equal(capture(second,{typography:undefined},"Clear pairing").typography,undefined);
});

test("the case export names the selected type and explains its role as a study preference",async()=>{
  const {selected}=fixture();
  const paired=capture({...selected,clientStudy:true},{typography:typePick},"Type preference saved");
  const files=await unpack(paired);
  assert.deepEqual(JSON.parse(files.get("process.json")!.toString()).typography,typePick);
  const story=files.get("case-study.txt")!.toString();
  for(const text of ["Typography preference · Logo 2 v2","Study only. No production approval.",
    "Playfair Display (700)","Instrument Sans",typePick.rationale])assert.ok(story.includes(text));
  await assert.rejects(casePackage({...paired,choice:null}),/selected sketch/);
  const reset=await unpack(capture(paired,{choice:null},"Cleared"));
  const prior=JSON.parse(reset.get("process.json")!.toString());
  assert.equal(prior.typography,undefined);
  assert.deepEqual(prior.events.at(-2).typography,typePick);
  assert.doesNotMatch(reset.get("case-study.txt")!.toString(),/Typography preference ·/);
});

test("Core elements pins the exact approved vector and requires a separate decision to include a repeat",async()=>{
  const {linked}=fixture();
  const initial=await corePackage(linked);
  const original=linked.marks[1][0];
  assert.equal(initial.scope,"admin_test");
  assert.equal(initial.productionApproved,false);
  assert.equal(initial.role,"protected_secondary_mark");
  assert.equal(initial.permittedUse,link.rules);
  assert.ok("approvedForTestAt" in initial);
  assert.equal(initial.approvedForTestAt,at);
  const client=await corePackage({...linked,clientStudy:true});
  assert.equal(client.scope,"client_review");
  assert.equal(client.productionApproved,false);
  assert.ok("selectedAt" in client);
  assert.equal(client.selectedAt,at);
  assert.equal("approvedForTestAt" in client,false);
  assert.deepEqual(initial.parent,{study:linked.id,direction:2,sketchVersion:2});
  assert.equal(initial.svg,markSvg(original.art,original.ink));
  assert.equal(initial.sha256,sha(initial.svg));
  assert.equal(initial.derivative,undefined);
  const draft={...original,art:{paths:["M15 85L50 15L85 85Z"]},ink:"#712f14",reason:"Wider seam"};
  const edited=capture(linked,{marks:{1:[original,draft]}},"Mark refined",draft.reason);
  assert.deepEqual(await corePackage(edited),initial);
  const updated=capture(edited,{core:{...link,mark:1,repeat:true}},"Second mark approved");
  const revised=await corePackage(updated);
  assert.equal(revised.version,2);
  assert.equal(revised.assetId,linked.id+"-d2-mark-v2");
  assert.equal(revised.svg,markSvg(draft.art,draft.ink));
  assert.notEqual(revised.sha256,initial.sha256);
  assert.equal(revised.derivative?.parent,revised.assetId);
  assert.equal(revised.derivative?.svg,tileSvg(draft));
  assert.ok(revised.derivative?.svg.includes(draft.art.paths[0]));
  assert.throws(()=>tileSvg({...draft,ink:"url(example)"}),/colour/);
});

// Inspect the stored entries without an external unzip dependency.
test("project archive keeps the imported and reviewed brief without a session identifier",async()=>{
  const {start}=fixture();
  const project={sessionId:"private-session-id",sourceRevision:"a".repeat(64),nameSource:"naming" as const,
    brief:{...start.brief,use:""},sources:["Ava interview","Selected name"],publicTopic:"printmaking"};
  const imported=initialCase(start.brief,start.publicTopic,project);
  const files=await unpack(imported);
  const raw=files.get("process.json")!.toString();
  const archived=JSON.parse(raw);
  assert.equal(archived.source.brief.use,"");
  assert.equal(archived.brief.use,"Spine");
  assert.equal(archived.source.sourceRevision,project.sourceRevision);
  const story=files.get("case-study.txt")!.toString();
  assert.match(story,/Selected in Naming/);
  assert.match(story,/Imported brief/);
  assert.match(story,/Spine/);
  assert.doesNotMatch(raw+story,/sessionId|private-session-id/);
});

async function unpack(record:CaseRecord) {
  const raw=Buffer.from(await (await casePackage(record)).arrayBuffer());
  const files=new Map<string,Buffer>();
  for(let i=0;raw.readUInt32LE(i)===0x04034b50;){
    const nameEnd=i+30+raw.readUInt16LE(i+26);
    const start=nameEnd+raw.readUInt16LE(i+28);
    const end=start+raw.readUInt32LE(i+18);
    files.set(raw.toString("utf8",i+30,nameEnd),raw.subarray(start,end));
    i=end;
  }
  return files;
}

test("case export keeps every sketch, feedback and provenance even after a mark approval is released",async()=>{
  const {linked}=fixture();
  const withProof=capture(linked,{evidence:[
    {kind:"artwork",name:"Master",at,choice,details:"Seam construction",file:image("art"),extension:"svg",sha256:sha("art")},
    {kind:"application",name:"Spine",at,choice,core:link,details:"Stamped independently",file:image("proof"),extension:"png"},
  ]},"Production proof added");
  const released=capture(withProof,{core:undefined},"Released");
  const files=await unpack(released);
  const data=JSON.parse(files.get("process.json")!.toString());
  assert.deepEqual(data.study,linked.study);
  assert.deepEqual(data.events,JSON.parse(JSON.stringify(released.events)));
  assert.deepEqual(data.marks,linked.marks);
  assert.deepEqual(data.choice,choice);
  assert.equal(data.core,undefined);
  assert.equal([...files.keys()].some(k=>k.startsWith("core/")),false);
  for(const [i,v,text] of [[0,0,"fold"],[1,0,"stitch"],[1,1,"stitch v2"],[2,0,"margin"]] as const){
    const entry=data.book[i][v];
    assert.equal(entry.original,"sketches/logo-"+(i+1)+"-v"+(v+1)+".png");
    assert.equal(entry.sha256,sha(text));
    assert.equal(entry.image,undefined);
    assert.deepEqual(files.get(entry.original),Buffer.from(text));
  }
  assert.equal(data.book[1][1].feedback,"Open the seam");
  assert.equal(data.evidence[0].file,undefined);
  assert.deepEqual(files.get(data.evidence[0].original),Buffer.from("art"));
  assert.deepEqual(files.get(data.evidence[1].original),Buffer.from("proof"));
  assert.deepEqual(data.evidence[1].core,link);
  assert.equal(files.get("marks/logo-2-v1.svg")?.toString(),(await corePackage(linked)).svg);
  const narrative=files.get("case-study.txt")!.toString();
  for(const copy of ["Test Press","Bindery visit","Stitch as a gesture","Proof on cloth","https://example.org/binding",
    "The seam echoes the lettering.","The join holds at small size.","Released"])assert.ok(narrative.includes(copy));
});

test("approved export pairs the manifest, editable source, usage and three colour variations",async t=>{
  // Only the browser rasterizer is simulated. Verify the geometry and ink
  // offered to it, without claiming pixel fidelity from the returned bytes.
  const painted:string[]=[];
  class Path { readonly d:string; constructor(d:string){this.d=d;} }
  const browser={Path2D:Path,document:{createElement(tag:string){
    assert.equal(tag,"canvas");
    const ctx={fillStyle:"",scale(){},fill(path:Path,rule:string){
      assert.equal(rule,"evenodd");
      painted.push(this.fillStyle+":"+path.d);
    }};
    return {getContext:()=>ctx,toBlob:(done:(blob:Blob)=>void)=>done(new Blob([ctx.fillStyle]))};
  }}};
  for(const [name,value] of Object.entries(browser)){
    const prior=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,value});
    t.after(()=>{if(prior)Object.defineProperty(globalThis,name,prior);else Reflect.deleteProperty(globalThis,name);});
  }
  const record=capture(fixture().linked,{core:{...link,repeat:true}},"Repeat approved");
  const files=await unpack(record);
  const mark=record.marks[1][0];
  const manifest=await corePackage(record);
  assert.deepEqual(JSON.parse(files.get("core/manifest.json")!.toString()),manifest);
  assert.deepEqual(JSON.parse(files.get("core/mark/editable-source.json")!.toString()),mark);
  assert.equal(files.get("core/repeat.svg")?.toString(),manifest.derivative?.svg);
  assert.ok(files.get("core/mark/usage.txt")?.toString().includes(link.rules));
  for(const [label,ink] of [["colour",mark.ink],["black","#000000"],["white","#ffffff"]]){
    const base="core/mark/"+label;
    assert.equal(files.get(base+".svg")?.toString(),markSvg(mark.art,ink));
    assert.equal(files.get(base+".png")?.toString(),ink);
    assert.match(files.get(base+".pdf")!.toString(),/^%PDF-/);
    assert.ok(painted.includes(ink+":"+mark.art.paths[0]));
  }
});
