"use client";
import React,{useEffect,useState} from "react";
import type {TestingInsights} from "../src/lib/testing-insights";

export function AdminTestingInsights({busy}:{busy:boolean}) {
  const [open,setOpen]=useState(false);
  const [report,setReport]=useState<TestingInsights>();
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    setReport(undefined);
    setFailed(false);
    if(!open || busy)return;
    const controller=new AbortController();
    const {signal}=controller;
    void fetch("/api/admin/testing-insights",{credentials:"same-origin",cache:"no-store",signal})
      .then(async res=>{
        if(!res.ok)throw Error();
        const data:TestingInsights=await res.json();
        if(!signal.aborted)setReport(data);
      }).catch(()=>{if(!signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[open,busy]);

  return <details className="studio-card" style={{marginBottom:20}} onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary style={{fontWeight:600,padding:"16px 20px",cursor:"pointer"}}>Testing feedback by stage</summary>
    {open&&<div className="studio-card-body" aria-live="polite">
      {failed?<p>Feedback is unavailable. Refresh to try again.</p>:!report?<p>Loading feedback…</p>:<TestingFeedbackSummary report={report}/>}
    </div>}
  </details>;
}

export function TestingFeedbackSummary({report}:{report:TestingInsights}) {
  return <>
    {report.ratings.length===0?<p>Each stage appears after {report.minimum} interviews have rated it.</p>:
      <div className="studio-list">
        {report.ratings.map(row=><div className="studio-list-row" key={row.stage}>
          <div><strong>{row.stage}</strong><small>{row.sessions} interviews</small></div>
          <div className="studio-inline">
            {row.review&&<span className="studio-state">Review</span>}
            <strong>{row.average.toFixed(1)}/10</strong>
          </div>
        </div>)}
      </div>}
    {report.searches.length>0&&<>
      <h3>Searches to review</h3>
      {report.searches.map(row=><p key={row.engine}>{row.engine} had a failed or unavailable search in {row.sessions} interviews, including searches that may have worked later.</p>)}
    </>}
    <p className="studio-note">Only groups of {report.minimum} or more interviews with current consent appear. Each interview counts equally. We use the latest score for each item and version.</p>
    <p className="studio-note">Review means at least {report.minimum} interviews averaged below {report.below}/10 at that stage. Feedback never changes the engines automatically.</p>
  </>;
}
