"use client";
import {useEffect,useState} from "react";
import type {OperatorStep} from "../src/lib/studio-operator-status";
export function StudioProgressStatus({token,revision}:{token?:string;revision?:number}){
 const [steps,setSteps]=useState<OperatorStep[]>(),[attempt,setAttempt]=useState(0),[error,setError]=useState(false);
 useEffect(()=>{const ctl=new AbortController();setError(false);void fetch("/api/studio/status",{headers:token?{authorization:"Bearer "+token}:{},credentials:"same-origin",cache:"no-store",signal:ctl.signal}).then(async r=>{if(!r.ok)throw Error();const d=await r.json();if(!ctl.signal.aborted)setSteps(d.steps);}).catch(()=>{if(!ctl.signal.aborted)setError(true);});return()=>ctl.abort();},[token,revision,attempt]);
 return <details className="studio-progress-status" style={{margin:"16px 0",padding:"14px",border:"1px solid currentColor",borderRadius:8}}><summary>Project review status</summary>{error?<p role="status">We couldn’t load your current review status.</p>:!steps?<p role="status">Checking your project…</p>:<ol>{steps.map(s=><li key={s.key} style={{margin:"12px 0"}}><strong>{s.label} · {s.status.replace("_"," ")}</strong><p>{s.detail}</p>{s.status==="waiting"&&<small>Next action: {s.owner}</small>}</li>)}</ol>}<button type="button" onClick={()=>setAttempt(n=>n+1)}>Refresh status</button></details>;
}
