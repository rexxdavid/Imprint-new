import {bounded,consented,snapshot,Problem} from "./ava-api";
import {closingMemory} from "./ava-closing-review";
import {transaction,sql} from "./db";
import {assertSameOrigin,clientToken,json} from "./http";
import {namingInputs} from "./naming-state";
import {refinedBrief} from "./ava-refinement";
import {readStrategy,saveStrategy,strategyConfig,strategyEnabled} from "./strategy-store";
import {answerDirections,ensure,expired,createDirections,researchMarket,strategyReady,submitted,topic,viewStudy,type Study} from "./strategy";

// Caller holds one transaction. No network request runs inside it.
async function read(token:string) {
  const grant=strategyConfig();
  const s=await snapshot(token,true);
  ensure(consented(s)&&s.row.memory.done&&s.row.memory.turns.length&&!s.row.lease&&!s.row.busy);
  const id=s.owner.id;
  const cfg=grant?.id===id?grant:undefined;
  const source={interview:s.row.revision,epoch:s.owner.semantic_consent_revision};
  const saved=await readStrategy(id);
  if(saved&&!strategyReady(saved,source))return;
  const memory=closingMemory(s.row.memory);
  const {evidence:facts,suggested,conflicts,refs}=namingInputs(memory);
  const answers=!saved?answerDirections(refinedBrief(memory)?.directions??[],refs):undefined;
  if(!saved&&!answers&&!cfg)return;
  if(!facts.length||conflicts.length)return;
  const study:Study=saved??{...source,status:"ready",scope:suggested.subcategory?
    topic([suggested.subcategory,suggested.market].filter(Boolean).join(" ")):"",revision:0};
  // Never introduce an extra step to an existing naming or identity project.
  if(!["selected","skipped"].includes(study.status)){
    const prior=await sql("select 1 from discovery_assessment_groups where session_id=$1 and group_no=3 and evidence_key in ('naming:v1:studio','identity:v1:state','identity:v1:logo-review') limit 1",[id]);
    if(prior.length)return;
  }
  return {cfg,study,facts,id,answers};
}
async function perform(token:string,run:string) {
  const active=async()=>{
    const ctx=await read(token);
    ensure(ctx?.cfg&&ctx.study.run===run&&!expired(ctx.study)&&ctx.cfg.model===ctx.study.model);
    return {...ctx,cfg:ctx.cfg};
  };
  try{
    const first=await transaction(active);
    ensure(first.study.status==="research");
    const findings=await researchMarket(first.cfg,first.study.scope);
    const second=await transaction(async()=>{
      const ctx=await active();
      ensure(ctx.study.status==="research");
      const study:Study={...ctx.study,status:"creating",revision:ctx.study.revision+1,findings};
      await saveStrategy(ctx.id,study);
      return {...ctx,study};
    });
    const directions=await createDirections(second.cfg,second.study,second.facts);
    await transaction(async()=>{
      const {id,study}=await active();
      ensure(study.status==="creating");
      await saveStrategy(id,{...study,revision:study.revision+1,directions,status:"review"});
    });
  }catch{
    await transaction(async()=>{
      const {id,study}=await active();
      if(study.status==="research"||study.status==="creating")
        await saveStrategy(id,{...study,revision:study.revision+1,status:"failed"});
    }).catch(()=>{}); // Expired attempts can only be skipped. Never retry a billable call.
  }
}

export async function handleStrategy(req:Request,schedule:(work:()=>Promise<void>)=>void){
  const get=req.method==="GET";
  const off=()=>get?json({status:"off"}):json({error:"unavailable"},404);
  if(!strategyEnabled())return off();
  try{
    if(req.headers.get("sec-fetch-site")!=="same-origin")return json({error:"forbidden"},403);
    const token=clientToken(req);
    if(!token)return json({error:"sign_in_required"},401);
    let input:unknown;
    if(!get){
      const denied=assertSameOrigin(req);
      if(denied)return denied;
      if(req.method!=="POST"||req.headers.get("content-type")?.split(";")[0]!=="application/json")
        return json({error:"bad_request"},400);
      input=JSON.parse((await bounded(req,1536)).toString("utf8"));
    }
    const result=await transaction(async()=>{
      const ctx=await read(token);
      if(!ctx)return;
      const {study,facts,id,cfg,answers}=ctx;
      if(get){
        const view=viewStudy(study,facts);
        // On resume, supply the current approved notes from Ava, never a stale
        // copy in the saved study or the provider’s internal market summary.
        return {view:{...view,canUseAnswers:!!answers,canResearch:!!cfg,
          ...(study.status==="review"||study.status==="selected"?{facts}:{})}};
      }
      const next=submitted(input,study,answers);
      if(next.status==="research"){
        ensure(cfg);
        next.model=cfg.model;
      }
      await saveStrategy(id,next);
      return {view:viewStudy(next,facts),run:next.status==="research"?next.run:undefined};
    });
    if(!result)return off();
    const run=result.run;
    if(run)schedule(()=>perform(token,run));
    return json(result.view,run?202:200);
  } catch(error) {
    return json({error:"unavailable"},error instanceof Problem?error.status:409);
  }
}
