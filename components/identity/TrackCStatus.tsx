"use client";

import {useEffect,useState} from "react";
import type {ReviewReceipt as Receipt} from "../../src/lib/identity-engine/review-submission";
import ui from "./identity-specimen.module.css";

export async function requestReview(token:string,signal:AbortSignal,body?:string):Promise<Receipt|null>{
  const headers=new Headers();
  if(token)headers.set("Authorization","Bearer "+token);
  if(body)headers.set("Content-Type","application/json");
  const res=await fetch("/api/identity/submission",{method:body?"POST":"GET",headers,body,signal,
    cache:"no-store",credentials:"same-origin",redirect:"error"});
  if(res.status===409)return null;
  if(!res.ok)throw Error("unavailable");
  const result:Receipt=await res.json();
  if(!Number.isSafeInteger(result?.revision)||result.revision<0||
     (result.revision===0||result.superseded?result.proof!==undefined:!result.proof||!/^[a-f0-9]{64}$/.test(result.proof)))
    throw Error("invalid_receipt");
  return result;
}

// The displayed time is a real poll while this view is open. A human
// inspection has no guaranteed completion time.
export function TrackCStatus({token,proof}:{token:string;proof?:string}){
  const [receipt,setReceipt]=useState<Receipt>();
  const [next,setNext]=useState(0),[due,setDue]=useState(false);
  const [follow,setFollow]=useState(false),[failed,setFailed]=useState(false);
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const ctl=new AbortController();
    let timer:number|undefined;
    async function refresh(){
      try{
        const body=follow?JSON.stringify({action:"follow_up",revision:receipt?.revision,proof:receipt?.proof}):undefined;
        const data=await requestReview(token,ctl.signal,body);
        if(ctl.signal.aborted)return;
        if(!data)throw Error("review_changed");
        setReceipt(data);setFailed(false);
        if(data.status==="queued"&&data.nextUpdateAt){
          const now=Date.now(),scheduled=Date.parse(data.nextUpdateAt);
          const delay=scheduled>now?scheduled-now:60_000;
          setNext(now+delay);setDue(scheduled<=now);
          timer=window.setTimeout(()=>void refresh(),delay);
        }
      }catch{if(!ctl.signal.aborted)setFailed(true);}
      finally{if(follow&&!ctl.signal.aborted)setFollow(false);}
    }
    void refresh();
    return ()=>{ctl.abort();window.clearTimeout(timer);};
  },[token,proof,follow,attempt]);
  if(failed)return <div role="status">We couldn’t check the review. <button type="button" onClick={()=>setAttempt(n=>n+1)}>Try again</button></div>;
  if(!receipt?.revision)return null;
  if(receipt.superseded||proof&&receipt.proof!==proof)return <p role="status">Your project changed. Check the latest study before continuing.</p>;
  if(receipt.status==="test_proof")return <p role="status">Your test proof is ready to check.</p>;
  if(receipt.status==="test_blocked")return <p role="status">The artwork failed the file checks. Check the original or choose a different version.</p>;
  if(receipt.testing&&receipt.status==="queued")return <p role="status">Open your study to check this selection.</p>;
  return <div role="status" className={ui.description} data-testid="track-c-status">
    <p>Track C · Version {receipt.revision}</p>
    {receipt.status==="changes_requested"?<>
      <p>Changes requested · {receipt.feedback}</p>
      <p>Update your selection and send the revised proof for a new review.</p>
    </>:receipt.status==="approved"?<p>Your reviewer signed off this version. Open your saved identity to check and approve it.</p>:<>
      <p>Your study is waiting for a human review.</p>
      {!!next&&<p>Next status check while this page is open · <time dateTime={new Date(next).toISOString()}>{new Date(next).toLocaleString()}</time></p>}
      {receipt.followUpAt?<p>Your request for an update is saved with this review.</p>:
        due&&<button type="button" disabled={follow} onClick={()=>setFollow(true)}>Request an update</button>}
    </>}
  </div>;
}
