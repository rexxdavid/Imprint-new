// Deterministic preflight for canonical, fill-only artwork from reviewSelection.
// Never edit the submitted study. A repaired master is a separate review item.
import {digestOf,sha256Hex} from "./digest";
import type {LogoProject} from "./logo-contract";
import type {ReviewSelection} from "./review-submission";
import {validateProductionSvg} from "./production-validator";
import {evaluateRenderProofs,renderProofsPass} from "./render-proofs";

type Asset="logo"|"mark";
type Change={
  asset:Asset; before:string; after:string; addedMargin:number; removedClosures:number; checks:number;
};
type Blocker={asset:Asset;code:string;reasons:string[];protected:boolean};
export type RecoveryReceipt={digest:string;changes:Change[]};
export type ProductionReview=
  |{status:"unchanged"}
  |{status:"blocked";blockers:Blocker[]}
  |{status:"adjusted";artwork:Partial<Record<Asset,string>>;receipt:RecoveryReceipt};
export type ProofCheck={status:"adjusted"|"blocked";assets:Asset[];protected?:boolean};
type Project=Pick<LogoProject,"scope"|"keptMaster"|"sessionId">;

// The numeric proof compiler emits absolute M/L/Q/C subpaths, closed by Z.
// When the final point equals M exactly, Z adds a segment of zero length.
// Removing only that segment preserves every point, curve and even-odd hole.
// This does not apply to strokes, arbitrary SVGs, or path ends that merely
// approach the start. A real closing edge must always be retained.
function removeEmptyClosures(svg:string) {
  let removed=0;
  const result=svg.replace(/<path fill="#[\da-f]{6}" fill-rule="evenodd" d="([MLQCZ0-9. ]+)"\/>/gi,
    (tag:string,d:string)=>tag.replace(d,d.replace(/M([\d.]+ [\d.]+)[LQC][LQC\d. ]*Z/g,(contour:string,start:string)=>{
      const end=contour.match(/([\d.]+ [\d.]+)Z$/)?.[1];
      if(!end||end!==start)return contour;
      removed++;
      return contour.slice(0,-1);
    })));
  return {svg:result,removed};
}

// Only the surrounding clear space changes. The path data, scaling in user
// units, aspect of the lettering, tracking, ink, and paper are untouched.
function addMargin(svg:string,width:number,height:number,margin:number) {
  const w=Number((width+2*margin).toFixed(8)),h=Number((height+2*margin).toFixed(8));
  return svg.replace(/width="[\d.]+" height="[\d.]+" viewBox="0 0 [\d.]+ [\d.]+"/,
    'width="'+w+'" height="'+h+'" viewBox="-'+margin+' -'+margin+' '+w+' '+h+'"');
}

// Try at most five small margins in ascending order. A valid original is
// always preferred, including valid proofs with non-blocking warnings.
const marginSteps=[1/128,1/64,1/32,1/24,1/16];
function inspect(asset:Asset,original:string,paper:string,locked:boolean):
  {svg:string;change?:Change}|{blocker:Blocker} {
  const blocked=(code:string,reasons:string[])=>({blocker:{asset,code,reasons,protected:locked}});
  let svg=original,removedClosures=0,checks=0;
  let hygiene=validateProductionSvg(svg);
  if(hygiene.status==="fail"){
    const failures=hygiene.checks.filter(c=>!c.passed).map(c=>c.id);
    if(locked||!failures.includes("path_node_hygiene")||
      failures.some(id=>id!=="path_node_hygiene"&&id!=="legacy_production_hygiene"))
      return blocked("artwork_"+failures[0],failures);
    const compact=removeEmptyClosures(svg);
    if(!compact.removed)return blocked("artwork_"+failures[0],failures);
    svg=compact.svg;removedClosures=compact.removed;
    hygiene=validateProductionSvg(svg);
    if(hygiene.status!=="pass")return blocked("artwork_"+failures[0],failures);
  }
  function accepted(result:string,addedMargin:number){
    return {svg:result,change:{asset,before:sha256Hex(original),after:sha256Hex(result),addedMargin,removedClosures,checks}};
  }
  const suite=evaluateRenderProofs(svg,paper);
  checks++;
  if(renderProofsPass(suite))return svg===original?{svg}:accepted(svg,0);
  const reasons=suite.defects.filter(d=>d.severity==="blocking").map(d=>d.id);
  const box=hygiene.viewBox;
  if(box&&!locked&&reasons.length&&reasons.every(id=>id.endsWith(":edge_clipping"))){
    const edge=Math.max(box.width,box.height);
    for(const margin of new Set(marginSteps.map(step=>Math.ceil(edge*step)))){
      if(edge+2*margin>4096)break;
      const candidate=addMargin(svg,box.width,box.height,margin);
      if(candidate===svg)break;
      checks++;
      if(renderProofsPass(evaluateRenderProofs(candidate,paper)))return accepted(candidate,margin);
    }
  }
  return blocked("render_proofs_failed",reasons);
}

// Call only after reviewSelection has recompiled and verified all input. The
// same calculation runs on submission, on review and again at registration.
export function reviewProduction(project:Project,draft:ReviewSelection,revision:number):ProductionReview {
  const artwork:Partial<Record<Asset,string>>={},changes:Change[]=[],blockers:Blocker[]=[];
  for(const asset of ["logo","mark"] as const){
    const input=draft[asset];
    if(!input)continue;
    const locked=asset==="logo"?!!project.keptMaster:!!project.scope?.keepMark;
    const result=inspect(asset,input,draft.paper,locked);
    if("blocker" in result)blockers.push(result.blocker);
    else if(result.change){changes.push(result.change);artwork[asset]=result.svg;}
  }
  // Do not offer a partial replacement if any master still fails.
  if(blockers.length)return {status:"blocked",blockers};
  if(!changes.length)return {status:"unchanged"};
  const digest=digestOf({schema:"production-recovery/v1",sessionId:project.sessionId,revision,
    selection:digestOf(draft),changes});
  return {status:"adjusted",artwork,receipt:{digest,changes}};
}

export function customerProofCheck(review:ProductionReview):ProofCheck|undefined {
  if(review.status==="unchanged")return;
  if(review.status==="blocked")return {status:"blocked",assets:review.blockers.map(b=>b.asset),
    protected:review.blockers.some(b=>b.protected)};
  return {status:"adjusted",assets:review.receipt.changes.map(c=>c.asset)};
}
