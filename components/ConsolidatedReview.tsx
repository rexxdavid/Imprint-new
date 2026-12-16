"use client";
import type {Gap} from "../src/lib/followup";
export type ReviewSection={revision:number;state:string;stale?:boolean;turns:{field:string;question:string;answer:string;deferred:boolean;source?:string}[];assessment?:Gap[]|null;questions?:{field:string;question:string}[];skipped?:string[];assessment_state?:string};
const label=(s:string)=>s.replace(/([A-Z])/g," $1").replace(/_/g," ").replace(/^./,c=>c.toUpperCase());
export function ConsolidatedReview({guided,continuation,research}:{guided?:ReviewSection|null;continuation?:ReviewSection|null;research:{topic:string;note:string}[]}){
 return <div className="studio-card studio-enter" style={{marginTop:16}}>
 <div className="studio-card-head"><div><h2>Consolidated discovery evidence</h2><p>Unapproved · original answers remain unchanged. The draft above does not automatically incorporate new replies.</p></div></div>
 {!guided&&!continuation&&<div className="studio-card-body"><p>No additional follow-up has been saved yet.</p></div>}
 {([{title:"Self-guided clarification",section:guided},{title:"Consultant-approved continuation",section:continuation}]).map(({title,section})=>section&&<section className="studio-answer" key={title}>
 <h3>{title}</h3><p>Revision {section.revision} · {label(section.state)}</p>
 {section.stale&&<div className="studio-banner error">Historical assessment: original evidence changed. Do not rely on these conclusions without rechecking.</div>}
 {section.turns.map((t,i)=><article className="studio-answer-extra" key={i}><small>{label(t.field)} · {t.source||"Unknown source"}</small><h4>{t.question}</h4><p className="studio-answer-text">{t.deferred?"Deferred by client":t.answer}</p></article>)}
 {section.skipped?.length? <p>AI-proposed skips (not separate client answers): {section.skipped.map(label).join(", ")}</p>:null}
 {section.questions?.filter(q=>!section.turns.some(t=>t.field===q.field)&&!section.skipped?.includes(q.field)).map(q=><div className="studio-answer-extra" key={q.field}><small>Pending approved question</small><p>{q.question}</p></div>)}
 <h4>Unresolved clarification</h4>
 {!section.assessment?.length?<p>No validated assessment available. Consultant must verify coverage.</p>:section.assessment.filter(g=>g.owner==="client").map(g=><div className="studio-answer-extra" key={g.field}><strong>{label(g.field)} · {label(g.status)}{g.blocking?" · Blocking":""}</strong><p>{g.reason}</p><small>Evidence: {g.evidenceIds.join(", ")||"None"}</small></div>)}
 <h4>Research proposals</h4>{section.assessment?.filter(g=>g.owner==="research").map(g=><div className="studio-answer-extra" key={g.field}><strong>{label(g.field)}</strong><p>{g.reason}</p><small>Evidence: {g.evidenceIds.join(", ")||"None"}</small></div>)}
 <details><summary>Full AI assessment (unverified)</summary>{section.assessment?.map(g=><p key={g.field}>{label(g.field)} · {label(g.status)} — {g.reason} (Evidence: {g.evidenceIds.join(", ")||"None"})</p>)}</details>
 </section>)}
 <section className="studio-answer"><h3>Original discovery research flags</h3>{research.length?research.map((r,i)=><p key={i}><strong>{r.topic}:</strong> {r.note}</p>):<p>No original research flags recorded.</p>}<p>Research proposals are not completed research. Review contradictions and outstanding evidence before approving any brief.</p></section></div>;
}
