"use client";

import {useEffect,useRef,useState} from "react";
import "./specimen-fonts";
import type {CustomerWorkspaceView as View} from "../../src/lib/identity-engine/identity-view";
import {StudioEntry} from "../studio-live/StudioJourney";
import {LogoHeader,NextArrow} from "./LogoIntroduction";
import s from "./client-logo.module.css";
import ui from "./identity-specimen.module.css";
import css from "./saved-identity.module.css";

type Panel="logos"|"type"|"colour"|"review";
type Decision="logo_direction"|"identity_system";
const labels={logos:"Your logo",type:"Typography",colour:"Colour",review:"Your identity"};

async function readView(token:string,signal:AbortSignal,decision?:{kind:Decision;revision:number}){
  const headers=new Headers();
  if(token)headers.set("Authorization","Bearer "+token);
  if(decision)headers.set("Content-Type","application/json");
  const response=await fetch(decision?"/api/identity/approve":"/api/identity/workspace",{
    method:decision?"POST":"GET",headers,signal,credentials:"same-origin",cache:"no-store",redirect:"error",
    body:decision?JSON.stringify(decision):undefined,
  });
  if(!response.ok)throw Error("cannot_open");
  const data:View=await response.json();
  if(data?.schema!=="identity-customer-workspace/v1"||!Number.isSafeInteger(data.revision)||
     !data.logo||!data.approvals||!data.brand||!data.colour?.roles||!data.typography?.roles)throw Error("invalid_identity");
  return data;
}

// An existing or protected identity never enters the fresh logo generator.
// Read the registered artwork again after returning from another device.
export default function SavedIdentity({token,back,fromStudy}:{token:string;back?:()=>void;fromStudy?:boolean}){
  const [view,setView]=useState<View>(),[panel,setPanel]=useState<Panel>("review");
  const [busy,setBusy]=useState(false),[failure,setFailure]=useState(false),[attempt,setAttempt]=useState(0);
  const request=useRef<AbortController|null>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{
    const ctl=request.current=new AbortController();
    setFailure(false);setView(undefined);
    readView(token,ctl.signal).then(data=>{if(!ctl.signal.aborted)setView(data);})
      .catch(()=>{if(!ctl.signal.aborted)setFailure(true);})
      .finally(()=>{if(!ctl.signal.aborted)request.current=null;});
    return ()=>{request.current?.abort();request.current=null;};
  },[token,attempt]);
  useEffect(()=>{window.scrollTo(0,0);heading.current?.focus({preventScroll:true});},[panel,view]);
  const reload=()=>{setPanel("review");setAttempt(n=>n+1);};
  async function approve(kind:Decision){
    if(!view||request.current||failure)return;
    const ctl=request.current=new AbortController();
    setBusy(true);
    try{
      const result=await readView(token,ctl.signal,{kind,revision:view.revision});
      if(!ctl.signal.aborted){
        if(result.revision<=view.revision||!result.approvals[kind])throw Error("stale_approval");
        setView(result);setPanel("review");
      }
    }catch{if(!ctl.signal.aborted)setFailure(true);}
    finally{if(!ctl.signal.aborted){request.current=null;setBusy(false);}}
  }
  const name=view?.brand.approved_name;
  const logo=view?.logo,approvals=view?.approvals;
  const image=logo?.svg&&logo.svg_renderable?"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(logo.svg):"";
  const icon=logo?.icon_svg?"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(logo.icon_svg):"";
  const fonts=view?.typography.roles??[],colours=view?.colour.roles??[];
  const locked=!!(approvals?.identity_system&&approvals.logo_direction);
  const canReview=!!(view&&name&&image&&!logo?.needs_review&&!busy&&!failure);
  const open=(target:Panel)=>()=>setPanel(target);
  const again=<button type="button" className={s.minor} onClick={reload}>Check saved identity</button>;
  return <div className={s.page} data-testid={fromStudy?undefined:"client-logo"}>
    <LogoHeader back={back} disabled={busy} stage={panel} onLogos={image?open("logos"):undefined}
      onType={fonts.length?open("type"):undefined} onColour={colours.length?open("colour"):undefined} onReview={open("review")}/>
    {!view?<div className={s.loading} role="status">{failure?<div>We couldn’t load your identity. {again}</div>:"Opening your identity…"}</div>:
    <section className={ui.stage+" "+css.saved} data-testid="saved-identity">
      <div className={ui.split}>
        <div className={ui.proof}>
          <div key={panel} className={css.art} data-panel={panel}
            style={image&&(panel==="review"||panel==="logos")?{backgroundColor:logo?.paper}:undefined}>
            {panel==="colour"?colours.map(c=><div key={c.role} style={{backgroundColor:c.hex,flexGrow:c.usage_proportion_pct||1}}/>):
              panel==="type"?<div className={css.type}>{fonts.filter(f=>["display","body"].includes(f.role)).map(f=>
                <div key={f.role} style={{fontWeight:f.weight,fontFamily:'"'+f.family+'",sans-serif'}}>{f.role==="display"?name:view.brand.positioning||f.family}</div>)}</div>:
              image?<><img src={image} alt={(name||"Your brand")+" logo"} style={icon?{maxWidth:"65%",padding:"5%"}:undefined}/>
                {icon&&<img src={icon} alt={(name||"Your brand")+" mark"} style={{maxWidth:"25%",padding:"2%"}}/>}</>:<span>{name||"Your original logo"}</span>}
          </div>
          {panel==="review"&&colours.length>0&&<div className={css.strip}>{colours.map(c=>
            <i key={c.role} title={c.name+" · "+c.hex} style={{backgroundColor:c.hex,flexGrow:c.usage_proportion_pct||1}}/>)}</div>}
        </div>
        <div className={ui.controls}>
          <h1 tabIndex={-1} ref={heading}>{panel==="review"&&name?"Review "+name:labels[panel]}</h1>
          {panel==="review"?<>
            <p className={ui.description}>{fromStudy&&!image?"There’s no registered artwork to review yet. Your study is still saved in this browser.":
              fromStudy?"This is the version saved to your project. Check it against the study you chose on this device.":locked?"Your approved logo, type and colours stay together as you move into Core elements.":
              "Your original artwork stays in place. Open each part to review what’s been saved."}</p>
            <div className={ui.choices}>
              {([["logos",icon?"Logo and mark":"Logo",image?(logo?.concept_name||name||"Saved logo"):"Awaiting artwork",!!image],
                ["type","Typography",[...new Set(fonts.map(f=>f.family))].join(" and ")||"Awaiting type",!!fonts.length],
                ["colour","Colour",colours.map(c=>c.name).join(", ")||"Awaiting colours",!!colours.length]] as const)
                .map(([target,label,detail,ready])=><button type="button" key={target} className={ui.choice} disabled={!ready||busy} onClick={open(target)}>
                  <span><small>{label}</small>{detail}</span>{ready&&<NextArrow/>}</button>)}
            </div>
            {fromStudy&&back&&<button className={s.minor} type="button" disabled={busy} onClick={back}>Back to my study</button>}
            {failure?<div role="alert">We couldn’t verify that change. Check the saved version before trying again.{again}</div>:
              locked&&canReview&&name?<StudioEntry key={view.revision} token={token} identityRevision={view.revision} name={name} className={ui.next}
                pending="Your identity is approved. Your moodboards aren’t available yet."/>:
              canReview&&!approvals?.logo_direction&&approvals?.can_approve_logo?
                <button className={ui.next} onClick={()=>void approve("logo_direction")}>Approve logo direction<NextArrow/></button>:
              canReview&&approvals?.logo_direction&&approvals.can_approve_system&&fonts.length&&colours.length?
                <button className={ui.next} onClick={()=>void approve("identity_system")}>Approve identity<NextArrow/></button>:
              <div className={ui.status} role="status">{busy?"Saving your decision…":<>Core elements will open once your artwork, typography and colours are ready and approved.{again}</>}</div>}
          </>:<>
            {panel==="logos"?<p className={ui.description}>{logo?.story||"This is the artwork saved with your identity."}</p>:
              <dl className={css.list}>{panel==="type"?fonts.map(f=><div key={f.role}><dt>{f.role}</dt><dd>{f.family}</dd></div>):
                colours.map(c=><div key={c.role}><dt>{c.name}</dt><dd>{c.hex}</dd></div>)}</dl>}
            <button type="button" className={ui.next} onClick={open("review")}>Back to review<NextArrow/></button>
          </>}
        </div>
      </div>
    </section>}
  </div>;
}
