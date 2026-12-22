"use client";

import { useEffect, useRef, useState } from "react";
import type { AvaCoverage, AvaEvidence } from "../src/lib/ava-supervisor";
import { activity, avaSummary, briefReadiness, fieldName, money, readingLabel, supportedQuote, type AvaReport } from "../src/lib/ava-report";
import s from "./ava-report.module.css";

type Props = {
  report: AvaReport; name: string; contact?: string; started: string; busy: boolean;
  files: { id: string; filename: string; kind: string; assetKey: string }[];
  back: () => void; download: (kind:"json"|"txt") => void; copy: () => void; remove: () => void;
};
const pages = ["Brand DNA","Evidence","Transcript","Materials","Activity"] as const;
type Page = typeof pages[number];
const time = (stamp?:string) => stamp && Number.isFinite(Date.parse(stamp))
  ? new Date(stamp).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",second:"2-digit"}) : "";
const gap = (row:AvaCoverage) => ["contradiction","partial","unknown","missing"].includes(row.status);
const readable = (value:string) => value.replaceAll("_"," ").replace(/^./,c=>c.toUpperCase());
const elapsed = (ms?:number) => ms==null?"Unavailable":ms<1000?ms+" ms":(ms/1000).toFixed(2)+" s";

export function AvaAdminReport({report,name,contact,started,files,busy,back,download,copy,remove}:Props) {
  const [page,setPage]=useState<Page>("Brand DNA");
  const [selected,setSelected]=useState<number>();
  const [filter,setFilter]=useState("all");
  const target=useRef<HTMLElement>(null);
  const {memory:m,receipts}=report, {dna,materials}=m;
  const summary=avaSummary(m), meter=activity(receipts), readiness=briefReadiness(m);
  const needs=m.coverage.filter(gap);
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

  function navigate(p:Page, answer?:number) { setSelected(answer); setPage(p); }
  function quote(e:AvaEvidence,i:number) {
    if (!supportedQuote(m,e.turn,e.quote)) return <p key={i}>Source needs review</p>;
    return <div key={i} className={s.source}>
      <blockquote>“{e.quote}”</blockquote>
      <button type="button" className={s.line} onClick={()=>navigate("Transcript",e.turn)}>View answer {e.turn}</button>
    </div>;
  }
  function entry(row:AvaCoverage) {
    return <article key={row.field} className={s.entry}>
      <header><h3>{fieldName(row.field)}</h3><span className={gap(row)?s.flag:s.tag}>{readingLabel(row.status)}</span></header>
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
  const rows=m.coverage.filter(r=>filter==="all" || (filter==="open"?gap(r):filter==="facts"?["confirmed","corrected"].includes(r.status):r.status===filter));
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
          <details><summary>How the score works</summary>
            <p>Nine essentials count equally. We check the brand, offer, audience, need, difference, launch, price, channels and one sign of brand character. A confirmed or corrected answer with a matching quote earns full credit. A documented plan earns half. Missing, declined or conflicting details earn none. Respect skipped topics. A strategist still reviews the brief.</p>
          </details>
        </div>
      </section>
      <div className={s.stats}>
        <div><small>Discovery areas with evidence</small><strong>{summary.supported} <span>of {summary.applicable}</span></strong>
          <p>{summary.areas-summary.applicable? (summary.areas-summary.applicable)+" outside scope":"Each area counts once"}</p></div>
        <div><small>Confirmed details</small><strong>{m.coverage.filter(r=>["confirmed","corrected"].includes(r.status)).length}</strong>
          <p>Includes corrections</p></div>
        <div><small>Open fields</small><strong>{needs.length}</strong>
          <p>{withheld.length} declined separately</p></div>
      </div>
      <div className={s.intro}><div><h2>Brand DNA</h2>
        <p>{dna?"Proposed directions for consultant review. Each one links to the founder’s words.":"The draft will appear when the consultation ends. Evidence is available as answers arrive."}</p></div></div>
      {mismatch&&<p className={s.notice}>A spoken response differed or was interrupted. Check the transcript and activity before using the draft.</p>}
      {m.turns.some(t=>t.reviewRequired)&&<p className={s.notice}>Check the flagged voice answer in the transcript. Its analysis was incomplete, so it added no evidence to the score or Brand DNA.</p>}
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
      {group("Confirmed by the founder",dna?.facts??[])}
      {group("Plans",dna?.plans??[])}
      {group("Assumptions to test",dna?.assumptions??[])}
      {group("Research questions",dna?.research??[])}
      {group("Needs clarification",needs.filter(r=>r.status!=="missing"))}
      {needs.some(r=>r.status==="missing") && <div className={s.section}><h2>Still unknown</h2><p>{needs.filter(r=>r.status==="missing").map(r=>fieldName(r.field)).join(" · ")}</p></div>}
      {group("Boundaries",withheld)}
      {assets.length>0&&<button className={s.link} onClick={()=>navigate("Materials")}>Review {assets.length} asset decisions →</button>}
    </div>}

    {page==="Evidence" && <div data-testid="ava-report-evidence" className={s.section}>
      <h2>Discovery evidence</h2><p>Several fields can belong to one discovery area. An answer can support more than one field.</p>
      <label className={s.filter}>Show <select value={filter} onChange={e=>setFilter(e.target.value)}>{filters.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <div className={s.grid}>{rows.map(entry)}</div>{!rows.length&&<p className={s.empty}>No entries in this group.</p>}
      {review}
    </div>}
    {page==="Transcript" && <div data-testid="ava-report-transcript" className={s.section}>
      <h2>Conversation</h2><p>Voice entries show the transcription. IMPRINT does not keep the original recording.</p>
      {m.turns.map(t=><article key={t.id} ref={selected===t.id?target:null} tabIndex={-1} data-testid={"ava-report-turn-"+t.id}
        className={s.turn} data-selected={selected===t.id}>
        <small>ANSWER {t.id} &nbsp; / &nbsp; {t.mode==="voice"?"VOICE":"TEXT"} &nbsp; {time(t.timestamp)}</small>
        <h3>{t.question}</h3><blockquote>{t.answer}</blockquote>
        {!!t.assessment.length&&<div className={s.tags}>{t.assessment.map(a=><span className={s.tag} key={a.field}>{fieldName(a.field)} · {readingLabel(a.status)}</span>)}</div>}
        {m.spellings?.map((row,i)=>row.turn===t.id && row.value &&
          <p key={i}>Confirmed spelling · “{row.heard}” → <b>{row.value}</b></p>)}
        {t.reviewRequired&&<p>Transcript only · review this answer before using it in the brief.</p>}
        {t.mode==="voice"&&<p>Spoken reply &nbsp;·&nbsp; {report.spoken[t.id]||"No verified reply saved"}</p>}
      </article>)}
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
