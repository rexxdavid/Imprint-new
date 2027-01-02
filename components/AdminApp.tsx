"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import "./admin.css";
import { AvaAdminReport, DiscoveryBrief } from "./AvaAdminReport";
import { FIELD_LABELS, QUESTIONS } from "../src/lib/questions";
import type { SavedAnswer } from "../src/lib/adapt";
import type { AvaReport, AvaSummary } from "../src/lib/ava-report";
import {ConsolidatedReview,type ReviewSection} from "./ConsolidatedReview";
import {AdminContinuation} from "./AdminContinuation";
import { ImprintMark } from "./ImprintMark";
import { publicClientLink } from "../src/lib/public-client-links";
import {AdminAISettings} from "./AdminAISettings";
import {AdminCosts} from "./AdminCosts";
import {AdminTestingInsights} from "./AdminTestingInsights";
import {AdminStudioPayment} from "./AdminStudioPayment";

type SessionRow = { ava?:AvaSummary; id:string; name:string; email:string; startedAt:string; updatedAt?:string; completedAt:string|null; phase:string; progress:number; total?:number; linkLabel:string; extractionSource?:string; llmError?:string };
type Asset = {label:string; exists:boolean; approved:boolean; disposition:string|null; detail:string};
type Answer = {id:number;question:string;answer:string;source:string;sub_answers:{price?:string;channel?:string}|null;extracted_fields:{label:string;confidence:number;value:string;fromQuestion:number}[];missing_fields:string[];follow_ups:{prompt:string;answer:string}[];skip_reason:string};
type Draft = {status:string;stale:boolean;items:{key:string;question:string;original:string;reviewed:string;status:string}[];gaps:string[]};
type Detail = {
  session:SessionRow & {mode:string};
  record:{ava_consultation?:AvaReport;discovery_semantic_handover?:{status:string;research:{field:string;note:string;priority:number}[];unresolved:{field:string;reason:string;blocking:boolean}[];needsConsultant:boolean;approved:false};discovery_repeat_parent?:string|null;discovery_repeat_history?:{id:string;phase:string;started_at:string}[];schema:string;creative_freedom:string;identity?:string;scope?:string;brand_status:{startingFromScratch:boolean;assets:Asset[]};proposed_route:{label:string}[];route_note:string;research_flags:{topic:string;note:string}[];suggestions:{text:string}[];answers:Answer[];raw_answers?:SavedAnswer[];review_draft?:Draft|null;discovery_followup?:ReviewSection|null;discovery_continuation?:ReviewSection|null;respondent:string;respondent_email:string};
  text:string;
  files:{id:string;kind:string;assetKey:string;filename:string;mime:string;questionId:number|null}[];
};
type ClientLink = {code:string;label:string;path?:string;created_at?:string};
type Diagnostic = {extractionSource:string;llmError:string;name:string};
type Page = "interviews"|"links"|"system"|"settings"|"costs";
type Tab = "overview"|"answers"|"review"|"files"|"followup";
type IconName = "grid"|"link"|"activity"|"logout"|"arrow"|"search"|"refresh"|"plus"|"check"|"clock"|"file"|"copy"|"download"|"back"|"shield";
const paths:Record<IconName,ReactNode> = {
  grid:<><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
  link:<><path d="M10 13a4 4 0 0 0 6 .5l4-4a4 4 0 0 0-6-6l-2 2"/><path d="M14 11a4 4 0 0 0-6-.5l-4 4a4 4 0 0 0 6 6l2-2"/></>,
  activity:<path d="M2 12h5l3-7 4 14 3-7h5"/>,
  logout:<><path d="M10 17l5-5-5-5m5 5H3"/><path d="M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5"/></>,
  arrow:<path d="M5 12h14m-6-6 6 6-6 6"/>,
  search:<><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></>,
  refresh:<><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.5 8a7.5 7.5 0 0 1 12.7-3L20 12M4 12l1.8 7A7.5 7.5 0 0 0 18.5 16"/></>,
  plus:<path d="M12 5v14M5 12h14"/>,
  check:<path d="m5 12 4 4L19 6"/>,
  clock:<><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  file:<><path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6M9 16h6"/></>,
  copy:<><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/></>,
  download:<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>,
  back:<path d="M19 12H5m6-6-6 6 6 6"/>,
  shield:<><path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6z"/><path d="m8 12 3 3 5-6"/></>
};
function Icon({name}:{name:IconName}) {return <svg className="studio-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>}
class AdminError extends Error { constructor(message:string,public status:number){super(message)} }
async function adminFetch(path:string,method="GET",body?:unknown){
  const response=await fetch(path,{method,credentials:"include",cache:"no-store",headers:body!==undefined?{"content-type":"application/json"}:undefined,body:body!==undefined?JSON.stringify(body):undefined});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new AdminError(data.error||"Request failed.",response.status);
  return data;
}
const clientName=(session:SessionRow)=>session.ava && session.linkLabel==="Public interview"
  ? session.name?.trim() || "Public interview · "+session.id.slice(0,6).toUpperCase()
  :session.ava && session.linkLabel?session.linkLabel.replace(/^E441 fictional /i,""):session.name||session.linkLabel||"Unnamed client";
const stateOf=(s:SessionRow)=>s.ava?(s.ava.done?"done":s.ava.turns?"active":"new"):s.completedAt||s.phase==="review"?"done":s.phase==="status"?"new":"active";
const statusLabel=(s:SessionRow)=>s.ava?.done?"Draft ready":stateOf(s)==="done"?"Discovery finished":stateOf(s)==="new"?"Not started":"In progress";
function dateLabel(value:string){const date=new Date(value);return Number.isNaN(date.getTime())?"—":date.toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"})}
function initials(name:string){return name.trim().split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0].toUpperCase()).join("")||"I"}

// The legacy export can combine the prompt, answer and follow-ups into one display string.
// Prefer the latest saved answers. Older exports need their generated labels stripped.
function legacyRows(record: Detail["record"]) {
  return QUESTIONS.map(({id: area, fields}) => {
    const title = fields.map(field => FIELD_LABELS[field] || field).join(" & ");
    const item = record.answers.find(row => row.id === area);
    const empty = (status:string, finding?:string) => ({area, title, status, finding, quotes:[]});
    if (!item || item.source === "unanswered") return empty("missing");
    if (item.source === "deferred") return empty("declined");
    if (item.source === "skipped") {
      return empty(area >= 16 && /name is settled/i.test(item.skip_reason) ? "not_applicable" : "declined", item.skip_reason);
    }
    const saved = record.raw_answers?.filter(row => row.questionId === area && row.source !== "deferred");
    const parts = [item.sub_answers?.price, item.sub_answers?.channel];
    const primary = saved?.length ? saved.map(row => row.answer)
      : parts.some(Boolean) ? parts : [item.answer.split("\n\nFollow-up: ")[0]];
    const statements = [...primary, ...item.follow_ups.map(row => row.answer)]
      .map(value => value?.trim() || "").filter(Boolean);
    const usable = statements.filter(value => !/^(?:not sure(?: yet)?|unsure|i don['’]?t know|no idea|n\/?a|not applicable|skip(?:ped)?(?: for now)?)\.?$/i.test(value));
    if (!usable.length) {
      if (!statements.length) return empty("missing");
      if (/^(?:n\/?a|not applicable)\.?$/i.test(statements[0])) return empty("not_applicable");
      return empty(/^skip/i.test(statements[0]) ? "declined" : "unknown");
    }
    const quotes = [...new Set(usable)].map(quote => ({turn: item.id, quote}));
    const supported = !item.missing_fields.length && item.extracted_fields.length >= fields.length &&
      item.extracted_fields.every(field => field.fromQuestion === area && field.confidence >= 0.55);
    return {area, title, quotes, status: supported ? "confirmed" : "partial"};
  });
}

function Meter({session}:{session:SessionRow}){if(session.ava)return <div className="studio-brief-meter">
  <strong data-testid="ava-brief-score">{session.ava.score==null?"Brief not assessed":"Brief readiness · "+session.ava.score+"/100"}</strong>
  {session.ava.score != null && <div className="studio-meter" aria-hidden="true"><i style={{width:Math.max(0,Math.min(100,session.ava.score))+"%"}}/></div>}
  <small>{session.ava.turns} {session.ava.turns===1?"answer":"answers"} · {session.ava.supported} of {session.ava.applicable} areas with evidence</small>
</div>;const total=session.total||20;const progress=Math.max(0,Math.min(session.progress,total));return <div className="studio-progress-cell"><div className="studio-progress-label"><span>{progress}/{total}</span><span>{Math.round(progress/total*100)}%</span></div><div className="studio-meter" role="progressbar" aria-label="Discovery question progress" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={total}><i style={{width:progress/total*100+"%"}}/></div></div>}
function Status({session}:{session:SessionRow}){return <span className={"studio-state "+stateOf(session)}>{statusLabel(session)}</span>}
function Metric({label, value, icon, selected, onClick}:{
  label:string; value:number; icon:IconName; selected:boolean; onClick:()=>void;
}){
  return <button type="button" className="studio-metric" aria-pressed={selected} onClick={onClick}>
    <span className="studio-metric-top">{label}<span className="studio-metric-icon"><Icon name={icon}/></span></span>
    <strong>{value}</strong>
  </button>;
}
function Empty({title,body,icon="file"}:{title:string;body:string;icon?:IconName}){return <div className="studio-empty"><div className="studio-empty-icon"><Icon name={icon}/></div><h3>{title}</h3><p>{body}</p></div>}

export function AdminApp({logoBriefEnabled=false,sessionVerified=false}:{logoBriefEnabled?:boolean;sessionVerified?:boolean}){
  const [authed,setAuthed]=useState(false),[checking,setChecking]=useState(sessionVerified),[busy,setBusy]=useState(false);
  const [key,setKey]=useState(""),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [sessions,setSessions]=useState<SessionRow[]>([]),[links,setLinks]=useState<ClientLink[]>([]);
  const [diagnostic,setDiagnostic]=useState<Diagnostic|null>(null),[config,setConfig]=useState<{llm:boolean;adminConfigured:boolean;clientAva?:boolean}|null>(null);
  const [page,setPage]=useState<Page>("interviews"),[tab,setTab]=useState<Tab>("overview");
  const [detail,setDetail]=useState<Detail|null>(null),[search,setSearch]=useState(""),[filter,setFilter]=useState("all"),[label,setLabel]=useState("");
  const [copiedUrl,setCopiedUrl]=useState("");
  const operation=useRef(0);
  const screenStart=useRef<HTMLDivElement>(null);
  const screenKey=authed?page+":"+(detail?.session.id||""):"login";
  useLayoutEffect(()=>{window.scrollTo({top:0,left:0,behavior:"instant"});screenStart.current?.focus({preventScroll:true})},[screenKey]);
  const [answerId,setAnswerId]=useState<number|null>(null);
  const selectedAnswer=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    if(tab!=="answers" || answerId==null)return;
    selectedAnswer.current?.focus({preventScroll:true});
    selectedAnswer.current?.scrollIntoView({block:"center"});
  },[tab,answerId]);
  function clearSession(){operation.current++;setAuthed(false);setSessions([]);setLinks([]);setDiagnostic(null);setConfig(null);setAnswerId(null);setDetail(null);setNotice("");setCopiedUrl("");setPage("interviews")}
  function handleError(err:unknown,expire=true){if(expire&&err instanceof AdminError&&err.status===401){clearSession();setError("Your studio session expired. Sign in again.");return}setError(err instanceof Error?err.message:"Something went wrong. Try again.")}
  async function loadData(){
    const [a,b,c,d]=await Promise.all([adminFetch("/api/admin/sessions"),adminFetch("/api/admin/links"),adminFetch("/api/admin/diagnostic"),adminFetch("/api/admin/config")]);
    return {sessions:a.sessions as SessionRow[],links:b.links as ClientLink[],diagnostic:c as Diagnostic,config:d as {llm:boolean;adminConfigured:boolean;clientAva?:boolean}};
  }
  function applyData(data:Awaited<ReturnType<typeof loadData>>){setSessions(data.sessions);setLinks(data.links);setDiagnostic(data.diagnostic);setConfig(data.config)}
  useEffect(()=>{
    if(!sessionVerified)return;
    let active=true;
    loadData().then(data=>{if(active){applyData(data);setAuthed(true)}}).catch(err=>{if(active&&!(err instanceof AdminError&&err.status===401))setError("Unable to open the studio. "+(err instanceof Error?err.message:"Try again."))}).finally(()=>{if(active)setChecking(false)});
    return()=>{active=false};
  },[sessionVerified]);
  async function run(action:()=>Promise<void>){if(busy)return;const ticket=++operation.current;setBusy(true);setError("");setNotice("");try{await action()}catch(err){if(operation.current===ticket)handleError(err)}finally{setBusy(false)}}
  async function login(event:FormEvent){event.preventDefault();if(busy||!key.trim())return;setBusy(true);setError("");try{await adminFetch("/api/admin/login","POST",{key});setKey("");const data=await loadData();applyData(data);setAuthed(true)}catch(err){handleError(err,false)}finally{setBusy(false)}}
  function navigate(next:Page){if(busy)return;operation.current++;setPage(next);setAnswerId(null);setDetail(null);setTab("overview");setError("");setNotice("")}
  function openSession(id:string){void run(async()=>{const next=await adminFetch("/api/admin/sessions/"+encodeURIComponent(id));setAnswerId(null);setDetail(next);setPage("interviews");setTab("overview")})}
  function refresh(){void run(async()=>{applyData(await loadData());if(detail)setDetail(await adminFetch("/api/admin/sessions/"+encodeURIComponent(detail.session.id)));setNotice("Workspace refreshed.")})}
  function logout(){void run(async()=>{await adminFetch("/api/admin/logout","POST",{});clearSession();setError("")})}
  async function copy(value:string,message:string){try{await navigator.clipboard.writeText(value);setNotice(message)}catch{setError("Clipboard unavailable. Select and copy the text manually.")}}
  function linkUrl(link:ClientLink){return publicClientLink(link.path||"/i/"+link.code)}
  function makeRepeat(id:string){void run(async()=>{const data=await adminFetch("/api/admin/sessions/"+encodeURIComponent(id)+"/repeat","POST",{});setLinks(current=>[data.link,...current]);setCopiedUrl(linkUrl(data.link));setPage("links");setDetail(null);setNotice("Fresh linked invitation created; original interview preserved.")})}
  function makeLink(event:FormEvent){event.preventDefault();void run(async()=>{const data=await adminFetch("/api/admin/links","POST",{label:label.trim()});setLinks(current=>[data.link,...current]);setLabel("");setCopiedUrl(linkUrl(data.link));setNotice("Single-interview invitation created. An interview will appear when the client starts.")})}
  function download(kind:"json"|"txt"){if(!detail)return;void run(async()=>{const response=await fetch("/api/admin/sessions/"+encodeURIComponent(detail.session.id)+"/export?format="+kind,{credentials:"include",cache:"no-store"});if(!response.ok)throw new AdminError("Export failed. Try again.",response.status);const blob=await response.blob();const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download="IMPRINT_"+detail.session.id+"."+kind;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);setNotice("Download started.")})}
  function removeSession(){if(!detail||!window.confirm("Permanently delete this interview and its answers? This cannot be undone."))return;void run(async()=>{await adminFetch("/api/admin/sessions/"+encodeURIComponent(detail.session.id),"DELETE");setDetail(null);applyData(await loadData());setNotice("Interview deleted.")})}
  const finished=sessions.filter(s=>stateOf(s)==="done").length;
  const active=sessions.filter(s=>stateOf(s)==="active").length;
  const filtered=sessions.filter(s=>(filter==="all"||stateOf(s)===filter)&&[clientName(s),s.name,s.email,s.linkLabel].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const banner=error?<div className="studio-banner error" role="alert">{error}</div>:notice?<div className="studio-banner" role="status">{notice}</div>:null;
  if(!authed)return <main className="studio-login"><div className="studio-login-art"><div className="imprint-brand-lockup"><ImprintMark decorative/><span className="wordmark">imprint.</span></div><div className="studio-art-title">Studio<br/>workspace<span>.</span></div><p className="studio-art-caption">Private access / Brand discovery</p></div><div className="studio-login-form-area"><form className="studio-login-form studio-enter" onSubmit={login}><span className="studio-kicker">IMPRINT / Studio access</span><h1>{checking?"Opening studio…":"Sign in"}</h1><p>Access your client interviews and discovery records.</p>{!checking&&<><label>Studio key<input type="password" value={key} onChange={e=>setKey(e.target.value)} autoComplete="current-password" placeholder="Enter your private key" required/></label><button className="primary studio-action" disabled={busy||!key.trim()}>{busy?"Signing in…":"Enter studio"}<Icon name="arrow"/></button></>}{banner}<a className="studio-return" href="/">Return to client discovery</a></form></div></main>;
  const navItems: {id:Page;label:string;icon:IconName}[]=[{id:"interviews",label:"Interviews",icon:"grid"},{id:"links",label:"Client links",icon:"link"},{id:"costs",label:"Usage & costs",icon:"activity"},{id:"settings",label:"Settings",icon:"shield"},{id:"system",label:"System",icon:"activity"}];
  return <div className="studio-app">
    <aside className="studio-rail">
      <div className="studio-brand"><div className="imprint-brand-lockup"><ImprintMark decorative/><span className="wordmark">imprint.</span></div><small>Studio workspace</small></div>
      <nav aria-label="Studio navigation">
        <div className="studio-nav-label">Workspace</div>
        {navItems.map(item=><button key={item.id} type="button" className={page===item.id?"active":""} aria-current={page===item.id?"page":undefined} disabled={busy} onClick={()=>navigate(item.id)}>
          <Icon name={item.icon}/><span>{item.label}</span>
        </button>)}
      </nav>
      <div className="studio-rail-foot">
        <div className="studio-environment"><span className="studio-dot"/>{config?.clientAva?"Live workspace":"Staging workspace"}</div>
        <button className="studio-logout" disabled={busy} onClick={logout}><Icon name="logout"/>Sign out</button>
      </div>
    </aside>
    <main className="studio-main" aria-busy={busy}><div className="studio-top"><div className="studio-crumb"><span>Studio</span><span>/</span><strong>{detail?"Interview":navItems.find(item=>item.id===page)?.label}</strong></div><div className="studio-top-actions"><a className="studio-action" href="/" target="_blank" rel="noreferrer">Open discovery <Icon name="arrow"/></a><button className="studio-action" onClick={refresh} disabled={busy}><Icon name="refresh"/>{busy?"Working…":"Refresh"}</button><button className="studio-action studio-mobile-logout" onClick={logout} disabled={busy} aria-label="Sign out"><Icon name="logout"/></button></div></div>
    <div className="studio-content"><div tabIndex={-1} ref={screenStart} className="screen-start" aria-label="Start of workspace view"/>{banner}
      {page==="interviews"&&!detail&&<section className="studio-enter" key="interviews"><div className="studio-heading"><div><h1>Interviews</h1><p>Open an interview to review the brand, supporting answers and gaps.</p></div><button className="studio-action accent" disabled={busy} onClick={()=>navigate("links")}><Icon name="plus"/>Create client link</button></div>
        <div className="studio-metrics" role="group" aria-label="Filter interviews">
          <Metric label="Total interviews" value={sessions.length} icon="file" selected={filter==="all"} onClick={()=>setFilter("all")}/>
          <Metric label="In progress" value={active} icon="clock" selected={filter==="active"} onClick={()=>setFilter(filter==="active"?"all":"active")}/>
          <Metric label="Discovery finished" value={finished} icon="check" selected={filter==="done"} onClick={()=>setFilter(filter==="done"?"all":"done")}/>
        </div>
        <AdminTestingInsights busy={busy}/>
        <div className="studio-card">
          <div className="studio-card-head">
            <div><h2>{filter==="all"&&!search.trim()?"All interviews":"Filtered interviews"}</h2></div>
            <span className="studio-note" role="status">{filtered.length} shown</span>
          </div>
          <div className="studio-toolbar">
            <label className="studio-search"><Icon name="search"/><input type="search" value={search} onChange={e=>setSearch(e.target.value)} aria-label="Search interviews" placeholder="Search client or project"/></label>
            <select aria-label="Filter by status" value={filter} onChange={e=>setFilter(e.target.value)}>
              <option value="all">All statuses</option><option value="active">In progress</option><option value="new">Not started</option><option value="done">Discovery finished</option>
            </select>
            {(filter!=="all"||search.trim())&&<button type="button" className="studio-action" onClick={()=>{setSearch("");setFilter("all")}}>Clear filters</button>}
          </div>
          {filtered.length===0?<Empty title={sessions.length?"No matching interviews":"No interviews yet"} body={sessions.length?"Try another search or status.":"Create a client link to begin your first discovery."}/>:
            <table className="studio-table">
              <thead><tr><th>Client / Project</th><th>Status</th><th>Progress</th><th>Started</th><th><span className="sr-only">Open</span></th></tr></thead>
              <tbody>{filtered.map(s=><tr key={s.id} className="studio-interview-row" data-testid={s.ava?"ava-session-row":undefined}
                onClick={event=>{
                  if(busy || (event.target as Element).closest("button") || window.getSelection()?.type==="Range")return;
                  openSession(s.id);
                }}>
                <td><div className="studio-client">
                  <span aria-hidden="true" className="studio-avatar">{initials(clientName(s))}</span>
                  <div className="studio-client-info">
                    <button className="studio-client-button" disabled={busy} onClick={()=>openSession(s.id)}>{clientName(s)}</button>
                    <small>{s.ava?"Ava · "+s.ava.channel:s.email||s.linkLabel||"No email supplied"}</small>
                  </div>
                </div></td>
                <td><Status session={s}/></td>
                <td><Meter session={s}/></td>
                <td>{dateLabel(s.startedAt)}</td>
                <td><button className="studio-action" disabled={busy} onClick={()=>openSession(s.id)} aria-label={"Open "+clientName(s)}><Icon name="arrow"/></button></td>
              </tr>)}</tbody>
            </table>}
        <div className="studio-table-foot">Showing {filtered.length} of {sessions.length} loaded records · Up to 200 recent interviews</div></div></section>}
      {page==="interviews"&&detail?.record.ava_consultation&&<AvaAdminReport
        key={detail.session.id} sessionId={detail.session.id} name={clientName(detail.session)}
        logoBriefEnabled={logoBriefEnabled}
        contact={config?.clientAva ? [detail.session.name !== clientName(detail.session) ? detail.session.name : "", detail.session.email].filter(Boolean).join(" · ") : ""}
        started={dateLabel(detail.session.startedAt)}
        report={detail.record.ava_consultation} files={detail.files} busy={busy}
        back={()=>navigate("interviews")} download={download} copy={()=>void copy(detail.text,"Report copied.")}
        remove={removeSession}/>}
      {page==="interviews"&&detail&&!detail.record.ava_consultation&&<section className="studio-enter" key={detail.session.id}><button className="studio-action" disabled={busy} onClick={()=>navigate("interviews")}><Icon name="back"/>All interviews</button><div className="studio-heading" style={{marginTop:22}}><div><span className="studio-kicker">Client discovery / {detail.session.mode==="voice"?"Voice":"Written"}</span><h1>{clientName(detail.session)}</h1><p>{detail.session.email||"No email supplied"} · Started {dateLabel(detail.session.startedAt)}</p></div><Status session={detail.session}/></div><div className="studio-inline">{detail.session.phase==="review"&&<button className="studio-action" disabled={busy} onClick={()=>makeRepeat(detail.session.id)}>Create repeat interview</button>}<button className="studio-action primary" disabled={busy} onClick={()=>download("json")}><Icon name="download"/>Export JSON</button><button className="studio-action" disabled={busy} onClick={()=>download("txt")}><Icon name="download"/>Download text</button><button className="studio-action" disabled={busy} onClick={()=>void copy(detail.text,"Answers copied.")}><Icon name="copy"/>Copy text</button></div><div className="studio-tabs" aria-label="Interview sections">{([["overview","Overview"],["answers","Answers ("+detail.record.answers.length+")"],["review","Review draft"],["followup","Follow-up"],["files","Files ("+detail.files.length+")"]] as [Tab,string][]).map(([id,label])=><button key={id} className={tab===id?"active":""} aria-pressed={tab===id} onClick={()=>{setAnswerId(null);setTab(id)}}>{label}</button>)}</div>
        {tab==="overview"&&<div className="studio-enter">
          <DiscoveryBrief legacy rows={legacyRows(detail.record)} onGo={turn=>{setAnswerId(turn);setTab("answers")}}/>
          {detail.record.discovery_repeat_parent&&<button className="studio-action" onClick={()=>openSession(detail.record.discovery_repeat_parent!)}>Open original interview</button>}{detail.record.discovery_repeat_history?.map(item=><button key={item.id} className="studio-action" onClick={()=>openSession(item.id)}>Repeat interview · {dateLabel(item.started_at)}</button>)}{detail.record.discovery_semantic_handover&&<div className="studio-card"><div className="studio-card-head"><h2>Discovery handover</h2></div><div className="studio-card-body"><p>Assessment: {detail.record.discovery_semantic_handover.status}. Unapproved; consultant review required.</p>{detail.record.discovery_semantic_handover.research.map(g=><p key={g.field}>Research · {g.field}: {g.note}</p>)}{detail.record.discovery_semantic_handover.unresolved.map(g=><p key={g.field}>{g.blocking?"Blocking clarification":"Clarification"} · {g.field}: {g.reason}</p>)}</div></div>}<div className="studio-grid"><div className="studio-card"><div className="studio-card-head"><h2>Brand status</h2></div><div className="studio-card-body"><p className="studio-note">{detail.record.brand_status.startingFromScratch?"Starting from scratch":"Existing brand assets"}</p><div className="studio-list" style={{marginTop:16}}>{detail.record.brand_status.assets.map(asset=><div className="studio-list-row" key={asset.label}><div><strong>{asset.label}</strong>{asset.detail&&<small className="studio-asset-detail">{asset.detail}</small>}{asset.label==="Typography"&&asset.detail&&<div className="studio-font-research">{asset.detail.split("\n").map(line=>line.replace(/^(Primary|Secondary|Headings|Body|Other):\s*/,"").trim()).filter(name=>name&&name.toLowerCase()!=="not sure").map((name,i)=><a key={i} href={"https://www.google.com/search?q="+encodeURIComponent(name+" typeface official foundry font license")} target="_blank" rel="noopener noreferrer">Research {name} ↗</a>)}</div>}{asset.label==="Brand colours"&&asset.detail&&<div className="studio-colour-list">{asset.detail.split(/[,;\s]+/).filter(c=>/^#[0-9a-f]{6}$/i.test(c)).map((c,i)=><span key={i} title={c} style={{background:c}}/>)}</div>}</div><span className="studio-state new">{asset.exists?(asset.approved?"Approved":asset.disposition||"To review"):"Not in place"}</span></div>)}</div></div></div><div className="studio-card"><div className="studio-card-head"><h2>Proposed route</h2></div><div className="studio-card-body"><div className="studio-list">{detail.record.proposed_route.map((step,i)=><div className="studio-list-row" key={i}><strong>{String(i+1).padStart(2,"0")} / {step.label}</strong></div>)}</div><p className="studio-note">{detail.record.route_note}</p></div></div></div>
          <div className="studio-grid"><div className="studio-card"><div className="studio-card-head"><h2>Discovery details</h2></div><div className="studio-card-body studio-list"><div className="studio-list-row"><strong>Question progress</strong><Meter session={detail.session}/></div><div className="studio-list-row"><strong>Creative freedom</strong><small>{detail.record.creative_freedom||"Not chosen"}</small></div><div className="studio-list-row"><strong>Extraction source</strong><small>{detail.session.extractionSource||"rules"}</small></div>{detail.session.llmError&&<div className="studio-answer-extra">Last provider error: {detail.session.llmError}</div>}<div className="studio-list-row"><strong>Identity notes</strong><small>{detail.record.identity||"None supplied"}</small></div><div className="studio-list-row"><strong>Scope notes</strong><small>{detail.record.scope||"None supplied"}</small></div></div></div><div className="studio-card"><div className="studio-card-head"><h2>Research notes</h2></div><div className="studio-card-body">{detail.record.research_flags.length===0?<p>No research flags recorded.</p>:detail.record.research_flags.map((flag,i)=><div className="studio-list-row" key={i}><div><strong>{flag.topic}</strong><small>{flag.note}</small></div></div>)}{detail.record.suggestions.map((item,i)=><p className="studio-answer-extra" key={i}>Unconfirmed suggestion: {item.text}</p>)}</div></div></div>
          <div className="studio-danger"><div><strong>Delete interview</strong><p>This removes the session and its stored answers.</p></div><button disabled={busy} onClick={removeSession}>Delete session</button></div></div>}
        {tab==="answers"&&<div className="studio-card studio-enter"><div className="studio-card-head"><div><h2>Discovery answers</h2><p>Submitted responses, skips and follow-ups. Not an approved brief.</p></div></div>{detail.record.answers.map(item=><article className="studio-answer" key={item.id} ref={item.id===answerId?selectedAnswer:null} tabIndex={-1} data-selected={item.id===answerId}><div className="studio-answer-meta"><span>QUESTION {String(item.id).padStart(2,"0")}</span><span>· {item.source}</span></div><h3>{item.question}</h3><p className="studio-answer-text">{item.answer||item.skip_reason||"No answer yet"}</p>{item.sub_answers&&(item.sub_answers.price||item.sub_answers.channel)&&<p className="studio-note">Price: {item.sub_answers.price||"—"} · Channel: {item.sub_answers.channel||"—"}</p>}{item.follow_ups.map((follow,i)=><div key={i} className="studio-answer-extra">Follow-up: {follow.prompt}<p className="studio-answer-text">{follow.answer}</p></div>)}{item.extracted_fields.length>0&&<p className="studio-note">Extracted: {item.extracted_fields.map(field=>field.label+" "+Math.round(field.confidence*100)+"%").join(" · ")}</p>}{item.missing_fields.length>0&&<p className="studio-note">Still thin: {item.missing_fields.join(", ")}</p>}</article>)}</div>}
        {tab==="review"&&<div className="studio-card studio-enter"><div className="studio-card-head"><div><h2>Review draft</h2><p>Original wording and review wording remain separate. Not final approval.</p></div>{detail.record.review_draft&&<span className="studio-state new">{detail.record.review_draft.items.filter(item=>item.status==="confirmed").length}/{detail.record.review_draft.items.length} confirmed</span>}</div>{!detail.record.review_draft?<Empty title="No draft available" body="Review wording will appear here when available."/>:<>{detail.record.review_draft.stale&&<div className="studio-card-body"><div className="studio-banner error">Source answers changed. Verify this draft against the latest evidence.</div></div>}{detail.record.review_draft.items.length===0&&<Empty title="No review items yet" body="Client answers will populate this view."/>}{detail.record.review_draft.items.map(item=><article className="studio-answer" key={item.key}><div className="studio-answer-meta"><span className={"studio-state "+(item.status==="confirmed"?"done":"new")}>{item.status==="confirmed"?"Confirmed in draft":"Pending"}</span></div><h3>{item.question}</h3><div className="studio-review-pair"><div><small>Original submission</small><p className="studio-answer-text">{item.original}</p></div><div><small>Review wording</small><p className="studio-answer-text">{item.reviewed}</p></div></div></article>)}{detail.record.review_draft.gaps.length>0&&<div className="studio-answer"><h3>Questions to clarify</h3><ul>{detail.record.review_draft.gaps.map((gap,i)=><li key={i}>{gap}</li>)}</ul></div>}</>}</div>}
        {tab==="review"&&<ConsolidatedReview guided={detail.record.discovery_followup} continuation={detail.record.discovery_continuation} research={detail.record.research_flags}/>}
        {tab==="followup"&&<AdminContinuation key={detail.session.id} id={detail.session.id}/>}
        {tab==="files"&&<div className="studio-card studio-enter"><div className="studio-card-head"><h2>Client files</h2></div>{detail.files.length===0?<Empty title="No files attached" body="Client uploads will appear here."/>:<div className="studio-card-body studio-list">{detail.files.map(file=><div className="studio-list-row" key={file.id}><div><strong>{file.filename||file.kind}</strong><small>{file.mime} · {file.assetKey||file.kind}</small></div><a className="studio-action" href={"/api/admin/files/"+encodeURIComponent(file.id)}><Icon name="download"/>Download</a></div>)}</div>}</div>}
      </section>}
      {page==="links"&&<section className="studio-enter" key="links"><div className="studio-heading"><div><span className="studio-kicker">Discovery / Invitations</span><h1>Client links</h1><p>Create a named invitation for one interview. The client can resume from the original browser; sharing the invitation does not grant access to saved answers.</p></div></div><div className="studio-card" style={{marginBottom:16}}><div className="studio-card-head"><h2>Create a link</h2></div><div className="studio-card-body"><form onSubmit={makeLink} className="studio-link-form"><input value={label} onChange={e=>setLabel(e.target.value)} placeholder="Client or project label" aria-label="Client or project label" maxLength={120}/><button className="studio-action primary" disabled={busy}><Icon name="plus"/>Create link</button></form>{copiedUrl&&<div className="studio-answer-extra"><span className="studio-link-url">{copiedUrl}</span><button className="studio-action" type="button" onClick={()=>void copy(copiedUrl,"Link copied.")}><Icon name="copy"/>Copy link</button></div>}</div></div><div className="studio-card"><div className="studio-card-head"><div><h2>Created links</h2><p>{links.length} loaded invitations</p></div></div>{links.length===0?<Empty icon="link" title="No client links yet" body="Create a named invitation above."/>:<div className="studio-card-body studio-list">{links.map(link=><div className="studio-list-row" key={link.code}><div><strong>{link.label||"Untitled link"}</strong><span className="studio-link-url">{linkUrl(link)}</span></div><button className="studio-action" disabled={busy} onClick={()=>void copy(linkUrl(link),"Link copied.")}><Icon name="copy"/>Copy</button></div>)}</div>}</div></section>}
      {page==="system"&&<section className="studio-enter" key="system"><div className="studio-heading"><div><span className="studio-kicker">Workspace / Configuration</span><h1>System status</h1><p>Configuration and the latest recorded extraction. This is not a continuous health monitor.</p></div></div><div className="studio-grid"><div className="studio-card"><div className="studio-card-head"><h2>Configuration</h2></div><div className="studio-card-body studio-list"><div className="studio-list-row"><strong>Admin access</strong><span className="studio-state done">Signed in</span></div><div className="studio-list-row"><strong>AI provider</strong><span className={"studio-state "+(config?.llm?"done":"new")}>{config?.llm?"Configured":"Not configured"}</span></div><div className="studio-list-row"><strong>Environment</strong><small>{config?.clientAva?"Live workspace":"Staging workspace"}</small></div></div></div><div className="studio-card"><div className="studio-card-head"><h2>Latest extraction</h2></div><div className="studio-card-body studio-list"><div className="studio-list-row"><strong>Source</strong><small>{diagnostic?.extractionSource||"None recorded"}</small></div><div className="studio-list-row"><strong>Interview</strong><small>{diagnostic?.name||"—"}</small></div><div className="studio-list-row"><strong>Model error</strong><small>{diagnostic?.llmError||"None recorded"}</small></div></div></div></div></section>}
      {page==="settings"&&<section className="studio-enter admin-settings"><div className="studio-heading"><h1>Settings</h1></div><AdminAISettings/><AdminStudioPayment/></section>}
      {page==="costs"&&<AdminCosts/>}
    </div></main>
  </div>
}
