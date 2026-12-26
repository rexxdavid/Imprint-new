"use client";
import {useEffect,useRef,useState} from "react";
import {playSpoken,stopSpeaking,watchSpeaking,startCapture,inputMethod,type Capture} from "./voice";
import type {Gap} from "../src/lib/followup";
type Session={state:string;revision:number;next:Gap|null;turns:{field:string;question:string;answer:string;deferred:boolean}[];unresolved:Gap[];research:Gap[]};
export function FollowupPanel({token,mode,onChanged}:{token:string;mode:"write"|"voice";onChanged:()=>void}){
 const [session,setSession]=useState<Session|null>(null),[busy,setBusy]=useState(false),[consent,setConsent]=useState(false),[text,setText]=useState(""),[status,setStatus]=useState(""),[voice,setVoice]=useState(mode==="voice"),[speaking,setSpeaking]=useState(false),[recording,setRecording]=useState(false),[ready,setReady]=useState(false),[transcribing,setTranscribing]=useState(false);
 const lock=useRef(false),capture=useRef<Capture|null>(null),epoch=useRef(0),transcript=useRef("");
 useEffect(()=>{const unwatch=watchSpeaking(setSpeaking);return()=>{unwatch();epoch.current++;capture.current?.cancel();stopSpeaking();};},[]);
 async function request(body?:Record<string,unknown>){
  if(lock.current)return;
  lock.current=true;setBusy(true);setStatus("");
  try{
   const response=await fetch("/api/sessions/current/followup",{method:body?"POST":"GET",credentials:"include",cache:"no-store",headers:{...(token?{authorization:"Bearer "+token}:{}),...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
   const result=await response.json();
   if(!response.ok)throw Error(result.error||"Follow-up could not load.");
   const next=result.session as Session;setSession(next);
   if(body){setText("");transcript.current="";onChanged();if(voice&&next.next?.question)void playSpoken([next.next.question],setStatus);}
  }catch(e){setStatus(e instanceof Error?e.message:"Please try again.");}
  finally{lock.current=false;setBusy(false);}
 }
 function cancelMic(){epoch.current++;capture.current?.cancel();capture.current=null;setRecording(false);setReady(false);setTranscribing(false);}
 async function mic(){
  if(recording||busy||speaking)return;
  const id=++epoch.current;setRecording(true);setReady(false);
  try{const cap=await startCapture({onStatus:s=>{if(id===epoch.current)setStatus(s);},onText:()=>{}});
   if(id!==epoch.current){cap.cancel();return;}capture.current=cap;setReady(true);
  }catch{if(id===epoch.current){cancelMic();setStatus("Microphone unavailable. You can type instead.");}}
 }
 async function finishMic(){
  const cap=capture.current;if(!cap||transcribing)return;
  const id=epoch.current;setTranscribing(true);setReady(false);
  try{const result=await cap.stop();if(id===epoch.current&&result.text){transcript.current=result.text;setText(result.text);}}
  catch{if(id===epoch.current)setStatus("Could not transcribe. Type your answer or try again.");}
  finally{if(id===epoch.current){capture.current=null;setRecording(false);setTranscribing(false);}}
 }
 const locked=busy||speaking||recording||transcribing;
 return <section className="route" aria-label="Personalised discovery follow-up">
  <strong>A few details to make your brand clearer</strong>
  <p>Continue with personalised questions. Your original answers stay unchanged.</p>
  {!session&&<button type="button" disabled={busy} onClick={()=>void request()}>Open follow-up</button>}
  {session?.state==="not_started"&&<>
   <p>With your permission, IMPRINT uses its configured AI service to analyse your submitted discovery text and ask relevant questions. Do not include confidential or sensitive personal details. Voice input is reviewed as text before submission.</p>
   <label><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I agree to this follow-up analysis.</label>
   <button type="button" disabled={!consent||busy} onClick={()=>void request({action:"start",revision:0,consent:true})}>Start personalised follow-up</button>
  </>}
  {session?.turns.map((t,i)=><div key={i} className="review-notes"><strong>{t.question}</strong><div className="bub">{t.deferred?"Deferred for consultant":t.answer}</div></div>)}
  {session?.state==="active"&&session.next&&<>
    <p className="muted">Follow-up {session.turns.length+1} · up to six questions</p>
    <div className="bub">{session.next.question}</div>
    <div className="actions">
      <label><input type="checkbox" checked={voice} disabled={recording||transcribing} onChange={e=>{setVoice(e.target.checked);if(!e.target.checked)stopSpeaking();}}/> Ava voice</label>
      {voice&&(speaking?<button type="button" onClick={stopSpeaking}>Skip audio</button>:<button type="button" disabled={locked} onClick={()=>void playSpoken([session.next!.question!],setStatus)}>Hear Ava</button>)}
      {recording?<><button type="button" disabled={!ready||transcribing} onClick={()=>void finishMic()}>{transcribing?"Transcribing…":"Stop recording"}</button><button type="button" onClick={cancelMic}>Cancel mic</button></>:<button type="button" disabled={locked||inputMethod()==="typing"} onClick={()=>void mic()}>Speak my answer</button>}
    </div>
    <textarea aria-label="Your follow-up answer" value={text} disabled={busy||recording||transcribing} onChange={e=>setText(e.target.value)} placeholder="Type or review your spoken answer."/>
    <div className="actions"><button type="button" className="primary" disabled={locked||!text.trim()} onClick={()=>void request({action:"answer",revision:session.revision,field:session.next!.field,text,source:transcript.current?(text===transcript.current?"voice":"voice + edited"):"typed"})}>Send answer</button>
    <button type="button" disabled={locked} onClick={()=>void request({action:"answer",revision:session.revision,field:session.next!.field,defer:true})}>Skip for now</button></div>
  </>}
  {session?.state==="assessment_unavailable"&&<><p>Assessment is unavailable. Any saved answers remain intact. Retry or contact your consultant.</p><button type="button" disabled={busy} onClick={()=>void request({action:"retry",revision:session.revision})}>Retry assessment</button></>}
  {session?.state==="stale"&&<><p>Your original discovery changed. Earlier follow-up history remains archived. Reassess the updated answers before continuing.</p><label><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I consent to AI reassessment of my updated answers.</label><button type="button" disabled={!consent||busy} onClick={()=>void request({action:"restart",revision:session.revision,consent:true})}>Reassess updated discovery</button></>}
  {session?.state==="review"&&<p>Your follow-up is saved for consultant review. {session.unresolved.length?"Some details still need clarification. ":""}This does not approve your brand brief.</p>}
  {session&&<button type="button" disabled={locked} onClick={()=>void request()}>Reload saved follow-up</button>}
  <p role="status" aria-live="polite">{busy?"Saving and checking your answers…":status}</p>
 </section>;
}
