"use client";

import {TestingFeedback} from "../TestingFeedback";

import {journeyTabs} from "../journey-tabs";
import {StudioProgressStatus} from "../StudioProgressStatus";

import {useCallback,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {createPortal} from "react-dom";
import {StudioCountdown,StudioOpening,StudioResearch,StudioUnveil,type StudioStage} from "../motion/StudioMotion";
import {processing,publicationReading,pageTranscript,isComposedEdition,type Screen,type Choice,type MobileSpread,type Picture} from "../../src/lib/studio-live/contract";
import {families} from "../../src/lib/studio-live/sequence-legacy";
import "../identity/specimen-fonts";
import {matchesEntry,operationRecovery,type Entry,type ApprovedScreen} from "../../src/lib/studio-live/entry";
import {privateStudioText} from "../../src/lib/studio-live/publication";
import {storyIssue,storyLimit,storyText} from "../../src/lib/studio-live/story";
import {projectOpening} from "../motion/project-motion";
import "./studio-live.css";

const num=(i:number)=>String(i+1).padStart(2,"0");
function Arrow(){return <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 12h17M13 5l7 7-7 7"/></svg>;}
const endpoint="/api/studio";
class StudioRequestError extends Error {}
function headers(token?:string){return new Headers(token?{Authorization:"Bearer "+token}:{});}
async function status(token?:string,signal?:AbortSignal,current?:Screen,event?:Choice,campaign=current?.campaign){
  const h=headers(token);
  if(event)h.set("Content-Type","application/json");
  const response=await fetch(endpoint+(campaign?"?campaign="+encodeURIComponent(campaign):""),{signal,method:event?"POST":"GET",headers:h,cache:"no-store",redirect:"error",
    credentials:"same-origin",body:event?JSON.stringify({revision:current?.revision,version:current?.version,event}):undefined});
  if(!response.ok){
    const problem=await response.json().catch(()=>null);
    if(response.status===402&&problem?.error==="payment_required")throw new StudioRequestError("Studio opens after your payment is confirmed. Your approved identity is saved.");
    if(/^ai_provider_|^ai_settings_/.test(problem?.error??"")&&typeof problem?.message==="string")throw new StudioRequestError(problem.message);
    if(response.status===409&&!event&& !campaign&&problem?.error==="studio_setup_pending")
      throw Error("setup_pending");
    throw Error("unavailable");
  }
  const screen=await response.json() as ApprovedScreen;
  if(screen.campaign!==campaign)throw Error("wrong_edition");
  if(screen.stage==="revealed"&&(!screen.delivery?.pages.length||!screen.selected||
      !screen.boards.some(board=>board.id===screen.selected)))throw Error("incomplete_delivery");
  return screen;
}
async function asset(key:string,token?:string,signal?:AbortSignal,campaign?:string){
  const response=await fetch(endpoint+"?asset="+encodeURIComponent(key)+(campaign?"&campaign="+encodeURIComponent(campaign):""),{signal,credentials:"same-origin",
    headers:headers(token),cache:"no-store",redirect:"error"});
  if(!response.ok)throw Error("missing_asset");
  return URL.createObjectURL(await response.blob());
}
type LinkProps=Entry & {autoOpen?:boolean;token?:string;className?:string;pending?:string;unavailable?:(refresh:()=>void)=>ReactNode};
export function StudioEntry({token,name,proof,surface,identityRevision,className,pending,unavailable,autoOpen}:LinkProps){
  const [attempt,setAttempt]=useState(0),[loaded,setLoaded]=useState(false);
  const expected={name,proof,surface,identityRevision};
  const [available,setAvailable]=useState<ApprovedScreen>();
  const [edition,setEdition]=useState("");
  const [open,setOpen]=useState(false),[checking,setChecking]=useState(false),[issue,setIssue]=useState(false);
  const [availabilityIssue,setAvailabilityIssue]=useState("");
  const request=useRef<AbortController|null>(null);
  useEffect(()=>{
    const ctl=new AbortController();
    setEdition("");setAvailable(undefined);setLoaded(false);setOpen(false);setChecking(false);setIssue(false);setAvailabilityIssue("");
    void status(token,ctl.signal).catch(async error=>{
      if(ctl.signal.aborted||error.message!=="setup_pending"||identityRevision===undefined)throw error;
      const h=headers(token);
      h.set("Content-Type","application/json");
      const result=await fetch(endpoint,{method:"POST",headers:h,signal:ctl.signal,cache:"no-store",
        credentials:"same-origin",redirect:"error",body:JSON.stringify({action:"setup",identityRevision})});
      if(!result.ok)throw Error("setup_pending");
      return await result.json() as ApprovedScreen;
    }).then(s=>{
      if(!ctl.signal.aborted&&matchesEntry(s,expected)){
        setAvailable(s);
        if(autoOpen&&s.stage==="ready")setOpen(true);
      }
    }).catch(error=>{if(!ctl.signal.aborted&&error instanceof StudioRequestError)setAvailabilityIssue(error.message);})
      .finally(()=>{if(!ctl.signal.aborted)setLoaded(true);});
    return ()=>{ctl.abort();request.current?.abort();request.current=null;};
  },[token,name,proof,surface,identityRevision,attempt,autoOpen]);
  if(!available||!matchesEntry(available,expected)){
    // Retire the old submission in the click render. An immediate miss can
    // otherwise batch both effect updates and leave its queued receipt mounted.
    const refresh=()=>{setLoaded(false);setAttempt(a=>a+1);};
    if(loaded&&unavailable)return <>{availabilityIssue&&<p role="status">{availabilityIssue}</p>}{unavailable(refresh)}<StudioProgressStatus token={token} revision={identityRevision}/></>;
    return <>{(pending||availabilityIssue)&&<div role="status" className="studio-availability">
    <p>{availabilityIssue||(loaded?pending:"Checking your saved identity…")}</p>
    {loaded&&<button type="button" onClick={refresh}>Check again</button>}</div>}<StudioProgressStatus token={token} revision={identityRevision}/></>;
  }
  async function resume(){
    if(!available||request.current)return;
    const ctl=request.current=new AbortController();
    setChecking(true);setIssue(false);
    try{
      // The job can advance while the client reviews their identity in another tab.
      const current=await status(token,ctl.signal,undefined,undefined,edition||undefined);
      if(ctl.signal.aborted)return;
      if((edition===(available.campaign??"")&&current.version!==available.version)||current.proof!==available.proof||!matchesEntry(current,expected))throw Error("changed");
      setAvailable(current);setOpen(true);
    }catch{if(!ctl.signal.aborted)setIssue(true);}
    finally{if(!ctl.signal.aborted){request.current=null;setChecking(false);}}
  }
  return <>{!!available.campaigns?.length&&<label className="studioEdition">Edition
    <select aria-label="Brand edition" value={edition} disabled={checking||open} onChange={e=>{setEdition(e.target.value);setIssue(false);}}>
      <option value="">Original edition</option>
      {available.campaigns.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}
    </select></label>}
    <button type="button" className={className} data-testid="open-studio" disabled={checking}
    onClick={()=>void resume()}>{checking?"Checking your work…":edition?"Open campaign":available.campaign?"Open original edition":available.stage==="ready"?"Continue to Core elements":"Open your brand"}</button>
    {issue&&<p role="alert">We couldn’t verify this identity. Refresh your saved work and try again.</p>}
    <StudioProgressStatus token={token} revision={available.revision}/>
    {open&&createPortal(<StudioJourney initial={available} token={token} close={s=>{setAvailable(s);setOpen(false);}}/>,document.body)}</>;
}

type Panel="board"|"set"|"item"|"case"|"story"|"guide"|"files";
type Motion=StudioStage|null;
function resting(s:Screen):Panel{
  return s.stage==="revealed"?"case":s.stage==="review"?"set":"board";
}
function Tabs({labels,index,choose,numbered}:{labels:string[];numbered?:boolean;index:number;choose:(n:number)=>void}){
  return <>{journeyTabs(labels,{numbered}).map(({number,label,props},i)=><button key={i} type="button" {...props}
    aria-pressed={index===i} onClick={()=>choose(i)}
    onKeyDown={e=>{
      const k=e.key;
      if(e.ctrlKey||e.altKey||e.metaKey||!["ArrowLeft","ArrowRight","Home","End"].includes(k))return;
      e.preventDefault();e.stopPropagation();
      const n=labels.length,next=k==="Home"?0:k==="End"?n-1:(i+(k==="ArrowRight"?1:n-1))%n;
      const buttons=e.currentTarget.parentElement!.querySelectorAll("button");
      choose(next);buttons[next]?.focus({preventScroll:true});
    }}><span>{number&&number+" "}{label}</span></button>)}</>;
}

function brightness(hex:string){
  return [1,3,5].reduce((n,start,i)=>n+parseInt(hex.slice(start,start+2),16)*[.299,.587,.114][i],0);
}
function contrastingInk(hex:string){return brightness(hex)>151?"#171914":"#fff";}
const family=(font?:string)=>font?JSON.stringify(font)+', "Instrument Sans", sans-serif':undefined;

// A layout sketch is a separate composition of the existing artwork, never
// a new mockup or a replacement for a customer's approved image.
function LayoutSketch({s,item,logo,photo,index}:{s:Screen;item:Picture;logo?:string;photo:string;index:number}){
  const colours=s.colours.map(c=>c.hex).sort((a,b)=>brightness(a)-brightness(b));
  const paper=colours.at(-1)??"#fff";
  const dark=colours[0]??"#171914";
  const background=index===1?dark:paper;
  const ink=Math.abs(brightness(background)-brightness(dark))>135?dark:contrastingInk(background);
  return <span className="sketchFrame" aria-label={item.title+" layout sketch"}>
    <span className="sketchSheet" data-layout={index} style={{background,color:ink}}>
      {logo&&<img className="sketchLogo" alt={s.name} src={logo}/>}
      <img className="sketchPhoto" alt={item.title} src={photo}/>
      <strong style={{fontFamily:family(s.fonts[0]?.family),fontWeight:s.fonts[0]?.weight,fontSize:item.title.length>70?"2.55cqw":item.title.length>38?"3.4cqw":undefined}}>{item.title}</strong>
    </span>
  </span>;
}

type RenderArt=(key:string,alt:string,style?:string)=>ReactNode;
function readingInk(ground:string,colours:Screen["colours"]){
  const luminance=(hex:string)=>[1,3,5].reduce((sum,index,i)=>{
    const c=parseInt(hex.slice(index,index+2),16)/255;
    return sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
  },0);
  const bg=luminance(ground)+.05;
  let ink=bg>.229?"#000":"#fff",best=4.5;
  for(const {hex} of colours){
    const fg=luminance(hex)+.05;
    const contrast=Math.max(fg/bg,bg/fg);
    if(contrast>=best){best=contrast;ink=hex;}
  }
  return ink;
}

function Transcript({spread,s,ground}:{spread:MobileSpread;s:Screen;ground:string}){
  const words=pageTranscript(spread);
  if(!words)return null;
  const display=s.fonts.find(f=>/^(display|heading|headline|title)$/i.test(f.role))??s.fonts[0];
  const body=s.fonts.find(f=>/^body$/i.test(f.role))??s.fonts.at(-1);
  return <article className="mobileView" data-kind={spread.kind} data-publication data-edition={spread.edition}
    style={{backgroundColor:ground,color:readingInk(ground,s.colours),fontFamily:family(body?.family),fontWeight:body?.weight}}>
    <div dir="auto">
      {words.title&&<h1 style={{fontFamily:family(display?.family),fontWeight:display?.weight}}>{words.title}</h1>}
      {words.body&&<p>{words.body}</p>}
      {words.caption&&<small style={{fontWeight:body?.weight}}>{words.caption}</small>}
    </div>
  </article>;
}

function PublicationReading({spread,s,art,logo}:{spread:MobileSpread;s:Screen;art:RenderArt;logo?:string}){
  if(spread.kind==="board")return null;
  const display=s.fonts.find(f=>/^(display|heading|headline|title)$/i.test(f.role))??s.fonts[0];
  const title="title" in spread?spread.title:undefined;
  const copy=spread.kind==="story"&&title&&spread.copy.startsWith(title)?
    spread.copy.slice(title.length).trim():"copy" in spread?spread.copy:undefined;
  const photo=spread.image&&art(spread.image,title||copy||s.name);
  const mark=logo&&<img className="readLogo" src={logo} alt={s.name}/>;
  const heading=(text:string)=><h1 style={{fontFamily:family(display?.family),fontWeight:display?.weight}}>{text}</h1>;
  if(spread.kind==="logo")return <>{photo}<div className="markOnly">{mark}</div></>;
  const cover=spread.kind==="cover";
  return <>
    {photo}
    {(cover||title||copy)&&<div>
      {cover&&mark}
      {title&&(!cover||title!==s.name)&&heading(title)}
      {copy&&<p>{copy}</p>}
      {spread.kind==="core"&&spread.caption&&spread.caption!==copy&&<small>{spread.caption}</small>}
    </div>}
    {spread.kind==="colour"&&<section>{s.colours.slice(spread.start,spread.start+6).map(c=>
      <div className="readSwatch" key={c.name} style={{background:c.hex,color:contrastingInk(c.hex)}}>
        {heading(c.name)}<p>{c.hex.toUpperCase()}</p></div>)}</section>}
    {spread.kind==="type"&&<div>{families(s.fonts).slice(spread.start,spread.start+4).map(f=>
      <section key={f.family}>
        <h1 style={{fontFamily:family(f.family),fontWeight:display?.family===f.family?(display.weight??700):(s.fonts.find(item=>item.family===f.family)?.weight??400)}}>{f.family}</h1>
        <small>{f.roles.join(" · ")}</small>
      </section>)}</div>}
  </>;
}
function ReadingView({spread,s,selected,art,logo,storyArt}:{spread:MobileSpread;s:Screen;selected:Picture;art:RenderArt;logo?:string;storyArt:string}){
  if(spread.publication)return <PublicationReading spread={spread} s={s} art={art} logo={logo}/>;
  const heading=(title:string)=><h1 style={{fontFamily:family(s.fonts[0]?.family),fontWeight:s.fonts[0]?.weight}}>{title}</h1>;
  const mark=logo&&<img className="readLogo" src={logo} alt={s.name}/>;
  switch(spread.kind){
    case "cover":case "application":case "media":case "feature":
      return <>{art(spread.image,spread.title)}<div>{spread.kind==="cover"&&mark}
        {heading(spread.title)}<p>{spread.copy}</p></div></>;
    case "story":
      return <>{art(storyArt,selected.title)}<div>{heading(selected.opening||"The story of "+s.name)}<p>{spread.copy}</p></div></>;
    case "board":return art(selected.image,selected.title,"complete");
    case "logo":return <div className="markOnly">{mark}</div>;
    case "colour":return <section>{s.colours.slice(spread.start,spread.start+6).map(c=>
      <div className="readSwatch" key={c.role} style={{background:c.hex,color:contrastingInk(c.hex)}}>
        {heading(c.name)}<p>{c.hex}</p></div>)}</section>;
    case "type":return <div>{mark}{s.fonts.slice(spread.start,spread.start+4).map(f=>
      <section key={f.role}><small>{f.role}</small><h1 style={{fontFamily:family(f.family),fontWeight:f.weight}}>{f.family}</h1></section>)}</div>;
    case "core":return <>{art(spread.image??selected.image,spread.caption??selected.title)}
      <div>{heading("Core elements")}<p>{spread.copy}</p>{spread.caption&&<small>{spread.caption}</small>}</div></>;
  }
}

// Read the selected purpose for display only. Never add it to the approved
// manuscript, artwork, PDF request, case-study prompt or downloadable kit.
function StoryPurpose({token}:{token?:string}){
  const [purpose,setPurpose]=useState<{vision:string;mission:string}>();
  useEffect(()=>{
    const controller=new AbortController();
    void fetch("/api/strategy?view=purpose",{headers:headers(token),credentials:"same-origin",redirect:"error",cache:"no-store",signal:controller.signal})
      .then(async r=>{if(!r.ok)return;const p=(await r.json()).purpose;
        if(!controller.signal.aborted&&typeof p?.vision==="string"&&typeof p.mission==="string")setPurpose(p);
      }).catch(()=>{});
    return ()=>controller.abort();
  },[token]);
  return purpose?<><h2>Our vision</h2><p>{purpose.vision}</p><h2>Our mission</h2><p>{purpose.mission}</p></>:null;
}

export function StudioJourney({initial,token,close}:{initial:Screen;token?:string;close:(s:Screen,completed?:boolean)=>void}){
  const [s,setScreen]=useState(initial),[page,setPage]=useState<Panel>(resting(initial));
  const [motion,setMotion]=useState<Motion>(projectOpening(initial));
  const [tab,setTab]=useState(Math.max(0,s.boards.findIndex(b=>b.id===(s.selected??s.heldBoard))));
  const [focus,setFocus]=useState(0),[slide,setSlide]=useState(0);
  const [layout,setLayout]=useState(false);
  // Only a new board receipt opens the preview. Resuming ready artwork
  // goes straight to the boards.
  const [preview,setPreview]=useState(false);
  const [beat,setBeat]=useState(0);
  const research=(s.stage==="research"||s.stage==="boards"&&preview&&beat<3)&&!motion;
  const advanceBeat=useCallback(()=>setBeat(i=>Math.min(i+1,3)),[]);
  useEffect(()=>{
    if(!research||beat>=3||window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)return;
    const id=window.setTimeout(advanceBeat,4100);
    return ()=>window.clearTimeout(id);
  },[advanceBeat,research,beat]);
  const [dialog,setDialog]=useState<"sketch"|"element"|"change"|"zoom"|"replace"|"inspect"|"storyReview"|"detached"|null>(null);
  const [storyEdit,setStoryEdit]=useState<string>();
  const storyValue=storyEdit??s.storyDraft??"";
  const storyProblem=storyIssue(storyValue)||storyIssue(storyText(storyValue));
  // Tab-scoped edits are independent of the server snapshot. Never attach
  // a stale note to a replacement image or a different campaign.
  const localKey="imprint:studio:drafts:"+initial.version+":"+(initial.proof??"")+":"+(initial.campaign??"");
  const [local,setDrafts]=useState<Record<string,string>>(()=>{
    try{
      const saved=JSON.parse(sessionStorage.getItem(localKey)??"{}");
      return Object.fromEntries(Object.entries(saved).filter(([id,value])=>
        /^[a-f0-9]{64}$/.test(id)&&typeof value==="string"&&value.length<=2000&&!privateStudioText(value)&&value!==initial.notes?.[id])) as Record<string,string>;
    }catch{return {};}
  });
  const drafts={...s.notes,...local};
  const detached=Object.keys(local).filter(k=>local[k].trim()&&!s.applications.some(a=>a.image===k));
  useEffect(()=>{
    try{
      const safe=Object.entries(local).filter(([,text])=>!privateStudioText(text));
      if(safe.length)sessionStorage.setItem(localKey,JSON.stringify(Object.fromEntries(safe)));
      else sessionStorage.removeItem(localKey);
    }catch{/* The tab keeps its in-memory copy even when storage is off. */}
  },[localKey,local]);
  const [zoom,setZoom]=useState(""),[error,setError]=useState("");
  const [sending,setSending]=useState<Choice["type"]|"reload"|null>(null);
  const [countdown,setCountdown]=useState(false);
  const [downloadStatus,setDownloadStatus]=useState("");
  const busy=sending!==null;
  const [images,setImages]=useState<Record<string,string>>({});
  const [refresh,setRefresh]=useState(0);
  const ref=useRef<HTMLDialogElement>(null),canvas=useRef<HTMLElement>(null),shell=useRef<HTMLDialogElement>(null);
  const controller=useRef<AbortController|null>(null),fileRequest=useRef<AbortController|null>(null);
  const swipe=useRef<{x:number;y:number}|null>(null);
  const urls=useRef(new Map<string,string>());
  const selected=s.boards.find(b=>b.id===s.selected);
  const files=s.stage==="revealed"?s.delivery:undefined,board=s.boards[tab],item=s.applications[focus];
  const note=drafts[item?.image]??"";
  const privateNote=privateStudioText(note);
  const pending=s.applications.filter(a=>drafts[a.image]?.trim()||s.notes?.[a.image]);
  const [compact,setCompact]=useState(()=>typeof window!=="undefined"&&!!window.matchMedia?.("(max-width:760px)").matches);
  const [fallback,setFallback]=useState<string>();
  const [unavailable,setUnavailable]=useState<ReadonlySet<string>>(()=>new Set());
  useEffect(()=>{
    const viewport=window.matchMedia?.("(max-width:760px)");
    const resize=()=>setCompact(viewport?.matches??false);
    resize();
    viewport?.addEventListener?.("change",resize);
    return ()=>viewport?.removeEventListener?.("change",resize);
  },[]);
  const reading=files?.spreads?.[slide];
  const published=files?.spreads?.[0]?.publication===true;
  const readingBook=published&&page==="case";
  const spread=reading?.publication||isComposedEdition(reading)?publicationReading(reading,s,unavailable,files?.pages[slide]):
    compact&&reading&&"image" in reading&&reading.image&&fallback===reading.image?undefined:reading;
  const readingImage=compact&&spread&&!isComposedEdition(spread)&&"image" in spread?spread.image:undefined;
  const accept=useCallback((next:Screen)=>{
    if(next.name!==initial.name||(s.logo&&next.logo!==s.logo)||next.campaign!==initial.campaign||next.version!==initial.version||next.proof!==initial.proof||next.revision<s.revision)throw Error("changed");
    setScreen(next);
    // A lost HTTP reply may have committed. Only retire acknowledged edits.
    setDrafts(old=>Object.fromEntries(Object.entries(old).filter(([image,text])=>
      (next.notes?.[image]??"")!==text.trim())));
    if(s.revision===next.revision&&s.stage===next.stage)return;
    if(next.stage==="revealed"&&s.stage!=="revealed"){
      setPage("case");setSlide(0);setCountdown(true);
    }else if(next.stage==="review"&&s.stage!=="review"){setPage("set");}
    else if(next.stage==="boards"){
      setPage("board");
      if(s.stage==="ready"||s.stage==="research"){
        const opening=next.boards.length===3&&!next.selected;
        setPreview(opening);
        // A quick response should not cut the three research beats short.
        if(s.stage!=="research"||window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)setBeat(3);
      }
    }else if(next.stage==="research")setBeat(0);
    else if(next.stage==="ready")setMotion("core-elements");
    if(next.selected)setTab(Math.max(0,next.boards.findIndex(b=>b.id===next.selected)));
  },[initial.name,initial.campaign,initial.version,initial.proof,s.logo,s.stage,s.revision]);
  const act=useCallback(async(event?:Choice,intro?:Motion)=>{
    if(controller.current)return;
    setSending(event?.type??"reload");setError("");setDialog(null);
    const ctl=controller.current=new AbortController();
    try{
      const next=await status(token,ctl.signal,s,event);
      if(!ctl.signal.aborted){
        const opening=projectOpening(next);
        if(intro&&opening===intro&&next.selected!==(event?.type==="select"?event.boardId:s.selected))throw Error("changed_board");
        accept(next);
        if(intro&&opening===intro&&next.revision>s.revision)setMotion(intro);
        if(event?.type==="request_change"){
          setDrafts(prev=>{const next={...prev};delete next[item.image];return next;});
          setLayout(false);
        }
        if(event?.type==="keep_note")setDrafts(prev=>{const next={...prev};delete next[event.image];return next;});
        if(event?.type==="select")setLayout(false);
        if(event?.type==="approve")setStoryEdit(undefined);
        // A status refresh never repeats a chargeable request.
        if(!event)setRefresh(n=>n+1);
      }
    }catch(error){if(!ctl.signal.aborted){setMotion(null);setError(error instanceof StudioRequestError?error.message:"We couldn’t confirm the latest step. Check the saved version before trying again.");}}
    finally{if(!ctl.signal.aborted){controller.current=null;setSending(null);}}
  },[accept,s,token,item]);
  useEffect(()=>{
    const root=shell.current;root?.showModal();
    const prev=document.body.style.overflow;document.body.style.overflow="hidden";
    const cache=urls.current;
    return ()=>{root?.close();document.body.style.overflow=prev;controller.current?.abort();controller.current=null;fileRequest.current?.abort();
      cache.forEach(url=>URL.revokeObjectURL(url));cache.clear();};
  },[]);
  useLayoutEffect(()=>{
    if(!dialog){ref.current?.close();return;}
    ref.current?.showModal();ref.current?.querySelector("textarea")?.focus();
  },[dialog]);
  useLayoutEffect(()=>{
    if(!motion&&canvas.current){canvas.current.scrollTop=0;canvas.current.focus({preventScroll:true});}
  },[page,slide,tab,focus,motion,s.stage,countdown,preview,research]);
  // The animation can finish without authorising a paid job.
  useEffect(()=>{
    // Let the opening finish before polling. A quick export must still show
    // the fingerprint, even if the server has already verified every page.
    if(motion||!processing(s.stage)||busy||error)return;
    const ctl=new AbortController();let timer=0;
    async function check(){
      try{
        const next=await status(token,ctl.signal,s);
        if(ctl.signal.aborted)return;
        if(next.revision!==s.revision||next.stage!==s.stage||next.buildPhase!==s.buildPhase){accept(next);return;}
        timer=window.setTimeout(check,2000);
      }catch{if(!ctl.signal.aborted)setError("Connection interrupted. Check the saved version to continue.");}
    }
    timer=window.setTimeout(check,1500);
    return ()=>{clearTimeout(timer);ctl.abort();};
  },[s.stage,s.revision,s.buildPhase,token,accept,busy,error,refresh,motion]);
  const cover=files?.spreads?.find(spread=>spread.kind==="cover");
  const showingStory=page==="story"||page==="case"&&compact&&spread?.kind==="story"&&!published;
  const storyImage=showingStory&&cover?.kind==="cover"&&!isComposedEdition(cover)&&(!published||publicationReading(cover,s,unavailable))?cover.image:undefined;
  const coreImage=page==="board"?board?.openingImage:undefined;
  const detailImage=coreImage&&coreImage!==fallback?coreImage:board?.image;
  // The publication already contains the final photographs. Do not fetch
  // the illustrated proofs just to read it or let a missing proof block it.
  const bookAssets=readingBook||published&&page==="story";
  const needed=(bookAssets?
    [s.logo&&!unavailable.has(s.logo)?s.logo:undefined,storyImage,readingBook?files.pages[slide]:files.pages[0],
      readingBook&&files.pages[slide+1],readingBook&&readingImage]:
    [s.logo,storyImage,coreImage,...s.boards.map(b=>b.image),...s.applications.map(a=>a.image),
      files?.pages[slide],files?.pages[slide+1],readingImage]).filter((x):x is string=>!!x).join(",");
  useEffect(()=>{
    const ctl=new AbortController();
    for(const key of new Set(needed.split(",").filter(Boolean))){
      if(urls.current.has(key))continue;
      void asset(key,token,ctl.signal,s.campaign).then(async url=>{
        try{const img=new Image();img.src=url;await img.decode();}
        catch{URL.revokeObjectURL(url);throw Error("bad_image");}
        if(ctl.signal.aborted)return URL.revokeObjectURL(url);
        urls.current.set(key,url);setImages(old=>({...old,[key]:url}));
      }).catch(()=>{
        if(ctl.signal.aborted)return;
        if(bookAssets&&(key===storyImage||key===readingImage||key===s.logo)){
          if(key===s.logo)setMotion(null);
          setUnavailable(old=>new Set(old).add(key));
          return;
        }
        // An optional mobile illustration must never hide a verified PDF.
        if((key===storyImage||key===coreImage)&&!s.applications.some(a=>a.image===key)&&!s.boards.some(b=>b.image===key)&&key!==s.logo){
          if(key===coreImage)setFallback(key);
          return;
        }
        if(key===readingImage&&!s.applications.some(a=>a.image===key)){setFallback(key);return;}
        if(key===s.logo)setMotion(null);
        setDialog(null);setError("A saved image couldn’t be opened.");
      });
    }
    return ()=>ctl.abort();
  },[token,needed,refresh,readingImage,storyImage,coreImage,s.applications,s.boards,s.logo,bookAssets]);
  async function download(key:string,name:string){
    if(fileRequest.current)return;
    const ctl=fileRequest.current=new AbortController();
    setDownloadStatus("Preparing your download…");
    try{
      const url=await asset(key,token,ctl.signal,s.campaign);
      if(ctl.signal.aborted)return URL.revokeObjectURL(url);
      const a=document.createElement("a");
      a.href=url;a.download=(s.name+(s.campaign?" - "+s.campaign:"")).replace(/[^\p{L}\p{N} -]+/gu,"").trim()+" - "+name;
      document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),45000);
      setDownloadStatus("Download prepared.");
    }catch{if(!ctl.signal.aborted)setDownloadStatus("We couldn’t open that file. Please try again.");}
    finally{fileRequest.current=null;}
  }
  const wait=busy||processing(s.stage),logo=s.logo?images[s.logo]:undefined;
  const needsLogo=motion==="brand-reveal"||motion==="brand-applications";
  useEffect(()=>{
    if(!needsLogo||logo||error)return;
    // The receipt can arrive before a slow image decode. If the asset is
    // missing or never completes, skip only the decorative frame.
    if(!s.logo){setMotion(null);return;}
    const timeout=window.setTimeout(()=>setMotion(null),1650);
    return ()=>clearTimeout(timeout);
  },[needsLogo,logo,error,s.logo]);
  const paper=s.colours.find(c=>c.role==="canvas")??s.colours.find(c=>c.role==="background");
  const canvasColour=paper&&/^#[0-9a-f]{6}$/i.test(paper.hex)?paper.hex:"#fffefa";
  const pages:Panel[]=["case","story","guide","files"];
  const reveal=pages.includes(page)||motion==="brand-reveal"||sending==="approve"||["building","verifying","failed"].includes(s.stage);
  const stage=reveal?"Brand Reveal":motion==="core-elements"||preview||!s.boards.length?"Core elements":
    page==="board"&&!["planning","applications","changes"].includes(s.stage)&&!busy?"Choose a moodboard":"Brand Applications";
  const pic=(key:string,alt:string)=>images[key]?<img src={images[key]} alt={alt}/>:<span className="loading" role="status">Opening artwork…</span>;
  const magnifier=<span className="zoom"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10" cy="10" r="6.7"/><path d="m15 15 6 6M7 10h6m-3-3v6"/></svg></span>;
  const art=(key:string,alt:string,style="")=><button className={"art "+style} aria-label={"Enlarge "+alt} disabled={!images[key]}
    onClick={()=>{setZoom(key);setDialog("zoom");}}>{pic(key,alt)}
    {magnifier}</button>;
  const sketch=(a:Picture,i:number)=>images[a.image]?
    <LayoutSketch s={s} index={i} item={a} photo={images[a.image]} logo={logo}/>:pic(a.image,a.title);
  const next=(label:string,onClick:()=>void,disabled=false)=><button className="primary" disabled={disabled||busy} onClick={onClick}>{label}<Arrow/></button>;
  const prev=(label:string,onClick:()=>void)=><button className="prev" onClick={onClick}><Arrow/>{label}</button>;
  const back=()=>{if(!controller.current)close(s);};
  const chooseItem=(i:number)=>{if(i===0)setPage("set");else{setFocus(i-1);setPage("item");}};
  function move(by:1|-1){
    if(wait||error||dialog||motion||preview||countdown||files&&page==="case"&&!images[files.pages[slide]])return;
    if(page==="board"&&board)setTab((tab+by+s.boards.length)%s.boards.length);
    if(page==="case"&&files)setSlide(Math.max(0,Math.min(slide+by,files.pages.length-1)));
    if(page==="item"&&item)chooseItem(focus+1+by>s.applications.length?0:focus+1+by);
  }
  function clearNote(){
    if(s.notes?.[item.image])return void act({type:"keep_note",applicationId:item.id,image:item.image,note:""});
    setDrafts(old=>{const next={...old};delete next[item.image];return next;});
    setDialog(null);
  }
  // Artwork digests identify the exact result across reloads and revisions.
  const feedback=(item:string,version:string)=><TestingFeedback token={token??""} stage="studio" item={item} version={version}/>;
  const select=()=>void act({type:"select",boardId:board.id},"brand-applications");
  const balance=s.remainingCalls===undefined?null:
    <p role="status">{s.topUp?`Your reviewer added ${s.topUp}. `:null}{s.remainingCalls} generation {s.remainingCalls===1?"call":"calls"} remaining.</p>;
  const topUp=s.topUp?balance:null;
  let content:ReactNode,nav:ReactNode,foot:ReactNode;
  if(error){
    content=<section className="middle"><h1>Let’s pick this back up.</h1><p role="alert">{error}</p></section>;
    foot=<>{prev("Identity",back)}{next("Check saved version",()=>void act())}</>;
  }else if(motion){
    content=needsLogo&&!logo?<span role="status">Opening your artwork…</span>:
      <StudioOpening stage={motion} brandName={s.name} colours={s.colours} logoUrl={logo}
        onComplete={()=>setMotion(null)}/>;
  }else if(!busy&&(s.stage==="paused"||s.stage==="failed"||s.stage==="ready"&&s.exhausted)){
    if(s.operationIssue){
      const recovery=operationRecovery(s);
      content=<section className="middle"><h1>This step is paused.</h1><p role="alert">{s.operationIssue.message}</p></section>;
      foot=<>{prev("Identity",back)}{next(recovery.label,()=>void act(recovery.event))}</>;
    }else if(s.repairHold){
      const text=s.repairHold==="studio_device_detected"?"A device or screen frame appeared in the artwork.":
        s.repairHold==="studio_avoid_word_detected"?"The artwork contains a word from your avoid list.":
        "We couldn’t complete the text or visual check on the artwork.";
      content=<section className="middle"><h1>This artwork needs a check.</h1><p role="status">{text} Your approved work is saved. This version is held for repair and cannot be published.</p></section>;
      foot=<>{prev("Identity",back)}{next("Retry the held step",()=>void act({type:"retry"}))}</>;
    }else if(s.deliveryReview){
      content=<section className="middle"><h1>{s.deliveryReview==="blocked"?"Your files need a correction.":"Your files are ready for review."}</h1>
        <p>Your approved work is saved. {s.testing?"The automated file checks haven’t passed yet. This version can’t be downloaded.":"Your reviewer will check the complete kit before you can download it."}</p></section>;
      foot=<>{prev("Identity",back)}{next("Check review status",()=>void act())}</>;
    }else if(s.pendingReceipt){
      content=<section className="middle"><h1>We’re checking the last request.</h1><p>The receipt is still pending. Your work is saved and we won’t repeat the request. You can return here to check the status.</p></section>;
      foot=<>{prev("Identity",back)}{next("Check saved version",()=>void act())}</>;
    }else if(s.repairOnly){
      content=<section className="middle"><h1>Rebuild your files.</h1><p>We’ll use the approved artwork you already have. No new generation is needed.</p></section>;
      foot=<>{prev("Identity",back)}{next("Rebuild approved files",()=>void act({type:"retry"}))}</>;
    }else if(s.exhausted){
      content=<section className="middle"><h1>Your work is saved.</h1><p>Ask your reviewer for a top-up on this project, then check the saved version.</p>{balance}</section>;
      foot=<>{prev("Identity",back)}{next("Check saved version",()=>void act())}</>;
    }else{
    content=<section className="middle"><h1>We paused here.</h1>
      <p>{s.restored?"The last request produced no usable result. We restored one call and kept your approved work.":"Your approved work is saved."}{s.remainingCalls!==undefined&&" Retrying can use more of the project’s generation allowance."}</p>
      {balance}</section>;
    foot=<>{prev("Identity",back)}{next("Retry this step",()=>void act({type:"retry"}))}</>;
    }
  }else if(research&&beat<3&&!busy){
    const beats=[
      ["What feels like "+s.name+"?","We’re looking at your story alongside the name, logo, type and colours you approved."],
      ["What will people remember?",s.namingCulture?"How might the "+s.namingCulture+" direction come through in the artwork?":"We’re looking at how similar brands make one detail their own."],
      ["Does it work small?","Cover the name. Could someone still recognise "+s.name+" on a smaller surface?"],
    ];
    content=<StudioResearch entrance="core" brandName={s.name} direction={num(beat)+" of 03"}
      title={beats[beat][0]} status={beats[beat][1]}/>;
    foot=<>{s.stage==="research"&&prev("Identity",back)}{next("Next",advanceBeat)}</>;
  }else if(wait||files&&page==="case"&&(
    !images[files.pages[slide]]||compact&&spread&&!isComposedEdition(spread)&&(
      !!readingImage&&!images[readingImage]||
      !spread.publication&&(spread.kind==="story"||spread.kind==="board"||spread.kind==="core"&&!spread.image)&&!images[selected!.image]||
      (spread.kind==="cover"||spread.kind==="logo"||!spread.publication&&spread.kind==="type")&&!!s.logo&&!logo
    ))){
    const studying=s.stage==="building"&&s.buildPhase==="research";
    const title=busy&&sending!=="start"?"Saving your choice.":studying?"Studying your moodboard.":
      s.stage==="building"?"Making your PDF.":s.stage==="verifying"?"Checking the PDF.":
      s.stage==="revealed"?"Opening your case study.":s.stage==="planning"?"Studying your moodboard.":
      s.stage==="changes"?"Applying your note.":s.stage==="applications"?"Developing your applications.":"Exploring your visual world.";
    const detail=busy&&sending!=="start"?"Checking the latest version of your project.":studying?"Researching how to tell your story in the style you chose.":
      s.stage==="building"?"Bringing your story, artwork and applications together.":
      s.stage==="verifying"?"Checking that the exported pages match the saved artwork.":s.stage==="planning"?
      "Choosing the photographs, illustrations or other artwork this direction needs.":s.stage==="changes"?
      "Keeping the rest of your set as it is.":s.stage==="applications"?"Showing your identity in three real situations.":
      s.stage==="revealed"?"Loading the first spread.":"Three ways to present the same identity.";
    content=<StudioResearch brandName={s.name} direction={selected?.title} title={title} status={detail}/>;
    foot=!busy&&prev("Identity",back);
  }else if(countdown&&files){content=<StudioCountdown onComplete={()=>setCountdown(false)}/>;}
  else if(s.stage==="ready"){
    content=<section className="pair coreIntro coreStart">
      <div className="coreSignature" style={{background:canvasColour,color:contrastingInk(canvasColour)}}>
        {logo?<img src={logo} alt={s.name}/>:<strong style={{fontFamily:family(s.fonts[0]?.family),fontWeight:s.fonts[0]?.weight}}>{s.name}</strong>}
        <div aria-hidden="true">{s.colours.slice(0,6).map((c,i)=><i key={i} style={{backgroundColor:c.hex}}/>)}</div>
      </div>
      <div className="words"><small><bdi>{s.name}</bdi> · Core elements</small>
        <h1>What makes it yours?</h1>
        <p>We’ll look at your story and your identity, then show you what will make <bdi>{s.name}</bdi> recognisable, even without the logo.</p>{topUp}
      </div>
    </section>;
    foot=<>{prev("Identity",back)}{next("Develop core elements",()=>void act({type:"start"}),!!s.exhausted)}</>;
  }
  else if(s.stage==="core"){
    const none=s.coreElements?.includes("none");
    content=<section className="pair coreIntro coreStart">
      <div className="coreSignature" style={{background:canvasColour,color:contrastingInk(canvasColour)}}>
        {logo?<img src={logo} alt={s.name}/>:<strong>{s.name}</strong>}
        <div aria-hidden="true">{s.colours.slice(0,6).map((c,i)=><i key={i} style={{backgroundColor:c.hex}}/>)}</div>
      </div>
      <div className="words"><small><bdi>{s.name}</bdi> · Core elements</small>
        <h1>{none?"The identity is enough.":"What holds it together."}</h1>
        <p className="coreIdea">{s.core}</p>
        <p>{none?"This direction uses no supporting graphics. Approve it to carry your logo, colour, typography and imagery into the moodboards.":
          "Review this direction before we make the moodboards. Supporting graphics are optional."}</p>
        {feedback("Core elements",s.version+"-core-"+s.revision)}
      </div>
    </section>;
    foot=<>{!none&&s.coreApproval?.canChooseNone?<button className="under" onClick={()=>void act({type:"approve_core",choice:"none"})}>
      Approve no supporting graphics</button>:prev("Identity",back)}
      {next(none?"Approve without supporting graphics":"Approve core elements",()=>void act({type:"approve_core",choice:"proposed"}),!!s.exhausted)}</>;
  }
  else if(page==="board"&&board&&preview){
    content=<section className="pair coreIntro">
      <div className="coreDetail" data-full-board={detailImage===board.image||undefined}>
        {pic(detailImage,detailImage===board.image?board.title+" moodboard":"A detail from the "+s.name+" story")}
      </div>
      <div className="words"><small><bdi>{s.name}</bdi> · Core elements</small>
        <h1>{board.opening||board.copy.split(/(?<=[.!?])\s/)[0]||board.title}</h1>
        <p className="coreIdea">{s.core}</p></div>
    </section>;
    foot=next("See three moodboards",()=>setPreview(false),!images[detailImage]);
  }
  else if(page==="board"&&board){
    nav=<Tabs numbered labels={s.boards.map(b=>b.title)} index={tab} choose={setTab}/>;
    content=<section className="choice" key={tab}>{art(board.image,board.title,"composition")}
      <div className="explain"><h1>{board.title}</h1>{s.heldBoard===board.id?
        <p role="status">We couldn’t verify this moodboard against your brief. Choose another direction or check this one again.</p>:
        <p>{board.copy}{board.feeling&&<> {board.feeling}</>}</p>}{topUp}{s.exhausted&&<p role="status">0 calls left. Ask your reviewer for a top-up before choosing another board.
        {" "}<button className="under" onClick={()=>void act()}>Check balance</button></p>}</div>
      {images[board.image]&&feedback("Moodboard · "+board.title,board.image)}
    </section>;
    foot=<><button className="under" onClick={()=>setDialog("element")}>Core element</button>
      {next(board.id===s.selected?"Continue":s.heldBoard===board.id?"Check again":"Use this moodboard",()=>board.id===s.selected?setPage("set"):
        selected?setDialog("replace"):select(),!images[board.image]||!!((pending.length||s.exhausted)&&board.id!==s.selected))}</>;
  }else if((page==="set"||page==="item")&&item){
    const all=page==="set";
    const modes=<div className="seg" data-journey-tabs="preview" role="group" aria-label="Application view">
      <Tabs labels={["In use","Layout sketches"]} index={Number(layout)} choose={n=>setLayout(n===1)}/></div>;
    const reviewChanges=()=>{setFocus(s.applications.indexOf(pending[0]));setPage("item");setDialog("change");};
    const noteBadge=(a:Picture)=>!files&&drafts[a.image]?.trim()&&<small className="pending">{s.notes?.[a.image]===drafts[a.image]?"Change noted":"Unsaved note"}</small>;
    nav=<Tabs labels={["All three",...s.applications.map(a=>a.title)]} index={all?0:focus+1} choose={chooseItem}/>;
    content=all?<section className="group"><div className="groupHead"><h1>Three designs for {s.name}.</h1>{modes}</div>
      {topUp}{s.exhausted&&!files&&<p role="status">0 calls left. You can save notes. Ask your reviewer for a top-up to continue.</p>}
      <div className="cards">{s.applications.map((a,i)=><button className="card" key={a.id} onClick={()=>chooseItem(i+1)}>
        <div className="proof">{layout?sketch(a,i):pic(a.image,a.title)}</div><div className="cardtitle"><h2>{a.title}</h2><Arrow/></div>
        <p>{a.copy}</p>{noteBadge(a)}</button>)}</div>
      {s.applications.every(a=>images[a.image])&&feedback("Brand applications",s.applications.map(a=>a.image.slice(0,32)).join("-"))}
    </section>:
      <section className="pair" key={focus}><div className="media">{layout?
        <button className="art" disabled={!images[item.image]} aria-label={"Enlarge "+item.title+" layout sketch"}
          onClick={()=>setDialog("sketch")}>{sketch(item,focus)}{magnifier}</button>:art(item.image,item.title)}</div>
        <div className="words"><small>{num(focus)} / {s.name}</small><h1>{item.title}</h1><p>{item.copy}</p>{modes}
          {!files&&<button className="under" onClick={()=>setDialog("change")}>{note.trim()?"Edit change note":"Request a change"}</button>}{noteBadge(item)}
          {images[item.image]&&feedback("Application · "+item.title,item.image)}
        </div></section>;
    foot=all?<>{files?prev("Identity",back):prev("Moodboards",()=>{setTab(s.boards.findIndex(b=>b.id===s.selected));setPage("board");})}
      {!files&&pending.length?next("Review changes ("+pending.length+")",reviewChanges):
        !files&&layout?next("Review in use",()=>setLayout(false)):
        !files&&detached.length?next("Review unsaved notes",()=>setDialog("detached")):
        !files&&s.exhausted?next("Check saved version",()=>void act()):
        !files&&s.reviewConflicts?.length?next("Review conflicts",()=>setDialog("inspect")):
        !files&&s.reviewChecks?.length?next("Review before approval",()=>setDialog("inspect"),
          s.applications.length!==3||s.applications.some(a=>!images[a.image])):
        !files&&s.storyDraft!==undefined?next("Review your story",()=>setDialog("storyReview"),
          s.applications.length!==3||s.applications.some(a=>!images[a.image])):
        next(files?"Open Brand Reveal":"Confirm all three",()=>files?setPage("case"):void act({type:"approve"},"brand-reveal"),
        s.applications.length!==3||s.applications.some(a=>!images[a.image]))}</>:<>{prev("All three",()=>setPage("set"))}
      {next(focus===2?"Review set":"Next design",()=>chooseItem(focus===2?0:focus+2))}</>;
  }else if(files&&selected){
    // When the optional hero is unavailable, the verified photographic
    // cover page is still a faithful view of this edition.
    const storyArt=storyImage&&images[storyImage]?storyImage:published?files.pages[0]:selected.image;
    nav=<Tabs labels={["Case study","Your story","Guide","Files"]} index={pages.indexOf(page)} choose={n=>setPage(pages[n])}/>;
    if(page==="case"){
      const last=slide===files.pages.length-1;
      const pageKey=files.pages[slide];
      const ground=spread?.publication&&"ground" in spread&&spread.ground&&/^#[0-9a-f]{6}$/i.test(spread.ground)?
        spread.ground:canvasColour;
      content=<StudioUnveil><div className="caseWrap" data-reflow={!!spread&&!isComposedEdition(spread)}>
        {art(pageKey,"Case study · Page "+(slide+1),"fullpage")}
        {isComposedEdition(spread)?<Transcript spread={spread} s={s} ground={ground}/>:spread&&<><article className="mobileView" data-kind={spread.kind} data-publication={spread.publication} key={pageKey}
          style={{backgroundColor:ground,color:contrastingInk(ground),
            fontFamily:spread.publication?family(s.fonts.find(f=>/^body$/i.test(f.role))?.family):undefined,
            fontWeight:spread.publication?s.fonts.find(f=>/^body$/i.test(f.role))?.weight:undefined}}>
          <ReadingView spread={spread} s={s} selected={selected} art={art} logo={logo} storyArt={storyArt}/>
        </article><button className="pdfpage" disabled={!images[pageKey]}
          onClick={()=>{setZoom(pageKey);setDialog("zoom");}}>See PDF page {magnifier}</button></>}
        {images[pageKey]&&feedback("Case study · Page "+(slide+1),pageKey)}
      </div></StudioUnveil>;
      foot=<>{prev(slide?"Previous":"Applications",()=>slide?setSlide(slide-1):setPage("set"))}
        <span className="pageNum" aria-live="polite">{num(slide)} / {num(files.pages.length-1)}</span>{next(last?"Your story":"Next",()=>last?setPage("story"):setSlide(slide+1))}</>;
    }else if(page==="story"){
      content=<section className="narrative">{art(storyArt,selected.title)}<article><small>The story of {s.name}</small>
        <h1>{selected.opening||selected.title}</h1>{files.story.split("\n\n").map((line,i)=><p key={i}>{line}</p>)}
        <StoryPurpose token={token}/>{feedback("Brand story",files.pdf+"-story")}</article></section>;
      foot=<>{prev("Case study",()=>setPage("case"))}{next("Brand guide",()=>setPage("guide"))}</>;
    }else if(page==="guide"){
      content=<section className="guide"><div className="guidePic" style={{backgroundColor:canvasColour}}>{s.logo&&pic(s.logo,s.name)}</div><div>
        <div className="rule"><small>01 / Logo</small><p>Use the full mark where people meet <bdi>{s.name}</bdi> for the first time. Leave space around it and keep its proportions.</p>
          {files.guideRules?.markUse&&<p>{files.guideRules.markUse}</p>}</div>
        <div className="rule"><small>02 / Colour</small><div className="palette">{s.colours.map((c,i)=>
          <div key={i}><i style={{background:c.hex}}/><span>{c.name}</span><small>{c.hex}{c.proportion!==undefined&&<> · {c.proportion}%</>}</small></div>)}</div></div>
        <div className="rule"><small>03 / Typography</small>{s.fonts.map((f,i)=>{
          const Sample=i===0?"h2":"p";
          return <Sample key={i} style={{fontFamily:family(f.family),fontWeight:f.weight}}>{f.family} · {f.role}{f.weight&&<> {f.weight}</>}</Sample>;
        })}</div>
        <div className="rule"><small>04 / Core elements</small><p>{s.core}</p>
          {files.guideRules?.graphics.map(g=><p key={g.device}><strong>{g.device}</strong> · {g.role} {g.variation} {g.limit}</p>)}{s.namingCulture&&<p>Cultural direction · <bdi>{s.namingCulture}</bdi></p>}</div>
        {feedback("Brand guide",files.guide)}</div></section>;
      foot=<>{prev("Your story",()=>setPage("story"))}{next("Get the files",()=>setPage("files"))}</>;
    }else{
      content=<section className="pair"><div className="media">{art(selected.image,selected.title)}</div>
        <div className="words"><small>{s.name} / {selected.title}</small><h1>Your brand files.</h1><p>Check the artwork and dimensions before printing.</p><div className="downloads">
        {([["Case study",files.pdf,"pdf"],["Brand guide",files.guide,"pdf"],["Brand kit",files.kit,"zip"]] as const).map(([title,key,ext])=>
          <button key={key} disabled={downloadStatus==="Preparing your download…"} onClick={()=>void download(key,title+"."+ext)}>{ext==="zip"?"Complete brand kit":title}
            <small>{ext==="zip"&&files.kitFileCount?files.kitFileCount+" files · ":null}{ext.toUpperCase()} ↓</small></button>)}
        </div><small role="status">{downloadStatus}</small>
        <TestingFeedback token={token??""} stage="delivery" item="Complete brand kit" version={files.kit}/>
        </div></section>;
      foot=<>{prev("Guide",()=>setPage("guide"))}{next("Done",()=>{if(!controller.current)close(s,true);})}</>;
    }
  }
  return <dialog ref={shell} className="imprintStudio" data-step={motion?"signature":countdown?"countdown":page}
    aria-label={stage} onCancel={e=>{e.preventDefault();if(!motion&&!dialog&&!countdown)back();}}
    onKeyDown={e=>{
      if(e.ctrlKey||e.metaKey||e.altKey||dialog||e.target instanceof HTMLTextAreaElement)return;
      if(e.key==="ArrowLeft"||e.key==="ArrowRight")move(e.key==="ArrowRight"?1:-1);
    }}>
    <header><div className="brand"><b>i.</b>imprint.</div><div className="studioLabel">{stage}</div>
      <div className="studioFlag"><small title={s.name}><bdi>{s.name}</bdi></small>
        <button type="button" onClick={back} disabled={busy}><svg width="18" height="18" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 12H4m6-6-6 6 6 6"/></svg>Back</button></div></header>
    <nav data-journey-tabs="sections" aria-label={stage}>{nav}</nav><main tabIndex={-1} className="studioCanvas" data-research={motion?undefined:research?"core":wait?"applications":undefined} ref={canvas}
      onTouchStart={e=>{swipe.current=e.touches.length===1&&!(e.target instanceof HTMLTextAreaElement)?{x:e.touches[0].clientX,y:e.touches[0].clientY}:null;}}
      onTouchCancel={()=>{swipe.current=null;}}
      onTouchEnd={e=>{
        const p=swipe.current;swipe.current=null;
        if(!p||e.touches.length||!e.changedTouches.length)return;
        const dx=e.changedTouches[0].clientX-p.x,dy=e.changedTouches[0].clientY-p.y;
        if(Math.abs(dx)>52&&Math.abs(dy)<35)move(dx<0?1:-1);
      }}>
        {nav&&<small className="studioContext" aria-hidden="true">{stage}</small>}
        {content}
    </main><footer>{foot}</footer>
    <dialog className={dialog==="zoom"||dialog==="sketch"?"big":""} ref={ref} onCancel={()=>setDialog(null)} aria-label="Details">
      <div className="xrow"><button onClick={()=>setDialog(null)}>Close ×</button></div>
      {dialog==="element"?<div className="element">
        {pic(detailImage,coreImage&&detailImage===coreImage?s.name+" core element":board.title+" moodboard")}<h1>Core elements</h1>{s.namingCulture&&<p data-testid="studio-culture">Cultural direction · <bdi>{s.namingCulture}</bdi></p>}<p>{s.core}</p>
        <p>The same idea runs through all three moodboards. Pick the mood you want for your designs and case study.</p>
        <button className="under" onClick={back}>Review identity</button></div>:
       dialog==="sketch"?<div className="zoomScroll" tabIndex={0}>{sketch(item,focus)}</div>:
       dialog==="zoom"?<div className="zoomScroll" tabIndex={0}><img className="expanded" src={images[zoom]} alt="Enlarged artwork"/></div>:
       dialog==="replace"&&selected?<><h1>Switch to {board.title}?</h1>
         <p>This replaces the three designs for {selected.title}. Your logo, colours and core elements stay the same.</p>
         <div className="dual"><button onClick={()=>setDialog(null)}>Cancel</button>{next("Switch moodboard",select)}</div></>:
       dialog==="inspect"?<><h1>{s.reviewConflicts?.length?"Changes needed":"Check your designs"}</h1>
         {(s.reviewConflicts?.length?s.reviewConflicts:s.reviewChecks)?.map((message,i)=><p key={i}>{message}</p>)}
         <div className="dual"><button onClick={()=>setDialog(null)}>Back to designs</button>
         {!s.reviewConflicts?.length&&next("I checked all three",()=>s.storyDraft!==undefined?setDialog("storyReview"):void act({type:"approve",inspected:true},"brand-reveal"))}</div></>:
       dialog==="storyReview"?<div className="storyReview">
         <small>{s.name}</small><h1>Review your story</h1>
         <p>These words will appear in your case study and brand kit. Edit the draft or write your own. Include only details you want to publish.</p>
         <textarea aria-label="Case study story" aria-describedby="storyHelp" aria-invalid={!!storyProblem} maxLength={storyLimit}
           value={storyValue} placeholder="What do you offer, who is it for and what makes it yours?"
           onChange={e=>setStoryEdit(e.target.value)}/>
         <small id="storyHelp" role="status">{storyProblem||storyValue.length+" / 1,100 characters"}</small>
         <div className="dual"><button onClick={()=>setDialog(null)}>Back to designs</button>
           {s.storyDraft&&storyValue!==s.storyDraft&&<button className="under" onClick={()=>setStoryEdit(undefined)}>Restore draft</button>}</div>
         {next("Approve and reveal",()=>void act({type:"approve",inspected:true,story:storyText(storyValue)},"brand-reveal"),!!storyProblem)}
       </div>:
       dialog==="detached"?<><h1>Notes for earlier designs</h1>
         <p>These edits never reached the original design. Copy anything you still need before discarding them.</p>
         {detached.map(k=><div key={k}><p>{local[k]}</p><button className="under" onClick={()=>{
           setDrafts(prev=>{const next={...prev};delete next[k];return next;});
           if(detached.length===1)setDialog(null);
         }}>Discard this note</button></div>)}</>:
       dialog==="change"?<><small>{item.title}</small><h1>What should change?</h1>
         <p>Keep your note with this design for later, or apply it to request a revision.</p>
         <textarea maxLength={2000} aria-invalid={privateNote} aria-describedby="noteHelp" value={note} aria-label="Change note" placeholder="Describe one change" onChange={e=>{const text=e.target.value;setDrafts(prev=>{
           const next={...prev};
           if(text===(s.notes?.[item.image]??""))delete next[item.image];else next[item.image]=text;
           return next;
         });}}/>
         {s.notes?.[item.image]&&local[item.image]!==undefined&&s.notes[item.image]!==note&&
          <p role="status">Currently saved on this design — {s.notes[item.image]}</p>}
         <small id="noteHelp" role="status">{privateNote?"Remove private details, contact information and links before saving.":note.length+" / 2,000 characters"}</small>
        {note.length===2000&&<small role="status">You’ve reached the limit. Check that your full request is here before saving.</small>}
        <div className="dual"><button onClick={clearNote}>Clear note</button>
         <button className="under" onClick={()=>void act({type:"keep_note",applicationId:item.id,image:item.image,note})} disabled={!note.trim()||privateNote||busy}>Keep note</button></div>
         {next("Apply change",()=>void act({type:"request_change",applicationId:item.id,note}),!note.trim()||privateNote||s.exhausted)}</>:null}
    </dialog>
  </dialog>;
}
