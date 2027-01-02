"use client";

import {namingPlan} from "../../src/lib/naming-engine/plan";
import {useEffect,useState} from "react";
import type {NamingView} from "../../src/lib/naming-types";
import ClientLogo,{publicInterview} from "../identity/ClientLogo";
import {LogoHeader,NextArrow} from "../identity/LogoIntroduction";
import NamingStudio from "./NamingStudio";
import KeepExistingName from "./KeepExistingName";
import s from "../identity/client-logo.module.css";

const endpoint="/api/sessions/current/ava/naming";
export default function ClientNaming(){
  const [startingView,setStartingView]=useState<NamingView>();
  const [token,setToken]=useState("");
  const [stage,setStage]=useState<"loading"|"ava"|"naming"|"logo"|"held"|"retry">("loading");
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    const credential=publicInterview();
    setToken(credential);
    setStage("loading");
    void fetch(endpoint,{credentials:"same-origin",cache:"no-store",redirect:"error",signal:controller.signal,
      headers:credential?{authorization:"Bearer "+credential}:{}}).then(async response=>{
      const view=await response.json();
      if(controller.signal.aborted)return;
      setStartingView(response.ok&&view?.rounds?view:undefined);
      setStage(response.status>=500?"retry":!response.ok||!view?.rounds?"ava":
        !view.canGenerate&&!view.progress&&!Object.keys(view.rounds).length&&!view.issue&&!view.recovery?"held":"naming");
    }).catch(()=>{if(!controller.signal.aborted)setStage("retry")});
    return ()=>controller.abort();
  },[refresh]);
  if(stage==="logo")return <ClientLogo token={token} back={()=>{setStage("loading");setRefresh(n=>n+1)}}/>;
  return <div className={s.page}>
    {stage!=="naming"&&<LogoHeader/>}
    {stage==="naming"?<NamingStudio standalone startingView={startingView} endpoint={endpoint} token={token} onLogo={()=>setStage("logo")} onClose={()=>window.location.assign("/")}/>:
    stage==="loading"?<div role="status" className={s.loading}>Opening your naming brief…</div>:
    <section className={s.naming}>
      <div className={s.type} aria-hidden="true">Aa<span>.</span></div>
      <div className={s.introText}>
        <h1>{stage==="held"?"Your name, your choice.":stage==="retry"?"Let’s reconnect.":"Let’s name your brand."}</h1>
        <p>{stage==="held"?"No naming round is available for this project. If you’re keeping your name, you can continue to your logo.":
          stage==="retry"?"We couldn’t open your naming brief. No research has been requested.":
          "Tell Ava what you do and who it’s for. We’ll use your answers to explore "+namingPlan.target+" names, each with its story and pronunciation."}</p>
        {stage==="retry"?<button type="button" className={s.primary} onClick={()=>setRefresh(n=>n+1)}>Try again</button>:
          <a className={s.primary} href={stage==="held"?"/logo":"/"}>{stage==="held"?"Continue to your logo":token?"Resume with Ava":"Start with Ava"}<NextArrow/></a>}
        {(stage==="held"||stage==="retry")&&<KeepExistingName token={token} existingName={startingView?.existingName} onConfirmed={()=>setStage("logo")}/>}
      </div>
    </section>}
  </div>;
}
