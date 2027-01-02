"use client";

import { useEffect, useRef, useState } from "react";
import type { AvaCoverage, AvaEvidence } from "../src/lib/ava-supervisor";
import { activity, discoveryReach, avaSummary, briefReadiness, fieldName, money, readingLabel, supportedQuote, type AvaReport } from "../src/lib/ava-report";
import NamingStudio from "./naming/NamingStudio";
import AdminJourney from "./AdminJourney";
import AdminIdentityInspection from "./identity/AdminIdentityInspection";
import { refinedBrief } from "../src/lib/ava-refinement";
import s from "./ava-report.module.css";

type Props = {
  logoBriefEnabled?: boolean;
  sessionId:string; report: AvaReport; name: string; contact?: string; started: string; busy: boolean;
  files: { id: string; filename: string; kind: string; assetKey: string }[];
  back: () => void; download: (kind:"json"|"txt") => void; copy: () => void; remove: () => void;
};
const pages = ["Brand DNA","Refined Brand DNA","Evidence","Transcript","Materials","Activity"] as const;
type Page = typeof pages[number];
const time = (stamp?:string) => stamp && Number.isFinite(Date.parse(stamp))
  ? new Date(stamp).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",second:"2-digit"}) : "";
const gap = (row:AvaCoverage) => ["contradiction","partial","unknown","missing"].includes(row.status);
const readable = (value:string) => value.replaceAll("_"," ").replace(/^./,c=>c.toUpperCase());
const elapsed = (ms?:number) => ms==null?"Unavailable":ms<1000?ms+" ms":(ms/1000).toFixed(2)+" s";

export function AvaAdminReport({sessionId,logoBriefEnabled=false,report,name,contact,started,files,busy,back,download,copy,remove}:Props) {
  const [showNames,setShowNames]=useState(false);
  const [page,setPage]=useState<Page>("Brand DNA");
  const [selected,setSelected]=useState<number>();
  const [note,setNote]=useState<number>();
  const [filter,setFilter]=useState("all");
  const target=useRef<HTMLElement>(null);
  const {memory:m,receipts}=report, {dna,materials}=m;
  const summary=avaSummary(m), meter=activity(receipts), readiness=briefReadiness(m);
  const logoBriefHref=logoBriefEnabled && m.done && summary.turns>0 && sessionId
    ? `/logo#project=${encodeURIComponent(sessionId)}` as const : undefined;
  const reach=discoveryReach(m);
  const intake=(r:AvaCoverage)=>reach.intakeNaming && r.field==="naming";
  const open=(r:AvaCoverage)=>!intake(r) && !reach.conditional.has(r.field) && gap(r);
  const needs=m.coverage.filter(open);
  const voiceChecks=m.voiceChecks??[];
  const unresolved=voiceChecks.filter(v=>v.status==="pending" || v.status==="unresolved");
  const withheld = m.coverage.filter(row=>row.status==="declined");
  const mismatch = receipts.some(r=>["speech_drift","audio_interrupted"].includes(r.outcome));
  useEffect(()=>{
    if(page==="Transcript" && selected!=null) {
      target.current?.focus({preventScroll:true});
      target.current?.scrollIntoView({block:"center"});
    }
  },[page,selected]);

  function navigate(p:Page, answer?:number, extra?:number) { setNote(extra); setSelected(answer); setPage(p); }
  useEffect(()=>{
    if(page==="Transcript" && note!=null) {
      const el=document.getElementById("ava-note-"+note);
      el?.focus({preventScroll:true});
      el?.scrollIntoView({block:"center"});
    }
  },[page,note]);
  function quote(e:AvaEvidence,i:number) {
    if (!supportedQuote(m,e.turn,e.quote)) return <p key={i}>Source needs review</p>;
    return <div key={i} className={s.source}>
      <blockquote>“{e.quote}”</blockquote>
      <button type="button" className={s.line} onClick={()=>navigate("Transcript",e.turn)}>View answer {e.turn}</button>
    </div>;
  }
  const supplement = !!m.topUp?.length && <section className={s.section} data-testid="ava-report-topup">
    <h2>Details added after the interview</h2>
    <p>Review these notes alongside the original answers before revising the draft. The original score reflects the interview alone. See Refined Brand DNA for the working draft.</p>
    <div className={s.grid}>{m.topUp.map((item,i)=><article tabIndex={-1} id={"ava-note-"+(i+1)} key={item.field} className={s.entry}>
      <header><h3>{fieldName(item.field)}</h3><span className={s.flag}>For review</span></header>
      <p>{item.question}</p><blockquote style={{overflowWrap:"anywhere",whiteSpace:"pre-wrap"}}>{item.answer}</blockquote>
    </article>)}</div>
  </section>;
  function entry(row:AvaCoverage) {
    return <article key={row.field} className={s.entry}>
      <header><h3>{fieldName(row.field)}</h3><span className={open(row)?s.flag:s.tag}>{intake(row)?"Requested at intake":reach.conditional.has(row.field)?"Only if naming is requested":row.status==="missing" && reach.invited.has(row.field)?"Asked, no recorded detail":readingLabel(row.status)}</span></header>
      {row.status==="declined"?<p>Respect this boundary. No follow-up.</p>:row.evidence.map(quote)}
    </article>;
  }
  function group(title:string,rows:AvaCoverage[],empty?:string) {
    return rows.length?<section className={s.section}><h2>{title}</h2><div className={s.grid}>{rows.map(entry)}</div></section>:
      empty?<p className={s.empty}>{empty}</p>:null;
  }
  const filters = [
    ["all","All fields"],["facts","Confirmed and corrected"],["planned","Plans"],["assumption","Assumptions"],
    ["research","Research"],["open","Needs review"],["declined","Declined"],["not_applicable","Outside scope"],
  ];
  const rows=m.coverage.filter(r=>filter==="all" || (filter==="open"?open(r):filter==="facts"?["confirmed","corrected"].includes(r.status):r.status===filter));
  const assets=materials?[...materials.assets,...materials.uploads]:[];
  const review = voiceChecks.length>0 && <section className={s.section}><h2>Voice clarifications</h2>
    {voiceChecks.map(v=><article key={v.turn} className={s.entry}>
      <header><h3>{v.kinds.map(readable).join(" · ")}</h3><span className={v.status==="clarified"?s.tag:s.flag}>{readable(v.status)}</span></header>
      {v.status==="declined"?<p>The founder declined. Leave this out.</p>:<>
      <p>{v.question}</p>
      <button className={s.line} onClick={()=>navigate("Transcript",v.turn)}>View answer {v.turn}</button>
      {v.replyTurn && <button className={s.line} onClick={()=>navigate("Transcript",v.replyTurn)}>View reply {v.replyTurn}</button>}
      {v.status!=="clarified"&&<p>Hold this decision until the founder confirms it.</p>}</>}
    </article>)}
  </section>;

  return <div data-testid="ava-admin-report" className={s.report}>
    <div className={s.actions}>
      <button className={s.back} disabled={busy} onClick={back}><span aria-hidden="true">← </span>All interviews</button>
      <div><button disabled={busy} onClick={copy}>Copy report</button>
        <button disabled={busy} onClick={()=>download("txt")}>Download text</button>
        <button disabled={busy} onClick={()=>download("json")}>Export JSON</button></div>
    </div>
    <div className={s.title}><div>
      <small>AVA &nbsp; / &nbsp; DISCOVERY REPORT</small><h1>{name}</h1>
      {contact && <p style={{overflowWrap:"anywhere"}}>{contact}</p>}
      <p>{started} &nbsp; · &nbsp; {summary.channel} &nbsp; · &nbsp; {summary.turns} {summary.turns===1?"answer":"answers"}</p>
    </div><strong className={s.draft}>{m.done?"Draft ready":summary.turns?"In progress":"Preparing"}</strong></div>
    {sessionId&&<AdminJourney key={sessionId} sessionId={sessionId}/>}
    <nav aria-label="Report sections" className={s.nav}>{pages.map(p=><button key={p} type="button" aria-pressed={p===page}
      onClick={()=>navigate(p)}>{p}</button>)}</nav>

    {(page==="Brand DNA" || page==="Evidence") && !!m.spellings?.length &&
      <section className={s.section}><h2>Spelling check</h2>
        <p>Use the founder’s confirmed spellings. Original quotes and draft proposals may still use the transcript spelling.</p>
        {m.spellings.map((row,i)=><article key={i} className={s.entry}>
          <p>{readable(row.kind)} · “{row.heard}” → <strong>{row.value || "Unconfirmed"}</strong></p>
          <button className={s.line} onClick={()=>navigate("Transcript",row.turn)}>View answer {row.turn}</button>
        </article>)}
      </section>}
    {page==="Refined Brand DNA" && m.done && <section className={s.section}>
      <h2>Naming studio</h2><p>View the client’s saved names, ratings and finalist. Only the client can start a round or confirm their choice.</p>
      <button type="button" data-testid="ava-admin-naming" className={s.line} onClick={()=>setShowNames(true)}>View naming review →</button>
      {showNames && <NamingStudio readOnly endpoint={"/api/admin/sessions/"+encodeURIComponent(sessionId)+"/naming"}
        adminLogoBriefHref={logoBriefHref} onClose={()=>setShowNames(false)}/>}
      <AdminIdentityInspection sessionId={sessionId}/>
    </section>}
    {page==="Refined Brand DNA" && logoBriefHref && <section className={s.section}>
      <h2>Logo Engine</h2>
      <p>Review the interview evidence and the client’s chosen or existing name before starting a three-logo test.</p>
      <a className={s.line} data-testid="ava-admin-logo-brief" href={logoBriefHref} target="_blank" rel="noreferrer">Open logo brief <span aria-hidden="true">↗</span></a>
    </section>}
    {page==="Refined Brand DNA" && <RefinedPanel memory={m} go={(turn,extra)=>navigate("Transcript",turn,extra)}/>}
    {page==="Brand DNA" && <div data-testid="ava-report-dna">
      <section className={s.readiness} data-testid="ava-readiness">
        <div>
          <small>BRAND BRIEF READINESS</small>
          <strong data-testid="ava-brief-score">{readiness.score===null?"Not assessed":readiness.score+"/100"}</strong>
        </div>
        <div>
          <h2>{readiness.score===null?"Waiting for the first answer":readiness.conflict?"Resolve conflicting answers":
            unresolved.length?"Check the voice clarifications":readiness.gaps.length?"The brief has gaps":
            readiness.plans.length?"Confirm the plans":"Ready for strategist review"}</h2>
          <p>{readiness.confirmed} confirmed · {readiness.plans.length} planned · {readiness.gaps.length} without enough evidence</p>
          {readiness.gaps.length>0 && <p><b>Missing support</b> · {readiness.gaps.join(", ")}</p>}
          {readiness.plans.length>0 && <p><b>Planned</b> · {readiness.plans.join(", ")}</p>}
          {m.startingFromScratch && <p><b>Starting brief</b> · The client initially requested help finding a name. Check for later decisions.</p>}
          <p data-testid="ava-reach"><b>{reach.explored} of {reach.total} topics explored</b> through questions or details the founder volunteered.</p>
          {!!reach.conditional.size && <details><summary>Only if a new name is needed</summary>
            <p>{[...reach.conditional].map(fieldName).join(" · ")}</p>
          </details>}
          {!!reach.untouched.length && <details><summary>Topics not explored</summary>
            <p>{reach.untouched.map(fieldName).join(" · ")}</p>
          </details>}
          <details><summary>How the score works</summary>
            <p>Asking a question counts as exploring the topic. Only evidence earns credit toward readiness.</p>
            <p>Nine essentials count equally. We check the brand, offer, audience, need, difference, launch, price, channels and one sign of brand character. A confirmed or corrected answer with a matching quote earns full credit. A documented plan earns half. Missing, declined or conflicting details earn none. Respect skipped topics. A strategist still reviews the brief.</p>
          </details>
        </div>
      </section>
      {supplement}
      <DiscoveryBrief onGo={turn=>navigate("Transcript",turn)} rows={m.coverage.filter(r=>!reach.conditional.has(r.field)).map(row=>{
        const quotes=row.status==="declined"?[]:row.evidence.filter(e=>supportedQuote(m,e.turn,e.quote) &&
          !m.turns.find(t=>t.id===e.turn)?.reviewRequired).map(e=>({...e,stamp:time(m.turns.find(t=>t.id===e.turn)?.timestamp)}));
        const finding=dna?.proposals.find(p=>p.fields.includes(row.field) && p.evidence.length>0 &&
          p.evidence.every(e=>supportedQuote(m,e.turn,e.quote)) &&
          p.evidence.some(e=>quotes.some(q=>q.turn===e.turn && q.quote===e.quote)))?.proposal;
        return {area:row.area,title:fieldName(row.field),status:row.status,quotes,finding,fromIntake:intake(row),unexplored:reach.untouched.includes(row.field),invited:reach.invited.has(row.field)};
      })}/>
      <div className={s.intro}><div><h2>Brand DNA</h2>
        <p>{dna?"Proposed directions for consultant review. Each one links to the founder’s words.":"The draft will appear when the consultation ends. Evidence is available as answers arrive."}</p></div></div>
      {mismatch&&<p className={s.notice}>A spoken response differed or was interrupted. Check the transcript and activity before using the draft.</p>}
      {m.turns.some(t=>t.reviewRequired)&&<p className={s.notice}>Check the flagged answers in the transcript. Ava saved the wording but could not verify the analysis. These answers do not contribute to the score or Brand DNA.</p>}
      {unresolved.length>0&&<p className={s.notice}>A spoken decision still needs confirmation. Review the voice clarifications below.</p>}
      {dna?.proposals.map((item,i)=>{
        const verified=item.evidence.length>0 && item.evidence.every(e=>supportedQuote(m,e.turn,e.quote));
        return <article key={i} className={s.proposal}>
          <div><small>PROPOSAL &nbsp; / &nbsp; {String(i+1).padStart(2,"0")}</small><h3>{item.title}</h3>
            <p>{verified?item.proposal:"Check the missing source before using this direction."}</p></div>
          <div><small>FOUNDER EVIDENCE</small>{item.evidence.map(quote)}</div>
        </article>;
      })}
      {dna&&!dna.proposals.length&&<p className={s.empty}>No supported strategic proposal was saved.</p>}
      {review}
      <details className="brief-breakdown"><summary>All findings by status</summary>
      {group("Confirmed by the founder",dna?.facts??[])}
      {group("Plans",dna?.plans??[])}
      {group("Assumptions to test",dna?.assumptions??[])}
      {group("Research questions",dna?.research??[])}
      {group("Needs clarification",needs.filter(r=>r.status!=="missing"))}
      {needs.some(r=>r.status==="missing") && <div className={s.section}><h2>Still unknown</h2><p>{needs.filter(r=>r.status==="missing").map(r=>fieldName(r.field)).join(" · ")}</p></div>}
      {group("Boundaries",withheld)}
      </details>
      {assets.length>0&&<button className={s.link} onClick={()=>navigate("Materials")}>Review {assets.length} asset decisions →</button>}
    </div>}

    {page==="Evidence" && <div data-testid="ava-report-evidence" className={s.section}>
      <h2>Discovery evidence</h2><p>Several fields can belong to one discovery area. An answer can support more than one field.</p>
      {supplement}
      <label className={s.filter}>Show <select value={filter} onChange={e=>setFilter(e.target.value)}>{filters.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <div className={s.grid}>{rows.map(entry)}</div>{!rows.length&&<p className={s.empty}>No entries in this group.</p>}
      {review}
    </div>}
    {page==="Transcript" && <div data-testid="ava-report-transcript" className={s.section}>
      <h2>Conversation</h2><p>Voice entries show the transcription. IMPRINT does not keep the original recording.</p>
      {m.turns.map(t=><article key={t.id} ref={selected===t.id?target:null} tabIndex={-1} data-testid={"ava-report-turn-"+t.id}
        className={s.turn} data-selected={selected===t.id}>
        <small>ANSWER {t.id} &nbsp; / &nbsp; {t.mode==="voice"?"VOICE":"TEXT"} &nbsp; {time(t.timestamp)}</small>
        <h3>{t.question}</h3>
        {m.review?.previous.filter(e=>e.turn===t.id).map((e,i)=><details key={i}>
          <summary>Earlier answer {i+1}</summary><blockquote>{e.answer}</blockquote></details>)}
        <blockquote>{t.answer}</blockquote>
        {!!t.assessment.length&&<div className={s.tags}>{t.assessment.map(a=><span className={s.tag} key={a.field}>{fieldName(a.field)} · {readingLabel(a.status)}</span>)}</div>}
        {m.spellings?.map((row,i)=>row.turn===t.id && row.value &&
          <p key={i}>Confirmed spelling · “{row.heard}” → <b>{row.value}</b></p>)}
        {t.reviewRequired&&<p>Transcript only · review this answer before using it in the brief.</p>}
        {t.mode==="voice"&&<p>Spoken reply &nbsp;·&nbsp; {report.spoken[t.id]||"No verified reply saved"}</p>}
      </article>)}
      {supplement}
      {!m.done&&m.question&&<div className={s.entry}><small>AWAITING AN ANSWER</small><h3>{m.question}</h3></div>}
    </div>}

    {page==="Materials" && <div data-testid="ava-report-materials" className={s.section}>
      <h2>Materials and references</h2>
      {!materials?<p>No materials were shared.</p>:<>
        <p>{materials.business}</p>
        <div className={s.grid}>{[["Keep",materials.keep],["Change",materials.change]].map(([label,body])=>body&&
          <article key={label} className={s.entry}><h3>{label}</h3><p>{body}</p></article>)}</div>
        {assets.map((a,i)=>{
          const d=dna?.assetDecisions?.[i];
          const file=materials.uploads[i-materials.assets.length];
          return <article className={s.entry} key={i}>
            <header><h3>{readable(a.kind)}</h3><span className={s.tag}>{readable(d?.disposition??a.disposition??"undecided")}</span></header>
            <p>{a.note}</p>{d&&<p>{d.action}</p>}{d?.openQuestion&&<p className={s.notice}>{d.openQuestion}</p>}
            {file?.reviewFailed?<p className={s.notice}>Review failed. Check the file manually.</p>:file?.review?
              <><small>PROVISIONAL OBSERVATIONS</small>{file.review.observations.map((v,n)=><p key={n}>{v}</p>)}<p>{file.review.question}</p></>:
              <small>{file?"FILE NOT REVIEWED":"FOUNDER NOTE"}</small>}
          </article>;
        })}
        {materials.references.map((r,i)=><article className={s.entry} key={i}><small>REFERENCE ONLY · WEBSITE NOT VISITED</small>
          <h3>{r.url}</h3><p>Admire &nbsp;·&nbsp; {r.admire}</p><p>Avoid &nbsp;·&nbsp; {r.avoid}</p></article>)}
      </>}
      {files.map(f=><p key={f.id}><a className={s.line} href={"/api/admin/files/"+encodeURIComponent(f.id)} download>Download {f.filename||f.assetKey||f.kind}</a></p>)}
    </div>}

    {page==="Activity"&&<div data-testid="ava-report-activity" className={s.section}>
      <h2>Activity and usage</h2>
      {report.simulated?<p className={s.notice}>Simulated provider activity. No actual charges.</p>:<p>Provider receipts and estimates. Final billing can differ.</p>}
      <div className={s.stats}>
        <div><small>{meter.unpriced?"Partial subtotal":meter.estimates?"Estimated subtotal":"Reported subtotal"}</small>
          <strong>{meter.priced?money(meter.subtotal):"—"}</strong><p>{meter.estimates?"Includes voice estimates":"Recorded costs only"}</p></div>
        <div><small>Input tokens</small><strong>{meter.rows.some(r=>r.reading.inputTokens!=null)?meter.input.toLocaleString():"—"}</strong><p>Reported counts only</p></div>
        <div><small>Output tokens</small><strong>{meter.rows.some(r=>r.reading.outputTokens!=null)?meter.output.toLocaleString():"—"}</strong><p>Reported counts only</p></div>
      </div>
      {!!meter.unpriced&&<p className={s.notice}>Some attempts failed or have incomplete pricing. The subtotal may be incomplete.</p>}
      {meter.rows.some(r=>r.audio)&&<p>Voice estimates include transcription. Token counts exclude separate transcription.</p>}
      {receipts.map((r,i)=><article key={i} className={s.entry}>
        <header><h3>{readable(r.mode)} &nbsp;·&nbsp; {time(r.started_at)}</h3><span className={r.outcome==="complete"?s.tag:s.flag}>{readable(r.outcome)}</span></header>
        {r.usage.map((u,j)=><div key={j} className={s.reading}>
          <strong>{u.model||"Model unavailable"}{u.voice?" · "+readable(u.voice):""}</strong>
          <p>{u.provider??"Provider unavailable"} &nbsp;·&nbsp; {elapsed(u.latencyMs)} &nbsp;·&nbsp; {u.inputTokens??"—"} in / {u.outputTokens??"—"} out</p>
          <p>{u.estimatedUsd!=null?"Estimated "+money(u.estimatedUsd):u.costUSD!=null?"Reported "+money(u.costUSD):"Price unavailable"}</p>
          {u.transcriptionModel&&<>
            <p>Requested route &nbsp;·&nbsp; {u.requestedProvider??"Unknown"} &nbsp;·&nbsp; Reported host &nbsp;·&nbsp; {u.upstreamProvider??"Unreported"}</p>
            <p>Transcription &nbsp;·&nbsp; {u.transcriptionModel} &nbsp;·&nbsp; {u.transcriptionProvider??"Host unreported"}</p>
            <p>From turn start &nbsp;·&nbsp; Session ready {elapsed(u.sessionReadyMs)} &nbsp;·&nbsp; Transcript {elapsed(u.transcriptMs)} &nbsp;·&nbsp; First audio {elapsed(u.firstAudioMs)}</p>
          </>}
        </div>)}
        {!r.usage.length&&<p>No provider usage receipt.</p>}
      </article>)}
      {!receipts.length&&<p>No recorded attempts.</p>}
      <div className={s.section}><h2>Consent history</h2>
        {report.audit.map((event,i)=><p key={i}>{new Date(event.time).toLocaleString()} · Analysis {event.semantic?"on":"off"} · Voice {event.audio?"on":"off"}</p>)}
        {!report.audit.length&&<p>No recorded grants.</p>}</div>
      <details className={s.danger}><summary>Manage interview</summary>
        <button disabled={busy} onClick={remove}>Delete session</button></details>
    </div>}
  </div>;
}

type BriefRow = {
  area:number; title:string; status:string; finding?:string; unexplored?:boolean; invited?:boolean; fromIntake?:boolean;
  quotes:(AvaEvidence & {stamp?:string})[];
};
const themes = [
  {title:"Brand foundations",areas:[1,2,3,4]},
  {title:"Audience & positioning",areas:[6,7,8,9]},
  {title:"Market & growth",areas:[5,10,14]},
  {title:"Brand character",areas:[11,12,13]},
  {title:"Naming direction",areas:[15,16,17,18,19,20]},
];
const prompts = [
  "", "What do you do, in your own words?", "What can a customer buy from you today?",
  "What experience led you here?", "What made you start?", "Where will your first customers find you?",
  "Who would be the first person to love this?", "What do they struggle with today?",
  "What would make them choose you?", "Who else might they consider?", "How will people buy, and at what price?",
  "What would you never compromise on?", "How would this brand sound if it were a person?",
  "How should someone feel after buying?", "Where would you like to take the business?",
  "What needs a name?", "Any names you keep coming back to?", "Which names do you love?",
  "Should the name carry a personal connection?", "What style of name feels right?", "What should we avoid?",
];
const backed = (r:BriefRow) => r.quotes.length>0 && ["confirmed","corrected","planned","founder_note"].includes(r.status);
const shortQuote = (value:string,limit=148) => value.length<=limit ? value : value.slice(0,limit).trimEnd()+"…";

export function DiscoveryBrief({rows,onGo,legacy=false}:{
  rows:BriefRow[];onGo:(turn:number)=>void;legacy?:boolean;
}) {
  const groups=themes.map(theme=>{
    const fields=rows.filter(row=>theme.areas.includes(row.area) && row.status!=="not_applicable");
    const total=new Set(fields.map(r=>r.area)).size;
    const supported=fields.filter(backed);
    const covered=new Set(supported.map(r=>r.area));
    const count=covered.size;
    const partial=legacy ? [] : fields.filter(r=>r.status==="partial" && r.quotes.length>0);
    const started=new Set(partial.filter(r=>!covered.has(r.area)).map(r=>r.area)).size;
    const open=fields.filter(r=>!backed(r)&&!r.fromIntake&&r.status!=="declined");
    const skipped=fields.filter(r=>r.status==="declined");
    const percent=total?Math.round(100*count/total):0;
    return {...theme,fields,total,supported,count,percent,open,skipped,partial,started};
  });
  const tally=groups.reduce((n,g)=>n+g.count,0), scope=groups.reduce((n,g)=>n+g.total,0);
  const conflict=rows.filter(r=>r.status==="contradiction");
  const priority=(r:BriefRow)=>(r.unexplored?8:0)+([6,7,8,1,2].includes(r.area)?4:r.area===9?0:1)+(r.status==="partial"?2:0);
  const next=groups.flatMap(g=>g.open).filter(r=>legacy || !["unknown","research"].includes(r.status)).sort((a,b)=>priority(b)-priority(a))[0];
  const picks:BriefRow[]=[];
  for(const group of groups){
    const pick=group.supported.find(r=>!picks.some(p=>p.quotes[0].quote===r.quotes[0].quote));
    if(pick) picks.push(pick);
  }
  // Numbered axes keep long names legible even at 320 px. The list is the accessible equivalent.
  function point(i:number,ratio:number) {
    const angle=i*Math.PI*2/5;
    return [130+Math.sin(angle)*92*ratio,126-Math.cos(angle)*92*ratio].map(n=>Number(n.toFixed(2)));
  }
  const ring=(radius?:number)=>groups.map((g,i)=>point(i,radius??g.percent/100).join(",")).join(" ");
  const jump=(index:number)=>document.getElementById("studio-topic-"+index)?.focus();
  return <section className="studio-brief" aria-label="Discovery summary">
    <div className="brief-lead">
      <div className="brief-sheet brief-takeaways">
        <span className="brief-label">{legacy?"From the interview":"Founder interview"}</span>
        <h2>Key takeaways</h2>
        {picks.length>0?<ol>{picks.slice(0,3).map(r=><li key={r.area}>
          <b>{r.title}</b>{r.status==="planned"?" · Planned":r.status==="corrected"?" · Corrected":""}
          <p>“{shortQuote(r.quotes[0].quote)}”</p>
        </li>)}</ol>:<p>There are no supported findings yet. The sections below show what’s still open.</p>}
        <div className="brief-next"><b>{conflict.length?"Resolve first":next?"Suggested follow-up":"Next step"}</b>
          <p>{conflict.length?"Check conflicting answers about "+conflict.map(r=>r.title).join(", ")+" before using them.":
            next?(next.status==="missing"?prompts[next.area]:"Review the answer about “"+next.title+"” with the founder."):
            tally?"Review the evidence and confirm any plans with the founder.":"Respect skipped topics and check the interview status."}</p>
        </div>
      </div>
      <div className="brief-sheet brief-chart">
        <span className="brief-label">Interview scorecard</span><h2>Discovery coverage</h2>
        <p><strong>{scope?Math.round(tally/scope*100)+"% · ":""}</strong>{tally} of {scope} topics covered</p>
        <svg viewBox="0 0 260 238" aria-hidden="true" focusable="false">
          {[.25,.5,.75,1].map(n=><polygon key={n} points={ring(n)} fill="none" stroke="#d8dbd5"/>)}
          {groups.map((g,i)=><line key={i} x1="130" y1="126" x2={point(i,1)[0]} y2={point(i,1)[1]} stroke="#d8dbd5"/>)}
          {tally>0 && <polygon points={ring()} fill="#9a85e2" fillOpacity=".32" stroke="#6850ab" strokeWidth="2" strokeLinejoin="round"/>}
          {groups.map((g,i)=><g key={i}>
            {g.total>0 && <circle cx={point(i,g.percent/100)[0]} cy={point(i,g.percent/100)[1]} r="3.6" fill="#5e459e"/>}
            <text x={point(i,1.22)[0]} y={point(i,1.22)[1]+4} textAnchor="middle" fontSize="12" fontWeight="650" fill="#4f4a65">0{i+1}</text>
          </g>)}
        </svg>
        {groups.map((g,i)=><button type="button" className="brief-key" key={i} onClick={()=>jump(i)}>
          <span>0{i+1}</span><span style={{color:"inherit",fontWeight:"inherit"}}>{g.title}{g.started>0 && <small style={{display:"block"}}>{g.started} partial</small>}</span><b>{g.total?g.percent+"%":"Out of scope"}</b>
        </button>)}
      </div>
    </div>
    <div className="brief-heading"><h2>What we learned</h2>
      <p>Each topic counts once when {legacy?"the saved answer has enough detail":"a confirmed answer, correction or plan has a verified quote. Partial answers appear below and do not raise the percentage"}. Open details are listed below. Topics outside scope are excluded.</p>
    </div>
    {groups.map((g,i)=>{
      const visible=g.fields.filter(r=>r.quotes.length && !["declined","missing","unknown"].includes(r.status));
      const ideas=[...new Set(g.supported.flatMap(r=>r.finding?[r.finding]:[]))];
      const seen=new Set<string>();
      const excerpts=visible.flatMap(r=>r.quotes.map(q=>({q,r}))).filter(({q})=>{
        const id=q.turn+"-"+q.quote;
        if(seen.has(id))return false;
        seen.add(id);return true;
      });
      function cite({q,r}:typeof excerpts[number],j:number) {
        return <figure key={j}>
          <figcaption>{r.title} <span>· {legacy&&r.status==="confirmed"?"Answered":readingLabel(r.status)}</span></figcaption>
          <blockquote>“{shortQuote(q.quote,350)}”</blockquote>
          <button type="button" onClick={()=>onGo(q.turn)}>View answer {q.turn}{q.stamp?" · "+q.stamp:""} <span aria-hidden="true">↗</span></button>
        </figure>;
      }
      return <section key={i} id={"studio-topic-"+i} tabIndex={-1} data-discovery-section={i+1} className="brief-sheet brief-topic">
        <div className="brief-title"><h3><span>0{i+1}</span>{g.title}</h3>
          <strong>{g.total?<>{g.count} of {g.total} topics <b>{g.percent}%</b></>:"Outside scope"}</strong></div>
        {g.total>0&&<div className="brief-track" role="meter" aria-label={g.title+" coverage"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={g.percent}><div style={{width:g.percent+"%"}}/></div>}
        {ideas.length>0 && <div className="brief-idea"><span className="brief-label">{legacy?"From the answers":"Draft direction"}</span><p>{ideas[0]}</p></div>}
        {g.partial.length>0 &&
          <p className="brief-fields"><b>Partial evidence</b> {g.partial.map(r=>r.title).join(" · ")}. Needs clarification.</p>}
        {!legacy && g.open.some(r=>r.area===9) && <p className="brief-fields">Competitor research is optional. It counts toward coverage, but Ava can draft the brand direction without it.</p>}
        {g.fields.some(r=>r.fromIntake) && <p className="brief-fields"><b>Requested at intake</b> Help finding a name. The selection carries no evidence points.</p>}
        {g.supported.length>0&&<p className="brief-fields"><b>Covered</b> {g.supported.map(r=>r.title+(r.status==="planned"?" (planned)":r.status==="corrected"?" (corrected)":"")).join(" · ")}</p>}
        {excerpts.slice(0,2).map(cite)}
        {excerpts.length>2&&<details><summary>See {excerpts.length-2} more {excerpts.length===3?"excerpt":"excerpts"}</summary>{excerpts.slice(2).map(cite)}</details>}
        {!!g.open.length && <p className="brief-fields"><b>Still open</b> {g.open.map(r=>r.title+(r.status==="missing"?(r.invited?" (asked)":r.unexplored?" (not explored)":""):" ("+(["confirmed","planned","corrected","founder_note"].includes(r.status)?"check source":readingLabel(r.status))+")")).join(" · ")}</p>}
        {!!g.skipped.length && <p className="brief-fields"><b>Declined · leave out</b> {g.skipped.map(r=>r.title).join(" · ")}</p>}
      </section>;
    })}
  </section>;
}

function RefinedPanel({memory:m,go}:{memory:AvaReport["memory"];go:(turn?:number,note?:number)=>void}) {
  const result=refinedBrief(m);
  if(!result) return <section className={s.empty} data-testid="ava-report-refined">
    <h2>Refined Brand DNA</h2><p>Finish the interview to see a working brief built from the founder’s answers.</p>
  </section>;
  const original=briefReadiness(m).score;
  const language=m.spellings?.find(row=>row.kind==="language" && row.value);
  const delta=result.score-(original??0);
  type Ref=(typeof result.sections)[number]["sources"][number];
  const cite=(x:Ref,i:number)=><div key={i} className={s.source}>
    <small>{fieldName(x.field)} · {x.kind==="Direct"?"Founder’s words":x.kind==="Note"?"Follow-up for review":x.kind==="Clue"?"Rough detail":x.kind}</small>
    <blockquote>“{x.quote}”</blockquote>
    <button type="button" className={s.line} onClick={()=>go(x.turn,x.note)}>{x.turn?"View answer "+x.turn:"View follow-up "+x.note}</button>
  </div>;
  return <div data-testid="ava-report-refined">
    <section className={s.readiness}>
      <div><small>REFINED SCORE</small><strong data-testid="ava-refined-score">{result.score}/100</strong>
        <p>Original {original}/100 · {delta>0?"+":""}{delta} points</p></div>
      <div><h2>Refined Brand DNA</h2>
        <p data-testid="ava-evidence-confidence">Direct answers cover {result.confidence.direct} of {result.confidence.total} decisions.
          {result.confidence.review.length>0 && " Review missing or brief details · "+result.confidence.review.join(" · ")}</p>
        <p>This measures how much we can use to develop a draft. Plans are still plans. Your original interview and its score stay unchanged.</p>
        {!!result.notesTotal&&<p>{result.notesUsed} of {result.notesTotal} follow-up answers helped shape this draft. All are available in the transcript.</p>}
        <details><summary>How the refined score works</summary>
          <p>There are nine decisions. Each one counts once. A direct answer or correction earns 1 point, a stated plan earns ¾ and a useful clue or follow-up earns ½. We use the strongest source in each group and show the total out of 100.</p>
          <p>The interview gives plans ½ and counts direct answers. The refined score gives some credit for a direction we can develop. Creative suggestions earn nothing. The score has no minimum and does not grant approval.</p>
        </details>
      </div>
    </section>
    {!!result.conflicts.length&&<p className={s.notice}>Check these conflicting details before using the draft · {result.conflicts.join(", ")}</p>}
    <section className={s.section}>
      <h2>Ideas worth trying</h2>
      <p>These are suggestions for the strategist. Check the founder’s words behind each one before choosing a direction.</p>
      {result.directions.map((d,i)=><article className={s.proposal} key={i}>
        <div><small>{d===result.recommendation?"TRY FIRST":"ALTERNATIVE"} · {String(i+1).padStart(2,"0")}</small><h3>{d.title}</h3><p>{d.idea}</p>
          <h3>Try it</h3><p>{d.test}</p></div>
        <div><small>WHY THIS COULD FIT</small>{d.sources.slice(0,2).map(cite)}
          {d.sources.length>2&&<details><summary>See more sources</summary>{d.sources.slice(2).map(cite)}</details>}
        </div>
      </article>)}
      {!result.directions.length&&<p className={s.empty}>There’s too little detail for a specific direction. Start by checking what a customer could buy.</p>}
    </section>
    <section className={s.section}>
      <h2>What shaped the draft</h2>
      <p>A rough answer can help with more than one decision. Original quotes stay available for review.</p>
      {result.needsName&&<p>The founder wants help finding a name. A name they like is a starting point. Confirm any cultural connection with them.</p>}
      {language&&<article className={s.entry}>
        <h3>Language for the name</h3>
        <p><b>{language.value}</b> · Confirmed in the spelling check</p>
        <button type="button" className={s.line} onClick={()=>go(language.turn)}>View answer {language.turn}</button>
      </article>}
      <div className={s.grid}>{result.sections.map(section=><article key={section.title} className={s.entry}>
        <h3>{section.title}</h3>{section.sources.slice(0,2).map(cite)}
        {section.sources.length>2&&<details><summary>All other details ({section.sources.length-2})</summary>{section.sources.slice(2).map(cite)}</details>}
      </article>)}</div>
    </section>
    <section className={s.section}>
      <h2>Where the score comes from</h2>
      {result.rows.map(row=><details className={s.breakdown} key={row.title}>
        <summary><b>{row.title}</b> · {row.value} / 1 · {row.reason}</summary>{row.sources.map(cite)}
        {!row.sources.length&&<p>This decision carries no points. Check the original evidence before using it.</p>}
      </details>)}
    </section>
    {!!result.unresolved.length&&<section className={s.section}><h2>Still to check</h2>
      <p>These details need confirmation, even where they inspired an idea.</p>
      <div className={s.tags}>{result.unresolved.map(item=><span key={item} className={s.flag}>{item}</span>)}</div>
    </section>}
  </div>;
}
