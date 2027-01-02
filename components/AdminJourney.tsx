"use client";

import {useEffect,useId,useRef,useState} from "react";
import s from "./admin-journey.module.css";

type Section={title:string;lines:string[]};
type Report={generatedAt:string;sections:Section[];images:{url:string;label:string}[]};

function validReport(value:Report):boolean {
  return typeof value?.generatedAt==="string"&&Number.isFinite(Date.parse(value.generatedAt))&&
    Array.isArray(value.sections)&&value.sections.every(section=>typeof section?.title==="string"&&
      Array.isArray(section.lines)&&section.lines.every(line=>typeof line==="string"))&&
    Array.isArray(value.images)&&value.images.every(image=>typeof image?.url==="string"&&typeof image.label==="string");
}

function Lines({section}:{section:Section}){
  return section.lines.length?<ul className={s.lines}>
    {section.lines.map((line,index)=><li key={index}>{line}</li>)}
  </ul>:<p className={s.empty}>No entries yet.</p>;
}

function Artwork({url,label,endpoint}:{url:string;label:string;endpoint:string}){
  const [failed,setFailed]=useState(false);
  const prefix=endpoint+"?image=";
  const allowed=url.startsWith(prefix)&&url.length>prefix.length&&!/[&#\s]/.test(url);
  return <figure>
    {allowed&&!failed?<a href={url} target="_blank" rel="noopener noreferrer" aria-label={"Open "+label}>
      <img src={url} alt={label} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>
    </a>:<p>Image unavailable. Refresh the report to check access.</p>}
    <figcaption>{label}</figcaption>
  </figure>;
}

export default function AdminJourney({sessionId}:{sessionId:string}){
  const endpoint="/api/admin/sessions/"+encodeURIComponent(sessionId)+"/journey";
  const [report,setReport]=useState<Report>();
  const [filter,setFilter]=useState("");
  const [visible,setVisible]=useState(false),[gallery,setGallery]=useState(false);
  const [pending,setPending]=useState<"read"|"download"|null>(null),[error,setError]=useState("");
  const active=useRef<AbortController|null>(null);
  const id=useId();
  useEffect(()=>()=>active.current?.abort(),[]);

  async function load(action:"read"|"download"){
    if(active.current)return;
    const controller=new AbortController();
    active.current=controller;
    setPending(action);setError("");
    if(action==="read")setVisible(true);
    try{
      const response=await fetch(endpoint+(action==="download"?"?format=md":""),{
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]),
        credentials:"same-origin",redirect:"error",cache:"no-store"
      });
      if(!response.ok){
        if(response.status===401||response.status===403||response.status===404){
          setReport(undefined);setGallery(false);
          setError(response.status===404?"This interview is no longer available.":response.status===403?
            "This report requires current consent and admin access.":"Sign in to admin again to open this private report.");
          return;
        }
        throw Error();
      }
      if(action==="download"){
        const file=await response.blob();
        if(!file.size||/text\/html|application\/json/i.test(file.type))throw Error();
        if(controller.signal.aborted)return;
        const link=document.createElement("a");
        const name=response.headers.get("content-disposition")?.match(/filename="?([\w.-]+\.md)"?/i)?.[1];
        link.download=name??"IMPRINT-journey.md";
        link.href=URL.createObjectURL(file);
        link.click();
        window.setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      }else{
        const data:Report=await response.json();
        if(!validReport(data))throw Error();
        if(!controller.signal.aborted){setReport(data);setGallery(false);}
      }
    }catch{
      if(!controller.signal.aborted)setError(action==="download"?"The download failed. Try again.":"Couldn’t refresh this report. Try again.");
    }finally{
      if(!controller.signal.aborted)setPending(null);
      active.current=null;
    }
  }

  return <section className={s.journey} aria-labelledby={id+"-title"} data-testid="admin-journey">
    <div className={s.heading}>
      <div><h2 id={id+"-title"}>Client journey</h2>
        <p>{report&&visible?<time dateTime={report.generatedAt}>Report generated {new Date(report.generatedAt).toLocaleString()}</time>:
          "Private report of decisions, feedback and artwork."}</p></div>
      <div className={s.actions}>
        <button type="button" disabled={!!pending} className={s.primary} aria-expanded={visible} aria-controls={id}
          onClick={()=>{
            if(!visible)return void load("read");
            setVisible(false);setGallery(false);setReport(undefined);setError("");setFilter("");
          }}>
          {pending==="read"?"Loading…":visible?"Close report":"View report"}
        </button>
        {visible&&<button type="button" disabled={!!pending} onClick={()=>void load("read")}>Refresh</button>}
        <button type="button" disabled={!!pending} onClick={()=>void load("download")}>
          {pending==="download"?"Downloading…":"Download Markdown"}
        </button>
      </div>
    </div>
    {error&&<p className={s.issue} role="alert">{error}</p>}
    <div id={id} aria-busy={pending==="read"} hidden={!visible}>
      {visible&&report&&<>
        <label className={s.search}>Find a decision, answer or reference
          <input type="search" placeholder="Search this journey" autoComplete="off" value={filter}
            onChange={e=>setFilter(e.target.value)} maxLength={160}/>
        </label>
        {filter.trim()?<Matches sections={report.sections} filter={filter}/>:<>
        <div className={s.summary}>
          {report.sections.slice(0,2).map((section,i)=><article key={i}>
            <h3>{section.title}</h3><Lines section={section}/>
          </article>)}
        </div>
        {report.sections.slice(2).map((section,i)=><details key={i}>
          <summary>{section.title}</summary><Lines section={section}/>
        </details>)}
        {report.images.length>0&&<details key={report.generatedAt} onToggle={e=>setGallery(e.currentTarget.open)}>
          <summary>Artwork ({report.images.length})</summary>
          {gallery&&<div className={s.gallery}>{report.images.map((image,i)=>
            <Artwork key={i} {...image} endpoint={endpoint}/>)}</div>}
        </details>}
        {!report.images.length&&!report.sections.length&&<p className={s.empty}>No journey entries yet.</p>}
        </>}
      </>}
    </div>
  </section>;
}

const normal=(v:string)=>v.normalize("NFKD").toLowerCase().replace(/\p{M}/gu,"");
function Matches({sections,filter}:{sections:Section[];filter:string}){
  const words=normal(filter).trim().split(/\s+/u);
  const results=sections.map(({title,lines})=>({title,lines:lines.filter(line=>{
    const source=normal(title+" "+line);
    return words.every(word=>source.includes(word));
  })})).filter(s=>s.lines.length);
  return <>
    <p role="status">{results.length?results.reduce((n,s)=>n+s.lines.length,0)+" matching entries":"No matches in this journey."}</p>
    {results.map((s,i)=><details open key={i}><summary>{s.title}</summary><Lines section={s}/></details>)}
  </>;
}
