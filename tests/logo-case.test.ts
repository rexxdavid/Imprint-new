import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {logoColourOptions} from "../src/lib/identity-engine/logo-colour";
import { capture, casePackage, corePackage, initialCase, markVersions, sameChoice, tileSvg,
  currentProduction, type ProductionProof, type CaseRecord, type Link, type Study, type TypePreference, type PalettePreference, type ReviewPreference } from "../src/lib/identity-engine/logo-case";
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

const palette:PalettePreference={logo:choice,typeAt:at,at:"2026-12-25T12:02:00.000Z",
  id:"stitch",title:"Thread and paper",rationale:"Use one bright accent on the stitched seam.",contrast:21,
  roles:[{role:"Ground",name:"Paper",hex:"#FFFFFF",proportion:70},
    {role:"Text",name:"Ink",hex:"#000000",proportion:25},
    {role:"Accent",name:"Thread",hex:"#aB2211",proportion:5}]};
const logoColour={...logoColourOptions(palette)[1],at:"2026-12-25T12:02:30.000Z",logo:choice,paletteAt:palette.at};
const production:ProductionProof={engine:"logo-production/1",logo:choice,typeAt:at,paletteAt:palette.at,colourAt:logoColour.at,
  digest:sha("selected"),checkedAt:logoColour.at,delivery:"locked",smallWarning:false,iconFrom:"logo",fileCount:44,
  comparisons:[{id:"logo",score:.98}]};
const review:ReviewPreference={productionDigest:production.digest,logo:choice,typeAt:at,logoColourAt:logoColour.at,paletteAt:palette.at,at:"2026-12-25T12:03:00.000Z"};
function studyReview(){
  const {selected}=fixture();
  const paired=capture({...selected,clientStudy:true},{typography:{...typePick,bodyWeight:500,
    optics:{sampled:true,aspect:2.3,ink:0.21,roundness:0.3}}},"Type");
  const swatches=capture(paired,{palette},"Colour");
  const coloured=capture(swatches,{logoColour},"Logo colour");
  const checked=capture(coloured,{production},"Preview checked");
  return {paired,coloured,checked,reviewed:capture(checked,{review},"Reviewed")};
}

test("a palette belongs to one pairing and the review pins the precise logo treatment",async()=>{
  const {paired,checked,reviewed}=studyReview();
  assert.throws(()=>capture(fixture().selected,{palette},"Missing typography"),/type pairing/);
  for(const mismatch of [{logo:{...choice,version:0}},{typeAt:"older"}]){
    assert.throws(()=>capture(paired,{palette:{...palette,...mismatch}},"Wrong pair"),/type pairing/);
    await assert.rejects(casePackage({...reviewed,palette:{...palette,...mismatch}}),/type pairing/);
  }
  assert.throws(()=>capture(paired,{review},"No palette"),/together/);
  for(const mismatch of [{logo:{...choice,version:0}},{typeAt:"older"},{paletteAt:"older"}]){
    assert.throws(()=>capture(checked,{review:{...review,...mismatch}},"Wrong review"),/together/);
    await assert.rejects(casePackage({...reviewed,review:{...review,...mismatch}}),/together/);
  }
  const next=capture(reviewed,{core:undefined},"Unrelated update");
  assert.deepEqual(next.review,review);
  assert.notEqual(next.events.at(-1)?.palette?.roles,palette.roles);
  assert.notEqual(next.events.at(-1)?.typography?.optics,paired.typography?.optics);
  for(const patch of [{choice:{...choice,version:0}},{choice:null},{typography:undefined},
    {typography:{...typePick,display:"Fraunces"}},{palette:undefined},{palette:{...palette,id:"other"}}]){
    const changed=capture(reviewed,patch,"Changed selection");
    assert.equal(changed.production,undefined);
    assert.equal(changed.review,undefined);
    if(!patch.palette)assert.equal(changed.palette,undefined);
    assert.deepEqual(changed.events.at(-2)?.review,review);
    assert.deepEqual(changed.events.at(-2)?.palette,palette);
    assert.equal(changed.events.at(-1)?.review,undefined);
  }
  const files=await unpack(reviewed);
  const archive=JSON.parse(files.get("process.json")!.toString());
  assert.deepEqual(archive.review,review);
  assert.deepEqual(archive.production,production);
  assert.ok(![...files.keys()].some(p=>/production\/|favicon|delivery\/|\.eps$/.test(p)));
  assert.deepEqual(archive.palette,palette);
  assert.deepEqual(archive.logoColour,logoColour);
  assert.equal(archive.typography.optics.aspect,2.3);
  const text=files.get("case-study.txt")!.toString();
  for(const item of [palette.title,palette.rationale,"Thread #aB2211 · 5%","Instrument Sans (500)",
    review.paletteAt,review.at,"Study only. No production approval."])assert.ok(text.includes(item));
});

test("approval requires a current logo colour, and earlier work remains exportable",async()=>{
  const {paired,reviewed}=studyReview();
  const fresh=capture(paired,{palette},"Colour");
  assert.throws(()=>capture(fresh,{review},"Skip"),/together/);
  assert.throws(()=>capture(reviewed,{review:{...review,logoColourAt:"old"}},"Wrong"),/together/);
  for(const patch of [{ink:"#555555"},{paper:"#eeeeee"},{paletteAt:"old"},{markAt:"old"},{logo:{...choice,version:0}}]){
    assert.throws(()=>capture(fresh,{logoColour:{...logoColour,...patch}},"Bad"),/logo colour/);
  }
  const other=capture(reviewed,{logoColour:{...logoColour,...logoColourOptions(palette)[0]}},"Changed treatment");
  assert.equal(other.review,undefined);
  assert.deepEqual(other.events.at(-2)?.logoColour,logoColour);
  assert.equal(capture(reviewed,{palette},"Replaced palette").logoColour,undefined);
  const legacy={...fresh,review:{...review,logoColourAt:undefined,productionDigest:undefined}};
  assert.ok((await unpack(legacy)).has("process.json"));
  assert.equal(capture(legacy,{logoColour},"Apply").review,undefined);
});

test("style cues stay local to the archived project and protected preferences cannot be replaced",()=>{
  const {selected}=fixture();
  for(const lock of ["keep","refine"] as const){
    const styleEvidence={typeLock:lock,colourLock:lock,typeSignals:["serif"],colourSignals:["teal"],research:["linen"]};
    const project={brief:selected.brief,publicTopic:"",sourceRevision:"a".repeat(64),
      nameSource:"kept" as const,sources:["Ava interview"],styleEvidence};
    const imported=initialCase(selected.brief,"",project);
    assert.deepEqual(imported.source?.styleEvidence,styleEvidence);
    assert.equal("styleEvidence" in imported.brief,false);
    styleEvidence.typeSignals.push("bold");
    assert.deepEqual(imported.source?.styleEvidence?.typeSignals,["serif"]);
    const current={...selected,source:imported.source,clientStudy:true as const};
    assert.throws(()=>capture(current,{typography:typePick},"Overwrite"),/typography is protected/);
    assert.throws(()=>capture({...current,typography:typePick},{palette},"Overwrite"),/colours are protected/);
  }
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

test("a client trace is tied to its actual artwork version and changing a mark invalidates review",()=>{
  const {selected}=fixture();
  const original=selected.marks[1][0],box={x:0,y:0,width:48,height:64};
  const trace={logo:choice,crop:box,boxes:[box],mode:"outline" as const,adjusted:false};
  const traced={...selected,clientStudy:true as const,marks:{1:[{...original,trace}]}};
  const linked=capture(traced,{core:link},"Select derived mark");
  const changed=capture(linked,{choice:{index:1,version:0}},"Change version");
  assert.equal(changed.core,undefined);
  assert.throws(()=>capture(changed,{core:{...link,version:0}},"Reattach old mark"),/another sketch version/);
  assert.equal(changed.marks[1][0].trace?.logo.version,1);
  const paired=capture(linked,{typography:typePick},"Choose type");
  const treated=capture(capture(paired,{palette},"Choose colours"),
    {logoColour:{...logoColour,markAt:link.at,mark:link.mark}},"Apply");
  const linkedProof:ProductionProof={...production,markAt:link.at,mark:link.mark,iconFrom:"mark",
    comparisons:[...production.comparisons,{id:"mark",score:.97}]};
  assert.throws(()=>capture(treated,{production},"Unlinked"),/production preview/);
  const checked=capture(treated,{production:linkedProof},"Check mark");
  const reviewed=capture(checked,{review},"Review");
  assert.equal(capture(reviewed,{core:undefined},"Release mark").production,undefined);
  const marks={1:[{...original,trace,art:{paths:["M0 0H90V90H0Z"]}}]};
  assert.equal(capture(reviewed,{marks},"Changed drawing").production,undefined);
  assert.equal(capture(reviewed,{core:undefined},"Release mark").logoColour,undefined);
  assert.equal(capture(reviewed,{core:undefined},"Release mark").review,undefined);
});

test("both pencil studies can be rejected and survive a new attempt without becoming selectable",async()=>{
  const {saved}=fixture();
  const rejected={chosen:"neither" as const,rough:image("two roughs"),observation:"Both are generic swooshes.",
    revision:"Study the fold of the paper.",costUSD:0.04,at};
  const one=capture(saved,{drafts:{0:rejected}},"Neither drawing works");
  const two=capture(one,{drafts:{0:{...rejected,rough:image("new roughs"),chosen:"right"}}},"Replace pair");
  assert.equal(two.roughHistory?.length,1);
  const files=await unpack(two);
  const manifest=JSON.parse(files.get("process.json")!.toString());
  assert.equal(manifest.roughHistory[0].chosen,"neither");
  assert.equal(files.get(manifest.roughHistory[0].rough.original)?.toString(),"two roughs");
  assert.equal(files.get(manifest.drafts[0].rough.original)?.toString(),"new roughs");
  assert.ok(!files.get("process.json")!.includes("data:image/"));
  const ink={...sketch("ink"),development:{...rejected,chosen:"right" as const,rough:image("new roughs"),
    master:image("master"),verdict:"ready" as const,creative:"rework" as const,fidelity:"pass" as const,
    critique:"Fits every press.",feature:"A fold.",reviewedAt:at}};
  const after=capture(two,{drafts:{},book:{...two.book,0:[...two.book[0],ink]}},"Ink needs rework");
  assert.equal(after.roughHistory?.length,1);
  assert.throws(()=>capture(after,{choice:{index:0,version:1}},"Select"),/Refine/);
  const choose={index:0,version:1};
  const withOpinion={...ink,development:{...ink.development,verdict:"rework" as const}};
  const withIssue={...withOpinion,development:{...withOpinion.development,fidelity:"rework" as const}};
  const recordFor=(row:typeof withOpinion|typeof withIssue)=>({...after,book:{...after.book,0:[after.book[0][0],row]}});
  assert.deepEqual(capture(recordFor(withOpinion),{choice:choose},"Prefer it").choice,choose);
  assert.throws(()=>capture(recordFor(withIssue),{choice:choose},"Damaged"),/Refine/);
  assert.ok(capture(after,{choice:{index:0,version:0}},"Select earlier drawing").choice);
});

test("icon exports retain the source pixels, version, separate reviewed trace and crop evidence",async()=>{
  const {selected}=fixture();
  const component={logo:choice,source:"sketch" as const,crop:{x:5,y:10,width:64,height:48},
    png:image("original pixels"),sha256:sha("original pixels")};
  const mark={...selected.marks[1][0],component};
  const linked=capture(selected,{core:link,marks:{1:[mark]}},"Use the original icon");
  const core=await corePackage(linked);
  assert.equal(core.component?.sha256,component.sha256);
  assert.equal(JSON.stringify(core).includes("data:image/"),false);
  const detached=capture(linked,{choice:{...choice,version:0}},"Change logo version");
  assert.equal(detached.core,undefined);
  assert.throws(()=>capture(detached,{core:{...link,version:0}},"Reconnect old icon"),/another sketch version/);
  const files=await unpack(detached);
  const manifest=JSON.parse(files.get("process.json")!.toString());
  assert.equal(files.get(manifest.marks[1][0].component.original)?.toString(),"original pixels");
  assert.ok(!files.get("process.json")!.includes("data:image/"));
  const damaged={...linked,marks:{1:[{...mark,component:{...component,png:image("changed")}}]}};
  await assert.rejects(corePackage(damaged),/saved crop/);
});

test("only a current checked production proof permits confirmation and history remains available",async()=>{
  const {coloured,checked,reviewed}=studyReview();
  assert.equal(currentProduction(checked),production);
  assert.throws(()=>capture(coloured,{review},"Skipped"),/together/);
  assert.throws(()=>capture(checked,{review:{...review,productionDigest:sha("wrong")}},"Changed"),/together/);
  for(const patch of [{colourAt:"wrong"},{paletteAt:"old"},{typeAt:"stale"},{digest:""},{fileCount:0},
    {comparisons:[]},{comparisons:[{id:"mark",score:.99}]}]){
    assert.throws(()=>capture(coloured,{production:{...production,...patch}},"Invalid proof"),/production preview/);
  }
  assert.ok(currentProduction({...coloured,production:{...production,comparisons:[{id:"logo",score:.6}]}}));
  assert.equal(currentProduction({...coloured,production:{...production,comparisons:[{id:"logo",score:0}]}}),undefined);
  const book={...reviewed.book,1:[...reviewed.book[1]]};
  book[1][1]=sketch("different ink");
  const replacement=capture(reviewed,{book},"Replaced source");
  assert.equal(replacement.production,undefined);
  assert.equal(replacement.review,undefined);
  assert.deepEqual(replacement.events.at(-2)?.production,production);
  assert.equal(capture(reviewed,{logoColour},"Reapply").production,undefined);
  assert.equal(capture(reviewed,{production},"Recheck").review,undefined);
  await assert.rejects(casePackage({...reviewed,production:{...production,digest:"bad"}}),/production preview/);
  const old={...coloured,review:{...review,productionDigest:undefined}};
  await unpack(old);
  assert.throws(()=>capture(old,{review:old.review},"Confirm again"),/together/);
});
