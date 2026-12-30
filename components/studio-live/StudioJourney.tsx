"use client";

import {useCallback,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {createPortal} from "react-dom";
import {StudioCountdown,StudioOpening,StudioResearch,StudioUnveil,type StudioStage} from "../motion/StudioMotion";
import {processing,type Screen,type Choice} from "../../src/lib/studio-live/contract";
import "./studio-live.css";

const num=(i:number)=>String(i+1).padStart(2,"0");
function Arrow(){return <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 12h17M13 5l7 7-7 7"/></svg>;}
const endpoint="/api/studio";
function headers(token?:string){return new Headers(token?{Authorization:"Bearer "+token}:{});}
async function status(token?:string,signal?:AbortSignal,current?:Screen,event?:Choice){
  const h=headers(token);
  if(event)h.set("Content-Type","application/json");
  const response=await fetch(endpoint,{signal,method:event?"POST":"GET",headers:h,cache:"no-store",redirect:"error",
    credentials:"same-origin",body:event?JSON.stringify({revision:current?.revision,version:current?.version,event}):undefined});
  if(!response.ok)throw Error("unavailable");
  const screen=await response.json() as Screen;
  if(screen.stage==="revealed"&&(!screen.delivery?.pages.length||!screen.selected||
      !screen.boards.some(board=>board.id===screen.selected)))throw Error("incomplete_delivery");
  return screen;
}
async function asset(key:string,token?:string,signal?:AbortSignal){
  const response=await fetch(endpoint+"?asset="+encodeURIComponent(key),{signal,credentials:"same-origin",
    headers:headers(token),cache:"no-store",redirect:"error"});
  if(!response.ok)throw Error("missing_asset");
  return URL.createObjectURL(await response.blob());
}
type LinkProps={token?:string;name:string;proof?:string;className?:string};
export function StudioEntry({token,name,proof,className}:LinkProps){
  const [available,setAvailable]=useState<Screen>();
  const [open,setOpen]=useState(false),[checking,setChecking]=useState(false),[issue,setIssue]=useState(false);
  const request=useRef<AbortController|null>(null);
  useEffect(()=>{
    const ctl=new AbortController();
    setAvailable(undefined);setOpen(false);setChecking(false);setIssue(false);
    void status(token,ctl.signal).then(s=>{
      if(!ctl.signal.aborted&&s.name===name&&(!proof||s.proof===proof))setAvailable(s);
    }).catch(()=>{ /* No entitlement. Keep the existing review and saved work available. */ });
    return ()=>{ctl.abort();request.current?.abort();request.current=null;};
  },[token,name,proof]);
  if(!available||available.name!==name||(proof&&proof!==available.proof))return null;
  async function resume(){
    if(!available||request.current)return;
    const ctl=request.current=new AbortController();
    setChecking(true);setIssue(false);
    try{
      // The job can advance while the client reviews their identity in another tab.
      const current=await status(token,ctl.signal);
      if(ctl.signal.aborted)return;
      if(current.version!==available.version||current.proof!==available.proof||current.name!==name)throw Error("changed");
      setAvailable(current);setOpen(true);
    }catch{if(!ctl.signal.aborted)setIssue(true);}
    finally{if(!ctl.signal.aborted){request.current=null;setChecking(false);}}
  }
  return <><button type="button" className={className} data-testid="open-studio" disabled={checking}
    onClick={()=>void resume()}>{checking?"Checking your work…":available.stage==="ready"?"Continue to Core elements":"Open your brand"}</button>
    {issue&&<p role="alert">We couldn’t verify this identity. Refresh your saved work and try again.</p>}
    {open&&createPortal(<StudioJourney initial={available} token={token} close={s=>{setAvailable(s);setOpen(false);}}/>,document.body)}</>;
}

type Panel="board"|"set"|"item"|"case"|"story"|"guide"|"files";
type Motion=StudioStage|null;
function resting(s:Screen):Panel{
  return s.stage==="revealed"?"case":s.stage==="review"?"set":"board";
}
function initialMotion(s:Screen):Motion{
  if(s.stage==="ready"||s.stage==="research")return "core-elements";
  if(s.stage==="building"||s.stage==="verifying")return "brand-reveal";
  if(s.stage==="planning"||s.stage==="applications")return "brand-applications";
  return null;
}
function Tabs({labels,index,choose}:{labels:string[];index:number;choose:(n:number)=>void}){
  return <>{labels.map((label,i)=><button key={i} aria-pressed={index===i} onClick={()=>choose(i)}>{label}</button>)}</>;
}

export function StudioJourney({initial,token,close}:{initial:Screen;token?:string;close:(s:Screen)=>void}){
  const [s,setScreen]=useState(initial),[page,setPage]=useState<Panel>(resting(initial));
  const [motion,setMotion]=useState<Motion>(initialMotion(initial));
  const [tab,setTab]=useState(Math.max(0,s.boards.findIndex(b=>b.id===s.selected)));
  const [focus,setFocus]=useState(0),[slide,setSlide]=useState(0);
  const [dialog,setDialog]=useState<"element"|"change"|"zoom"|"replace"|null>(null);
  const [draft,setDraft]=useState<{image:string;note:string}>();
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
  const note=draft&&draft.image===item?.image?draft.note:"";
  const accept=useCallback((next:Screen)=>{
    if(next.version!==initial.version||next.proof!==initial.proof||next.revision<s.revision)throw Error("changed");
    setScreen(next);
    if(s.revision===next.revision&&s.stage===next.stage)return;
    if(next.stage==="revealed"&&s.stage!=="revealed"){
      setPage("case");setSlide(0);setCountdown(true);
    }else if(next.stage==="review"){setPage("set");}
    else if(next.stage==="boards"){setPage("board");}
    else if(next.stage==="ready")setMotion("core-elements");
    if(next.selected)setTab(Math.max(0,next.boards.findIndex(b=>b.id===next.selected)));
  },[initial.version,initial.proof,s.stage,s.revision]);
  const act=useCallback(async(event?:Choice,intro?:Motion)=>{
    if(controller.current)return;
    setSending(event?.type??"reload");setError("");setDialog(null);
    if(intro)setMotion(intro);
    const ctl=controller.current=new AbortController();
    try{
      const next=await status(token,ctl.signal,s,event);
      if(!ctl.signal.aborted){
        accept(next);
        if(event?.type==="request_change")setDraft(undefined);
        // A status refresh never repeats a chargeable request.
        if(!event)setRefresh(n=>n+1);
      }
    }catch{if(!ctl.signal.aborted){setMotion(null);setError("We couldn’t confirm the latest step. Check the saved version before trying again.");}}
    finally{if(!ctl.signal.aborted){controller.current=null;setSending(null);}}
  },[accept,s,token]);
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
  },[page,slide,tab,focus,motion,s.stage,countdown]);
  // Schedule the first request outside the opening's mount cycle, including in
  // reduced-motion and React strict mode. An ambiguous failure needs a fresh check.
  const [start,setStart]=useState(false);
  useEffect(()=>{
    if(!start||s.stage!=="ready")return;
    setStart(false);void act({type:"start"});
  },[start,s.stage,act]);
  useEffect(()=>{
    // Let the opening finish before polling. A quick export must still show
    // the fingerprint, even if the server has already verified every page.
    if(motion||!processing(s.stage)||busy||error)return;
    const ctl=new AbortController();let timer=0;
    async function check(){
      try{
        const next=await status(token,ctl.signal);
        if(ctl.signal.aborted)return;
        if(next.revision!==s.revision||next.stage!==s.stage||next.buildPhase!==s.buildPhase){accept(next);return;}
        timer=window.setTimeout(check,2000);
      }catch{if(!ctl.signal.aborted)setError("Connection interrupted. Check the saved version to continue.");}
    }
    timer=window.setTimeout(check,1500);
    return ()=>{clearTimeout(timer);ctl.abort();};
  },[s.stage,s.revision,s.buildPhase,token,accept,busy,error,refresh,motion]);
  const needed=[s.logo,...s.boards.map(b=>b.image),...s.applications.map(a=>a.image),
    files?.pages[slide],files?.pages[slide+1]].filter((x):x is string=>!!x).join(",");
  useEffect(()=>{
    const ctl=new AbortController();
    for(const key of new Set(needed.split(",").filter(Boolean))){
      if(urls.current.has(key))continue;
      void asset(key,token,ctl.signal).then(async url=>{
        try{const img=new Image();img.src=url;await img.decode();}
        catch{URL.revokeObjectURL(url);throw Error("bad_image");}
        if(ctl.signal.aborted)return URL.revokeObjectURL(url);
        urls.current.set(key,url);setImages(old=>({...old,[key]:url}));
      }).catch(()=>{if(!ctl.signal.aborted){setDialog(null);setError("A saved image couldn’t be opened.");}});
    }
    return ()=>ctl.abort();
  },[token,needed,refresh]);
  async function download(key:string,name:string){
    if(fileRequest.current)return;
    const ctl=fileRequest.current=new AbortController();
    setDownloadStatus("Preparing your download…");
    try{
      const url=await asset(key,token,ctl.signal);
      if(ctl.signal.aborted)return URL.revokeObjectURL(url);
      const a=document.createElement("a");
      a.href=url;a.download=s.name.replace(/[^\p{L}\p{N} -]+/gu,"").trim()+" - "+name;
      document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),45000);
      setDownloadStatus("Download prepared.");
    }catch{if(!ctl.signal.aborted)setDownloadStatus("We couldn’t open that file. Please try again.");}
    finally{fileRequest.current=null;}
  }
  const wait=busy||processing(s.stage)||start,logo=s.logo?images[s.logo]:undefined;
  const pages:Panel[]=["case","story","guide","files"];
  const reveal=pages.includes(page)||motion==="brand-reveal"||sending==="approve"||["building","verifying","failed"].includes(s.stage);
  const stage=reveal?"Brand Reveal":motion==="core-elements"||!s.boards.length?"Core elements":
    page==="board"&&!["planning","applications","changes"].includes(s.stage)&&!busy?"Choose a moodboard":"Brand Applications";
  const pic=(key:string,alt:string)=>images[key]?<img src={images[key]} alt={alt}/>:<span className="loading" role="status">Opening artwork…</span>;
  const art=(key:string,alt:string,style="")=><button className={"art "+style} aria-label={"Enlarge "+alt} disabled={!images[key]}
    onClick={()=>{setZoom(key);setDialog("zoom");}}>{pic(key,alt)}
    <span className="zoom"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10" cy="10" r="6.7"/><path d="m15 15 6 6M7 10h6m-3-3v6"/></svg></span></button>;
  const next=(label:string,onClick:()=>void,disabled=false)=><button className="primary" disabled={disabled||busy} onClick={onClick}>{label}<Arrow/></button>;
  const prev=(label:string,onClick:()=>void)=><button className="prev" onClick={onClick}><Arrow/>{label}</button>;
  const back=()=>{if(!controller.current)close(s);};
  const chooseItem=(i:number)=>{if(i===0)setPage("set");else{setFocus(i-1);setPage("item");}};
  function move(by:1|-1){
    if(wait||error||dialog||motion||countdown)return;
    if(page==="board"&&board)setTab((tab+by+s.boards.length)%s.boards.length);
    if(page==="case"&&files)setSlide(Math.max(0,Math.min(slide+by,files.pages.length-1)));
    if(page==="item"&&item)chooseItem(focus+1+by>s.applications.length?0:focus+1+by);
  }
  const select=()=>void act({type:"select",boardId:board.id},"brand-applications");
  let content:ReactNode,nav:ReactNode,foot:ReactNode;
  if(error){
    content=<section className="middle"><h1>Let’s pick this back up.</h1><p role="alert">{error}</p></section>;
    foot=<>{prev("Identity",back)}{next("Check saved version",()=>void act())}</>;
  }else if(motion){
    const needsLogo=s.logo&&(motion==="brand-reveal"||motion==="brand-applications");
    content=needsLogo&&!logo?<span role="status">Opening your artwork…</span>:
      <StudioOpening stage={motion} brandName={s.name} logoUrl={logo}
        onComplete={()=>{setMotion(null);if(s.stage==="ready")setStart(true);}}/>;
  }else if(!busy&&(s.stage==="paused"||s.stage==="failed")){
    content=<section className="middle"><h1>We paused here.</h1><p>Your approved work is saved. Retrying can use more of the project’s generation allowance.</p></section>;
    foot=<>{prev("Identity",back)}{next("Retry this step",()=>void act({type:"retry"}))}</>;
  }else if(wait||countdown&&!images[files?.pages[0]??""]){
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
    content=<section className="middle"><h1>Ready to explore?</h1><p>Your identity is saved. Start when you’re ready for three moodboards.</p></section>;
    foot=<>{prev("Identity",back)}{next("Start Core elements",()=>void act({type:"start"}))}</>;
  }
  else if(page==="board"&&board){
    nav=<Tabs labels={s.boards.map((b,i)=>num(i)+"  "+b.title)} index={tab} choose={setTab}/>;
    content=<section className="choice" key={tab}>{art(board.image,board.title,"composition")}
      <div className="explain"><h1>{board.title}</h1><p>{board.copy}</p></div></section>;
    foot=<><button className="under" onClick={()=>setDialog("element")}>Core element</button>
      {next(board.id===s.selected?"Continue":"Use this moodboard",()=>board.id===s.selected?setPage("set"):
        selected?setDialog("replace"):select(),!images[board.image])}</>;
  }else if((page==="set"||page==="item")&&item){
    const all=page==="set";
    nav=<Tabs labels={["All three",...s.applications.map(a=>a.title)]} index={all?0:focus+1} choose={chooseItem}/>;
    content=all?<section className="group"><div className="groupHead"><h1>Three designs for {s.name}.</h1><small>{selected?.title}</small></div>
      <div className="cards">{s.applications.map((a,i)=><button className="card" key={a.id} onClick={()=>chooseItem(i+1)}>
        <div className="proof">{pic(a.image,a.title)}</div><div className="cardtitle"><h2>{a.title}</h2><Arrow/></div>
        <p>{a.copy}</p></button>)}</div></section>:
      <section className="pair" key={focus}><div className="media">{art(item.image,item.title)}</div>
        <div className="words"><small>{num(focus)} / {s.name}</small><h1>{item.title}</h1><p>{item.copy}</p>
          {!files&&<button className="under" onClick={()=>setDialog("change")}>Request a change</button>}</div></section>;
    foot=all?<>{files?prev("Identity",back):prev("Moodboards",()=>{setTab(s.boards.findIndex(b=>b.id===s.selected));setPage("board");})}
      {next(files?"Open Brand Reveal":"Confirm all three",()=>files?setPage("case"):void act({type:"approve"},"brand-reveal"),
        s.applications.length!==3||s.applications.some(a=>!images[a.image]))}</>:<>{prev("All three",()=>setPage("set"))}
      {next(focus===2?"Review set":"Next design",()=>chooseItem(focus===2?0:focus+2))}</>;
  }else if(files&&selected){
    nav=<Tabs labels={["Case study","Your story","Guide","Files"]} index={pages.indexOf(page)} choose={n=>setPage(pages[n])}/>;
    if(page==="case"){
      const last=slide===files.pages.length-1;
      content=<StudioUnveil><div className="caseWrap">{art(files.pages[slide],"Case study · Page "+(slide+1),"fullpage")}</div></StudioUnveil>;
      foot=<>{prev(slide?"Previous":"Applications",()=>slide?setSlide(slide-1):setPage("set"))}
        <span className="pageNum" aria-live="polite">{num(slide)} / {num(files.pages.length-1)}</span>{next(last?"Your story":"Next",()=>last?setPage("story"):setSlide(slide+1))}</>;
    }else if(page==="story"){
      content=<section className="narrative">{art(selected.image,selected.title)}<article><small>The story of {s.name}</small>
        <h1>{selected.title}</h1>{files.story.split("\n\n").map((line,i)=><p key={i}>{line}</p>)}</article></section>;
      foot=<>{prev("Case study",()=>setPage("case"))}{next("Brand guide",()=>setPage("guide"))}</>;
    }else if(page==="guide"){
      content=<section className="guide"><div className="guidePic">{s.logo&&pic(s.logo,s.name)}</div><div>
        <div className="rule"><small>01 / Logo</small><p>Use the approved master and keep its proportions.</p></div>
        <div className="rule"><small>02 / Colour</small><div className="palette">{s.colours.map((c,i)=>
          <div key={i}><i style={{background:c.hex}}/><span>{c.name}</span><small>{c.hex}</small></div>)}</div></div>
        <div className="rule"><small>03 / Type</small>{s.fonts.map((f,i)=><p key={i}>{f.family} · {f.role}</p>)}</div>
        <div className="rule"><small>04 / Core elements</small><p>{s.core}</p></div></div></section>;
      foot=<>{prev("Your story",()=>setPage("story"))}{next("Get the files",()=>setPage("files"))}</>;
    }else{
      content=<section className="pair"><div className="media">{art(selected.image,selected.title)}</div>
        <div className="words"><small>{s.name} / {selected.title}</small><h1>Your brand files.</h1><div className="downloads">
        {([["Case study",files.pdf,"pdf"],["Brand guide",files.guide,"pdf"],["Brand kit",files.kit,"zip"]] as const).map(([title,key,ext])=>
          <button key={key} disabled={downloadStatus==="Preparing your download…"} onClick={()=>void download(key,title+"."+ext)}>{title}<small>{ext.toUpperCase()} ↓</small></button>)}
        </div><small role="status">{downloadStatus}</small></div></section>;
      foot=<>{prev("Guide",()=>setPage("guide"))}{next("Done",back)}</>;
    }
  }
  return <dialog ref={shell} className="imprintStudio" data-step={motion?"signature":countdown?"countdown":page}
    aria-label={stage} onCancel={e=>{e.preventDefault();if(!motion&&!dialog&&!countdown)back();}}
    onKeyDown={e=>{
      if(e.ctrlKey||e.metaKey||e.altKey||dialog)return;
      if(e.key==="ArrowLeft"||e.key==="ArrowRight")move(e.key==="ArrowRight"?1:-1);
    }}>
    <header><div className="brand"><b>i.</b>imprint.</div><div className="studioLabel">{stage}</div>
      <button className="studioFlag" onClick={back} disabled={busy}>Back</button></header>
    <nav aria-label={stage}>{nav}</nav><main tabIndex={-1} className="studioCanvas" ref={canvas}
      onTouchStart={e=>{swipe.current=e.touches.length===1?{x:e.touches[0].clientX,y:e.touches[0].clientY}:null;}}
      onTouchCancel={()=>{swipe.current=null;}}
      onTouchEnd={e=>{
        const p=swipe.current;swipe.current=null;
        if(!p||e.touches.length||!e.changedTouches.length)return;
        const dx=e.changedTouches[0].clientX-p.x,dy=e.changedTouches[0].clientY-p.y;
        if(Math.abs(dx)>52&&Math.abs(dy)<35)move(dx<0?1:-1);
      }}>{content}</main><footer>{foot}</footer>
    <dialog className={dialog==="zoom"?"big":""} ref={ref} onCancel={()=>setDialog(null)} aria-label="Details">
      <div className="xrow"><button onClick={()=>setDialog(null)}>Close ×</button></div>
      {dialog==="element"?<div className="element"><h1>Core elements</h1><p>{s.core}</p>
        <p>All three moodboards share this identity. Your pick sets the look of your applications and case study.</p>
        <button className="under" onClick={back}>Review identity</button></div>:
       dialog==="zoom"?<div className="zoomScroll" tabIndex={0}><img className="expanded" src={images[zoom]} alt="Enlarged artwork"/></div>:
       dialog==="replace"&&selected?<><h1>Switch to {board.title}?</h1>
         <p>This replaces the three designs for {selected.title}. Your logo, colours and core elements stay the same.</p>
         <div className="dual"><button onClick={()=>setDialog(null)}>Cancel</button>{next("Switch moodboard",select)}</div></>:
       dialog==="change"?<><h1>What should change?</h1><p>Only this application will be revised.</p>
         <textarea maxLength={2000} value={note} aria-label="Change note" onChange={e=>setDraft({image:item.image,note:e.target.value})}/>
         {next("Apply change",()=>void act({type:"request_change",applicationId:item.id,note}),!note.trim())}</>:null}
    </dialog>
  </dialog>;
}
