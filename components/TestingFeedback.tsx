"use client";
import {useEffect,useId,useState} from "react";
import s from "./testing-feedback.module.css";

type Target={token:string;stage:"identity"|"logo"|"studio"|"delivery"|"ava"|"strategy"|"naming";item:string;version:string};
type Rating={score:number;comment:string};
const endpoint="/api/sessions/current/feedback";
const headings={identity:"this choice",logo:"this logo",studio:"this work",delivery:"your final kit",ava:"your brief",strategy:"this direction",naming:"this name"};

export function TestingFeedback(props:Target){
  return <Feedback key={JSON.stringify([props.stage,props.version,props.item])} {...props}/>;
}
function Feedback({token,stage,item,version}:Target){
  const [enabled,setEnabled]=useState(false),[open,setOpen]=useState(false),[saving,setSaving]=useState(false);
  const [score,setScore]=useState(0),[comment,setComment]=useState(""),[error,setError]=useState(false);
  const [saved,setSaved]=useState<Rating|null>(null);
  const id=useId();
  const post=(payload:object,signal?:AbortSignal)=>fetch(endpoint,{method:"POST",credentials:"same-origin",
    cache:"no-store",redirect:"error",headers:{"content-type":"application/json",...(token?{authorization:"Bearer "+token}:{})},
    body:JSON.stringify({stage,item,version,...payload}),signal});
  useEffect(()=>{
    const controller=new AbortController();
    void post({action:"read"},controller.signal).then(async r=>{
      if(!r.ok)return;
      const result=await r.json();
      if(controller.signal.aborted||result.enabled!==true)return;
      setEnabled(true);
      if(result.feedback){setSaved(result.feedback);setScore(result.feedback.score);setComment(result.feedback.comment);}
    }).catch(()=>{});
    return ()=>controller.abort();
  },[token,stage,item,version]);
  if(!enabled)return null;
  async function save(){
    if(!score||saving)return;
    setError(false);setSaving(true);
    try{
      const r=await post({action:"rate",score,comment:comment.trim(),requestId:crypto.randomUUID()},AbortSignal.timeout(12000));
      if(!r.ok||!(await r.json()).saved)throw Error();
      setSaved({score,comment:comment.trim()});setOpen(false);
    }catch{setError(true)}finally{setSaving(false)}
  }
  return <div className={s.block} data-testid="testing-feedback">
    <button type="button" className={s.toggle} aria-expanded={open} aria-controls={id}
      onClick={()=>setOpen(!open)}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M12 2.6l3 6.25 6.8 1-4.94 4.8 1.17 6.75L12 18.2l-6.03 3.2 1.17-6.75-4.94-4.8L9 8.85Z"/></svg>
      <span>{saved&&!open?"Rated "+saved.score+"/10 · Edit feedback":"Rate "+headings[stage]}</span>
      <small>{saved?"Saved":"Optional"}</small>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6"><path d={open?"M3 10l5-5 5 5":"M3 6l5 5 5-5"}/></svg>
    </button>
    <div id={id} hidden={!open} className={s.panel}>
      <div className={s.scores} role="group" aria-label={"Rate "+item+" from 1 to 10"}>
        {Array.from({length:10},(_,i)=><button type="button" key={i} disabled={saving}
          onClick={()=>setScore(i+1)} aria-pressed={score===i+1}>{i+1}</button>)}
      </div>
      <div className={s.scale}><span>Misses the mark</span><span>Love it</span></div>
      <label>What would you change?
        <textarea rows={2} maxLength={1000} disabled={saving} value={comment} onChange={e=>setComment(e.target.value)}
          placeholder="What worked, or what felt off?"/>
      </label>
      <div className={s.saveRow}><small>Only the IMPRINT team sees this.</small>
        <button type="button" disabled={!score||saving} onClick={()=>void save()}>{saving?"Saving…":"Save feedback"}</button>
      </div>
      {error&&<span role="alert">Couldn’t save. Please try again.</span>}
    </div>
  </div>;
}
