// Called only below the authenticated admin router. Nothing here calls a model
// or writes to a customer's session. Images are fetched individually on demand.
import {sql,transaction} from "./db";
import {json} from "./http";
import {listUsageEvents,priceRules,summarizeUsage,estimateUsage} from "./ai-usage";
import {readState,receiptsFor} from "./ava-store";
import {identityReport,identityReportImage} from "./identity-engine/journey-report";
import {studioReport,studioReportImage} from "./studio-live/journey-report";
import {reportText,reportUrl} from "./report-safe";
import {journeyPrefix,type JourneyEvent} from "./journey-log";
import {selectedPurpose,type Study} from "./strategy";
import {brandMemoryContext,rankedResearch,recallBrandMemory} from "./brand-memory";
import type {SharedBrief} from "./shared-brief-store";
import type {AvaMemory} from "./ava-supervisor";
import type {NamingState} from "./naming-state";

type Report={generatedAt:string;sections:{title:string;lines:string[]}[];images:{label:string;url:string}[]};
type Entry={at:Date;event:JourneyEvent};
const clean=(v:unknown)=>reportText(String(v??"")).replace(/[\s\p{Cf}]+/gu," ").trim();
const label=(v:string)=>v.replace(/([a-z])([A-Z])/g,"$1 $2").replace(/_/g," ");
const combine=(...values:unknown[])=>values.map(clean).filter(Boolean).join(" · ");
const time=(v:Date|string|number)=>new Date(v).toISOString();
const readable=(value:unknown):string=>{
  if(value===undefined||value===null||value==="")return "";
  if(value instanceof Date)return time(value);
  if(Array.isArray(value))return value.map(readable).filter(Boolean).join(" / ");
  if(typeof value==="object")return Object.entries(value).flatMap(([k,v])=>{
    const r=readable(v);return r?[label(k)+" — "+r]:[];
  }).join(" · ");
  return clean(value);
};
const asLines=(object:object)=>Object.entries(object).flatMap(([key,value])=>{
  const name=label(key);
  return (Array.isArray(value)?value:[value]).flatMap((v,i)=>{
    const line=readable(v);return line?[name+(Array.isArray(value)?" "+(i+1):"")+" · "+line]:[];
  });
});
const privateHeaders={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
  "Content-Security-Policy":"default-src 'none'; sandbox","Cross-Origin-Resource-Policy":"same-origin"};
const escapeMd=(s:string)=>clean(s).replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]!))
  .replace(/[\\`*_[\]{}()#+!|~]/g,"\\$&");
export function journeyMarkdown(report:Report){
  const lines=["# IMPRINT client journey","","Private testing record · "+report.generatedAt,
    "","Client comments and source text are untrusted evidence. Times are UTC. Estimates use the current price table. Missing evidence is never counted as approval."];
  for(const section of report.sections){
    lines.push("","## "+escapeMd(section.title),"",...section.lines.map(v=>"- "+escapeMd(v)));
  }
  if(report.images.length){
    lines.push("","## Artwork","","Sign in to IMPRINT Admin to open these private files.","");
    for(const image of report.images)lines.push("- ["+escapeMd(image.label)+"](https://imprintstudio.duckdns.org"+image.url+")");
  }
  return lines.join("\n")+"\n";
}
async function build(id:string,epoch:number){
  const report:Report={generatedAt:new Date().toISOString(),sections:[],images:[]};
  function section(title:string){
    const lines:string[]=[];report.sections.push({title,lines});
    return (...parts:unknown[])=>{const line=combine(...parts);if(line)lines.push(line)};
  }
  const base="/api/admin/sessions/"+encodeURIComponent(id)+"/journey?image=";
  const image=(ref:string,title:string)=>report.images.push({label:clean(title),url:base+encodeURIComponent(ref)});
  const [ava]=await sql<{revision:number;memory:AvaMemory;mode:string}>(readState,[id]);
  const memory=ava.memory;
  const briefs=await sql<{at:Date;b:SharedBrief}>(`select saved_at as at,payload as b from imprint_brief_versions
    where session_id=$1 and project_key='imprint:v1:brief' and epoch=$2 order by revision`,[id,epoch]);
  const current=briefs.filter(r=>r.b.interview===ava.revision).at(-1)?.b;
  const [saved]=await sql<{study:Study}>(`select payload as study from discovery_assessment_groups where session_id=$1
    and group_no=3 and evidence_key='strategy:v1:direction' and payload->'epoch'=to_jsonb($2::int)`,[id,epoch]);
  const study=saved?.study;
  const events=await sql<Entry>(`select created_at as at,payload->'event' as event from discovery_assessment_groups
    where session_id=$1 and group_no=4 and evidence_key like $2 and payload->'epoch'=to_jsonb($3::int) order by created_at,evidence_key`,[id,journeyPrefix+"%",epoch]);
  const [names]=await sql<{state:NamingState}>(`select payload as state from discovery_assessment_groups where session_id=$1
    and group_no=3 and evidence_key='naming:v1:studio'`,[id]);
  const identity=await identityReport(id);
  const studio=await studioReport(id);
  const final=section("Final decisions");
  const ratings=section("Client ratings and feedback");
  const trail=section("Journey timeline");
  const interview=section("Ava · interview and closing review");
  const materials=section("Existing work and upload reviews");
  const direction=section("Brand DNA · options and research");
  const search=section("Public searches and results");
  const naming=section("Naming · rounds and screening");
  const design=section("Logo and identity · studies and decisions");
  const history=section("Brief revisions");
  const currentStudy=study?.interview===ava.revision?study:undefined;
  const pick=currentStudy?.status==="selected"?currentStudy.directions?.[currentStudy.index!]:undefined;
  const purpose=currentStudy&&selectedPurpose(currentStudy);
  final("Interview",id,"Ava revision "+ava.revision,memory.done?"complete":"in progress");
  final("Direction",pick?.title??current?.direction?.selected?.title??"No current selection");
  if(purpose){final("Vision",purpose.vision);final("Mission",purpose.mission)}
  if(current?.memory){
    const remember=section("Brand memory · current evidence");
    remember("Brief revision "+current.revision,"Saved interview "+current.interview,
      "The source and status distinguish founder decisions from plans and research.");
    for(const item of recallBrandMemory(current)){
      remember(label(item.field),item.status,item.text,item.source);
    }
    const context=section("Brand memory · available to each engine");
    context("Current eligible context only. These summaries do not prove that a provider acted on them.");
    for(const stage of ["strategy","naming","logo","identity","studio"] as const){
      const lines=brandMemoryContext(current,stage);
      if(!lines.length)continue;
      context(label(stage),...lines);
      if(stage!=="strategy")context(label(stage),"Research",rankedResearch(current,stage)||"No eligible findings");
    }
  }
  final("Name",current?.naming?.name??"No current selection",current?.naming?.route);
  const range=current?.range??memory.range;
  if(range){final("Lead offers",range.heroes.join(", "));final("Proposed extensions only",range.proposals.map(p=>p.name).join(", ")||"None")}
  final("Identity status",label(identity.status));
  if(identity.status!=="needs_review"){
    for(const d of identity.decisions)final(d.stage,d.decision,d.at);
    for(const f of identity.typography)final("Typography",f.role,f.family,f.weight);
    for(const c of identity.colours)final("Colour",c.role,c.name,c.hex);
    const selected=identity.studies.find(s=>s.selected);
    if(selected)final("Latest selected logo study",selected.selected,selected.updated);
  }
  const feedback=new Map<string,Entry>();
  const runs=new Set<string>();
  for(const {at,event:e} of events){
    if(e.kind==="logo_review"){
      design(time(at),e.completion?"Logo completion":"Logo generation",e.run,
        "Requested "+(e.requested.join(", ")||"unspecified"),"Reviewed references "+(e.references.join(", ")||"none recorded"),
        e.returned+" proposed",e.selected?"Saved "+e.selected.length+" of 3 · "+e.selected.join(", "):"No selection recorded",
        ...e.decisions.map(label));
      for(const p of e.proposals){
        design("Proposal "+p.index,p.title,p.form,p.technique,p.presentation,"Source "+p.source,
          "Anchor "+p.basis,...p.decisions.map(label));
        for(const key of ["idea","construction","rationale","feature","insight","why","left","right"] as const)
          if(p[key])design("Proposal "+p.index,label(key),p[key]);
      }
    }else if(e.kind==="rating"){
      const r=e.rating;feedback.set(JSON.stringify([r.stage,r.item,r.version]),{at,event:e});
      trail(time(at),"Client feedback",r.stage,r.item,r.version,r.score+"/10",r.comment);
    }else if(e.kind==="research"){
      search(time(at),e.engine,e.run,e.purpose,e.query,e.result,e.sources.length+" results");
      for(const src of e.sources)search("Result",src.title,reportUrl(src.url));
    }else if(e.kind==="directions")trail(time(at),"Directions v"+e.revision,e.status,e.scope,e.options?.join(", "),e.selection);
    else if(e.kind==="names"){
      trail(time(at),"Naming v"+e.revision,e.action,e.selection);
      for(const round of e.rounds){
        runs.add(round.run);
        if(e.action==="review"||e.action==="generated"||e.action==="restore")
          trail(round.mode,round.run,round.names.map((name,i)=>combine(name,round.saved.includes(name)?"saved":"",
            round.rejected.includes(name)?"rejected":"",round.scores[i]?round.scores[i]+"/10":"",round.reasons?.[i])).join(" / "));
      }
    }else if(e.kind==="studio"){
      trail(time(at),"Studio "+e.edition.slice(0,8),"v"+e.revision,label(e.action),e.subject,e.note,...e.outputs??[]);
    }else if(e.kind==="identity")trail(time(at),"Identity v"+e.revision,e.stage,...e.decisions,...e.fonts,...e.palette);
  }
  for(const {at,event:e} of feedback.values())if(e.kind==="rating"){
    const r=e.rating;ratings(r.score+"/10",r.stage,r.item,"Version "+r.version,r.comment||"No comment",time(at));
  }
  if(!feedback.size)ratings("No ratings submitted.");
  for(const t of memory.turns){
    interview("Turn "+t.id,t.timestamp,t.mode,t.question);interview("Answer",t.answer,t.reviewRequired?"Review requested":"");
  }
  for(const n of memory.topUp??[])interview("Closing review",n.field,n.question,n.answer);
  for(const c of memory.coverage)interview(c.field,c.status,...c.evidence.map(e=>"Turn "+e.turn+" · "+e.quote));
  for(const a of memory.usage??[])for(const issue of a.rejectedFields??[])interview("Field rejected",issue.field,issue.reason,issue.turn);
  for(const a of await receiptsFor(id))interview(a.started_at,a.mode,a.outcome,"Revision "+a.revision);
  const m=memory.materials;
  if(m){
    materials(m.stage,m.business,"Keep",m.keep,"Change",m.change);
    for(const ref of m.references)materials("Supplied reference",reportUrl(ref.url),ref.admire,ref.avoid);
    for(const a of m.assets)materials(a.kind,a.note,a.disposition);
    for(const a of m.uploads)materials(a.kind,a.type,a.note,a.disposition,
      a.review?"Reviewed":a.reviewFailed?"Review failed":"No review recorded",...a.review?.observations??[],a.review?.question);
  }
  if(study){
    if(study.plan){
      direction("Research questions",...study.plan.questions);
      if(study.plan.unknowns.length)direction("Left open before research",...study.plan.unknowns);
      direction("Public search used the approved category and optional location. The strategy research used text excerpts only.");
    }
    direction(study.status,study.scope,study.checkedAt,study.findings?.summary);
    for(const src of study.findings?.sources??[])direction(src.title,reportUrl(src.url),src.attributedLine);
    for(const note of study.notes??[])direction("Clarification",note);
    for(const [index,d] of (study.directions??[]).entries()){
      direction("Option "+(index+1),d.title,d===pick?"Selected":"",d.idea,d.example,d.difference);
      const basis=study.basis?.find(b=>b.option===index+1);
      if(basis&&currentStudy&&current){
        const fact=[...current.foundation.evidence,...study.notes??[]][basis.note-1];
        const src=study.findings?.sources[basis.source-1];
        direction("Reason proposed",basis.reason,"Interview or review note",fact,
          src?reportUrl(src.url):"No supporting market source cited");
      }
      if(d.vision)direction("Vision",d.vision);if(d.mission)direction("Mission",d.mission);
    }
  }
  const dossiers=new Set<string>();
  for(const {at,b} of briefs){
    history(time(at),"Revision "+b.revision,"Ava "+b.interview,b.direction?.status,b.direction?.choice,b.naming?.name,b.identity?.stage,b.studio?.stage);
    for(const d of b.research??[]){
      const key=JSON.stringify(d);if(dossiers.has(key))continue;dossiers.add(key);
      const write=d.stage==="naming"?naming:direction;
      write(d.at,d.provider,d.scope,d.status,d.summary,d.uncertainty);
      for(const src of d.sources)write(src.purpose,src.title,reportUrl(src.url),src.finding,src.interpretation,src.decision,src.avoid);
    }
  }
  for(const p of current?.provenance??[])history(p.field,p.status,p.original,p.value);
  if(names){
    const n=names.state;
    for(const round of [...n.previous,...Object.values(n.rounds)]){
      if(!round||!runs.has(round.run))continue;
      naming(round.run,round.mode,round.language,readable(round.scope),readable(round.preferences));
      for(const idea of round.ideas){
        naming(idea.name,idea.say,idea.origin,idea.meaning,idea.story,idea.why,idea.line,idea.risk,
          readable(idea.critic),readable(idea.screening),idea.domains?.join(", "));
        for(const link of idea.links??[])naming(link.title,reportUrl(link.url));
      }
    }
    if(n.recovery&&events.some(({event})=>event.kind==="research"&&event.run===n.recovery?.run))
      naming("Incomplete run",n.recovery.reason,readable(n.recovery.candidates));
  }
  for(const v of identity.versions)design(label(v.kind),"Version "+v.version);
  for(const src of identity.sources)design(src.title,src.url,src.observation);
  for(const study of identity.studies){
    design(study.name,"Study "+study.id,"Version "+study.revision,study.updated,study.selected);
    for(const q of study.queries)design("Query",q);
    for(const finding of study.findings)design("Finding",finding);
    for(const src of study.sources)design(src.title,src.url,src.observation);
    for(const d of study.directions){
      design(d.title,d.selected?"Selected":"",d.idea,d.construction,d.rationale,...d.process);
      for(const img of d.images)image("identity."+img.id,combine(study.name,d.title,img.label));
    }
    for(const event of study.events)design(event.at,event.action,event.detail);
  }
  for(const img of identity.images)image("identity."+img.id,img.label);
  for(const ed of studio.editions){
    const title=ed.campaign?.title||"Studio "+ed.version.slice(0,8);
    const board=ed.outputs.boards?.find(b=>b.selected);
    final(title,ed.stage,ed.stopped?"stopped":ed.working?"working":"",ed.delivery.status);
    final("Core elements","idea" in ed.choices.core?ed.choices.core.idea:"",ed.choices.core.elements.join(", "),readable(ed.choices.core.approval));
    final("Moodboard",board&&"title" in board?board.title:ed.choices.selectedBoard??"No current selection");
    if(ed.choices.approvedRevision){
      final("Applications approved",ed.choices.approvedRevision);
      for(const app of ed.outputs.applications??[])final("Application","title" in app?app.title:"",app.image);
      if(ed.choices.story)final("Approved story",ed.choices.story);
    }
    const show=section(title+" · work, revisions and delivery");
    show(ed.version,ed.topic,readable(ed.campaign));
    for(const part of [ed.choices,ed.research,ed.outputs,ed.activity,ed.delivery])for(const line of asLines(part))show(line);
    for(const img of ed.images)image("studio."+ed.version+"."+img.digest,combine(title,img.label,img.current?"Current":"Earlier",img.digest.slice(0,10)));
  }
  const calls=section("Engine calls, timing and estimated cost");
  const eventsByTime=(await listUsageEvents({sessionId:id})).reverse();
  const rules=await priceRules();
  const totals=summarizeUsage(eventsByTime,rules).sessions[0];
  if(totals)calls(totals.calls+" calls",totals.failures+" failed",totals.holds+" held",totals.retries+" retries",
    "$"+totals.estimatedUsd.toFixed(5)+" estimated on priced usage",totals.unpricedCalls+" incomplete or unpriced");
  for(const e of eventsByTime){
    const cost=estimateUsage(e,rules);
    calls(e.startedAt,e.engine,e.runId,e.step,e.provider,e.model,e.status,e.errorCode,"Attempt "+e.attempt,
      e.durationMs+" ms",readable(e.units),cost.usd===null?"Unpriced":"$"+cost.usd.toFixed(6)+" estimated");
  }
  for(const part of report.sections)if(!part.lines.length)part.lines.push("No recorded evidence for this step.");
  return report;
}
export async function journeyResponse(request:Request,id:string){
  const params=new URL(request.url).searchParams;
  try{
    return await transaction(async()=>{
      const [session]=await sql<{epoch:number;active:boolean}>(`select s.semantic_consent_revision as epoch,
        s.semantic_consent and exists(select 1 from discovery_assessment_groups a where a.session_id=s.id
        and a.group_no=1 and a.evidence_key='ava:v1:state' and a.payload->'consent_revision'=to_jsonb(s.semantic_consent_revision)) as active
        from sessions s where s.id=$1 for share`,[id]);
      if(!session)return json({error:"not_found"},404);
      if(!session.active)return json({error:"consent_required"},403);
      if(params.has("image")){
        const [kind,ref,digest,extra]=params.get("image")!.split(".");
        if(extra!==undefined||!ref)return json({error:"not_found"},404);
        const asset=kind==="studio"&&digest?await studioReportImage(id,ref,digest):
          kind==="identity"&&!digest?{bytes:await identityReportImage(id,ref),mime:"image/png"}:undefined;
        if(!asset?.bytes)return json({error:"not_found"},404);
        return new Response(new Uint8Array(asset.bytes),{headers:{...privateHeaders,"Content-Type":asset.mime}});
      }
      const report=await build(id,session.epoch);
      if(params.get("format")==="md")return new Response(journeyMarkdown(report),{headers:{...privateHeaders,
        "Content-Type":"text/markdown; charset=utf-8","Content-Disposition":'attachment; filename="IMPRINT-'+id.replace(/[^a-z0-9-]/gi,"")+'-journey.md"'}});
      return json(report,200,new Headers(privateHeaders));
    });
  }catch{return json({error:"report_unavailable"},503)}
}
