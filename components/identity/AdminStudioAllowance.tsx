"use client";

import {useEffect,useState} from "react";
import type {AllowanceRun} from "../../src/lib/studio-live/allowance";
import s from "./admin-identity.module.css";

function Edition({run,url,refresh}:{run:AllowanceRun;url:string;refresh:()=>void}){
  const [amount,setAmount]=useState(1);
  const [busy,setBusy]=useState(false);
  const [problem,setProblem]=useState("");
  const [requestId,setRequestId]=useState("");
  const valid=Number.isInteger(amount)&&amount>0&&amount<=20;
  async function submit(){
    if(!run.eligible||!valid||busy)return;
    setBusy(true);
    setProblem("");
    const key=requestId||crypto.randomUUID();
    setRequestId(key);
    try{
      const result=await fetch(url,{method:"POST",credentials:"same-origin",redirect:"error",cache:"no-store",
        headers:{"content-type":"application/json"},
        body:JSON.stringify({version:run.version,revision:run.revision,requestId:key,amount})});
      if(!result.ok)throw Error("topup");
      refresh();
    }catch{
      setProblem("The top-up could not be confirmed. Check the balance or retry this request.");
    }finally{setBusy(false);}
  }
  return <div className={s.section}>
    <h4>{run.title??"Main edition"} · {run.unlimited?"Client testing · No call limit":run.balance+" generation calls left"}</h4>
    {run.latest&&<p role="status">{run.latest.kind==="topup"?"Top-up":"Restored allowance"} · +{run.latest.amount} · Balance after adjustment {run.latest.balance}</p>}
    {!!run.stages.length&&<details><summary>Provider spend by stage</summary>
      {run.stages.map(item=><p key={item.stage}>{item.stage} · {item.attempts} attempts
        {item.reportedUsd!==null&&" · $"+item.reportedUsd+" reported"}
        {item.unpriced>0&&" · "+item.unpriced+" awaiting cost confirmation"}</p>)}
    </details>}
    {run.eligible&&<form className={s.form} onSubmit={e=>{e.preventDefault();void submit();}}>
      <label>Additional calls<input type="number" min={1} max={20} step={1} required value={amount||""}
        disabled={busy||!!requestId} onChange={e=>setAmount(Number(e.target.value))}/></label>
      <p>This adds generation calls to this edition only. No work starts until the founder continues.</p>
      <button type="submit" disabled={!valid||busy}>{busy?"Saving…":requestId?"Retry top-up":
        valid?`Authorise +${amount} · New balance ${run.balance+amount}`:"Choose 1–20 calls"}</button>
      {problem&&<p role="alert">{problem}</p>}
    </form>}
  </div>;
}

export default function AdminStudioAllowance({sessionId}:{sessionId:string}){
  const url="/api/identity/admin/"+encodeURIComponent(sessionId)+"/allowance";
  const [check,setCheck]=useState(0);
  const [runs,setRuns]=useState<AllowanceRun[]>([]);
  const [failed,setFailed]=useState(false);
  const refresh=()=>setCheck(n=>n+1);
  useEffect(()=>{
    const controller=new AbortController();
    setRuns([]);setFailed(false);
    void fetch(url,{credentials:"same-origin",cache:"no-store",redirect:"error",signal:controller.signal})
      .then(async response=>{
        if(response.status===404||response.status===409)return;
        if(!response.ok)throw Error("studio_allowance");
        const data=await response.json();
        if(!controller.signal.aborted)setRuns(data.runs);
      })
      .catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[url,check]);
  if(!failed&&!runs.length)return null;
  return <section className={s.section}>
    <h3>{runs.some(run=>run.unlimited)?"Studio usage":"Studio allowance"}</h3>
    {failed&&<p role="alert">The Studio balance could not be confirmed.</p>}
    {runs.map(run=><Edition key={run.version} run={run} url={url} refresh={refresh}/>)}
    <button type="button" onClick={refresh}>{runs.some(run=>run.unlimited)?"Refresh usage":"Check balance"}</button>
  </section>;
}
