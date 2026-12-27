"use client";
import {useEffect,useRef,useState} from "react";
import {playSpoken,stopSpeaking,watchSpeaking,startCapture,inputMethod,type Capture} from "./voice";
import {ImprintMark} from "./ImprintMark";
type Question={field:string;question:string};
type View={revision:number;turns:(Question&{answer:string;deferred:boolean})[];next:Question|null;state:string;total:number;adaptive:boolean;skipped:string[];assessmentState:string};
export function ContinuationInterview(){
 const [view,setView]=useState<View|null>(null),[code,setCode]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[text,setText]=useState(""),[voice,setVoice]=useState(true),[consent,setConsent]=useState(false),[speaking,setSpeaking]=useState(false),[recording,setRecording]=useState(false),[ready,setReady]=useState(false),[transcribing,setTranscribing]=useState(false);
 const lock=useRef(false),cap=useRef<Capture|null>(null),epoch=useRef(0),raw=useRef("");
 async function request(path:string,body?:unknown){
 const res=await fetch("/api/continuation/"+path,{method:body?"POST":"GET",credentials:"same-origin",cache:"no-store",headers:body?{"content-type":"application/json"}:undefined,body:body?JSON.stringify(body):undefined});
 const data=await res.json();if(!res.ok)throw Error(data.error||"Could not continue.");return data;
 }
 useEffect(()=>{const fragment=window.location.hash.slice(1);if(/^[a-f0-9]{64}$/.test(fragment)){setCode(fragment);window.history.replaceState(null,"",window.location.pathname);}else void request("current").then(d=>setView(d.session)).catch(()=>setMessage("Open the invitation supplied by your consultant."));const unwatch=watchSpeaking(setSpeaking);return()=>{unwatch();epoch.current++;cap.current?.cancel();stopSpeaking();};},[]);
 async function run(action:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMessage("");try{await action();}catch(e){setMessage(e instanceof Error?e.message:"Please try again.");}finally{lock.current=false;setBusy(false);}}
 async function claim(){await request("claim",{code});setCode("");const d=await request("current");setView(d.session);if(voice&&d.session.next)void playSpoken([d.session.next.question],setMessage);}
 async function submit(defer:boolean){if(!view?.next)return;const d=await request("current",{revision:view.revision,field:view.next.field,text,defer,consent,source:raw.current?(raw.current===text?"voice":"voice + edited"):"typed"});setView(d.session);setText("");raw.current="";if(voice&&d.session.next)void playSpoken([d.session.next.question],setMessage);}
 function cancel(){epoch.current++;cap.current?.cancel();cap.current=null;setRecording(false);setReady(false);setTranscribing(false);}
 async function mic(){const id=++epoch.current;setRecording(true);try{const c=await startCapture({onStatus:s=>{if(epoch.current===id)setMessage(s);},onText:()=>{}});if(epoch.current!==id){c.cancel();return;}cap.current=c;setReady(true);}catch{if(epoch.current===id){cancel();setMessage("Microphone unavailable. Type instead.");}}}
 async function finish(){if(!cap.current)return;const id=epoch.current;setTranscribing(true);setReady(false);try{const r=await cap.current.stop();if(id===epoch.current&&r.text){setText(r.text);raw.current=r.text;}}catch{setMessage("Could not transcribe. Try again or type.");}finally{if(id===epoch.current){cap.current=null;setRecording(false);setTranscribing(false);}}}
 const locked=busy||speaking||recording||transcribing;
 return <>
 <header className="client-header"><div className="imprint-brand-lockup"><ImprintMark decorative/><span className="wordmark">imprint.</span></div>
 <span className="client-stage">Follow-up</span></header>
 <main className="client-followup"><h1>Let's make your brand clearer.</h1><p>Ava has a few questions from your consultant. Your original discovery stays unchanged.</p>
 {!view&&code&&<button className="primary" disabled={busy} onClick={()=>void run(claim)}>Open my follow-up</button>}
 {view && view.turns.length > 0 && <details open={!view.next}>
 <summary>Earlier answers ({view.turns.length})</summary>
 {view.turns.map((t,i)=><div className="route" key={i}><strong>{t.question}</strong><p>{t.deferred?"Deferred":t.answer}</p></div>)}
 </details>}
 {view?.state==="active"&&view.next&&<section className="route"><p>Question {view.turns.length+1} · up to {view.total} approved questions</p>{view.skipped.length>0&&<p>Some questions were covered by your earlier replies.</p>}{view.adaptive&&<label><input type="checkbox" checked={consent} disabled={locked} onChange={e=>setConsent(e.target.checked)}/> Allow IMPRINT’s configured AI service to analyse my discovery text and replies to avoid unnecessary questions. Optional; you can continue without it. Do not include sensitive personal information.</label>}{view.assessmentState==="unavailable"&&<p>Adaptive assessment is unavailable. Your answer is saved; we will continue with approved questions.</p>}<h2>{view.next.question}</h2><div className="actions"><label><input type="checkbox" checked={voice} onChange={e=>{setVoice(e.target.checked);if(!e.target.checked)stopSpeaking();}}/> Ava voice</label>{voice&&(speaking?<button onClick={stopSpeaking}>Skip audio</button>:<button disabled={locked} onClick={()=>void playSpoken([view.next!.question],setMessage)}>Hear Ava</button>)}{recording?<><button disabled={!ready||transcribing} onClick={()=>void finish()}>Stop recording</button><button onClick={cancel}>Cancel mic</button></>:<button disabled={locked||inputMethod()==="typing"} onClick={()=>void mic()}>Speak my answer</button>}</div><textarea aria-label="Your answer" value={text} disabled={busy||recording} onChange={e=>setText(e.target.value)}/><div className="actions"><button className="primary" disabled={locked||!text.trim()} onClick={()=>void run(()=>submit(false))}>Send answer</button><button disabled={locked} onClick={()=>void run(()=>submit(true))}>Skip for now</button></div></section>}
 {view?.state==="review"&&<p>Thank you. Your follow-up answers are saved for consultant review. Your brand brief is not yet approved.</p>}
 {view?.state==="stale"&&<p>Your original discovery has changed. Contact your consultant to review the next steps.</p>}
 {view&&<button disabled={locked} onClick={()=>void run(async()=>setView((await request("current")).session))}>Reload saved answers</button>}<p role="status" aria-live="polite">{busy?"Saving…":message}</p></main></>;
}
