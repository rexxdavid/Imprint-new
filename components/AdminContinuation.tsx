"use client";
import {useEffect,useRef,useState} from "react";
import {TOPICS,type Gap} from "../src/lib/followup";
import {publicClientLink} from "../src/lib/public-client-links";
type Q={field:string;question:string};
type RecordView={questions:Q[];turns:(Q&{answer:string;deferred:boolean})[];claimed_at:string|null;expires_at:string;access_expires_at:string|null};
type Assessment={gaps:Gap[]|null;provider:string;evidenceHash:string;approved:false};
const label=(s:string)=>s.replace(/([A-Z])/g," $1").replace(/^./,c=>c.toUpperCase());
export function AdminContinuation({id}:{id:string}){
 const [questions,setQuestions]=useState<Q[]>([]),[record,setRecord]=useState<RecordView|null>(null),[assessment,setAssessment]=useState<Assessment|null>(null),[consent,setConsent]=useState(false),[adaptive,setAdaptive]=useState(false),[url,setUrl]=useState(""),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false);
 const lock=useRef(false);
 const base="/api/admin/sessions/"+encodeURIComponent(id),endpoint=base+"/continuation";
 async function request(path:string,method="GET",body?:unknown){
  const r=await fetch(path,{method,credentials:"same-origin",cache:"no-store",headers:body!==undefined?{"content-type":"application/json"}:undefined,body:body!==undefined?JSON.stringify(body):undefined});
  const d=await r.json();if(!r.ok)throw Error(d.error||"Request failed.");return d;
 }
 async function load(){const d=await request(endpoint);setRecord(d.record);setLoaded(true);}
 useEffect(()=>{let active=true;request(endpoint).then(d=>{if(active){setRecord(d.record);setLoaded(true);}}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[id]);
 async function run(action:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setError("");setNotice("");try{await action();}catch(e){setError(e instanceof Error?e.message:"Request failed.");}finally{lock.current=false;setBusy(false);}}
 async function generate(){
  if(!consent||record)return;
  const d=await request(base+"/followup-assessment","POST",{consentConfirmed:true});
  const a=d.assessment as Assessment;
  if(!a.gaps){setNotice("AI assessment unavailable. Existing question drafts are unchanged. You may prepare questions manually.");return;}
  setAssessment(a);
  setNotice("Assessment generated. Select useful questions below; nothing has been approved or sent.");
 }
 function select(g:Gap){if(!g.question||g.owner!=="client")return;setQuestions(old=>old.some(q=>q.field===g.field)?old:old.length>=6?old:[...old,{field:g.field,question:g.question!}]);}
 function selectSuggested(){if(!assessment?.gaps)return;setQuestions(old=>{const merged=[...old];const ranked=assessment.gaps!.filter(g=>g.owner==="client"&&g.question&&!merged.some(q=>q.field===g.field)).sort((a,b)=>Number(b.blocking)-Number(a.blocking)||a.priority-b.priority||a.questionId-b.questionId);for(const g of ranked){if(merged.length>=6)break;merged.push({field:g.field,question:g.question!});}return merged;});}
 async function create(){const d=await request(endpoint,"POST",{questions,evidenceHash:assessment?.evidenceHash,adaptive:adaptive&&consent});setUrl(publicClientLink(d.link.path));await load();setNotice("Invitation created. Copy the link and share it privately with the intended client.");}
 async function revoke(){if(!window.confirm("Revoke this invitation and any active continuation access? Saved answers will be retained."))return;await request(endpoint,"DELETE");setUrl("");await load();setNotice("Continuation access revoked. Answers retained.");}
 const selected=questions.map(q=>q.field),valid=questions.length>0&&questions.length<=6&&questions.every(q=>q.question.trim())&&new Set(selected).size===questions.length;
 return <div className="studio-card"><div className="studio-card-head"><div><h2>Discovery follow-up</h2><p>Evidence-based clarification, consultant approval and client continuation.</p></div></div><div className="studio-card-body">
 {!loaded&&<p>Load the saved continuation before editing.</p>}
 {loaded&&!record&&<>
 <section className="studio-answer"><h3>1. Assess discovery</h3><p>AI suggestions are not confirmed client facts. Verify the original answers before approval. Only use AI when documented client permission and provider privacy requirements are satisfied.</p>
 <label><input type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/> Documented client permission for AI analysis confirmed</label>
 <button className="studio-action primary" disabled={busy||!consent} onClick={()=>void run(generate)}>{busy?"Working…":"Generate AI assessment"}</button></section>
 {assessment?.gaps&&<section className="studio-answer"><h3>2. Review assessment</h3><p>Provider: {assessment.provider}. Proposals only; review the evidence in the Answers tab.</p><button className="studio-action" disabled={busy||questions.length>=6} onClick={selectSuggested}>Add highest-priority questions</button>
 {assessment.gaps.filter(g=>g.owner==="client"&&g.question).map(g=><article className="studio-answer-extra" key={g.field}><strong>{label(g.field)} · {label(g.status)}{g.blocking?" · Blocking":""}</strong><p>{g.reason}</p><small>Evidence references: {g.evidenceIds.join(", ")||"No submitted evidence"}</small><p>{g.question}</p><button className="studio-action" disabled={busy||selected.includes(g.field)||questions.length>=6} onClick={()=>select(g)}>{selected.includes(g.field)?"Selected":"Add question"}</button></article>)}
 <h4>Research queue</h4>{assessment.gaps.filter(g=>g.owner==="research").map(g=><p key={g.field}><strong>{label(g.field)}:</strong> {g.reason}</p>)}
 <details><summary>All assessed fields</summary>{assessment.gaps.map(g=><p key={g.field}>{label(g.field)} — {label(g.status)}. {g.reason} ({g.evidenceIds.join(", ")||"No evidence"})</p>)}</details></section>}
 <section className="studio-answer"><h3>3. Approve client questions ({questions.length}/6)</h3><p>Edit, add or remove questions. Approval here authorizes only the selected question queue, not the brand brief.</p>
 {questions.map((q,i)=><div className="studio-answer-extra" key={i}><label>Topic<select disabled={busy} value={q.field} onChange={e=>setQuestions(old=>old.map((x,j)=>j===i?{...x,field:e.target.value}:x))}>{Object.keys(TOPICS).filter(x=>x!=="competitors"&&(x===q.field||!selected.includes(x))).map(x=><option value={x} key={x}>{label(x)}</option>)}</select></label><label>Question<textarea disabled={busy} maxLength={450} value={q.question} onChange={e=>setQuestions(old=>old.map((x,j)=>j===i?{...x,question:e.target.value}:x))}/></label><button disabled={busy} onClick={()=>setQuestions(old=>old.filter((_,j)=>i!==j))}>Remove</button></div>)}
 <button disabled={busy||questions.length>=6} onClick={()=>setQuestions(old=>[...old,{field:Object.keys(TOPICS).find(x=>x!=="competitors"&&!old.some(q=>q.field===x))||"offer",question:""}])}>Add manual question</button>
 <label><input type="checkbox" checked={adaptive&&consent} disabled={busy||!consent} onChange={e=>setAdaptive(e.target.checked)}/> Allow adaptive skipping after client consent (AI-enabled environments only)</label><button className="studio-action primary" disabled={busy||!valid} onClick={()=>void run(create)}>Approve questions and create link</button></section></>}
 {url&&<div className="studio-answer-extra"><p>Copy this private link now. It is shown only once.</p><input aria-label="Continuation link" readOnly value={url}/><button onClick={()=>void navigator.clipboard.writeText(url).catch(()=>setError("Select and copy the link manually."))}>Copy link</button></div>}
 {record&&<section className="studio-answer"><h3>Saved continuation</h3><p>{record.claimed_at?"Invitation claimed":"Awaiting client"} · {record.turns.length}/{record.questions.length} responses</p>{record.questions.map((q,i)=><article className="studio-answer-extra" key={i}><strong>{q.question}</strong><p>{record.turns[i]?.deferred?"Deferred":record.turns[i]?.answer??"Pending"}</p></article>)}<button disabled={busy} onClick={()=>void run(revoke)}>Revoke access</button></section>}
 <button disabled={busy} onClick={()=>void run(load)}>Refresh saved continuation</button><p role="status">{notice}</p>{error&&<p role="alert">{error}</p>}</div></div>;
}
