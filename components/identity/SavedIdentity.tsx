"use client";

import {TestingFeedback} from "../TestingFeedback";

import {useEffect,useRef,useState} from "react";
import "./specimen-fonts";
import type {CustomerWorkspaceView as View} from "../../src/lib/identity-engine/identity-view";
import {TrackCStatus} from "./TrackCStatus";
import {StudioEntry} from "../studio-live/StudioJourney";
import {StudioIdentityHeader as LogoHeader} from "../motion/StudioInk";
import {NextArrow} from "./LogoIntroduction";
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
  const [type,setType]=useState<number>(),[colour,setColour]=useState<number>(),[sent,setSent]=useState(false);
  const request=useRef<AbortController|null>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{
    const ctl=request.current=new AbortController();
    setFailure(false);setView(undefined);setSent(false);setType(undefined);setColour(undefined);setBusy(false);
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
  const kept=view?.kept;
  async function keptRequest(download=false){
    if(request.current||failure||(!download&&(!kept||type===undefined||colour===undefined)))return;
    const ctl=request.current=new AbortController();
    setBusy(true);
    try{
      const headers=new Headers();
      if(token)headers.set("Authorization","Bearer "+token);
      if(!download)headers.set("Content-Type","application/json");
      const response=await fetch("/api/identity/kept"+(download?"/original":""),{
        method:download?"GET":"POST",headers,signal:ctl.signal,redirect:"error",cache:"no-store",credentials:"same-origin",
        body:download?undefined:JSON.stringify({type,colour,source:kept?.source,revision:kept?.revision})});
      if(!response.ok)throw Error();
      if(download){
        const blob=await response.blob();
        if(blob.type!=="application/pdf"||ctl.signal.aborted)throw Error();
        const link=document.createElement("a");
        link.href=URL.createObjectURL(blob);link.download="Original-logo.pdf";link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      }else{
        const result=await response.json();
        if(result.revision!==kept!.revision+1)throw Error();
        if(!ctl.signal.aborted){
          if(result.status==="test_proof"||result.status==="test_blocked")reload();
          else setSent(true);
        }
      }
    }catch{if(!ctl.signal.aborted)setFailure(true);}
    finally{if(!ctl.signal.aborted){setBusy(false);request.current=null;}}
  }
  const selected=type===undefined?undefined:kept?.types[type],palette=colour===undefined?undefined:kept?.colours[colour];
  const name=view?.brand.approved_name;
  const logo=view?.logo,approvals=view?.approvals;
  const image=logo?.svg&&logo.svg_renderable?"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(logo.svg):"";
  const icon=logo?.icon_svg?"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(logo.icon_svg):"";
  const fonts=selected?[{family:selected.display,role:"display",weight:selected.weight},{family:selected.body,role:"body",weight:selected.bodyWeight}]:view?.typography.roles??[];
  const headline=fonts.find(f=>f.role==="display")??fonts.find(f=>f.role==="heading")??fonts[0];
  const reading=fonts.find(f=>f.role==="body")??fonts.find(f=>f.role==="caption")??headline;
  const colours=palette?palette.colours.map(c=>({...c,usage_proportion_pct:c.proportion})):view?.colour.roles??[];
  const locked=!!(approvals?.identity_system&&approvals.logo_direction);
  const canReview=!!(view&&name&&image&&!logo?.needs_review&&!busy&&!failure);
  const open=(target:Panel)=>()=>setPanel(target);
  const again=<button type="button" className={s.minor} onClick={reload}>Check saved identity</button>;
  return <div className={s.page} data-testid={fromStudy?undefined:"client-logo"}>
    <LogoHeader saved back={panel==="review"?back:open("review")} disabled={busy} stage={panel} onLogos={image?open("logos"):undefined}
      onType={kept||fonts.length?open("type"):undefined} onColour={kept||colours.length?open("colour"):undefined} onReview={open("review")}/>
    {!view?<div className={s.loading} role="status">{failure?<div>We couldn’t load your identity. {again}</div>:"Opening your identity…"}</div>:
    <section className={ui.stage+" "+css.saved} data-view={panel} data-testid="saved-identity">
      <div className={ui.split}>
        <div className={ui.proof}>
          <div key={panel} className={css.art} data-panel={panel}
            style={image&&(panel==="review"||panel==="logos")?{backgroundColor:palette?.paper??logo?.paper}:undefined}>
            {panel==="colour"&&colours.length?colours.map(c=><div key={c.role} style={{backgroundColor:c.hex,flexGrow:c.usage_proportion_pct??1}}/>):
              panel==="type"&&headline&&reading?<div className={css.type} data-testid="saved-type-preview">
                <div style={{fontWeight:headline.weight,fontFamily:'"'+headline.family+'",serif'}}>{name||headline.family}</div>
                <p style={{fontWeight:reading.weight,fontFamily:'"'+reading.family+'",sans-serif'}}>{view.brand.positioning||reading.family}</p>
              </div>:
              image?<><img src={image} alt={(name||"Your brand")+" logo"} style={icon?{maxWidth:"65%",padding:"5%"}:undefined}/>
                {icon&&<img src={icon} alt={(name||"Your brand")+" mark"} style={{maxWidth:"25%",padding:"2%"}}/>}</>:<span>{name||"Your original logo"}</span>}
          </div>
          {panel==="review"&&colours.length>0&&<div className={css.strip}>{colours.map(c=>
            <i key={c.role} title={c.name+" · "+c.hex} style={{backgroundColor:c.hex,flexGrow:c.usage_proportion_pct??1}}/>)}</div>}
        </div>
        <div className={ui.controls}>
          <h1 tabIndex={-1} ref={heading}>{panel==="review"&&name?"Review "+name:labels[panel]}</h1>
          {icon&&(panel==="logos"||panel==="review")&&logo?.markUse&&<p className={ui.description}>{logo.markUse}</p>}
          {image&&(panel==="logos"||panel==="review")&&logo?.small_size_use==="icon_required"&&
            <p className={ui.description} data-testid="icon-needed">The full logo loses detail at small sizes. Use a separate approved icon at 16 and 32 px.</p>}
          {image&&panel==="logos"&&logo?.small_size_use==="review_icon"&&
            <p className={ui.description} data-testid="icon-review">Check the separate mark at 16 and 32 px before using it as a site icon.</p>}
          {panel==="review"?<>
            <p className={ui.description}>{view.testProof?
              (locked?"You approved this test proof for Studio.":
              (view.testProof.adjusted?"We made a technical adjustment to the file. ":"")+"Test proof · Check the spelling, accents, type and colours before approving."):
              fromStudy&&!image?"There’s no signed artwork to approve yet. You can return to your study to check your selection.":
              fromStudy?"This is the version saved to your project. Check it against the study you chose on this device.":locked?"Your approved logo, type and colours stay together as you move into Core elements.":
              "Your original artwork stays in place. Open each part to review what’s been saved."}</p>
            {!view.testProof&&!locked&&(fromStudy||kept)&&<TrackCStatus key={String(sent)} token={token}/>}
            <div className={ui.choices}>
              {([["logos",icon?"Logo and mark":"Logo",image?(logo?.concept_name||name||"Saved logo"):"Awaiting artwork",!!image],
                ["type","Typography",[...new Set(fonts.map(f=>f.family))].join(" and ")||(kept?"Choose your type":"Awaiting type"),!!kept||!!fonts.length],
                ["colour","Colour",colours.map(c=>c.name).join(", ")||(kept?"Choose your colours":"Awaiting colours"),!!kept||!!colours.length]] as const)
                .map(([target,label,detail,ready])=><button type="button" key={target} className={ui.choice} disabled={!ready||busy} onClick={open(target)}>
                  <span><small>{label}</small>{detail}</span>{ready&&<NextArrow/>}</button>)}
            </div>
            {view.testProof&&<TestingFeedback token={token} stage="identity" item="Full identity" version={view.testProof.proof}/>}
            {fromStudy&&back&&<button className={s.minor} type="button" disabled={busy} onClick={back}>Back to my study</button>}
            {locked&&view.originalDownload&&<button type="button" className={s.minor} disabled={busy} onClick={()=>void keptRequest(true)}>Download original logo PDF</button>}
            {failure?<div role="alert">We couldn’t verify that change. Check the saved version before trying again.{again}</div>:
              view.confirmName?<div role="status">Confirm your existing name with Ava or choose a finalist in Naming to continue with this logo.
                {back&&<button type="button" className={s.minor} onClick={back}>Go back to confirm the name</button>}{again}</div>:
              view.originalReview?<div role="status">We need to verify your original vector or protected styles before continuing. Please contact the studio. Your artwork is unchanged.{again}</div>:
              kept?sent?<div role="status">Your choices are saved.{again}</div>:
              <>
                <p className={ui.description}>{kept.testing?"Choose type and colours for your original logo.":kept.revision?"A draft is already in review. You can replace its styles or check the saved identity.":"Your original logo stays unchanged. Choose type and colours, then send them for review at no charge."}</p>
                <button type="button" data-testid="kept-submit" className={ui.next} disabled={busy||!selected||!palette} onClick={()=>void keptRequest()}>
                  {busy?"Saving…":kept.testing?"Check artwork":kept.revision?"Replace review draft":"Send styles for review"}<NextArrow/></button>
                {kept.revision>0&&again}
              </>:
              locked&&canReview&&name?<StudioEntry key={view.revision} token={token} identityRevision={view.revision} name={name} className={ui.next}
                autoOpen pending={view.testProof?"Studio couldn’t open this test proof. Check the saved identity and try again.":
                  "Your identity is approved. Studio setup is still pending. Check again or contact your reviewer through your project invitation."}/>:
              canReview&&!approvals?.logo_direction&&approvals?.can_approve_logo?
                <button className={ui.next} onClick={()=>void approve("logo_direction")}>Approve logo direction<NextArrow/></button>:
              canReview&&approvals?.logo_direction&&approvals.can_approve_system&&fonts.length&&colours.length?
                <button className={ui.next} onClick={()=>void approve("identity_system")}>Approve identity<NextArrow/></button>:
              <div className={ui.status} role="status">{busy?"Saving your decision…":<>Core elements will open once your artwork, typography and colours are ready and approved.{again}</>}</div>}
          </>:<>
            {kept&&panel!=="logos"&&!sent?<div className={ui.choices}>
              {panel==="type"?kept.types.map((option,i)=><button className={ui.choice} key={i} type="button" aria-pressed={type===i} onClick={()=>setType(i)}>
                <span style={{fontFamily:option.display}}>{option.display} <small>{option.body} for reading</small></span>{type===i&&"Selected"}</button>):
                kept.colours.map((option,i)=><button className={ui.choice} key={i} type="button" aria-pressed={colour===i} onClick={()=>setColour(i)}>
                  <span>{option.title}<small>{option.colours.map(c=>c.hex).join(" · ")}</small></span>{colour===i&&"Selected"}</button>)}
            </div>:panel==="logos"?<p className={ui.description}>{logo?.story||"This is the artwork saved with your identity."}</p>:
              <dl className={css.list}>{panel==="type"?fonts.map(f=><div key={f.role} className={css.typeRole}>
                  <dt><b aria-hidden="true" style={{fontWeight:f.weight,fontFamily:'"'+f.family+'",sans-serif'}}>Aa</b>
                    {f.role==="display"?"Headlines":f.role==="body"?"Body text":f.role}</dt>
                  <dd>{f.family}{f.weight&&<small> · {f.weight}</small>}</dd>
                </div>):
                colours.map(c=><div key={c.role}><dt>{c.name}</dt><dd>{c.hex}</dd></div>)}</dl>}
            <button type="button" className={ui.next} onClick={open("review")}>Back to review<NextArrow/></button>
          </>}
        </div>
      </div>
    </section>}
  </div>;
}
