import {withUsageContext} from "./ai-usage";
import {bounded,consented,snapshot,Problem} from "./ava-api";
import {closingMemory} from "./ava-closing-review";
import {transaction,sql} from "./db";
import {isSameOriginRequest,clientToken,json} from "./http";
import {sharedInputs} from "./shared-brief";
import {readSharedBrief} from "./shared-brief-store";
import {refinedBrief} from "./ava-refinement";
import {readStrategy,saveStrategy,strategyConfig,strategyEnabled} from "./strategy-store";
import {selectedPurpose,canBuildFromAnswers,answerDirections,ensure,expired,buildStrategy,researchMarket,strategyReady,submitted,topic,viewStudy,type Study} from "./strategy";
import {planResearch,brandMemoryContext} from "./brand-memory";
import {collectNotes,compareFromNotes,interviewQuestions,marketQuestions} from "./strategy-questions";
import {matchesLaunchMarket} from "./naming-terms";
import {hasProtectedTerm,publicQuery} from "./strategy-topic";

// Caller holds one transaction. No network request runs inside it.
async function read(token:string) {
  const s=await snapshot(token,true);
  ensure(consented(s)&&s.row.memory.done&&s.row.memory.turns.length&&!s.row.lease&&!s.row.busy);
  const id=s.owner.id;
  const cfg=strategyConfig(id);
  const source={interview:s.row.revision,epoch:s.owner.semantic_consent_revision};
  const saved=await readStrategy(id);
  if(saved&&!strategyReady(saved,source))return;
  const memory=closingMemory(s.row.memory);
  const brief=await readSharedBrief(sql,id);
  const {evidence,suggested,conflicts,refs}=sharedInputs(brief,memory,source.epoch,source.interview);
  if(!evidence.length||conflicts.length)return;
  const recover=!!saved&&canBuildFromAnswers(saved);
  const answers=!saved||recover?answerDirections(refinedBrief(memory)?.directions??[],refs):undefined;
  const questions=(!saved||recover)&&!answers?interviewQuestions(memory,evidence):undefined;
  const study:Study=saved??{...source,status:"ready",scope:suggested.subcategory?
    topic([suggested.subcategory,suggested.market].filter(Boolean).join(" ")):"",revision:0};
  // Never introduce an extra step to existing work or reopen its inputs.
  // This check and all naming/identity writes share the session row lock.
  const prior=await sql("select 1 from discovery_assessment_groups where session_id=$1 and group_no=3 and evidence_key in ('naming:v1:studio','identity:v1:state','identity:v1:logo-review') limit 1",[id]);
  if(prior.length&&!["selected","skipped"].includes(study.status))return;
  const canReopen=study.status==="selected"&&!prior.length;
  return {cfg,study,evidence,id,answers,memory,questions,suggested,canReopen,brief,
    facts:[...evidence,...(study.notes??[])]};
}

async function perform(token:string,run:string,phase:"research"|"creating") {
  const active=async()=>{
    const ctx=await read(token);
    ensure(ctx?.cfg&&ctx.study.run===run&&!expired(ctx.study)&&ctx.cfg.model===ctx.study.model);
    return {...ctx,cfg:ctx.cfg};
  };
  try{
    if(phase==="research"){
      const first=await transaction(active);
      ensure(first.study.status==="research"&&!hasProtectedTerm(first.study.scope,first.memory));
      const findings=await withUsageContext({engine:"foundation",sessionId:first.id,runId:run},()=>researchMarket(first.cfg,first.study.scope,fetch,first.study.plan));
      const pause=await transaction(async()=>{
        const ctx=await active();
        ensure(ctx.study.status==="research");
        const questions=marketQuestions(findings.summary,ctx.memory,ctx.facts);
        const study:Study={...ctx.study,status:questions.length?"clarify":"creating",revision:ctx.study.revision+1,
          findings,checkedAt:new Date().toISOString(),...(questions.length?{questions,expires:undefined}:{})};
        await saveStrategy(ctx.id,study);
        return !!questions.length;
      });
      if(pause)return;
    }
    // Resuming after clarification uses the original findings and grant.
    // No second web search or follow-up round is authorised.
    const second=await transaction(active);
    ensure(second.study.status==="creating");
    const context=second.brief?brandMemoryContext(second.brief,"strategy"):[];
    const proposal=await withUsageContext({engine:"foundation",sessionId:second.id,runId:run},()=>buildStrategy(second.cfg,second.study,second.facts,fetch,context));
    await transaction(async()=>{
      const {id,study}=await active();
      ensure(study.status==="creating");
      await saveStrategy(id,{...study,revision:study.revision+1,...proposal,status:"review"});
    });
  }catch{
    await transaction(async()=>{
      const {id,study}=await active();
      if(study.status==="research"||study.status==="creating")
        await saveStrategy(id,{...study,revision:study.revision+1,status:"failed"});
    }).catch(()=>{}); // Expired attempts can use interview-only directions. Never retry a billable call.
  }
}

export async function handleStrategy(req:Request,schedule:(work:()=>Promise<void>)=>void){
  const get=req.method==="GET";
  const off=()=>get?json({status:"off"}):json({error:"unavailable"},404);
  if(!strategyEnabled())return off();
  try{
    if(!isSameOriginRequest(req))return json({error:"forbidden"},403);
    const token=clientToken(req);
    if(!token)return json({error:"sign_in_required"},401);
    let input:Record<string,unknown>={};
    if(!get){
      if(req.method!=="POST"||req.headers.get("content-type")?.split(";")[0]!=="application/json")
        return json({error:"bad_request"},400);
      input=JSON.parse((await bounded(req,8192)).toString("utf8"));
      ensure(input&&typeof input==="object"&&!Array.isArray(input));
    }
    const result=await transaction(async()=>{
      const ctx=await read(token);
      if(!ctx)return;
      const {study,evidence,id,cfg,answers,questions,suggested,memory}=ctx;
      const present=(state:Study)=>{
        const facts=[...evidence,...(state.notes??[])];
        const ready=canBuildFromAnswers(state);
        return {...viewStudy(state,facts),canResearch:!!cfg,includePurpose:!!cfg?.includePurpose,
          canRetryResearch:!!cfg?.includePurpose&&(state.status==="failed"||expired(state)),
          canReopen:state.status==="selected"&&(study.status==="review"||ctx.canReopen),
          ...(ready?{questions,category:suggested.subcategory,market:suggested.market,
            canUseAnswers:!!answers||!!questions?.length||!!compareFromNotes(evidence)}:{}),
          // Supply the current interview notes, never the private market summary.
          ...(state.status==="review"||state.status==="selected"?{facts}:{})};
      };
      if(get&&new URL(req.url).searchParams.get("view")==="purpose"){
        return {view:{purpose:selectedPurpose(study)??null}};
      }
      if(get)return {view:present(study)};
      ensure(input.interview===study.interview&&input.revision===study.revision);
      if(input.action==="reopen")ensure(ctx.canReopen);
      let next:Study;
      if(input.action==="clarify"){
        ensure(study.status==="clarify"&&study.run&&study.findings&&study.questions?.length&&
          cfg&&cfg.model===study.model&&input.confirm===true);
        const notes=collectNotes(study.questions,input.answers,false);
        next={...study,status:"creating",revision:study.revision+1,questions:undefined,notes,expires:Date.now()+120_000};
      }else if(input.action==="answers"&&!answers){
        ensure(canBuildFromAnswers(study)&&questions);
        const notes=collectNotes(questions,input.answers,true);
        const options=compareFromNotes([...evidence,...notes]);
        if(!options)throw Error("invalid_notes");
        next={...submitted(input,study,options),notes};
      }else{
        if(input.action==="research"){
          ensure(cfg&&typeof input.category==="string"&&typeof input.market==="string");
          if(!matchesLaunchMarket(input.market,suggested.market,memory.topUp))throw Error("launch_market_changed");
          const query=publicQuery(input.category,input.market);
          if(!query||query!==input.scope||hasProtectedTerm(query,memory))throw Error("private_topic");
        }
        next=submitted(input,study,answers,!!cfg?.includePurpose);
        if(next.status==="research"){
          ensure(cfg);
          next.model=cfg.model;
          if(ctx.brief?.memory)next.plan=planResearch(ctx.brief);
        }
      }
      await saveStrategy(id,next);
      const work=next.run&&(next.status==="research"||next.status==="creating")?
        {run:next.run,phase:next.status}:undefined;
      return {view:present(next),work};
    });
    if(!result)return off();
    const task=result.work;
    if(task)schedule(()=>perform(token,task.run,task.phase));
    return json(result.view,task?202:200);
  } catch(error) {
    if(error instanceof Error&&["private_topic","invalid_notes","launch_market_changed"].includes(error.message))
      return json({error:error.message},400);
    return json({error:"unavailable"},error instanceof Problem?error.status:409);
  }
}

