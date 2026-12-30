import {digestOf} from "../identity-engine/digest";
import {buildStudioHandoffV1, validateStudioHandoffV1} from "../identity-engine/studio-handoff";
import type {IdentityState} from "../identity-engine/types";
import type {Asset, StudioLock, StudioState} from "./studio-flow";
import {revealedPdf} from "./studio-flow";
import type {Screen} from "./contract";

export function approvedProject(state:IdentityState, sessionId:string) {
  if (state.stale_decisions.length) throw Error("approval_changed");
  const approval=buildStudioHandoffV1(state,"");
  const primary=approval.logo_variants.find(v=>v.kind==="full_colour");
  const svg=state.reconstruction?.svg;
  if(!validateStudioHandoffV1(approval).ok || !primary || !svg || approval.session_id!==sessionId ||
     primary.svg_validation.status!=="pass" || /<!|<\s*(?:image|foreignObject|script)\b|\bhref\s*=|@import|url\s*\(\s*[^#]/i.test(svg))
    throw Error("approved_master_required");
  const {brand_dna:dna,typography,colour,visual_language:language}=approval;
  const lock:StudioLock={sessionId,projectId:approval.identity_system.id,
    identityDigest:digestOf(approval),coreDigest:digestOf(language)};
  const {devices,rationale}=language.supporting_graphic_devices;
  const core=[...devices,rationale,language.photography_imagery_direction,...language.brand_specific_visual_rules]
    .filter(Boolean).join(" · ") || language.treatment;
  const colours=colour.roles.map(({role,name,hex})=>({role,name,hex}));
  const fonts=typography.roles.map(({role,family})=>({role,family}));
  const story=[dna.positioning,dna.audience,...dna.personality].filter(Boolean).join(" · ");
  return {lock,name:dna.approved_name,svg,core,colours,fonts,story,identity:JSON.stringify({
    colours,fonts,composition:language.composition_layout_principles,avoid:language.prohibited_decorative_elements,
    treatment:language.treatment,patterns:language.shapes_patterns_textures
  })};
}
export type Project=ReturnType<typeof approvedProject>;
export type RunData={logo?:Asset;state?:StudioState;boardResearch?:Asset;
  media?:Asset[];files?:{guide:Asset;kit:Asset;pages:Asset[]}};
export type Run={revision:number; stopped:boolean; expired:boolean; worker_id:string|null;
  proof_digest:string|null;public_topic:string;payload:RunData};
export function projectScreen(p:Project,r:Run):Screen {
  const {state,logo,files}=r.payload;
  const {name,core,colours,fonts,lock}=p;
  const screen:Screen={version:lock.identityDigest,revision:r.revision,
    stage:r.stopped||r.expired?"paused":state?.stage??(r.worker_id?"research":"ready"),
    name,core,colours,fonts,proof:r.proof_digest??undefined,logo:logo?.digest,
    boards:state?.boards.map(b=>({id:b.id,title:b.title,copy:b.story,image:b.asset.digest}))??[],
    selected:state?.selectedBoardId,
    applications:state?.applications?.map(a=>({id:a.id,title:a.title,copy:a.purpose,image:a.asset.digest}))??[]};
  if(state?.stage==="revealed" && files){
    const pdf=revealedPdf(state,lock);
    screen.delivery={pages:files.pages.map(x=>x.digest),guide:files.guide.digest,kit:files.kit.digest,
      pdf:pdf.asset.digest,story:pdf.story};
  }
  return screen;
}
// A blob in the research archive is never, by itself, a customer-facing file.
export function visibleAsset(screen:Screen,id:string) {
  if(!/^[0-9a-f]{64}$/.test(id))return;
  if(id===screen.logo || [...screen.boards,...screen.applications].some(x=>x.image===id))
    return {mime:"image/png",name:"artwork.png"};
  const files=screen.delivery;
  if(screen.stage!=="revealed"||!files)return;
  if(files.pages.includes(id))return {mime:"image/jpeg",name:"page.jpg"};
  if(files.pdf===id)return {mime:"application/pdf",name:"Case-study.pdf"};
  if(files.guide===id)return {mime:"application/pdf",name:"Brand-guide.pdf"};
  if(files.kit===id)return {mime:"application/zip",name:"Brand-kit.zip"};
}
