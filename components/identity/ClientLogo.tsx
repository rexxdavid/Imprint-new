"use client";

import {useEffect,useState} from "react";
import SavedIdentity from "./SavedIdentity";
import PaidLogoLab from "./PaidLogoLab";
import {StudioIdentityHeader} from "../motion/StudioInk";
import {LogoHeader,LogoIntro,NextArrow} from "./LogoIntroduction";
import SectionTransition, {useSectionOpening} from "./SectionTransition";
import type {ClientAccess} from "./ClientLogoBrief";
import s from "./client-logo.module.css";
import {StudioProgressStatus} from "../StudioProgressStatus";

type Props={token?:string;back?:()=>void};
type Issue="interview"|"resume"|"name"|"kept"|"privacy"|"retry";
const guidance:Record<Issue,[string,string,string]>={
  interview:["Give your name a shape.","Start with a short conversation with Ava. Once you’ve chosen a name, we’ll draw three logos and show what inspired each one.","Start with Ava"],
  resume:["Let’s finish your brief.","Your interview gives the designer the details behind your business. Finish it with Ava, then return here for three logo sketches.","Resume with Ava"],
  name:["First, choose your name.","Your interview is saved. Choose a finalist in Naming or confirm the name you’re keeping with Ava. We’ll carry its story into the sketches.","Review my name"],
  kept:["Your logo is saved.","Your project already has a protected logo. You can return to your brand details without changing that artwork.","Back to my project"],
  privacy:["Check your preferences.","Review consent in your interview before opening the logo brief.","Review with Ava"],
  retry:["Let’s try that again.","We couldn’t open the latest brief. Your answers are still saved. No drawing was requested.","Reload my brief"],
};

// For direct visits, use the same public resume slot as Interview. Invitations
// pass their bearer in memory from Ava and never include it in navigation.
export function publicInterview(){
  try {
    const saved=JSON.parse(localStorage.getItem("imprint-discovery-v146:public-ava")||"null");
    if(!saved?.linkCode&&typeof saved?.token==="string"&&saved.token)return saved.token as string;
  }catch{ /* HttpOnly resume cookie is still available. */ }
  return "";
}
export default function ClientLogo({token,back}:Props){
  const [state,setState]=useState<ClientAccess|Issue|"admin"|null>(null);
  const [attempt,setAttempt]=useState(0);
  const embedded=!!back;
  useEffect(()=>{
    if(!embedded && new URLSearchParams(window.location.hash.slice(1)).has("project")){
      // Older private admin bookmarks still require a valid admin session.
      setState("admin");return;
    }
    const credential=token??publicInterview();
    const controller=new AbortController();
    setState(null);
    window.scrollTo(0,0);
    void (async()=>{
      try {
        const response=await fetch("/api/identity/logo/client",{credentials:"same-origin",cache:"no-store",redirect:"error",
          signal:controller.signal,headers:credential?{authorization:"Bearer "+credential}:{}});
        const payload=await response.json();
        if(controller.signal.aborted)return;
        if(!response.ok){
          const code=payload?.error;
          setState(code==="logo_kept"||code==="existing_identity"?"kept":
            ["stale_naming","name_required","naming_busy"].includes(code)?"name":
            code==="consent_required"?"privacy":
            code==="brief_unavailable"?"resume":
            response.status===401||response.status===404?(credential?"resume":"interview"):"retry");
          return;
        }
        const {project,ready,message,archiveScope}=payload;
        if(!project?.brief?.name || !Array.isArray(project.sources) || !/^[a-f0-9]{64}$/.test(project.sourceRevision) ||
          !/^[a-f0-9]{64}$/.test(archiveScope)||"sessionId" in project)throw Error();
        setState({token:credential,providerLabel:payload.providerLabel,providerScope:payload.providerScope,testing:payload.testing===true,project,ready:ready===true,message,archiveScope});
      }catch{if(!controller.signal.aborted)setState("retry")}
    })();
    return ()=>controller.abort();
  },[token,attempt,embedded]);
  const retry=()=>setAttempt(n=>n+1);
  const opening=useSectionOpening("logo",!!state&&typeof state==="object"&&state.ready&&attempt===0);
  if(state==="kept")return <><SavedIdentity key={token??"direct"} token={token??publicInterview()} back={back}/><StudioProgressStatus token={token??publicInterview()}/></>;
  if(state==="admin")return <PaidLogoLab/>;
  if(opening.pending&&state&&typeof state==="object")return <div className={s.page} data-testid="client-logo">
    <StudioIdentityHeader stage="logos" back={back}/>
    {opening.show&&<SectionTransition to="logo" name={state.project.brief.name} onComplete={opening.complete}/>}
  </div>;
  if(state&&typeof state==="object")return <><PaidLogoLab key={state.archiveScope} client={state} back={back} reload={retry}/><StudioProgressStatus token={state.token}/></>;
  const copy=state?guidance[state]:null;
  return <div className={s.page} data-testid="client-logo">
    <LogoHeader back={back}/>
    {copy?<LogoIntro>
      <h1>{copy[0]}</h1><p>{copy[1]}</p>
      {state==="retry"||back?<button type="button" className={s.primary} onClick={state==="retry"?retry:back}>{copy[2]}<NextArrow/></button>:
        <a className={s.primary} href={state==="name"?"/naming":"/"}>{copy[2]}<NextArrow/></a>}
      {state==="name"&&!back&&<a className={s.minor} href="/">Keep my existing name with Ava</a>}
    </LogoIntro>:<div className={s.loading} role="status">Opening your logo brief…</div>}
  </div>;
}
