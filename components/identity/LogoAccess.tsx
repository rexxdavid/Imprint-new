"use client";
import {useEffect,useState,type ReactNode} from "react";

// Only show a shortcut for the current interview. Looking up the name cannot
// start research or grant permission to draw anything.
export function LogoAccess({token,open,disabled,fallback}:{token:string;open:()=>void;disabled:boolean;fallback?:ReactNode}){
  const [name,setName]=useState(""),[saved,setSaved]=useState(false);
  useEffect(()=>{
    setName("");setSaved(false);
    if(!token||disabled)return;
    const control=new AbortController();
    void fetch("/api/identity/logo/client",{cache:"no-store",credentials:"same-origin",redirect:"error",
      signal:control.signal,headers:{authorization:"Bearer "+token}})
      .then(async r=>r.ok||r.status===409?await r.json():null).then(data=>{
        if(!control.signal.aborted&&(data?.error==="logo_kept"||data?.error==="existing_identity"))setSaved(true);
        if(!control.signal.aborted&&typeof data?.project?.brief?.name==="string")setName(data.project.brief.name);
      }).catch(()=>undefined);
    return ()=>control.abort();
  },[token,disabled]);
  if(saved)return <button type="button" data-testid="ava-open-identity" onClick={open} disabled={disabled}>Review your identity →</button>;
  if(!name)return <>{fallback}</>;
  return <>{fallback&&<h2 id="ava-next-title">Your logo</h2>}
    <button type="button" data-testid="ava-open-logo" onClick={open} disabled={disabled}>Design the logo for {name} →</button></>;
}
