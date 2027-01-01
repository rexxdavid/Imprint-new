"use client";

import {useId,useState} from "react";
import type {NamingView} from "../../src/lib/naming-types";

// Opening this form neither starts Naming nor spends anything. Confirmation
// persists an explicit choice against the current interview revision.
export default function KeepExistingName({token,existingName,onConfirmed}:{
  token?:string;existingName?:NamingView["existingName"];onConfirmed?:()=>void;
}){
  const id=useId();
  const [name,setName]=useState(existingName?.name??"");
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  if(!existingName)return <p><a href="/">Keep my existing name →</a></p>;
  if(existingName.confirmed)return <p><button type="button" onClick={()=>onConfirmed?.()}>Continue with {existingName.name} →</button></p>;
  async function confirm(){
    setBusy(true);setError("");
    try{
      const response=await fetch("/api/identity/confirm-name",{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",
        headers:{"content-type":"application/json",...(token?{authorization:"Bearer "+token}:{})},
        body:JSON.stringify({action:"keep",name:name.normalize("NFC").trim(),approval:true,revision:existingName!.interviewRevision})});
      const result=await response.json();
      if(response.ok&&result.confirmed===true){if(onConfirmed)onConfirmed();else window.location.assign("/logo");return;}
      setError(result.error==="invalid_name"?"Enter the exact brand name, without links or instructions.":
        result.error==="stale_revision"?"Your review changed. Refresh this page before confirming your name.":
        "Your name was not saved. Check your connection and try again.");
    }catch{setError("Your name was not saved. Check your connection and try again.");}
    finally{setBusy(false);}
  }
  return <details data-testid="naming-keep-existing-name">
    <summary>Keep my existing name</summary>
    <form onSubmit={event=>{event.preventDefault();void confirm();}}>
      <p>You can keep your name even if an exploration did not finish. Confirm the spelling you want to carry into your identity.</p>
      <label htmlFor={id}>Brand name</label>{" "}
      <input id={id} required autoComplete="off" maxLength={48} value={name} disabled={busy}
        onChange={event=>{setName(event.target.value);setError("");}}/>{" "}
      <button type="submit" disabled={busy||!name.trim()}>{busy?"Saving…":"Confirm my name and continue →"}</button>
      {error&&<p role="alert">{error}</p>}
    </form>
  </details>;
}
