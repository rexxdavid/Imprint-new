"use client";

import {useState,type FormEvent,type ReactNode} from "react";
import {logoInitials,type LogoBrief,type LogoProject} from "../../src/lib/identity-engine/logo-contract";
import {LogoIntro,NextArrow} from "./LogoIntroduction";
import s from "./client-logo.module.css";

export type ClientAccess={
  token:string; project:Omit<LogoProject,"sessionId">; archiveScope:string; ready:boolean; message:string;
};
type Fields=Exclude<keyof LogoBrief,"preference"|"format"|"secondary"|"initials">;
type Props={
  client:ClientAccess; brief:LogoBrief; setBrief:(brief:LogoBrief)=>void;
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

export function ClientLogoBrief({client,brief,setBrief,topic,setTopic,consent,confirm,canStart,busy,start,progress,
  saved,restore,warning,reload}:Props){
  const {project,ready}=client;
  const [review,setReview]=useState(!brief.business||!brief.personality||!brief.audience);
  const update=(patch:Partial<LogoBrief>)=>{setBrief({...brief,...patch});confirm(false)};
  const field=(key:Fields,label:string,hint:string,rows=1,optional=false)=>{
    const props={name:key,required:!optional,readOnly:key==="name",value:brief[key],placeholder:hint,
      onChange:(e:{currentTarget:{value:string}})=>update({[key]:e.currentTarget.value}),
      maxLength:key==="name"?48:key==="research"?800:320};
    return <label className={s.field}>{label}{optional&&<span> · optional</span>}
      {rows>1?<textarea {...props} rows={rows}/>:<input {...props} pattern={optional?undefined:".*\\S.*"}/>}
    </label>
  };
  return <LogoIntro>
    <h1>A logo for <strong>{brief.name}</strong></h1>
    <p>Explore three directions shaped by your story. Compare the logos, then open their annotated sketches to see how each idea developed.</p>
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
        {ready&&<p className={s.hint}>This study uses up to $2.96 from the shared generation budget. An independent AI review checks the pencil sketches before inking and the finished logo before selection. You’ll see any direction that needs more work.</p>}
        {ready?<><label className={s.consent}>
          <input data-testid="paid-consent" type="checkbox" required checked={consent} disabled={!canStart} onChange={e=>confirm(e.target.checked)}/>
          <span>I agree to share the reviewed brief, Brand DNA, visual references and drawings with OpenAI via OpenRouter for research and critique. IMPRINT will search Exa using public keywords, visit public image sources anonymously and send drawing instructions and sketches directly to OpenAI for drawing and editing.</span>
        </label>
        <button type="submit" data-testid="paid-start" className={s.primary} disabled={!canStart||!consent}>
          {busy?"Creating your logos…":"Generate 3 logos"} <NextArrow/>
        </button></>:<p role="status">{client.message||"Generation is unavailable right now. You can still review this brief."}</p>}
        {(!ready||warning)&&<button type="button" className={s.minor} onClick={reload}>Reload brief</button>}
      </fieldset>
      {progress}
      <p className={s.hint}>Sketches are saved privately in this browser. Download your study to keep it on another device.</p>
    </form>
  </LogoIntro>;
}
