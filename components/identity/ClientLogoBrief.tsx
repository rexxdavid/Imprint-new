"use client";

import {logoKinds,logoFeelings,selectableKinds,type LogoIntent,type ClientBrief} from "../../src/lib/identity-engine/logo-intent";
import {useEffect,useRef,useState,type FormEvent,type ReactNode} from "react";
import {logoInitials,type LogoBrief,type LogoProject} from "../../src/lib/identity-engine/logo-contract";
import {LogoIntro,NextArrow} from "./LogoIntroduction";
import s from "./client-logo.module.css";

export type ClientAccess={
  token:string; project:Omit<LogoProject,"sessionId">; archiveScope:string; ready:boolean; message:string;
};
type Fields=Exclude<keyof LogoBrief,"preference"|"format"|"secondary"|"initials">;
type Props={
  client:ClientAccess; brief:ClientBrief; setBrief:(brief:ClientBrief)=>void;
  topic:string; setTopic:(topic:string)=>void; consent:boolean; confirm:(approved:boolean)=>void;
  canStart:boolean; busy:boolean; start:(e:FormEvent<HTMLFormElement>)=>void; progress:ReactNode;
  saved:{id:string;name:string;updated:string}[]; restore:(id:string)=>void; warning:string; reload?:()=>void;
};
const options=[
  ["none","Logo only","No extra mark"],
  ["monogram","Monogram","Logo + initials"],
  ["symbol","Symbol","Logo + icon"],
  ["surprise","Surprise me","Explore an icon"],
] as const;

const decide="Let IMPRINT decide";
const counts=["IMPRINT chooses all three.","You chose one. IMPRINT chooses two.",
  "You chose two. IMPRINT chooses one.","You chose all three."];
const empty:LogoIntent={kinds:[],feelings:[],essential:false};
function toggle<T>(items:T[],value:T){
  return items.includes(value)?items.filter(v=>v!==value):items.length<3?[...items,value]:items;
}

function FeelingSheet({value,close,save}:{value:LogoIntent;close:()=>void;save:(i:LogoIntent)=>void}){
  const modal=useRef<HTMLDialogElement>(null);
  const [draft,setDraft]=useState(value);
  const {feelings,essential}=draft;
  useEffect(()=>{
    const node=modal.current!;
    node.showModal();
    return ()=>node.close();
  },[]);
  return <dialog className={s.feelings} ref={modal} aria-labelledby="feeling-title"
    onCancel={e=>{e.preventDefault();close()}}>
    <h2 id="feeling-title">How should it feel?</h2>
    <p>Choose up to three feelings for all three logos. Or let IMPRINT use what you told Ava.</p>
    <button type="button" className={s.auto} aria-pressed={!feelings.length}
      onClick={()=>setDraft({...draft,feelings:[],essential:false})}>{decide}</button>
    <div className={s.moods} role="group" aria-label="Choose your own">
      {logoFeelings.map(f=>{
        const active=feelings.includes(f);
        return <button key={f} type="button" aria-pressed={active}
          disabled={!active&&feelings.length===3} onClick={()=>{
            const next=toggle(feelings,f);
            setDraft({...draft,feelings:next,essential:!!next.length&&essential});
          }}>{f}</button>;
      })}
    </div>
    {!!feelings.length&&<label className={s.consent}>
      <input type="checkbox" checked={essential} onChange={e=>setDraft({...draft,essential:e.currentTarget.checked})}/>
      These feelings are essential
    </label>}
    <div className={s.sheetActions}><button type="button" className={s.minor} onClick={close}>Cancel</button>
      <button type="button" className={s.primary} onClick={()=>save(draft)}>Save feeling</button></div>
  </dialog>;
}

// Geometry explains the catalogue categories. These are examples, never generated concepts.
function KindPreview({kind,name}:{kind:LogoIntent["kinds"][number];name:string}){
  const initials=logoInitials(name);
  const first=initials.match(/^\p{L}\p{M}*/u)?.[0]??"";
  const leaf=<path d="M-12 12C-18-4-7-13 14-14C14 4 8 16-8 15L6-6-14 17Z"/>;
  const word=(x:number,y:number,width:number,size:number,label=name)=>
    <text x={x} y={y} textAnchor="middle" textLength={Math.min(width,Math.max(1,Array.from(label).length)*size*.59)}
      lengthAdjust="spacingAndGlyphs" fontWeight="760" fontSize={size}>{label}</text>;
  return <svg aria-hidden="true" viewBox="0 0 120 56" className={s.example} fill="currentColor">
    {kind==="wordmark"?word(60,36,104,24):
      kind==="initials"?word(60,40,78,34,initials):
      kind==="letter"?<g fontFamily="Georgia,serif" fontStyle="italic">{word(60,44,42,46,first)}</g>:
      kind==="picture"?<g transform="translate(60 28) scale(1.25)">{leaf}</g>:
      kind==="abstract"?<g transform="translate(60 28) rotate(45)">
        <rect x="-22" y="-14" width="12" height="28" rx="6"/>
        <rect x="-6" y="-21" width="12" height="42" rx="6"/>
        <rect x="10" y="-14" width="12" height="28" rx="6"/></g>:
      kind==="mascot"?<g fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
        <path d="M40 22L38 7L52 14Q60 11 68 14L82 7L80 22Q90 48 60 48Q30 48 40 22Z"/>
        <path d="M50 27v2m20-2v2m-12 3h4l-2 2zM53 37q4 4 7-2q3 6 7 2"/></g>:
      kind==="combo"?<><g transform="translate(20 27) scale(.85)">{leaf}</g>{word(75,34,74,18)}</>:
      kind==="badge"?<><path d="M20 9H100V30Q94 44 60 50Q26 44 20 30Z" fill="none" stroke="currentColor" strokeWidth="3"/>
        {word(60,32,66,17)}</>:
      <g fill="none" stroke="currentColor" strokeWidth="2.75" strokeLinejoin="round" strokeLinecap="round">
        <circle cx="73" cy="15" r="7"/><path d="M22 39L46 13L72 40M60 26L64 22L92 40M38 43H99M45 49H77M37 24L47 28L52 22"/>
      </g>}
  </svg>;
}

function DesignChoices({brief,update}:{brief:ClientBrief;update:(patch:Partial<ClientBrief>)=>void}){
  const [editing,setEditing]=useState(false);
  const intent=brief.logoIntent??empty;
  const {kinds,feelings,essential}=intent;
  const available=selectableKinds(brief);
  const choose=(i:LogoIntent)=>update({logoIntent:i.kinds.length||i.feelings.length?i:undefined});
  return <section className={s.intent} aria-labelledby="logo-types">
    <h2 id="logo-types">What catches your eye?</h2>
    <p>Pick up to three logo types. We’ll make one of each and choose the rest for you.</p>
    <button type="button" className={s.auto} aria-pressed={!kinds.length}
      onClick={()=>choose({...intent,kinds:[]})}>{decide}</button>
    <p role="status" className={s.hint}>{counts[kinds.length]}</p>
    <button type="button" aria-haspopup="dialog" className={s.feel} onClick={()=>setEditing(true)}>
      Feeling{essential?" · required":""}<span>{feelings.join(" · ")||decide}</span><NextArrow/>
    </button>
    {editing&&<FeelingSheet value={intent} close={()=>setEditing(false)}
      save={draft=>{choose(draft);setEditing(false)}}/>}
    <div role="group" aria-label="Logo types" aria-describedby="kind-hint" className={s.kinds}>
      {logoKinds.map(([id,title,subtitle])=>{
        const index=kinds.indexOf(id),valid=available.includes(id);
        const hint=valid?subtitle:id==="initials"?"Needs two initials":"Needs a letter";
        return <button type="button" data-testid={"kind-"+id} key={id} aria-pressed={index>=0}
          disabled={index<0&&(!valid||kinds.length===3)} onClick={()=>choose({...intent,kinds:toggle(kinds,id)})}>
          <span aria-hidden="true">{index>=0?index+1:""}</span>
          <KindPreview kind={id} name={brief.name}/>
          <strong>{title}</strong><small>{hint}</small>
        </button>;
      })}
    </div>
    <p id="kind-hint" className={s.hint}>Examples only. Tap again to remove a choice.</p>
  </section>;
}

export function ClientLogoBrief({client,brief,setBrief,topic,setTopic,consent,confirm,canStart,busy,start,progress,
  saved,restore,warning,reload}:Props){
  const {project,ready}=client;
  const scope=project.scope;
  const [review,setReview]=useState(!brief.business||!brief.personality||!brief.audience);
  const update=(patch:Partial<ClientBrief>)=>{
    const next={...brief,...patch};
    setBrief(next);
    confirm(false);
  };
  const incompatible=brief.logoIntent?.kinds.some(k=>!selectableKinds(brief).includes(k));
  const field=(key:Fields,label:string,hint:string,rows=1,optional=false)=>{
    const props={name:key,required:!optional,readOnly:key==="name"||(key==="research"&&scope?.decision==="refine"),value:brief[key],placeholder:hint,
      onChange:(e:{currentTarget:{value:string}})=>update({[key]:e.currentTarget.value}),
      maxLength:key==="name"?48:key==="research"?800:320};
    return <label className={s.field}>{label}{optional&&<span> · optional</span>}
      {rows>1?<textarea {...props} rows={rows}/>:<input {...props} pattern={optional?undefined:".*\\S.*"}/>}
    </label>
  };
  return <LogoIntro>
    <h1>A logo for <strong>{brief.name}</strong></h1>
    <p>Explore three directions shaped by your story. Compare the logos, then open their annotated sketches to see how each idea developed.</p>
    {project.namingCulture&&<p className={s.hint} data-testid="logo-culture">Cultural direction · <bdi>{project.namingCulture}</bdi>. We’ll include this in visual research. To change it, return to Naming.</p>}
    {saved.length>0&&<details className={s.saved} open>
      <summary>Your saved sketches ({saved.length})</summary>
      {saved.map(item=><button key={item.id} type="button" data-testid="paid-open-case" disabled={busy} onClick={()=>restore(item.id)}>
        <span>{item.name}</span>
        <time dateTime={item.updated}>{new Date(item.updated).toLocaleString(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})}</time>
        <NextArrow/>
      </button>)}
    </details>}

    <form onSubmit={start} data-testid="client-logo-brief">
      <fieldset disabled={busy}>
        {scope?.decision==="refine"&&<div className={s.hint}>
          <strong>Refine your existing logo</strong>
          <p>{scope.missingDetail?"We need a clear description of the original before starting. Review the material with Ava.":scope.instruction}</p>
          <p>We’ll use these notes as constraints. Compare the result against the original before approving it.</p>
        </div>}
        {!!scope?.resolve.length&&<label className={s.consent}>
          <input name="scopeChoice" type="checkbox" required onChange={()=>confirm(false)}/>
          <span>I’ve decided to explore new options for {scope.resolve.join(", ")}. My original files will stay unchanged.</span>
        </label>}
        <details className={s.details} open={review} onToggle={e=>setReview(e.currentTarget.open)} onInvalid={()=>setReview(true)}>
          <summary>Review your brief <span>From Ava{project.nameSource==="naming"?" & Naming":""}</span></summary>
          <div className={s.edit}>
            <p>{project.sources.join(" · ")}. Changes here apply only to your logo.</p>
            {field("name","Confirmed spelling","")}
            {field("meaning","The story behind the name","What does it mean to you?",3,true)}
            {field("business","What you offer","Your product or service",2)}
            {field("audience","Your audience","Who should recognise this mark?",2)}
            {field("positioning","What sets you apart","What makes you different?",2,true)}
            {field("personality","How it should feel","A few words about your brand",2)}
            {field("avoid","What to avoid","Any symbols or colours to leave out?",2,true)}
            {field("research","Reference notes","Materials, culture or observations",3,true)}
            {!!project.designEvidence?.length&&<details className={s.saved} data-testid="logo-dna">
              <summary>Brand DNA used for your designs</summary>
              {project.designEvidence.map((line,i)=><p key={i}>{line}</p>)}
            </details>}
          </div>
        </details>
        <DesignChoices brief={brief} update={update}/>
        <div className={s.pair}>
          {field("use","Where will it appear?","e.g. Packaging, signs")}
          <label className={s.field}>Public search terms
            <input name="publicTopic" type="text" value={topic} minLength={2} maxLength={85} required placeholder="Category and market"
              onChange={e=>{setTopic(e.currentTarget.value);confirm(false)}}/>
          </label>
        </div>
        <p className={s.hint}>Use up to ten public keywords. Leave out names and contact details.</p>
        <div className={s.options} role="group" aria-label="Additional brand mark">
          <div>Would you like a mark you can use on its own?</div>
          {options.map(([value,title,subtitle])=><button key={value} type="button" data-testid={"client-mark-"+value}
            aria-pressed={(brief.secondary??"none")===value} onClick={()=>update({secondary:value,initials:value==="monogram"?logoInitials(brief.name):undefined})}>
            {title}<small>{subtitle}</small>
          </button>)}
        </div>
        {brief.secondary==="monogram"&&<label className={s.field}>Letters to combine · one to three
          <input required maxLength={24} data-testid="paid-initials" value={brief.initials??""}
            onChange={e=>update({initials:e.target.value.normalize("NFC")})}/>
        </label>}
        {brief.secondary==="monogram"?<p className={s.hint}>Choose a logo first. You can develop a monogram from its lettering when the name is present.</p>
          :brief.secondary&&brief.secondary!=="none"&&<p className={s.hint}>Choose a logo first. You can take a downloadable icon directly from its artwork for free, or request separate symbol research.</p>}
        {incompatible&&<p role="alert">Your current initials no longer match a selected logo type. Adjust the letters or deselect that type.</p>}
        {ready&&<p className={s.hint}>This study uses up to $2.96 from the shared generation budget. An independent AI review checks the pencil sketches before inking and the finished logo before selection. You’ll see any direction that needs more work.</p>}
        {ready?<><label className={s.consent}>
          <input data-testid="paid-consent" type="checkbox" required checked={consent} disabled={!canStart||incompatible} onChange={e=>confirm(e.target.checked)}/>
          <span>I agree to share the reviewed brief, Brand DNA, visual references and drawings with OpenAI via OpenRouter for research and critique. IMPRINT will search Exa using public keywords, visit public image sources anonymously and send drawing instructions and sketches directly to OpenAI for drawing and editing.</span>
        </label>
        <button type="submit" data-testid="paid-start" className={s.primary} disabled={!canStart||!consent||incompatible||!!scope?.missingDetail}>
          {busy?"Creating your logos…":"Generate 3 logos"} <NextArrow/>
        </button></>:<p role="status">{client.message||"Generation is unavailable right now. You can still review this brief."}</p>}
        {(!ready||warning)&&<button type="button" className={s.minor} onClick={reload}>Reload brief</button>}
      </fieldset>
      {progress}
      <p className={s.hint}>Sketches are saved privately in this browser. Download your study to keep it on another device.</p>
    </form>
  </LogoIntro>;
}
