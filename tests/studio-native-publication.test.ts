import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import sharp from "sharp";
import {PDFDocument,PDFDict,PDFName} from "pdf-lib";
import {caseZip} from "../src/lib/identity-engine/logo-case-zip";
import {editionProof,nativePublicationRecord} from "../src/lib/studio-live/studio-kit";
import {publicationBytes,publicationText} from "../src/lib/studio-live/publication-document";
import type {DesignNotes} from "../src/lib/studio-live/case-notes";
import type {LayoutNode,LayoutPage} from "../src/lib/studio-live/publication-plan";
import {copyFields,correctCopy} from "../src/lib/studio-live/case-correction";
import {pageTranscript,publicationReading} from "../src/lib/studio-live/contract";
import {buildStudioExport,inspectKit,readStudioKit,reprintNativeCopy,safeStudioKit,type StudioExportInput} from "../src/lib/studio-live/studio-export";
import {buildNativeCase} from "../src/lib/studio-live/case-publication";
import {produce,type JobIO} from "../src/lib/studio-live/jobs";
import {projectScreen,visibleAsset,type Project,type RunData} from "../src/lib/studio-live/project";
import type {CaseStoryboard} from "../src/lib/studio-live/case-storyboard";
import {deliveryVersion,isTestingDelivery,type Inspection} from "../src/lib/studio-live/delivery-policy";
import {clientTestingEnv} from "./helpers/client-testing";
import {checkedArtwork,offlineResearch,testProvider} from "./helpers/artwork-inspection";

const hash=(bytes:Uint8Array|string)=>createHash("sha256").update(bytes).digest("hex");
const manifestPath="Identity/Identity.json";
const text=(source:string,x=70,y=80,width=850,height=150,font=0,size=42):LayoutNode=>
  ({type:"text",source,x,y,width,height,font,size,lineHeight:Math.ceil(size*1.3),colour:0,align:"left"});
const image=(source:string,x=480,y=260,width=450,height=580):LayoutNode=>
  ({type:"image",source,x,y,width,height,fit:"contain",focusX:500,focusY:500});

async function service(){
  const paint=(background:string)=>sharp({create:{background,width:480,height:320,channels:3}}).png().toBuffer();
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 28"><path fill="#173325" d="M2 26 L20 2 L38 26 L20 18 Z"/></svg>';
  const titles=["Arrival card","Door sign","Session leaflet"];
  const essays:DesignNotes["essays"]=[
    {kind:"brief",index:-1,title:"Come with a friend",body:"Tori brings neighbours together for evening workshops.",details:[]},
    {kind:"mark",index:-1,title:"A simple impression",body:"The compact mark stays complete at every size.",details:[]},
    {kind:"colour",index:-1,title:"Ink against paper",body:"Green carries the message against a cream field.",details:[]},
    {kind:"type",index:-1,title:"Read from the door",body:"The larger invitation and smaller directions have separate jobs.",details:[]},
    {kind:"core",index:-1,title:"Room around the words",body:"The identity uses clear type and generous spacing.",details:[]},
    ...titles.map((title,index)=>({kind:"use" as const,index,title,body:"The information stays clear where a guest needs it.",details:[]}))
  ];
  const pages:LayoutPage[]=[{kind:"cover",title:"headline",background:1,subject:"application-0",full:false,
    nodes:[image("master",70,65,250,160),text("headline",70,330,850,340,0,74),image("application-0",70,720,850,200)]}];
  const role={brief:"story",mark:"logo",colour:"colour",type:"type",core:"core",use:"application"} as const;
  for(const [i,e] of essays.entries()){
    const application=e.kind==="use",subject=application?"application-"+e.index:"";
    const nodes=[text("essay-"+i+"-title"),text("essay-"+i+"-body",70,270,application?360:820,300,1,23)];
    if(application)nodes.push(image(subject));
    if(e.kind==="mark")nodes.push(image("master",340,600,550,250));
    if(e.kind==="type")nodes.push(text("specimen-0",70,650,850,220,0,60));
    if(e.kind==="colour")nodes.push({type:"field",x:70,y:650,width:850,height:250,colour:0});
    pages.push({kind:role[e.kind as keyof typeof role],title:"essay-"+i+"-title",background:1,subject,full:application,nodes});
  }
  pages.push({kind:"logo",title:"",background:1,subject:"",full:false,nodes:[image("master",200,300,600,400)]});
  const design:DesignNotes={version:2,headline:"A place to begin",close:"See you next time",essays,
    art:{subject:"Neighbourhood workshops",specimen:["Bring your people","Doors open at six"],lenses:[],contour:[]},
    layout:{version:1,pages}};
  const input:StudioExportInput={name:"Tori",publication:3,design,svg,logo:await sharp(Buffer.from(svg)).png().toBuffer(),
    story:"Tori hosts evening workshops for neighbours and their friends.",core:"Clear type and room around it.",
    colours:[{name:"Green",role:"ink",hex:"#173325"},{name:"Cream",role:"canvas",hex:"#FFFFE2"}],
    fonts:[{family:"Fraunces",weight:700,role:"headline"},{family:"Atkinson Hyperlegible",weight:400,role:"body"}],
    board:{title:"Room to begin",story:"Warm paper and clear green type.",image:await paint("#C4C6A0")},
    applications:await Promise.all(titles.map(async(title,layout)=>({title,layout,purpose:essays[5+layout].body,
      image:await paint(["#B17833","#4E7524","#89583D"][layout])}))),media:[]};
  return input;
}
let ready:Promise<{input:StudioExportInput;out:Awaited<ReturnType<typeof buildStudioExport>>}>|undefined;
const fixture=()=>ready??=(async()=>{const input=await service();return {input,out:await buildStudioExport(input)};})();

async function repack(files:Map<string,Buffer>,mutate:(manifest:any,files:Map<string,Buffer>)=>void){
  const changed=new Map(files),manifest=JSON.parse(changed.get(manifestPath)!.toString("utf8"));
  mutate(manifest,changed);
  const {edition,...source}=manifest;
  changed.set(manifestPath,Buffer.from(JSON.stringify({...source,edition:editionProof(source,edition.count,changed)},null,2)));
  return new Uint8Array(await caseZip([...changed].map(([name,data])=>({name,data}))).arrayBuffer());
}

test("Native editions bind editable sources, embedded fonts, PDF and reviewed previews to one document",async()=>{
  const {input,out}=await fixture();
  const archive=readStudioKit(out.kit,input.svg);
  assert.equal(archive.input.publication,3);
  assert(archive.native);
  assert.equal(archive.native.pages.length,out.pages.length);
  assert.deepEqual(out.spreads.map(s=>[s.edition,s.page]),out.pages.map(p=>[3,hash(p)]));
  assert(archive.files.get("Identity/Logo.png")!.equals(Buffer.from(input.logo)));
  assert(archive.files.get("Publication/Document.json")!.equals(publicationBytes(archive.native)));
  for(const [i,page] of archive.native.pages.entries()){
    const svg=archive.files.get("Publication/Pages/"+String(i+1).padStart(2,"0")+"-"+page.id+".svg")!.toString("utf8");
    if(publicationText(page))assert.match(svg,/<text\b/);
    assert.doesNotMatch(svg,/<script\b|https?:\/\/(?!www\.w3\.org)/);
  }
  const pdf=await PDFDocument.load(out.pdf);
  assert.equal(pdf.getPageCount(),out.pages.length);
  const fonts=pdf.getPage(0).node.Resources()?.lookup(PDFName.of("Font"),PDFDict);
  assert(fonts&&fonts.keys().length>0);
  const manifest=JSON.parse(archive.files.get(manifestPath)!.toString("utf8"));
  assert.equal(manifest.native.fonts.length,2);
  assert(manifest.native.fonts.every((font:{embedded:boolean})=>font.embedded));
  assert(manifest.native.sources.some((source:{name:string})=>source.name.endsWith("LICENSE.txt")));
  const checked=await inspectKit(out.kit,out.pdf,out.guide,input.svg,undefined,out.pages,input.fonts,input.name);
  assert.deepEqual(checked.spreads,out.spreads);
  assert(checked.native&&Buffer.from(checked.native.pdf).equals(Buffer.from(out.pdf)));
});

test("Repacked native metadata cannot substitute a document, font or editable source for reviewed bytes",async()=>{
  const {input,out}=await fixture(),archive=readStudioKit(out.kit,input.svg);
  const inspect=(kit:Uint8Array)=>inspectKit(kit,out.pdf,out.guide,input.svg,undefined,out.pages,input.fonts,input.name);
  const documentChanged=await repack(archive.files,(manifest,files)=>{
    const document=structuredClone(archive.native!);
    const first=document.pages[0].nodes.find(node=>node.type==="text")!;
    if(first.type==="text")first.text="Another invitation";
    const bytes=publicationBytes(document);files.set("Publication/Document.json",bytes);
    manifest.native.document=Array.from(Buffer.from(hash(bytes),"hex"));
  });
  await assert.rejects(inspect(documentChanged),/publication|native|mismatch/);
  const sourceChanged=await repack(archive.files,(manifest,files)=>{
    const source=manifest.native.sources.find((s:{name:string})=>s.name.endsWith(".svg"));
    const path="Publication/"+source.name,bytes=Buffer.concat([files.get(path)!,Buffer.from("\n")]);
    files.set(path,bytes);source.digest=Array.from(Buffer.from(hash(bytes),"hex"));
  });
  await assert.rejects(inspect(sourceChanged),/studio_native/);
  const badFont=await repack(archive.files,(manifest,files)=>{
    const font=manifest.native.sources.find((s:{name:string})=>/\.(woff2|ttf|otf)$/.test(s.name));
    const path="Publication/"+font.name,bytes=Buffer.from(files.get(path)!);
    bytes[0]^=1;files.set(path,bytes);
  });
  assert.equal(safeStudioKit(badFont,input.svg),false);
});

test("Native copy edits preserve layout, sources and every unaffected preview",async()=>{
  const {input,out}=await fixture(),changed=structuredClone(input);
  const fields=copyFields(changed.design!);
  assert(fields.some(f=>f.key==="headline"));
  assert(!fields.some(f=>f.key==="close"||f.key==="subject"||f.key==="specimen.1"));
  changed.design!.essays[0].title="A shared beginning";
  const corrected=await buildStudioExport(changed);
  assert.deepEqual(corrected.pages.flatMap((p,i)=>hash(p)===hash(out.pages[i])?[]:[i]),[1]);
  assert.equal(hash(corrected.guide),hash(out.guide));
  const before=readStudioKit(out.kit,input.svg),after=readStudioKit(corrected.kit,input.svg);
  assert.deepEqual(before.input.design?.layout,after.input.design?.layout);
  assert.deepEqual(before.native?.resources,after.native?.resources);
  assert.notEqual(before.native?.sourceDigest,after.native?.sourceDigest);
  const spread=corrected.spreads[1],page=hash(corrected.pages[1]);
  assert.equal(publicationReading(spread,{boards:[],applications:[]},new Set(),page),spread);
  assert.equal(publicationReading(spread,{boards:[],applications:[]},new Set(),hash(out.pages[1])),undefined);
  assert.equal(pageTranscript(spread)?.title,"A shared beginning");
});

test("Only a version-two layout can enter publication three",async()=>{
  const input=await service(),legacy=structuredClone(input.design!);
  legacy.version=1;delete legacy.layout;
  await assert.rejects(buildStudioExport({...input,publication:2}),/invalid_publication_version/);
  await assert.rejects(buildStudioExport({...input,design:legacy}),/invalid_publication_version/);
  await assert.rejects(buildStudioExport({...input,publication:undefined}),/invalid_studio_export|invalid_publication_version/);
});

test("Native archives disclose actual controlled fallback use and reject missing or corrupt fallback sources",async()=>{
  const input=await service();
  input.design!.essays[0].title="Ọ́lá learns";
  input.design!.essays[0].body="Neighbours practise Yorùbá together: ṣọ́ọ̀bì. Their handwritten note includes ₦.";
  const out=await buildStudioExport(input),archive=readStudioKit(out.kit,input.svg);
  const primary=archive.native!.fonts.find(font=>font.family==="Atkinson Hyperlegible")!;
  const fallback=archive.native!.fonts.find(font=>font.id===primary.fallback)!;
  assert(fallback&&fallback.family==="Noto Sans"&&fallback.weight===primary.weight);
  assert.equal(primary.fallbackPolicy,"class-matched-v1");
  const serifPrimary=archive.native!.fonts.find(font=>font.family==="Fraunces")!;
  const serifFallback=archive.native!.fonts.find(font=>font.id===serifPrimary.fallback)!;
  assert(serifFallback&&serifFallback.family==="Noto Serif"&&serifFallback.weight===serifPrimary.weight);
  assert.equal(serifPrimary.fallbackPolicy,"class-matched-v1");
  const manifest=JSON.parse(archive.files.get(manifestPath)!.toString("utf8"));
  const proof=manifest.native.fonts.find((font:{id:string})=>font.id===fallback.id);
  assert.equal(proof.fallbackFor.font,primary.id);
  assert.deepEqual(proof.fallbackFor.graphemes.map((glyph:{text:string})=>glyph.text),["ṣ","ọ́","ọ̀","₦"]);
  assert(proof.fallbackFor.graphemes.every((glyph:{reason:string})=>glyph.reason==="missing-glyph"));
  assert(manifest.native.fonts.some((font:{id:string;fallbackFor?:unknown})=>font.id===primary.id&&!font.fallbackFor));
  const serifProof=manifest.native.fonts.find((font:{id:string})=>font.id===serifFallback.id);
  assert.deepEqual(serifProof.fallbackFor,{font:serifPrimary.id,graphemes:[{text:"Ọ́",reason:"unsupported-shaping"}]});
  assert([...archive.files.keys()].some(path=>path==="Publication/Fonts/noto-serif/LICENSE.txt"));
  await inspectKit(out.kit,out.pdf,out.guide,input.svg,undefined,out.pages,input.fonts,input.name);

  const inventedReceipt=await repack(archive.files,(manifest)=>{
    manifest.native.fonts.find((font:{id:string})=>font.id===fallback.id).fallbackFor.graphemes[0].text="ø";
  });
  assert.equal(safeStudioKit(inventedReceipt,input.svg),false);
  const design=structuredClone(input.design!);design.essays[0].body+=" Come with a friend.";
  for(const fontProof of [proof,serifProof])for(const missing of [true,false]){
    const damaged=await repack(archive.files,(_manifest,files)=>{
      const path="Publication/"+fontProof.files[0].name;
      if(missing)files.delete(path);else{const bytes=Buffer.from(files.get(path)!);bytes[0]^=1;files.set(path,bytes);}
    });
    assert.equal(safeStudioKit(damaged,input.svg),false);
    await assert.rejects(reprintNativeCopy(damaged,input.svg,undefined,design),/invalid_studio_kit|publication_/);
  }
});

test("A first serif fallback correction adds only its pinned family sources and keeps existing cuts",async()=>{
  const {input,out}=await fixture(),before=readStudioKit(out.kit,input.svg);
  const design=structuredClone(input.design!);design.essays[0].title="Ọ́lá learns";
  const corrected=await reprintNativeCopy(out.kit,input.svg,undefined,design),after=readStudioKit(corrected.kit,input.svg);
  const primary=after.native!.fonts.find(font=>font.family==="Fraunces")!;
  const fallback=after.native!.fonts.find(font=>font.id===primary.fallback)!;
  assert.equal(primary.fallbackPolicy,"class-matched-v1");
  assert.equal(fallback.family,"Noto Serif");assert.equal(fallback.weight,primary.weight);
  assert.ok(fallback.sources?.every(source=>source.licence==="OFL-1.1"));
  for(const font of before.native!.fonts)assert.deepEqual(after.native!.fonts.find(next=>next.id===font.id)!.sources,font.sources);
  for(const [path,bytes] of before.files)if(path.startsWith("Publication/Fonts/"))assert(after.files.get(path)?.equals(bytes),path);
  const added=[...after.files.keys()].filter(path=>!before.files.has(path));
  assert.ok(added.length>0&&added.every(path=>path.startsWith("Publication/Fonts/noto-serif/")));
  const manifest=JSON.parse(after.files.get(manifestPath)!.toString("utf8"));
  const proof=manifest.native.fonts.find((font:{id:string})=>font.id===fallback.id);
  assert.deepEqual(proof.fallbackFor,{font:primary.id,graphemes:[{text:"Ọ́",reason:"unsupported-shaping"}]});
  assert.deepEqual(corrected.pages.flatMap((page,i)=>hash(page)===hash(out.pages[i])?[]:[i]),[1]);
  await inspectKit(corrected.kit,corrected.pdf,corrected.guide,input.svg,undefined,corrected.pages,input.fonts,input.name);
});

test("Native corrections retain archived font bytes absent from the catalogue and reject broken pins",async()=>{
  const {input,out}=await fixture(),original=readStudioKit(out.kit,input.svg);
  const document=structuredClone(original.native!),fontAssets=new Map<string,Uint8Array>();
  const fontFiles=new Map([...original.files].filter(([path])=>path.startsWith("Publication/Fonts/")&&path.endsWith(".woff2"))
    .map(([,bytes])=>[hash(bytes),bytes]));
  const {decompress}=require("wawoff2") as {decompress(input:Uint8Array):Promise<Uint8Array>};
  // The same approved fonts in their lossless TTF transport have different
  // byte identities from every installed WOFF2. No shared catalogue is edited.
  for(const font of document.fonts)for(const source of font.sources!){
    const bytes=Buffer.from(await decompress(fontFiles.get(source.digest)!));
    source.digest=hash(bytes);source.format="truetype";fontAssets.set(source.digest,bytes);
  }
  const prior=await buildNativeCase(original.input,{document,fontAssets});
  const archived=new Map([...original.files].filter(([path])=>!path.startsWith("Publication/")));
  archived.set("Publication/Document.json",publicationBytes(prior.document));
  for(const source of prior.rendered.sources)archived.set("Publication/"+source.name,
    typeof source.data==="string"?Buffer.from(source.data):Buffer.from(source.data));
  archived.set("Case study.pdf",Buffer.from(prior.rendered.pdf));
  prior.rendered.pages.forEach((page,i)=>archived.set("Pages/"+String(i+1).padStart(2,"0")+".jpg",Buffer.from(page)));
  const pinnedKit=await repack(archived,manifest=>{manifest.native=nativePublicationRecord(prior.rendered);});
  const before=readStudioKit(pinnedKit,input.svg);
  assert(before.native!.fonts.every(font=>font.sources!.every(source=>source.format==="truetype"&&!fontFiles.has(source.digest))));

  const bytesById=new Map<string,Uint8Array>();
  const save=async(kind:string,bytes:Uint8Array)=>{const id=kind+"-"+bytesById.size;bytesById.set(id,bytes);return {id,digest:hash(bytes)};};
  const read=async(ref:{id:string})=>{const bytes=bytesById.get(ref.id);assert(bytes);return bytes;};
  const lock={sessionId:"pinned-copy",projectId:"pinned-case",identityDigest:"a".repeat(64),coreDigest:"b".repeat(64)};
  const project:Project={lock,name:input.name,story:JSON.stringify({narrative:input.story}),core:input.core,svg:input.svg,
    identity:JSON.stringify({fonts:input.fonts,colours:input.colours}),colours:[...input.colours],fonts:[...input.fonts]};
  const board=await save("board",input.board.image),source={lock,boardId:"chosen",boardDigest:board.digest};
  const applications=await Promise.all(input.applications.map(async(app,i)=>({...source,id:"use-"+i,title:app.title,
    purpose:app.purpose,asset:await save("application",app.image)})));
  const pages=await Promise.all(prior.rendered.pages.map(page=>save("page",page)));
  const data:RunData={logo:await save("logo",input.logo),reviewedStory:input.story,
    files:{pages,spreads:prior.spreads,guide:await save("guide",out.guide),kit:await save("kit",pinnedKit)},
    edition:{research:board,approvalRevision:5,boardDigest:board.digest,story:input.story,applicationOrder:[0,1,2],mediaOrder:[],
      storyboard:{design:input.design,alternative:"Open with the invitation because it explains the visit",premise:"Friends join a workshop",
        recognition:"Green type on cream paper",ending:"The complete mark closes the invitation",socialDecision:"Only printed work is approved",
        experience:0,phase:"before",pace:50,intimacy:60,beats:[0,1,2].map(index=>({asset:"application",index,source:index%2,
          job:"Read printed piece "+index,change:"Set a clear reading hierarchy",transition:"Show the complete piece",core:index===1,
          anchor:30+index*25,focusX:50,focusY:50,weight:70,contrast:60}))}},
    state:{lock,revision:9,stage:"failed",changes:[],selectedBoardId:"chosen",approvalRevision:5,applications,
      failure:{reason:"delivery_review",resume:"verifying"},plan:{...source,research:board,media:[]},
      boards:[{id:"chosen",lock,asset:board,title:input.board.title,story:input.board.story,pixelDigest:board.digest}],
      pdf:{...source,approvalRevision:5,asset:await save("pdf",prior.rendered.pdf),pages:pages.length,story:input.story}}};
  const proof:Inspection={version:deliveryVersion(project,data),assets:[],paths:[...before.files.keys()],issues:[],
    facts:["Offer · Workshops"],fonts:input.fonts.map(font=>font.family),range:{heroes:["Workshops"],proposals:[]},
    creative:{publication:3,pages:pages.map(page=>page.digest),applications:[],colours:input.colours.map(colour=>colour.hex),core:input.core}};
  const patch={version:proof.version,key:"0.title",before:input.design!.essays[0].title,after:"A shared beginning"};
  const corrected=await correctCopy(project,data,proof,patch,"editor",{read,save});
  const after=readStudioKit(await read(corrected.files!.kit),input.svg);
  assert.deepEqual(after.native!.fonts,before.native!.fonts);
  for(const [path,bytes] of before.files)if(path.startsWith("Publication/Fonts/")||path==="Brand guide.pdf"||path.includes(" Layout sketch"))
    assert(after.files.get(path)?.equals(bytes),path);
  assert.deepEqual(corrected.files!.pages.flatMap((page,i)=>page.digest===pages[i].digest?[]:[i]),[1]);
  assert.equal(corrected.state?.failure?.reason,"delivery_review");
  assert.equal(corrected.deliveryApproval,undefined);
  assert.notEqual(deliveryVersion(project,corrected),proof.version);
  await assert.rejects(correctCopy(project,corrected,proof,patch,"editor",{read,save}),/stale_copy_correction/);
  await inspectKit(await read(corrected.files!.kit),await read(corrected.state!.pdf!.asset),out.guide,input.svg,
    undefined,await Promise.all(corrected.files!.pages.map(read)),input.fonts,input.name);

  const design=structuredClone(input.design!);design.essays[0].title=patch.after;
  for(const missing of [true,false]){
    const damaged=await repack(before.files,(_manifest,files)=>{
      const path=[...files.keys()].find(path=>path.startsWith("Publication/Fonts/")&&path.endsWith(".ttf"))!;
      if(missing)files.delete(path);else{const bytes=Buffer.from(files.get(path)!);bytes[0]^=1;files.set(path,bytes);}
    });
    await assert.rejects(reprintNativeCopy(damaged,input.svg,undefined,design),/invalid_studio_kit|publication_/);
  }

  // A new accent in a corrected line can provision the one controlled
  // fallback. It cannot replace the edition's archived primary cuts or lift
  // the review hold, and every unrelated page remains byte-identical.
  const freshProof={...proof,version:deliveryVersion(project,corrected),
    creative:{...proof.creative!,pages:corrected.files!.pages.map(page=>page.digest)}};
  const glyphPatch={version:freshProof.version,key:"0.body",before:after.input.design!.essays[0].body,
    after:"Neighbours practise Yorùbá together: ṣọ́ọ̀bì."};
  const glyphCorrection=await correctCopy(project,corrected,freshProof,glyphPatch,"editor",{read,save});
  const withGlyphs=readStudioKit(await read(glyphCorrection.files!.kit),input.svg);
  assert.equal(withGlyphs.native!.fonts.length,after.native!.fonts.length+1);
  for(const font of after.native!.fonts){
    const revised=withGlyphs.native!.fonts.find(candidate=>candidate.id===font.id)!;
    assert.deepEqual(revised.sources,font.sources);
    assert.equal(revised.family,font.family);assert.equal(revised.weight,font.weight);
  }
  for(const [path,bytes] of after.files)if(path.startsWith("Publication/Fonts/")||path==="Brand guide.pdf"||path.includes(" Layout sketch"))
    assert(withGlyphs.files.get(path)?.equals(bytes),path);
  assert.deepEqual(glyphCorrection.files!.pages.flatMap((page,i)=>page.digest===corrected.files!.pages[i].digest?[]:[i]),[1]);
  assert.equal(glyphCorrection.state?.failure?.reason,"delivery_review");
  assert.equal(glyphCorrection.deliveryApproval,undefined);
  await assert.rejects(correctCopy(project,glyphCorrection,freshProof,glyphPatch,"editor",{read,save}),/stale_copy_correction/);
  await inspectKit(await read(glyphCorrection.files!.kit),await read(glyphCorrection.state!.pdf!.asset),out.guide,input.svg,
    undefined,await Promise.all(glyphCorrection.files!.pages.map(read)),input.fonts,input.name);
  const nextCopy=structuredClone(withGlyphs.input.design!);nextCopy.essays[0].body+=" Bring a friend.";
  const again=await reprintNativeCopy(await read(glyphCorrection.files!.kit),input.svg,undefined,nextCopy);
  const afterAgain=readStudioKit(again.kit,input.svg);
  assert.deepEqual(afterAgain.native!.fonts,withGlyphs.native!.fonts);
  for(const [path,bytes] of withGlyphs.files)if(path.startsWith("Publication/Fonts/"))
    assert(afterAgain.files.get(path)?.equals(bytes),path);
});

test("A worker uses its persisted model layout and releases only the verified test edition without visual sign-off",async t=>{
  const input=await service(),files=new Map<string,Uint8Array>(),reserved:string[]=[],calls:string[]=[];
  const lock={sessionId:"native-worker",projectId:"native-case",identityDigest:"a".repeat(64),coreDigest:"b".repeat(64)};
  const storyboard:CaseStoryboard={design:input.design,alternative:"Begin with the entrance. The invitation leads because it gives a guest a reason to arrive.",
    premise:"Friends join an evening workshop",recognition:"Green type and a cream field connect the printed pieces",
    ending:"The complete mark closes the invitation",socialDecision:"The approved set contains printed pieces only",
    experience:0,phase:"before",pace:50,intimacy:60,
    beats:input.applications.map((app,index)=>({asset:"application",index,source:index%2,
      job:"Help a guest read the "+app.title.toLowerCase(),change:"Use reading distance to set the type hierarchy",
      transition:"Move from the invitation into the complete printed piece",core:index===1,
      anchor:30+index*25,focusX:50,focusY:50,weight:70,contrast:60}))};
  const io:JobIO={
    ...checkedArtwork,...offlineResearch,
    async read(ref){const bytes=files.get(ref.id);assert(bytes);return bytes;},
    async save(kind,bytes){const id=kind+"-"+files.size;files.set(id,bytes);return {id,digest:hash(bytes)};},
    async reserve(operation){reserved.push(operation);return true;},
    async fetch(_url,init){
      const body=JSON.parse(String(init?.body));
      assert.equal(body.store,false);
      if(body.tools){
        calls.push("research");
        return Response.json({status:"completed",output:[{type:"web_search_call",status:"completed"},
          {type:"message",role:"assistant",content:[{type:"output_text",text:"Community workshop print and signage references",
            annotations:["one","two"].map(site=>({type:"url_citation",title:"Printed invitation "+site,url:"https://"+site+".example/workshops"}))}]}]});
      }
      assert.equal(body.text?.format?.name,"studio_case_story","The test never authorises image generation");
      calls.push("manuscript");
      return Response.json({status:"completed",output:[{type:"message",role:"assistant",content:[{
        type:"output_text",text:JSON.stringify({story:input.story,applicationOrder:[0,1,2],mediaOrder:[],shoot:null,storyboard})}]}]});
    }
  };
  const project:Project={lock,name:input.name,story:JSON.stringify({narrative:input.story}),core:input.core,
    identity:JSON.stringify({fonts:input.fonts,colours:input.colours}),svg:input.svg,colours:[...input.colours],fonts:[...input.fonts],
    shared:{version:1,sessionId:lock.sessionId,epoch:1,interview:1,revision:1,
      naming:{name:input.name,selection:[0],culture:null,route:"kept",review:{}},
      foundation:{evidence:["Workshops"],fields:[],refs:[],language:"",unanswered:[]},
      provenance:[{field:"offer",turn:1,value:"Workshops",original:"Workshops",status:"confirmed"}],
      range:{heroes:["Workshops"],proposals:[]}}};
  const logo=await io.save("logo",input.logo),board=await io.save("board",input.board.image);
  const source={lock,boardId:"chosen",boardDigest:board.digest};
  const applications=await Promise.all(input.applications.map(async(app,index)=>({...source,id:"use-"+index,
    title:app.title,purpose:app.purpose,asset:await io.save("application",app.image)})));
  const data:RunData={logo,reviewedStory:input.story,state:{lock,revision:6,stage:"building",changes:[],
    selectedBoardId:"chosen",approvalRevision:5,applications,
    plan:{...source,research:board,media:[]},
    boards:[{id:"chosen",lock,asset:board,title:input.board.title,story:input.board.story,pixelDigest:board.digest}]}};
  const config={...testProvider("test-model"),enabled:true,apiKey:"sk-"+"0".repeat(24),textModel:"test-model",imageModel:"gpt-image-2.6-flare",quality:"high" as const};
  const planned=await produce(project,data,"Community workshop print design",config,io);
  assert.equal(planned.state?.stage,"building");
  assert.equal(planned.files,undefined);
  assert.equal(planned.edition?.storyboard?.design?.version,2);
  assert.deepEqual(planned.edition?.storyboard?.design?.layout,input.design?.layout);
  assert(planned.edition?.binding);
  assert.deepEqual(calls,["research","manuscript"]);
  assert.deepEqual(reserved,["case:search","case:edit"]);

  // Assembly and independent inspection run with generation disabled. A retry
  // consumes the saved decision and assets, never a new model interpretation.
  const offline={...config,enabled:false,apiKey:""};
  const built=await produce(project,structuredClone(planned),"Community workshop print design",offline,io);
  assert.equal(built.state?.stage,"verifying");
  assert(built.files&&built.state.pdf);
  const archive=readStudioKit(await io.read(built.files.kit),input.svg);
  assert.equal(archive.input.publication,3);
  assert(archive.native);
  assert(built.files.spreads?.every(page=>page.edition===3));
  assert.equal(archive.native.pages.length,built.state.pdf.pages);
  const version=deliveryVersion(project,built),saved=files.size;
  const savedEnv=process.env;
  t.after(()=>{process.env=savedEnv;});
  process.env=clientTestingEnv({IMPRINT_CLIENT_TESTING:"0"});
  const held=await produce(project,structuredClone(built),"Community workshop print design",offline,io);
  assert.equal(held.state?.stage,"failed");
  assert.equal(held.state?.failure?.reason,"delivery_review",JSON.stringify(held.deliveryIssues));
  assert.equal(held.state?.failure?.resume,"verifying");
  assert.equal(held.deliveryApproval,undefined);
  assert.deepEqual(held.deliveryIssues,[]);
  assert.deepEqual(held.files,built.files);
  assert.equal(held.state.pdf?.asset.digest,built.state.pdf.asset.digest);
  assert.equal(deliveryVersion(project,held),version);

  process.env.IMPRINT_CLIENT_TESTING="1";
  const released=await produce(project,structuredClone(built),"Community workshop print design",offline,io);
  assert.equal(released.state?.stage,"revealed",JSON.stringify(released.deliveryIssues));
  assert(isTestingDelivery(released));
  assert.equal(released.deliveryApproval?.version,version);
  assert.equal(deliveryVersion(project,released),version);
  assert.notEqual(deliveryVersion(project,{...released,reviewedStory:"Another edition"}),version);
  assert.deepEqual(released.deliveryApproval?.verifiedPaths,[...archive.files.keys()]);
  for(const field of ["reviewer","actor","creative","scenes","promised"])assert.equal(released.deliveryApproval?.[field],undefined);
  assert.deepEqual(released.files,built.files);
  const view=projectScreen(project,{payload:released,revision:8,stopped:false,expired:false,
    worker_id:null,proof_digest:null,public_topic:"Community workshop print design"});
  assert.equal(view.delivery?.kitFileCount,archive.files.size);
  assert.equal(visibleAsset(view,built.files.kit.digest)?.mime,"application/zip");
  assert.equal(visibleAsset(view,built.state.pdf.asset.digest)?.mime,"application/pdf");
  assert.doesNotMatch(JSON.stringify(view),/verifiedPaths|client-testing|deliveryApproval/);

  const conflict=await produce(project,structuredClone(built),"Community workshop print design",offline,
    {...io,readText:async()=>"Tickets $5000"});
  assert.equal(conflict.state?.failure?.reason,"delivery_hold");
  assert(conflict.deliveryIssues?.some(issue=>issue.includes("unsupported price")));
  assert.equal(conflict.deliveryApproval,undefined);
  await assert.rejects(produce(project,structuredClone(built),"Community workshop print design",offline,
    {...io,readText:async()=>{throw Error("missing OCR");}}),/studio_text_reader_failed/);
  assert.equal(files.size,saved);
  assert.deepEqual(calls,["research","manuscript"]);
  assert.deepEqual(reserved,["case:search","case:edit"]);
});
