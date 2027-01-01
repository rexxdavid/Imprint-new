import {matchesType,matchesColours} from "./protected-style";
import { logoFormLabel, techniques } from "./logo-strategy";
import type { Exploration } from "./logo-exploration";
import type { LogoBrief, LogoProject, SketchConcept, SecondaryMark, SymbolInput, SymbolStudy } from "./logo-contract";
import {logoColourOptions,type LogoColourOption} from "./logo-colour";
import type { PaletteStudy } from "./palette-study";
import { markSvg, markPng, markPdf, parseMarkArt } from "./mark-art";
import type {LogoCrop} from "./logo-crop";
import {renderProof} from "./logo-proof";
import { caseZip } from "./logo-case-store";

export type Study = {
  exploration?:Exploration;
  researchMode?:"auto"; queries?:string[];
  references?:{source:number;digest:string;observation:string;avoid:string}[];
  findings:string[]; sources:{title:string;url:string;description?:string}[]; explored:number;
  directions:SketchConcept[]; costUSD:number;
};
export type Choice = {index:number;version:number};
// An exploratory pairing for one sketch, separate from production approvals.
export type TypePreference = {
  logo:Choice; display:string; weight:number; body:string; bodyWeight?:number; at:string; rationale:string;
  optics?:{ink:number; aspect:number; roundness:number; sampled:boolean};
};
export type PalettePreference = PaletteStudy & {logo:Choice; typeAt:string; at:string};
export type LogoColourPreference = LogoColourOption & {logo:Choice; paletteAt:string; markAt?:string; mark?:number; at:string};
// Browser study metadata only. No value here grants delivery or Studio access.
export type ProductionProof={
  engine:"logo-production/1"; logo:Choice; colourAt:string; paletteAt:string; typeAt:string;
  markAt?:string; mark?:number; digest:string; masterDigest?:string; checkedAt:string; delivery:"locked";
  iconFrom:"logo"|"mark"; smallWarning:boolean; fileCount:number; comparisons:{id:string;score:number}[];
};
export type ReviewPreference = {productionDigest?:string;logo:Choice; typeAt:string; paletteAt:string; logoColourAt?:string; at:string};
type Preferences = {production?:ProductionProof;typography?:TypePreference; palette?:PalettePreference; logoColour?:LogoColourPreference; review?:ReviewPreference};
// Each version owns the actual roughs, subsequent ink drawing and reviews.
// The temporary authority to commission an edit belongs only in memory.
export type Development = {
  rough:string; master:string; chosen:"left"|"right"; observation:string;
  revision:string; fidelity?:"pass"|"rework";creative?:"pass"|"rework"; verdict:"ready"|"rework"; critique:string; feature:string; reviewedAt:string;
};
export type Draft = Omit<Development,"chosen"|"master"|"verdict"|"critique"|"feature"|"reviewedAt"> &
  {chosen:"left"|"right"|"neither";at:string;costUSD:number;feedback?:string};
export type Sketch = {development?:Development; image:string; model:string; costUSD:number; feedback?:string; at:string;
  // Undefined means an older sheet which may already contain a hand-drawn
  // companion. A null crop is a new study with no safe pairing yet.
  crop?:LogoCrop|null;
};
export type SketchBook = Record<number,Sketch[]>;
export type TraceSource = {
  logo:Choice; crop:LogoCrop; boxes:LogoCrop[]; mode:"outline"|"openings"; adjusted:boolean;
};
export type LogoComponent = {logo:Choice;source:"master"|"sketch";crop:LogoCrop;sha256:string;png:string};
export type MarkVersion = SecondaryMark & {component?:LogoComponent;ink:string; reason:string; at:string; trace?:TraceSource; origin?:{logo:Choice;study:number;direction:number}};
export type Link = Choice & {mark:number; at:string; rules:string; repeat?:boolean};
export type Evidence = {
  kind:"artwork"|"application"; name:string; at:string; details:string;
  file?:string; extension?:string; choice:Choice; core?:Link; sha256?:string;
};
export type CaseRecord = Preferences & {
  schema:"imprint-logo-study/1"; id:string; revision:number; created:string; updated:string;
  source?:Omit<LogoProject,"sessionId">;
  clientStudy?:true;
  brief:LogoBrief; publicTopic:string; study?:Study; message?:string;
  drafts?:Record<number,Draft>;
  roughHistory?:(Draft & {index:number})[];
  choice:Choice|null; book:SketchBook; marks:Record<number,MarkVersion[]>;
  symbolStudies?:(SymbolStudy & {at:string;input:SymbolInput;focus:string;logo:Choice})[];
  core?:Link; evidence:Evidence[];
  events:(Preferences & {at:string;action:string;detail:string;choice:Choice|null;core?:Link})[];
};
export type Change = (patch:Partial<Pick<CaseRecord,"drafts"|"book"|"choice"|"marks"|"symbolStudies"|"study"|"message"|"core"|"evidence">> & Preferences,
  action:string, detail?:string)=>Promise<boolean>;

export function initialCase(brief:LogoBrief,publicTopic:string,project?:Omit<LogoProject,"sessionId">):CaseRecord {
  // Keep the original evidence and the reviewed inputs, never the session ID.
  const source=project ? {sourceRevision:project.sourceRevision,nameSource:project.nameSource,
    brief:{...project.brief},publicTopic:project.publicTopic,sources:[...project.sources],
    ...(project.designEvidence?.length ? {designEvidence:[...project.designEvidence]} : {}),
    ...(project.styleEvidence ? {styleEvidence:structuredClone(project.styleEvidence)} : {})} : undefined;
  const now=new Date().toISOString();
  return {schema:"imprint-logo-study/1",id:crypto.randomUUID(),revision:0,created:now,updated:now,
    ...(source?{source}:{}),...(project && !("sessionId" in project)?{clientStudy:true as const}:{}),brief,publicTopic,choice:null,book:{},marks:{},events:[],evidence:[]};
}
const paletteError="Choose a palette for the selected sketch and type pairing.";
const reviewError="Review the selected sketch, type pairing and palette together.";
function paletteMatches({choice,typography,palette}:CaseRecord){
  return !!palette && !!typography && sameChoice(choice,palette.logo) && palette.typeAt===typography.at;
}
export function currentLogoColour(record:CaseRecord){
  const {palette,logoColour:colour,core,choice}=record;
  if(!palette||!colour||!colour.at||!paletteMatches(record)||!sameChoice(choice,colour.logo)||
    colour.paletteAt!==palette.at||colour.markAt!==core?.at||colour.mark!==core?.mark)return;
  if(logoColourOptions(palette).some(o=>o.id===colour.id&&o.ink===colour.ink&&o.paper===colour.paper))return colour;
}
export function currentProduction(record:CaseRecord){
  const proof=record.production,colour=currentLogoColour(record),link=record.core;
  if(!proof||!colour||proof.engine!=="logo-production/1"||proof.delivery!=="locked"||
    !sameChoice(record.choice,proof.logo)||proof.colourAt!==colour.at||proof.typeAt!==record.typography?.at||
    proof.paletteAt!==record.palette?.at||proof.markAt!==link?.at||proof.mark!==link?.mark||
    proof.iconFrom!==(link?"mark":"logo")||typeof proof.smallWarning!=="boolean"||
    !Number.isInteger(proof.fileCount)||proof.fileCount<1||!Number.isFinite(Date.parse(proof.checkedAt))||
    !/^[a-f0-9]{64}$/.test(proof.digest)||!Array.isArray(proof.comparisons))return;
  const mark=link&&record.marks[link.index]?.[link.mark];
  if(link&&!mark)return;
  const ids=mark?(mark.component||mark.trace?["logo","mark"]:["logo","mark","horizontal","stacked"]):["logo"];
  if(proof.comparisons.length!==ids.length||!ids.every((id,i)=>{
    const sample=proof.comparisons[i];
    return sample?.id===id&&Number.isFinite(sample.score)&&sample.score>=0.86&&sample.score<=1;
  }))return;
  return proof;
}
function reviewMatches({choice,typography,palette,logoColour,production,review}:CaseRecord){
  return !!review && !!typography && !!palette && sameChoice(choice,review.logo) &&
    review.typeAt===typography.at && review.paletteAt===palette.at && review.logoColourAt===logoColour?.at && review.productionDigest===production?.digest;
}
// The combined verdict is historical review data. A critic's preference alone
// cannot veto a usable drawing. Fail closed on partial or inconsistent records.
export function selectableSketch(sketch?:Sketch):boolean {
  if(!sketch)return false;
  const d=sketch.development;
  return !d || (d.fidelity==="pass" && ((d.creative==="pass" && d.verdict==="ready") ||
    (d.creative==="rework" && d.verdict==="rework")));
}
export function capture(current:CaseRecord,patch:Parameters<Change>[0],action:string,detail=""):CaseRecord {
  const updated=new Date().toISOString();
  const next={...current,...patch,updated,revision:current.revision+1};
  if (next.choice && !next.book[next.choice.index]?.[next.choice.version]) throw Error("Choose a saved sketch.");
  if(next.choice && (!sameChoice(current.choice,next.choice) || patch.choice || patch.core || patch.typography || patch.palette || patch.logoColour || patch.production || patch.review)
    && !selectableSketch(next.book[next.choice.index]?.[next.choice.version]))
    throw Error("Refine this logo before choosing it.");
  if("drafts" in patch){
    for(const [id,previous] of Object.entries(current.drafts??{})){
      const index=Number(id);
      const pending=next.drafts?.[index];
      if(pending?.at===previous.at && pending.rough===previous.rough)continue;
      const completed=next.book[index]?.slice(current.book[index]?.length??0)
        .some(s=>s.development?.rough===previous.rough);
      if(previous.chosen==="neither"||!completed)next.roughHistory=[...(next.roughHistory??[]),{...previous,index}];
    }
  }
  if (next.core && !sameChoice(next.choice,next.core)) {
    if(patch.core)throw Error("Use a mark from the selected sketch.");
    delete next.core;
  }
  if (next.core && !next.marks[next.core.index]?.[next.core.mark]) throw Error("Missing mark artwork.");
  if(next.core){
    const selected=next.marks[next.core.index][next.core.mark];
    const parent=selected.component?.logo??selected.origin?.logo??selected.trace?.logo;
    if(selected.component){
      const {source,crop,sha256,png}=selected.component;
      if(selected.origin||selected.trace||selected.kind!=="symbol" ||
        (source!=="master"&&source!=="sketch") ||
        (source==="master"&&!next.book[next.core.index][next.core.version].development?.master) ||
        ![crop.x,crop.y,crop.width,crop.height].every(Number.isSafeInteger) ||
        crop.x<0||crop.y<0||crop.width<1||crop.height<1||!png.startsWith("data:image/png;base64,")||
        !/^[a-f0-9]{64}$/.test(sha256))throw Error("Check the original icon and its source.");
    }
    if(selected.origin){
      const study=next.symbolStudies?.[selected.origin.study];
      if(!study || !sameChoice(study.logo,next.core) ||
        JSON.stringify(study.directions[selected.origin.direction]?.art.paths)!==JSON.stringify(selected.art.paths))
        throw Error("Choose an original symbol for this wordmark.");
    }
    if(parent&&!sameChoice(parent,next.core))throw Error("This mark belongs to another sketch version.");
  }
  const rules=current.source?.styleEvidence;
  if((patch.typography||patch.production||patch.review) && !matchesType(rules,next.typography))throw Error("The existing typography is protected.");
  if((patch.palette||patch.logoColour||patch.production||patch.review) && !matchesColours(rules,next.palette?.roles))throw Error("The existing colours are protected.");
  if(next.typography && !sameChoice(next.choice,next.typography.logo)){
    if(patch.typography)throw Error("Choose typography for the selected sketch.");
    delete next.typography;
  }
  // Each new preference supersedes its descendants, even if two selections
  // have the same millisecond timestamp. Never revive an old review by going back.
  if(next.palette && (!paletteMatches(next) || (patch.typography && !patch.palette))){
    if(patch.palette)throw Error(paletteError);
    delete next.palette;
  }
  const markChanged=next.core?.mark!==current.core?.mark || next.core?.at!==current.core?.at;
  if(next.logoColour && (!currentLogoColour(next) || ((patch.palette||markChanged)&&!patch.logoColour))){
    if(patch.logoColour)throw Error("Choose a logo colour for this palette and artwork.");
    delete next.logoColour;
  }
  const pick=next.choice;
  const before=pick&&current.book[pick.index]?.[pick.version],after=pick&&next.book[pick.index]?.[pick.version];
  const link=next.core;
  const replaced=(patch.book && (before?.image!==after?.image || before?.development?.master!==after?.development?.master ||
    JSON.stringify(before?.crop)!==JSON.stringify(after?.crop))) ||
    (patch.marks && link && JSON.stringify(current.marks[link.index]?.[link.mark])!==JSON.stringify(next.marks[link.index]?.[link.mark]));
  if(next.production && (!currentProduction(next)||replaced||markChanged||patch.logoColour||patch.palette||patch.typography)){
    if(patch.production)throw Error("Check the production preview for the current logo and colours.");
    delete next.production;
  }
  // Old studies remain readable and exportable. A new client confirmation
  // must always pin the exact treatment that was shown for this artwork.
  if(patch.review && next.clientStudy && !currentProduction(next))throw Error(reviewError);
  if(next.review && (!reviewMatches(next) || ((patch.palette||patch.logoColour||patch.production) && !patch.review) || markChanged || replaced)){
    if(patch.review)throw Error(reviewError);
    delete next.review;
  }
  next.events=[...current.events,structuredClone({at:updated,action,detail,choice:next.choice,core:next.core,
    ...(next.typography?{typography:next.typography}:{}),
    ...(next.palette?{palette:next.palette}:{}),
    ...(next.logoColour?{logoColour:next.logoColour}:{}),
    ...(next.production?{production:next.production}:{}),
    ...(next.review?{review:next.review}:{})})];
  return next;
}
export function sameChoice(a:Choice|null|undefined,b:Choice|null|undefined) {
  return !!a && !!b && a.index===b.index && a.version===b.version;
}
export function markVersions(study:Study) {
  const marks:CaseRecord["marks"]={};
  study.directions.forEach((concept,index)=>{
    if(concept.mark)marks[index]=[{...concept.mark,art:parseMarkArt(concept.mark.art),at:new Date().toISOString(),
      ink:"#111111",reason:"Original design"}];
  });
  return marks;
}

export const filePart=(s:string)=>s.replace(/[^\p{L}\p{M}0-9_-]+/gu,"-").slice(0,48)||"IMPRINT";
export function downloadFile(filename:string,body:string|Blob|Uint8Array,mime="application/octet-stream"){
  const blob=body instanceof Blob?body:new Blob([typeof body==="string"?body:new Uint8Array(body)],{type:mime});
  const link=document.createElement("a");
  const url=URL.createObjectURL(blob);
  link.href=url;link.download=filename;document.body.appendChild(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export function bytes(data:string) {
  const value=atob(data.slice(data.indexOf(",")+1));
  return Uint8Array.from(value,c=>c.charCodeAt(0));
}
export async function fingerprint(body:string|Uint8Array) {
  const hash=await crypto.subtle.digest("SHA-256",typeof body==="string"?new TextEncoder().encode(body):new Uint8Array(body));
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("");
}
export function tileSvg(mark:MarkVersion) {
  const paths=parseMarkArt(mark.art).paths.map(d=>'<path d="'+d+'" fill-rule="evenodd"/>').join("");
  if(!/^#[0-9a-f]{6}$/i.test(mark.ink))throw Error("Check the colour.");
  const cells=[[10,10],[130,10],[70,130],[190,130]];
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240" fill="'+mark.ink+'">'+
    cells.map(([x,y])=>'<g transform="translate('+x+' '+y+') scale(0.4)">'+paths+'</g>').join("")+'</svg>';
}
async function componentMetadata(component:LogoComponent) {
  const {png,...info}=component;
  if(await fingerprint(bytes(png))!==info.sha256)throw Error("The icon no longer matches the saved crop.");
  return info;
}
export async function corePackage(record:CaseRecord) {
  const link=record.core;
  if(!link || !sameChoice(record.choice,link))throw Error("Select and confirm a standalone mark first.");
  const mark=record.marks[link.index][link.mark];
  if(mark.component&&!sameChoice(mark.component.logo,link))throw Error("The icon belongs to another logo version.");
  const svg=markSvg(mark.art,mark.ink);
  const assetId=record.id+"-d"+(link.index+1)+"-mark-v"+(link.mark+1);
  return {schema:record.clientStudy?"core-element/client-v1":"core-element/admin-v1",scope:record.clientStudy?"client_review":"admin_test",productionApproved:false,
    assetId,kind:mark.kind,role:"protected_secondary_mark",version:link.mark+1,...(record.clientStudy?{selectedAt:link.at}:{approvedForTestAt:link.at}),
    parent:{study:record.id,direction:link.index+1,sketchVersion:link.version+1},
    sha256:await fingerprint(svg),svg,art:mark.art,ink:mark.ink,
    ...(mark.component?{component:await componentMetadata(mark.component)}:{}),
    permittedUse:link.rules,story:mark.story,construction:mark.construction,
    ...(link.repeat?{derivative:{kind:"repeat",parent:assetId,svg:tileSvg(mark)}}:{})};
}
export async function markFiles(mark:MarkVersion,prefix:string,rules?:string,clientStudy=false) {
  const files:{name:string;data:string|Uint8Array}[]=[];
  for(const [name,colour] of [["colour",mark.ink],["black","#000000"],["white","#ffffff"]]){
    const base=prefix+"/"+name;
    files.push({name:base+".svg",data:markSvg(mark.art,colour)},
      {name:base+".pdf",data:markPdf(mark.art,colour)},
      {name:base+".png",data:new Uint8Array(await (await markPng(mark.art,colour)).arrayBuffer())});
  }
  const editable=mark.component?{...mark,component:{...await componentMetadata(mark.component),original:"source.png"}}:mark;
  if(mark.component)files.push({name:prefix+"/source.png",data:bytes(mark.component.png)});
  files.push({name:prefix+"/editable-source.json",data:JSON.stringify(editable,null,2)},
    {name:prefix+"/usage.txt",data:[rules?(clientStudy?"Selected for design review only":"Approved for admin testing only"):"Draft for review",mark.story,mark.construction,
      "Chosen ink "+mark.ink,"Use black on light surfaces and white on dark surfaces. Keep proportions and counters intact.",
      "The vector PDF is 50 mm square. Proof its smallest use and colour with the printer before production.",
      rules||"No usage approval recorded."].join("\n\n")});
  return files;
}
const label=(c:Choice|null)=>c?"Logo "+(c.index+1)+" v"+(c.version+1):"No selection";
export type ColourRenderer=(record:CaseRecord,choice:Choice,ink:string,part:"logo"|"mark")=>Promise<Blob>;
export async function casePackage(record:CaseRecord,renderColour?:ColourRenderer) {
  const files:{name:string;data:string|Uint8Array}[]=[];
  const narrative=[record.brief.name,record.clientStudy?"Private logo study · Client review":"Private logo study · Admin test",label(record.choice),
    ...(record.source?["Project evidence",record.source.sources.join(" · "),
      record.source.nameSource==="naming"?"Selected in Naming":"Existing name retained",
      "Source revision "+record.source.sourceRevision,
      "Imported brief",...Object.entries(record.source.brief).filter(([,v])=>v).map(([k,v])=>k+" — "+v),
      ...(record.source.designEvidence??[]),
      "Suggested public keywords — "+record.source.publicTopic]:[]),
    "Brief",...Object.entries(record.brief).filter(([,v])=>v).map(([k,v])=>k+" — "+v),
    "Public keywords — "+record.publicTopic,"Findings",...(record.study?.findings??[])];
  if(!record.clientStudy && record.study?.researchMode==="auto"){
    narrative.push("","Automatic research from the offer",...(record.study.queries??[]));
  }
  // The private admin ZIP keeps the planning record separate from the owner's choice.
  if(!record.clientStudy && record.study?.exploration){
    const {people,candidates,selected,issue}=record.study.exploration;
    narrative.push("","Creative exploration · proposed interpretation",
      "Buyer — "+people.buyer,"User — "+people.user,"Need — "+people.need,
      "Intended feeling — "+people.feeling,"Moment — "+people.moment);
    if(issue)narrative.push("Planning stopped — "+issue);
    for(const c of candidates){
      const status=selected.includes(c.id)?"Shortlisted":issue?"Considered":"Set aside";
      narrative.push("",c.title+" · "+status,c.story,"Visual idea — "+c.hook,c.decision);
    }
  }
  if(record.study?.references?.length) {
    narrative.push("","Visual references");
    for(const ref of record.study.references){
      narrative.push("Source "+ref.source+" · "+ref.observation,"Avoid — "+ref.avoid,
        "Reference image digest — "+ref.digest);
    }
  }
  // Files contain the original bytes. The manifest points to those files
  // instead of embedding another set of large base64 strings.
  async function original(name:string,image:string){
    const data=bytes(image);
    files.push({name,data});
    return {original:name,sha256:await fingerprint(data)};
  }
  const roughHistory=[];
  for(const [version,{index,rough,...detail}] of (record.roughHistory??[]).entries()){
    roughHistory.push({...detail,index,rough:await original("development/logo-"+(index+1)+"-previous-"+(version+1)+"-roughs.png",rough)});
    narrative.push("","Logo "+(index+1)+" · "+(detail.chosen==="neither"?"Both roughs rejected":"Unfinished pair")+" · "+detail.at,
      "Review — "+detail.observation,"Proposed change — "+detail.revision);
  }
  const drafts:Record<number,object>={};
  for(const [key,draft] of Object.entries(record.drafts??{})){
    const i=Number(key);
    if(!Number.isSafeInteger(i)||i<0||i>2)throw Error("Invalid rough index.");
    const {chosen,observation,revision,at,costUSD,feedback}=draft;
    drafts[i]={chosen,observation,revision,at,costUSD,feedback,
      rough:await original("development/logo-"+(i+1)+"-pending-roughs.png",draft.rough)};
    narrative.push("","Logo "+(i+1)+(chosen==="neither"?" · Both roughs rejected · ":" · Work in progress · ")+at,
      "Rough review — "+observation,"Chosen study — "+chosen,"Requested edit — "+revision);
  }
  for(const [n,study] of (record.symbolStudies??[]).entries()){
    narrative.push("","Symbol research "+(n+1)+" · "+label(study.logo),study.focus,...study.input.facts,...study.findings,
      ...study.sources.map((source,i)=>"["+(i+1)+"] "+source.title+" · "+source.url));
    for(const [i,idea] of study.directions.entries()){
      narrative.push(idea.title,...idea.anchors,idea.story,idea.construction,idea.distinction,"Source "+idea.source);
      files.push({name:"symbols/study-"+(n+1)+"/direction-"+(i+1)+".svg",data:markSvg(idea.art,"#151612")});
    }
  }
  const book:Record<number,object[]>={};
  const marks:Record<number,object[]>={};
  for(const [i,d] of (record.study?.directions??[]).entries()) {
    narrative.push("",(i+1)+" / "+d.title,d.idea,d.rationale,d.construction,
      ...(d.strategy?["Logo type — "+logoFormLabel(d.strategy.form)+" · "+techniques[d.strategy.technique],
        "Why this form — "+d.strategy.why,"Feature to look for — "+d.strategy.feature,
        ...(d.strategy.insight?["Visual contrast — "+d.strategy.insight]:[]),"Brief evidence — "+d.strategy.basis,"Public source "+d.source]:[]),
      ...(d.strategy?.studies?["Proposed pencil alternatives","A — "+d.strategy.studies.left,"B — "+d.strategy.studies.right]:[]),
      ...(d.process?["Proposed working drawings",d.process.source,d.process.extraction,d.process.application]:[]),
      ...(d.notes?["Design intent",...Object.values(d.notes).filter(Boolean)]:[]),d.mark?.story??"");
    book[i]=[];
    for(const [v,{image,development,...rest}] of (record.book[i]??[]).entries()){
      const name="sketches/logo-"+(i+1)+"-v"+(v+1)+"."+(image.match(/^data:image\/(png|jpeg|webp);/)?.[1]??"png");
      const sheet=await original(name,image);
      let processFiles;
      if(development){
        const {chosen,observation,revision,feature,critique,verdict,reviewedAt}=development;
        const stem="development/logo-"+(i+1)+"-v"+(v+1);
        processFiles={chosen,observation,revision,feature,critique,verdict,reviewedAt,fidelity:development.fidelity,creative:development.creative,
          rough:await original(stem+"-roughs.png",development.rough),
          master:await original(stem+"-ink.png",development.master)};
        narrative.push("","Development · "+label({index:i,version:v}),
          "Rough review — "+observation,"Chosen study — "+chosen,
          "Requested edit — "+revision,"Visible detail — "+feature,
          "Independent review · "+reviewedAt+" · "+verdict,critique);
      }
      const proofs:{file:string;markVersion:number;sha256:string}[]=[];
      const history=record.marks[i]??[];
      if((rest.crop!==undefined||history.some(mark=>mark.trace?.logo.version===v)) && history.length){
        const versions=new Set([0,history.length-1]);
        if(record.core?.index===i && record.core.version===v)versions.add(record.core.mark);
        for(const revision of versions){
          const trace=history[revision].trace;
          const component=history[revision].component;
          const parent=component?.logo??history[revision].origin?.logo??trace?.logo;
          if(parent&&!sameChoice(parent,{index:i,version:v}))continue;
          const file="proofs/logo-"+(i+1)+"-v"+(v+1)+"-mark-"+(revision+1)+".png";
          try{
            const png=new Uint8Array(await (await renderProof(image,history[revision],component?null:trace?.crop??rest.crop??null)).arrayBuffer());
            proofs.push({file,markVersion:revision+1,sha256:await fingerprint(png)});
            files.push({name:file,data:png});
          }catch{
            narrative.push("Preview unavailable for "+name+" and mark "+(revision+1)+". See originals.");
          }
        }
      }
      book[i].push({...rest,...sheet,development:processFiles,...(proofs.length?{proofs}:{})});
    }
    for(const [v,mark] of (record.marks[i]??[]).entries()){
      const stem="marks/logo-"+(i+1)+"-v"+(v+1);
      files.push({name:stem+".svg",data:markSvg(mark.art,mark.ink)});
      const {component,...details}=mark;
      if(component){
        const info=await componentMetadata(component);
        const source=await original(stem+"-source.png",component.png);
        (marks[i]??=[]).push({...details,component:{...info,...source}});
        narrative.push("","Icon v"+(v+1)+" from "+label(component.logo),"Original crop — "+source.original,
          "Crop SHA-256 — "+source.sha256,mark.construction,mark.reason);
      }else (marks[i]??=[]).push(details);
    }
  }
  if(record.typography){
    const {logo,display,weight,body,bodyWeight,rationale}=record.typography;
    if(!sameChoice(record.choice,logo)||!record.book[logo.index]?.[logo.version])
      throw Error("Choose typography for the selected sketch.");
    narrative.push("","Typography preference · "+label(logo),"Study only. No production approval.",
      "Display — "+display+" ("+weight+")","Body — "+body+(bodyWeight?" ("+bodyWeight+")":""),rationale);
  }
  if(record.palette){
    if(!paletteMatches(record))throw Error(paletteError);
    const {logo,title,rationale,roles}=record.palette;
    narrative.push("","Colour preference · "+label(logo),title,rationale,
      ...roles.map(({role,name,hex,proportion})=>role+" — "+name+" "+hex+" · "+proportion+"%"));
  }
  if(record.logoColour){
    const colour=currentLogoColour(record);
    if(!colour)throw Error("Check this logo colour against the selected palette.");
    narrative.push("","Logo colour · "+label(colour.logo),colour.title+" · "+colour.ink+" on "+colour.paper,
      "Palette selected "+colour.paletteAt,"Logo colour selected "+colour.at);
    if(renderColour){
      const parts:("logo"|"mark")[]=record.core?["logo","mark"]:["logo"];
      for(const part of parts){
        const png=await renderColour(record,colour.logo,colour.ink,part);
        files.push({name:"colour/"+part+".png",data:new Uint8Array(await png.arrayBuffer())});
      }
    }
  }
  if(record.production){
    const proof=currentProduction(record);
    if(!proof)throw Error("Check the production preview for this version.");
    narrative.push("","Logo production preview · "+label(proof.logo),
      "Checked "+proof.checkedAt+" · "+proof.comparisons.map(c=>c.id).join(", "),
      "Individual production files and final delivery remain locked.");
  }
  if(record.review){
    if(!reviewMatches(record))throw Error(reviewError);
    narrative.push("","Identity study reviewed · "+label(record.review.logo),"Reviewed "+record.review.at,
      "Typography selected "+record.review.typeAt,"Palette selected "+record.review.paletteAt,
      "Study only. No production approval.");
  }
  narrative.push("","Sources",...(record.study?.sources??[]).map((s,i)=>(i+1)+". "+s.title+" — "+s.url),
    "","Process",...record.events.map(e=>[e.at,label(e.choice),e.action,e.detail].filter(Boolean).join(" · ")));
  const evidence=record.evidence.map(({file,...item},index)=>{
    if(!file)return item;
    const name="evidence/"+item.kind+"-"+(index+1)+"."+item.extension;
    files.push({name,data:bytes(file)});
    return {...item,original:name};
  });
  if(record.core){
    const m=record.marks[record.core.index][record.core.mark];
    files.push(...await markFiles(m,"core/mark",record.core.rules,record.clientStudy),
      {name:"core/manifest.json",data:JSON.stringify(await corePackage(record),null,2)});
    if(record.core.repeat)files.push({name:"core/repeat.svg",data:tileSvg(m)});
  }
  const study=record.clientStudy && record.study?.exploration
    ? {...record.study,exploration:undefined} : record.study;
  files.push({name:"case-study.txt",data:narrative.join("\n")},
    {name:"process.json",data:JSON.stringify({...record,study,book,evidence,marks:{...record.marks,...marks},roughHistory:record.roughHistory?roughHistory:undefined,drafts:record.drafts?drafts:undefined},null,2)});
  return caseZip(files);
}
