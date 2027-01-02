"use client";
import {useEffect, useId, useRef, useState, type ReactNode} from "react";
import {pricePositions,pricePositionHint} from "../src/lib/price-position";
import {privateAvaText} from "../src/lib/ava-privacy";
import {resolveLaunch} from "../src/lib/ava-current";
import {FIELD_LABELS} from "../src/lib/questions";
import {AvaSphere} from "./AvaSphere";
import styles from "./ava.module.css";

// A quick pick edits the same unsaved text as the keyboard. The server
// decides which prompts are eligible. No pick is inferred or sent on tap.
const channelOptions=["Instagram","WhatsApp","Website","Market stall","Retail"];
export function QuickChoices({field,id,value,change,waiting}:{
  field:"price"|"channels"|"launch"; id:string; value:string; change:(text:string)=>void; waiting:boolean;
}) {
  const single=field!=="channels";
  const choices=field==="launch"?["Online only"]:field==="price"?pricePositions:channelOptions;
  const parts=single?[value]:value.split(",");
  const includes=(item:string)=>parts.some(part=>part.trim().toLowerCase()===item.toLowerCase());
  const custom=single && !!value.trim() && !choices.some(includes);
  const nextValue=(item:string)=>{
    if(single)return includes(item)?"":item;
    if(includes(item))return parts.filter(p=>p.trim().toLowerCase()!==item.toLowerCase()).join(",").trim();
    const text=value.trimEnd();
    return text?text+(text.endsWith(",")?" ":", ")+item:item;
  };
  const full=!single && choices.some(item=>!includes(item) && nextValue(item).length>480);
  return <div className={styles.quickChoices}>
    <div className={styles.tools}>
      <small id={id+"-hint"}>{field==="launch"
        ? custom?"Clear your answer to choose Online only.":"Enter a city or place, or choose Online only."
        : custom?"Clear your answer to use a price range.":full?"Shorten your answer to add more options.":
          single?pricePositionHint:"Choose as many as you like or type your own."}</small>
      <small aria-live="polite">{value.trim()?"Unsaved":"Not answered"}</small>
    </div>
    <div role="group" aria-labelledby={id+"-question"} aria-describedby={id+"-hint"}>
      {choices.map(item=>{
        const next=nextValue(item);
        return <button type="button" key={item} aria-pressed={includes(item)} aria-controls={id}
          disabled={waiting||custom||next.length>480} onClick={()=>change(next)}>{item}</button>;
      })}
    </div>
  </div>;
}

type Row={field:string;question:string;value:string;limit?:number};
type Props={
  rows:Row[];save?:(index:number,value:string)=>void;back:()=>void;next:()=>void;
  primary:string;transcript?:boolean;error?:string;correcting?:boolean;waiting?:boolean;children?:ReactNode;
};
const titles:Record<string,string>={
  offer:"What you offer",audience:"Who it’s for",need:"What they need",difference:"What makes it different",
  feeling:"How it should feel",price:"Your price range",channels:"Where people can buy",launch:"Where you’re starting",
};
const label=(row:Row)=>titles[row.field]||FIELD_LABELS[row.field]||row.question;

function ReviewEditor({row,close,save,correcting,waiting,transcript,error}:{
  row:Row;close:()=>void;save?:(value:string)=>void;correcting:boolean;waiting:boolean;transcript:boolean;error?:string;
}){
  const id=useId();
  const ref=useRef<HTMLDialogElement>(null);
  const [draft,write]=useState(row.value);
  const field=row.field;
  const text=draft.trim();
  const prefix=correcting?"I’d like to correct my earlier answer about "+label(row).toLowerCase()+". ":"";
  const limit=(row.limit??480)-prefix.length;
  const invalid=privateAvaText(text);
  const unchanged=(correcting||transcript)&&(!text||text===row.value.trim());
  const readonly=!save;
  const [submitted,setSubmitted]=useState<string>();
  useEffect(()=>{
    if(submitted&&row.value===submitted&&!waiting)close();
  },[submitted,waiting,row.value,close]);
  const valid=!waiting&&!readonly&&!invalid&&!unchanged&&text.length<=limit;
  useEffect(()=>{
    const el=ref.current;
    if(!el)return;
    el.showModal();
    el.querySelector("h2")?.focus({preventScroll:true});
    return ()=>el.close();
  },[]);
  return <dialog ref={ref} className={styles.answerSheet} aria-labelledby={id+"-question"}
    onCancel={event=>{event.preventDefault();if(!waiting)close()}}>
    <div className={styles.sheetHeading}>
      <h2 tabIndex={-1} id={id+"-question"}>{row.question}</h2>
      <button type="button" disabled={waiting} onClick={close} aria-label="Close"><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M5 5l14 14M5 19 19 5"/></svg></button>
    </div>
    <div className={styles.sheetContent}>
      {readonly?<p>{row.value||"Not answered"}</p>:<>
        {!transcript&&(field==="price"||field==="channels"||field==="launch")&&
          <QuickChoices field={field} id={id} value={draft} change={write} waiting={waiting}/>}
        <textarea rows={transcript?5:field==="price"||field==="launch"?1:3} id={id} data-testid="review-input"
          aria-labelledby={id+"-question"} maxLength={limit} value={draft}
          placeholder={!transcript&&field==="launch"?"City or place":"Your answer"} onChange={e=>write(e.target.value)}
          disabled={waiting} aria-invalid={invalid||text.length>limit}/>
        {invalid?<small role="alert">Leave out contact details, passwords and private information.</small>:
          text.length>limit?<small role="alert">Shorten this answer by {text.length-limit} characters.</small>:
          transcript?<small>{submitted&&error?<span role="alert">{error}</span>:"Your original answer stays in your transcript."}</small>:
          field==="launch"&&text&&!resolveLaunch(text)?.place?<small role="status">I can keep this as a note. Add a city or choose Online only to set a market.</small>:
          correcting?<small>Review your correction before sending it to Ava. The original answer stays in your transcript.</small>:
          <small>You can leave this open.</small>}
      </>}
    </div>
    <div className={styles.reviewActions}>
      <button type="button" disabled={waiting} onClick={close}>{readonly?"Done":"Cancel"}</button>
      {!readonly&&<button type="button" className={styles.primary} data-testid="review-save" disabled={!valid}
        onClick={()=>{if(valid){if(transcript)setSubmitted(text);save(prefix+text);if(!transcript)close()}}}>{correcting?"Review correction":"Save answer"}</button>}
    </div>
  </dialog>;
}

// The preview edits its in-memory notes. In a live session, past transcript
// lines are immutable and only a new founder-approved answer can correct them.
export function AvaAnswerReview({rows,save,back,next,primary,children,transcript=false,error,correcting=false,waiting=false}:Props){
  const level=useRef(0);
  const title=useRef<HTMLHeadingElement>(null);
  const [index,select]=useState<number|null>(null);
  const row=index===null?null:rows[index];
  useEffect(()=>{window.scrollTo(0,0);title.current?.focus({preventScroll:true})},[]);
  return <section className={styles.answerReview} data-testid="ava-answer-review" data-transcript={transcript||undefined}>
    <div className={styles.reviewSpread}>
      <div className={styles.reviewLead}>
        <div className={styles.reviewSphere}><AvaSphere level={level} phase="idle"/></div>
        <h1 ref={title} tabIndex={-1}>Did I get that right?</h1>
        <p>{transcript?"Tap any answer to change it. I’ll check everything you’ve shared before we go on.":correcting?save?"Pick an answer to send a correction. Finishing closes our conversation.":"Check your answers before we finish.": "Tap an answer to change it. You can leave a detail open."}</p>
        {children}
      </div>
      <div className={styles.reviewNotes}>
        <h2>What I heard</h2>
        {rows.map((item,i)=><button key={i} type="button" data-testid={"review-"+item.field}
          aria-haspopup="dialog" disabled={waiting} onClick={()=>select(i)}>
          <span><strong>{transcript?item.question:label(item)}</strong>
            <span data-testid="review-row-value" dir="auto">{item.value.trim()||"Not answered"}</span>
          </span>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 5l7 7-7 7"/>
          </svg>
        </button>)}
      </div>
    </div>
    <div className={styles.reviewActions}>
      <button type="button" onClick={back} disabled={waiting}>{transcript?"Download transcript":<><span aria-hidden="true">← </span>Back to Ava</>}</button>
      <button type="button" onClick={next} disabled={waiting} className={styles.primary} data-testid={correcting?"ava-finish":"review-next"}>
        {primary} <span aria-hidden="true">→</span>
      </button>
    </div>
    {row&&index!==null&&<ReviewEditor row={row} waiting={waiting} correcting={correcting} transcript={transcript} error={error}
      close={()=>select(null)} save={save?value=>save(index,value):undefined}/>}
  </section>;
}
