"use client";

import {StudioResearch} from "./motion/StudioMotion";
import {AvaAnswerReview} from "./AvaAnswerReview";
import { TestingFeedback } from "./TestingFeedback";
import { privateAvaText } from "../src/lib/ava-privacy";

import {ClosingRange} from "./ClosingRange";
import {currentOffers,rangeMatchesOffers,type ProductRange} from "../src/lib/product-range";
import {Strategy} from "./Strategy";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AvaMemory, AvaMode } from "../src/lib/ava-supervisor";
import type { AvaMaterialContext } from "../src/lib/ava-materials";
import { MaterialsEditor, SavedMaterials, useIntakeDraft, type Upload } from "./AvaMaterials";
import ClientLogo from "./identity/ClientLogo";
import {LogoAccess} from "./identity/LogoAccess";
import NamingStudio from "./naming/NamingStudio";
import { sampleText, withoutExample } from "../src/lib/ava-examples";
import { canConfirmExistingName, namingEntry } from "../src/lib/naming-access";
import { spellingHeader } from "../src/lib/ava-spelling";
import { ImprintMark } from "./ImprintMark";
import { HeaderActions } from "./HeaderActions";
import { AvaAudio, ConversationAudio, AUDIO_LIMIT_SECONDS, type AudioPhase } from "./ava-audio";
import { AVA_CLOSING_LINE, localVoiceReply, voiceAnswerDeadline } from "../src/lib/ava-voice-policy";
import { playAvaOnDevice } from "./ava-local-voice";
import type { IntakeDraft } from "./client-intake";
import { answerGuide, unchangedExample } from "./ava-answer-guide";
import { AvaSphere } from "./AvaSphere";
import styles from "./ava.module.css";

function VoiceMark({pause=false}:{pause?:boolean}) {
  return <svg className={styles.voiceMark} aria-hidden="true" width="19" height="19" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth={pause?3:1.9}>
    {pause ? <path d="M8 5v14M16 5v14"/> : <path d="M3 10v4M7.5 6v12M12 3v18M16.5 8v8M21 10v4"/>}
  </svg>;
}

// Use only a fresh intake's explicitly kept brand. Do not display the
// contact name, inspiration files, references or a prior visitor's draft.
function WelcomeTicket({ intake }: { intake?: IntakeDraft }) {
  const name=intake?.name,logo=intake?.logo;
  const label=name?.disposition==="keep"&&!name.inspiration&&!privateAvaText(name.value)?name.value.trim():"";
  const file=logo?.disposition==="keep"&&!logo.inspiration
    ?logo.uploads.find(item=>["image/png","image/webp","image/jpeg"].includes(item.type)):undefined;
  const [preview,setPreview]=useState<{file:File;url:string}>();
  useEffect(()=>{
    if(!file||!URL.createObjectURL)return;
    const url=URL.createObjectURL(file);
    setPreview({file,url});
    return ()=>URL.revokeObjectURL(url);
  },[file]);
  return <div className={styles.ticket}>
    <div className={styles.clipper}/>
    {file&&preview?.file===file?
      <img src={preview.url} alt="" onError={()=>setPreview(undefined)}/>:
      <strong dir="auto" data-long={label.length>8||undefined}>{label||"imprint."}</strong>}
  </div>;
}

export function AvaWelcome({ intake, resume, busy, notice, onStart, sample, contact, resumePrevious, switchStart }: {
  intake?: IntakeDraft;
  sample: boolean;
  resumePrevious?: () => void;
  switchStart?: () => void;
  contact: { name:string; email:string; setName:(value:string)=>void; setEmail:(value:string)=>void };
  resume: boolean; busy: boolean; notice: string; onStart: () => void;
}) {
  const level = useRef(0);
  const page = useRef<HTMLElement>(null);
  const details = useRef<HTMLDivElement>(null);
  // A phone keyboard can both shrink and pan the viewport without changing
  // dvh. Keep the frame in view and move only the optional fields inside it.
  useEffect(() => {
    const viewport = window.visualViewport;
    const root = page.current, pane = details.current;
    if (!viewport || !root || !pane) return;
    const fit = () => {
      if (viewport.scale !== 1 || !viewport.height) {
        root.style.removeProperty("--welcome-height");
        root.style.removeProperty("--welcome-top");
        return;
      }
      root.style.setProperty("--welcome-height", viewport.height + "px");
      root.style.setProperty("--welcome-top", Math.max(0, viewport.offsetTop) + "px");
      const field = document.activeElement;
      if (field instanceof HTMLInputElement && pane.contains(field) && pane.clientHeight) {
        const area = pane.getBoundingClientRect(), input = field.getBoundingClientRect();
        const gap = Math.min(6, Math.max(0, (area.height - input.height) / 2));
        if (input.bottom > area.bottom - gap) pane.scrollTop += input.bottom - area.bottom + gap;
        else if (input.top < area.top + gap) pane.scrollTop += input.top - area.top - gap;
      }
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    pane.addEventListener("focusin", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
      pane.removeEventListener("focusin", fit);
    };
  }, []);
  return <main ref={page} className={styles.page} data-stage="welcome" data-testid="ava-welcome">
    <div className={`${styles.bar} ${styles.sessionBar}`}>
      <div className="imprint-brand-lockup"><ImprintMark decorative /><span className="wordmark">imprint.</span></div>
      <span className={styles.duration} data-testid="ava-time-hint">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
          <circle cx="10" cy="10" r="8"/><path d="M10 5.5V10l3 1.7"/>
        </svg>About 5 minutes
      </span>
    </div>
    <div className={styles.layout}>
      <div className={styles.presence} data-state="idle" data-testid="ava-presence">
        <div className={styles.arrival+" "+styles.arriving} aria-hidden="true">
          <div className={styles.deskshadow}/>
          <div className={styles.folio}><div className={styles.lip}/><div className={styles.cover}><strong>i.</strong><i/></div></div>
          <div className={styles.voiceObject}><div className={styles.orbit}><AvaSphere phase="idle" level={level} /></div></div>
          <WelcomeTicket intake={resume?undefined:intake}/>
          <div className={styles.record}>{[8,13,34,15,23,40,65,47,22,32,57,30,18,28,12,8].map((height,i)=>
            <span key={i} style={{height:height+"%",animationDelay:(i*.08)+"s"}}/>)}</div>
        </div>
      </div>
      <form className={styles.welcome} aria-labelledby="ava-title" method="post"
        onSubmit={event => { event.preventDefault(); if (!busy) onStart(); }}>
        <h1 id="ava-title">{resume ? "Welcome back." : "Hi, I’m Ava."}</h1>
        {!resume && <p className={styles.avaRole}>Your AI brand strategist</p>}
        <div ref={details} className={styles.welcomeDetails} data-testid="ava-welcome-details">
          <p>{resume ? "Pick up where you left off with Ava. If you’ve finished, you can review your transcript and fill in any remaining details." :
            "One sentence is enough to start. You can bring a name, a logo or just an idea. I’ll help you tell its story."}</p>
          {!resume && <div className={styles.contactForm}>
            <div className={styles.contactFields}>
              <label>Your name
                <input data-testid="ava-name" type="text" autoComplete={sample ? "off" : "name"} maxLength={200}
                  value={contact.name} onChange={event=>contact.setName(event.target.value)} disabled={busy}
                  placeholder="First name" aria-describedby="ava-contact-note" />
              </label>
              <label>Email address
                <input data-testid="ava-email" type="email" autoComplete={sample ? "off" : "email"} maxLength={200}
                  value={contact.email} onChange={event=>contact.setEmail(event.target.value)} disabled={busy}
                  placeholder="you@example.com" spellCheck={false} autoCapitalize="none" aria-describedby="ava-contact-note" />
              </label>
            </div>
            <small id="ava-contact-note">{sample ? "Optional preview fields. These details stay on this screen." :
              "Both are optional. IMPRINT saves them for your consultant. Ava won’t see them."}</small>
          </div>}
          {switchStart && <button className="client-resume-link" type="button" disabled={busy} onClick={switchStart}>
            {resume ? "Start a new interview" : "Return to your saved interview"} →
          </button>}
          {notice && <div className={styles.notice} role="status">{notice}</div>}
        </div>
        <button className={styles.welcomeStart} type="submit" data-testid="ava-start" disabled={busy}>
          {busy ? "Opening…" : resume ? "Resume with Ava" : "Start with Ava"} <span aria-hidden="true">→</span>
        </button>
        {resumePrevious && <button className={`${styles.previous} client-resume-link`} type="button" disabled={busy} onClick={resumePrevious}>
          Resume your earlier interview →
        </button>}
        <p className={styles.boundary}>Finish anytime. Return in this browser to review saved answers.</p>
      </form>
    </div>
  </main>;
}

type Session = {
  aiProvider?:"openai"|"openrouter"; aiProviderLabel?:string; aiModels?:{ava:string;realtime:string;transcription:string}; providerScope?:string; audioScope?:string; reviewScope?:string;
  revision: number;
  mode: AvaMode;
  semantic: boolean;
  audio: boolean;
  voiceAvailable: boolean;
  strategyAvailable?:boolean;
  liveInterview?: boolean;
  voiceCheck?: boolean;
  streamExercise?: boolean;
  followUpCheck?: boolean;
  checkSlots?: number;
  expiresAt: string | null;
  hardEndsAt: string | null;
  finalAnswerUntil?: string | null;
  busy: boolean;
  memory: AvaMemory;
  topUp?: {field:string; question:string}[];
  topUpSaved?: boolean;
  reviewLocked?:boolean;
  reviewQuestion?:{field:string;question:string;hint?:string};
  corrections?: {field:string;question:string;missing:boolean;label:string}[];
  spoken: Record<string, string>;
  receipts: { mode: string; outcome: string }[];
};
type ExtraAnswer = {field:string; answer:string};
type Intent =
  | { action: "consent"; semantic: boolean; audio: boolean; audioScope?:string;providerScope?:string; prepare?: true; startingFromScratch?: true }
  | { action: "begin" }
  | { action:"reassess" }
  | { action:"editAnswer";turn:number;answer:string }
  | { action:"clarify";field:string;answer:string|null }
  | { action: "spellings"; values: string[] }
  | { action: "range"; range: ProductRange|null; confirm:true }
  | { action: "topup"; answers: ExtraAnswer[]; confirm:true }
  | { action: "mode"; mode: AvaMode }
  | { action: "materials"; context: AvaMaterialContext; uploads: Upload[] }
  | { action: "review"; index: number; reviewConsent:string }
  | { action: "answer" | "finish"; text: string; id: string };
type Panel = "privacy" | "voice" | "materials" | null;
const phaseLabels = { idle: "Ready", listening: "Listening", thinking: "Thinking", speaking: "Speaking" };
const limit = 1200;
const privateNotice = "Remove contact details, passwords or keys before sending. This answer hasn’t been saved.";
const answerAttempts = (s: Session) => s.receipts.filter(r => ["opening", "voice", "write"].includes(r.mode)).length;
const checkOver = (s: Session) => !!s.voiceCheck && (s.receipts.length >= (s.checkSlots || (s.followUpCheck ? 2 : 3))
  || s.receipts.some(r => r.outcome !== "complete" && !(s.streamExercise && r.outcome==="listening_cancelled")));
const answerLimit = (s: Session) => !s.liveInterview && answerAttempts(s) >= 20;
const voiceLimit = (s: Session) => checkOver(s) || !s.liveInterview &&
  s.receipts.filter(r => r.mode === "voice" || r.mode === "opening").length >= 12;
const needsGreeting = (s: Session) => !s.followUpCheck && !s.memory.turns.length &&
  (!answerAttempts(s) || (!!s.liveInterview && s.receipts.filter(r => r.mode === "opening" &&
    !["complete","reserved"].includes(r.outcome)).length === answerAttempts(s)));
function deadline(s: Session) {
  return s.expiresAt ? Date.parse(s.hardEndsAt || s.expiresAt) : Infinity;
}
function voiceOpen(s: Session) {
  return s.semantic && s.audio && s.voiceAvailable && s.mode === "voice" && !s.memory.done &&
    !s.busy && !voiceLimit(s) && !answerLimit(s) && !!s.expiresAt && voiceAnswerDeadline(s, deadline(s)) > Date.now();
}

async function request(token: string, signal: AbortSignal, intent?: Intent | { action: "material"; upload: Upload }, revision?: number): Promise<Session> {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  let path = "/api/sessions/current/ava";
  let body: string | FormData | undefined;
  if (intent?.action === "material") {
    path += "/material";
    const { file, kind, note, disposition } = intent.upload;
    body = new FormData();
    body.set("revision", String(revision));
    body.set("kind", kind);
    body.set("note", note);
    body.set("disposition", disposition ?? "undecided");
    body.set("file", file, "brand-material");
  } else if (intent) {
    headers["content-type"] = "application/json";
    if (intent.action === "review") {
      path += "/review";
      body = JSON.stringify({ revision, index: intent.index, reviewConsent: intent.reviewConsent });
    } else if (intent.action === "materials") {
      body = JSON.stringify({ action: intent.action, context: intent.context, revision });
    } else body = JSON.stringify({ ...intent, revision });
  }
  const response = await fetch(path, {
    method: intent ? "POST" : "GET", headers, mode: "same-origin", redirect: "error", credentials: "same-origin", cache: "no-store", signal, body,
  });
  if (!intent && !response.ok) {
    throw new Error([401, 403, 404, 410].includes(response.status) ? "restore_access" : "restore_server");
  }
  const { state, error } = await response.json();
  // A failed review can still commit a receipt and preserve the original file.
  if (intent?.action === "review" && response.status === 502 && state) return state;
  if (!response.ok || !state) throw new Error(error || "session_unavailable");
  return state;
}

// Audio replies follow an answer. The next turn's prompt is what Ava actually said.
function questionAt(session: Session, index: number) {
  const { turns, question } = session.memory;
  // A drift receipt records what was heard. The saved follow-up is the only
  // question we should show as current when the two disagree.
  if (index===turns.length && question && ["speech_drift","audio_interrupted"].includes(session.receipts.at(-1)?.outcome ?? "")) return question;
  const prior = turns[index - 1];
  return (index === 0 && session.spoken["0"]) || (prior && session.spoken[prior.id]) || turns[index]?.question || question;
}

function Transcript({ session, expanded }: { session: Session; expanded: boolean }) {
  const turns = session.memory.turns;
  return (
    <details className={styles.transcript} data-testid="ava-transcript" open={expanded}>
      <summary>Transcript <span>{turns.length} {turns.length === 1 ? "answer" : "answers"}</span></summary>
      {!session.memory.done && session.memory.materials && <SavedMaterials providerLabel={session.aiProviderLabel} value={session.memory.materials} />}
      <ol>
        {turns.map((turn, i) => (
          <li key={turn.id}>
            <b>Ava</b><p>{questionAt(session, i)}</p>
            <b>You · {turn.mode === "voice" ? "Voice" : "Text"}</b><p>{turn.answer}</p>
            {session.memory.spellings?.map((row,j) => row.turn === turn.id && row.value &&
              <p key={j}>Confirmed spelling · <b>{row.value}</b> for “{row.heard}”</p>)}
          </li>
        ))}
      </ol>
      {!!session.memory.topUp?.length && <section data-testid="ava-topup-notes">
        <h3>Additional answers</h3>
        <p>These notes were added after the interview.</p>
        {session.memory.topUp.map(row=><div key={row.field}>
          <b>{row.question}</b><p>{row.answer}</p>
        </div>)}
      </section>}
    </details>
  );
}

const spellingQuestions = {
  brand: "How do you spell your brand name?",
  candidate: "How do you spell the name you’re considering?",
  place: "How do you spell the place you mentioned?",
  language: "Which language did you mean for the name?",
};

function ConfirmExistingName({token,session,open}:{token:string;session:Session;open:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [text,setText]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const name=text.normalize("NFC").trim();
  const spelling=session.memory.spellings?.find(row=>row.kind==="brand"&&row.value)?.value;
  async function confirm(){
    if(!name||busy)return;
    setBusy(true);setError("");
    try{
      const result=await fetch("/api/identity/confirm-name",{method:"POST",credentials:"same-origin",redirect:"error",
        headers:{authorization:"Bearer "+token,"content-type":"application/json"},
        body:JSON.stringify({action:"keep",name,approval:true,revision:session.revision})});
      const data=await result.json();
      if(result.ok&&data.confirmed===true){dialog.current?.close();open();return}
      setError(data.error==="invalid_name"||data.error==="name_unavailable"?
        "Check the spelling. Enter just the brand name, without links or instructions.":
        "We couldn’t verify this name. Refresh to check the latest saved details.");
    }catch{setError("We couldn’t verify the change. Refresh to check your saved name.")}
    finally{setBusy(false)}
  }
  return <>
    <button type="button" data-testid="ava-keep-name" onClick={()=>dialog.current?.showModal()}>Keep my existing name →</button>
    <dialog className={styles.confirmBrand} ref={dialog} aria-labelledby="confirm-brand-title"
      onCancel={event=>{event.stopPropagation();if(busy)event.preventDefault()}}>
      <form className={styles.contactForm} onSubmit={event=>{event.preventDefault();void confirm()}}>
        <h3 id="confirm-brand-title">What name should appear on your logo?</h3>
        <div className={styles.contactFields}>
          <label>Brand name
            <input data-testid="ava-brand-name" autoComplete="off" required maxLength={48} value={text} disabled={busy}
              onChange={event=>{setText(event.target.value);setError("")}}/>
          </label>
        </div>
        {spelling&&<small>Your saved spelling is <strong>{spelling}</strong>. Enter it exactly as shown.</small>}
        <small>Confirming locks this spelling for your logo. You’ll review the design brief before any work starts.</small>
        {error&&<small role="alert">{error}</small>}
        <div>
          <button type="submit" data-testid="ava-confirm-brand" disabled={busy||!name||!!spelling&&name!==spelling}>
            {busy?"Saving…":"Confirm name and continue →"}
          </button>
          <button type="button" disabled={busy} onClick={()=>dialog.current?.close()}>Cancel</button>
        </div>
      </form>
    </dialog>
  </>;
}

type ReviewIntent=Extract<Intent,{action:"editAnswer"|"reassess"|"topup"|"clarify"|"spellings"|"range"}>;

function QuickCheck({question,waiting,send,back,error}:{
  question:NonNullable<Session["reviewQuestion"]>;waiting:boolean;send:(intent:ReviewIntent)=>void;
  back:()=>void;error:string;
}){
  const [text,write]=useState("");
  const level=useRef(0);
  const title=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{window.scrollTo(0,0);title.current?.focus({preventScroll:true})},[]);
  const answer=text.trim().normalize("NFC");
  const submit=(value:string|null)=>send({action:"clarify",field:question.field,answer:value});
  const invalid=privateAvaText(answer);
  return <section className={styles.quickCheck} data-testid="ava-quick-check">
    <div className={styles.reviewSphere}><AvaSphere level={level} phase="idle"/></div>
    <span className={styles.overline}>Ava · Quick check</span>
    <h1 id="quick-question" ref={title} tabIndex={-1}>{question.question}</h1>
    {question.hint&&<p>You wrote “{question.hint}” in your notes.
      <button type="button" disabled={waiting||!!text||question.hint.length>480}
        onClick={()=>write(question.hint!)}>Use this wording</button></p>}
    <textarea aria-labelledby="quick-question" placeholder="Your answer" rows={3} maxLength={480} value={text}
      onChange={event=>write(event.target.value)} disabled={waiting}/>
    {(invalid||error)&&<p role="alert">{invalid?privateNotice:error}</p>}
    <div className={styles.reviewActions}>
      <button type="button" onClick={back} disabled={waiting}>Review answers</button>
      <button type="button" onClick={()=>submit(null)} disabled={waiting}>Leave open</button>
      <button className={styles.primary} type="button" disabled={waiting||invalid||!answer}
        onClick={()=>submit(answer)}>Continue →</button>
    </div>
  </section>;
}

function ClosingPage({token,session,unsentText,unheard,waiting,send,operation,error,onOpenNaming,onOpenLogo}:{
  token:string;session:Session;unsentText:string;unheard:boolean;waiting:boolean;
  send:(intent:ReviewIntent)=>void;operation:string|null;error:string;onOpenNaming:()=>void;onOpenLogo:()=>void;
}){
  const {spellings=[],turns,done,range,review,topUp=[]}=session.memory;
  const entry=namingEntry(session.memory);
  const [draft,setDraft]=useState<string[]>([]);
  const [attempted,setAttempted]=useState(false);
  const [editing,edit]=useState(false);
  const pending=spellings.filter(row=>row.value===undefined);
  const values=pending.map((_,i)=>(draft[i]??"").trim().normalize("NFC"));
  const [failed,setFailed]=useState(false);
  const offers=done?currentOffers(session.memory):[];
  const rangeReady=rangeMatchesOffers(range,offers);
  const locked=!!session.reviewLocked;
  const save=(values:string[])=>send({action:"spellings",values});
  const last=session.spoken[String(turns.length)];
  const showReview=()=>{edit(true);setDraft([]);setAttempted(false)};
  const notes=topUp.filter(n=>session.corrections?.some(c=>c.field===n.field)||session.topUp?.some(q=>q.field===n.field));
  const rows=[
    ...turns.map((t,i)=>({field:t.focus,question:withoutExample(questionAt(session,i)),value:t.answer,limit})),
    ...notes.map(n=>({field:n.field,question:n.question,value:n.answer,limit:480})),
  ];
  function download() {
    setFailed(false);
    const lines = ["IMPRINT  /  Your conversation with Ava", ""];
    turns.forEach((turn,i) => {
      lines.push("Ava",questionAt(session,i),"");
      const edits=review?.previous.filter(e=>e.turn===turn.id)??[];
      for(const e of edits)lines.push("You · Earlier answer",e.answer,"");
      lines.push(edits.length?"You · Corrected":turn.mode==="voice"?"You · Voice":"You · Text",turn.answer,"");
    });
    if (last) lines.push("Ava",last,"");

    for (const row of spellings) if (row.value)
      lines.push("Confirmed spelling · Answer " + row.turn, "“" + row.heard + "” → " + row.value, "");
    if (session.memory.topUp?.length) {
      lines.push("Additional answers", "These notes were added after the interview.", "");
      for (const row of session.memory.topUp) lines.push(row.question, row.answer, "");
    }
    try {
      const file = new Blob(["\uFEFF", lines.join("\r\n")], { type: "text/plain;charset=utf-8" });
      const link = document.createElement("a");
      const url = URL.createObjectURL(file);
      try {
        link.href = url;
        link.download = "IMPRINT-Conversation-with-Ava.txt";
        document.body.appendChild(link);
        link.click();
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
    } catch { setFailed(true); }
  }
  const alerts=<>
    {error&&<p role="alert" className={styles.notice}>{error}</p>}
    {failed&&<p role="alert">The download didn’t work. You can still copy your answers here.</p>}
    {unheard&&<p role="alert">I couldn’t hear the last answer. You can add it when you review your answers.</p>}
    {!!unsentText.trim()&&<div className={styles.notice} data-testid="ava-unsent">
      <p role="alert">Your last draft wasn’t sent. You can copy it into an answer.</p>
      <textarea aria-label="Unsent draft" readOnly rows={3} value={unsentText}/>
    </div>}
  </>;
  if(!done)return <section className={styles.closing}>{alerts}<Transcript session={session} expanded/>
    <button type="button" onClick={download}>Download transcript</button></section>;
  if(operation==="reassess")return <StudioResearch entrance="foundation" brandName="IMPRINT"
    title="Reviewing your answers" status="I’m checking what you’ve shared, including your notes."/>;
  if(!locked&&(!review?.checked||editing))return <div data-testid="ava-closing">
    <AvaAnswerReview transcript rows={rows} primary={review?.checked?"Continue":"Start research"}
      waiting={waiting} error={error} back={download} next={()=>{
        edit(false);
        if(!review?.checked)send({action:"reassess"});
      }} save={(index,value)=>{
        const turn=turns[index];
        if(turn)send({action:"editAnswer",turn:turn.id,answer:value});
        else send({action:"topup",confirm:true,answers:[{field:notes[index-turns.length].field,answer:value}]});
      }}>
      {alerts}
      <small>You’ll choose what to share before any public search.</small>
    </AvaAnswerReview>
  </div>;
  if(!locked&&session.reviewQuestion)return <QuickCheck key={session.reviewQuestion.field}
    question={session.reviewQuestion} waiting={waiting} send={send} back={showReview} error={error}/>;
  const checkSpelling=!locked&&pending.length>0;
  const chooseProducts=!locked&&offers.length>0&&!rangeReady;
  return (<section className={styles.closing} data-testid="ava-closing">
    {alerts}
    {!locked&&<button type="button" onClick={showReview} disabled={waiting}>← Review answers</button>}
    {checkSpelling && (
        <form className={styles.nameCheck} data-testid="ava-name-check" aria-labelledby="ava-name-title"
          onSubmit={event => { event.preventDefault(); if (!waiting) { setAttempted(true); save(values); } }}>
          <h2 id="ava-name-title">A quick spelling check</h2>
          <p>Type the spelling you’d like me to use. Leave anything you’re unsure of blank. Your original answers stay in the transcript.</p>
          {spellings.map((row,i) => row.value &&
            <p key={"saved-"+i}>Already saved · “{row.heard}” → <b>{row.value}</b></p>)}
          {pending.map((row,i) => (
            <div className={styles.contactFields} key={i}>
              <label>{spellingQuestions[row.kind]}
                <small>In answer {row.turn}, I heard “{row.heard}”.</small>
                <input maxLength={60} disabled={waiting} autoComplete="off" spellCheck={false} autoCorrect="off"
                  value={draft[i] ?? ""} onChange={event => {
                    const next = [...draft];
                    next[i] = event.target.value;
                    setDraft(next);
                    setAttempted(false);
                  }} />
              </label>
            </div>
          ))}
          {attempted && !waiting && <p role="alert">I couldn’t confirm the save. Check your connection and spelling, then try again.</p>}
          <button type="submit" disabled={waiting} data-testid="ava-save-names" className={values.some(Boolean) ? styles.primary : undefined}>
            {waiting ? "Saving…" : values.some(Boolean) ? "Save spellings" : "Skip spelling check"}
          </button>
        </form>
      )}
      {!locked&&!checkSpelling&&<ClosingRange offers={offers} saved={range} ready={rangeReady}
        waiting={waiting} save={range=>send({action:"range",range,confirm:true})}/>}
      {!checkSpelling&&!chooseProducts&&<>
      <Transcript session={session} expanded={false}/>
      <button type="button" data-testid="ava-download-transcript" onClick={download}>Download transcript</button>
      <TestingFeedback token={token} stage="ava" item="Interview" version={String(session.revision)}/>
      <Strategy next={entry} key={session.revision} enabled={session.strategyAvailable} token={token} interview={session.revision}
        waiting={waiting} unfinished={false} onReview={locked?undefined:showReview}>
      <section className={styles.nextPhase} aria-labelledby="ava-next-title">
        {!rangeReady&&<p>You can open saved work. To start new design work, confirm what you sell in your answers first.</p>}
        {entry==="requested" ? <>
          <h2 id="ava-next-title">Find a name that feels like you.</h2>
          <p>Choose a language or cultural tradition, or leave it open. You’ll check your Brand DNA and approve the search before IMPRINT explores names in groups of five.</p>
          <button type="button" className={styles.primary} data-testid="ava-open-naming" disabled={waiting}
            onClick={onOpenNaming}>Continue to naming →</button>
        </> : <>
          {entry==="optional"&&<>
            <h2>Still looking for a name?</h2>
            <p>Explore names for your business, product or service. You can review your brief before you decide to start research.</p>
            <button type="button" className={styles.primary} data-testid="ava-request-naming" disabled={waiting}
              onClick={onOpenNaming}>Continue to naming →</button>
          </>}
          <LogoAccess token={token} disabled={waiting} open={onOpenLogo}
            fallback={<>
          <span className={styles.overline}>Visual identity</span>
          <h2 id="ava-next-title">Logo, typography and colour</h2>
          <p>Your interview is saved. Review your answers above before you start any design work.</p>
          </>}/>
        </>}
        {entry==="requested"&&<LogoAccess token={token} disabled={waiting} open={onOpenLogo}/>}
      </section></Strategy>
      {done&&canConfirmExistingName(session.memory)&&<section className={styles.nextPhase}>
        <ConfirmExistingName token={token} session={session} open={onOpenLogo}/>
      </section>}
      </>}
    </section>
  );
}

function Consent({ session, voice, disabled, save, close }: {
  session: Session; voice: boolean; disabled: boolean; save: (intent: Intent, prepare: boolean) => void; close: () => void;
}) {
  const [semantic, setSemantic] = useState(session.semantic);
  const [needsName, setNeedsName] = useState(false);
  const intake=useIntakeDraft();
  const initial = !session.semantic && !session.memory.turns.length && !session.memory.done;
  // Revision zero is the first grant only. Withdrawing before answering
  // must not re-offer the choice or change a previously saved preference.
  const prepareDraft=!!intake && initial && !session.voiceCheck && session.revision===0;
  const offerNaming = !prepareDraft && initial && session.revision===0 && !session.voiceCheck && !session.expiresAt &&
    !session.receipts.length && !session.memory.materials && !session.memory.startingFromScratch;
  const allowVoice = session.semantic && session.voiceAvailable && !session.memory.done &&
    !voiceLimit(session) && !answerLimit(session) && !!session.expiresAt && deadline(session) > Date.now();
  function submit(audio: boolean, prepare = false) {
    if (disabled || (!session.semantic && !semantic) || (prepare && !initial)) return;
    if (audio && !session.audio && (!voice || !allowVoice || deadline(session) <= Date.now())) return;
    save({
      action: "consent", semantic, audio: semantic && audio,
      ...(offerNaming && semantic && needsName ? {startingFromScratch:true as const} : {}),
      providerScope:session.providerScope,
      audioScope: semantic && audio ? session.audioScope : undefined,
      prepare: prepare || (session.semantic && !session.expiresAt) ? true : undefined,
    }, prepare);
  }
  // Entering Voice never grants audio permission. Only this separate action
  // submits a new voice grant, and capture still needs a microphone gesture.
  if (voice && session.semantic && !session.audio) return (
    <section className={styles.permission} aria-labelledby="voice-title">
      <h1 id="voice-title">Speak with Ava</h1>
      <p id="voice-terms">{session.streamExercise && <>Your microphone stays on while Ava speaks. You can interrupt her. Your device listens for speech and briefly holds the start of your answer. When it detects speech, it streams your answer, including interruptions, pauses and possible background voices or speaker audio. Use headphones and a quiet room. </>}Enabling voice sends your audio to {session.aiProviderLabel} using {session.aiModels?.realtime} for voice replies and {session.aiModels?.transcription} for transcription. Providers may retain data for safety.</p>
      <p>{needsGreeting(session) ? "Ava will introduce herself first." : "Start when you’re ready to answer."} {session.streamExercise ? (session.voiceCheck ? "Start once for a greeting and two listening windows. Pause or type to stop the microphone." : "Take your time. Pause for a couple of seconds when you’re done. Choose Pause or switch to text to stop your microphone.") : "Your microphone opens after each reply. Ava listens until you pause."}</p>
      <small>Turn voice off anytime in Privacy. You can always use text.</small>
      <footer className={styles.voiceFooter} data-testid="ava-voice-footer">
        <button className={styles.primary} data-testid="ava-audio-consent" aria-describedby="voice-terms"
          disabled={disabled || !allowVoice} onClick={() => submit(true)}>{session.streamExercise ? "Enable continuous voice" : "Enable voice"}</button>
        <button disabled={disabled} onClick={close}>Cancel</button>
      </footer>
    </section>
  );
  return (
    <section className={styles.permission} aria-labelledby="privacy-title">
      <div className={styles.tools}>
        <h1 id="privacy-title" style={{fontSize:"clamp(21px, 6.5vw, 36px)"}}>{session.semantic ? "Your privacy" : "Your choices"}</h1>
        <details>
          <summary>Privacy details</summary>
          <p>You can skip any topic. Leave out personal details, confidential information and client files. Exact retention terms are still under review.</p>
          <p>Voice is optional and needs separate permission. Audio goes to {session.aiProviderLabel} using {session.aiModels?.realtime} for voice replies and {session.aiModels?.transcription} for transcription. You can withdraw permission in Privacy for future turns.</p>
        </details>
      </div>
      <p id="privacy-terms">IMPRINT saves your transcript and analysis. During testing, the team can review your work, choices and optional feedback to improve IMPRINT. Providers may retain data for safety.</p>
      {offerNaming ? (
        <label>
          <input type="checkbox" role="switch" data-testid="ava-starting-from-scratch"
            checked={needsName} disabled={disabled} onChange={event=>setNeedsName(event.target.checked)} />
          <span><strong>Start from scratch</strong> · Optional<br/><small>I need a name. I may have ideas already.</small></span>
        </label>
      ) : session.memory.startingFromScratch && (
        <small>Start from scratch selected · You asked for help naming your brand.</small>
      )}
      <label>
        <input type="checkbox" data-testid="ava-semantic-consent" aria-describedby="privacy-terms"
          checked={semantic} disabled={disabled} onChange={event => setSemantic(event.target.checked)} />
        <span>I agree to send answers and brand notes to {session.aiProviderLabel} using {session.aiModels?.ava} for analysis and follow-ups.</span>
      </label>
      {session.audio && semantic && (
        <button data-testid="ava-revoke-voice" disabled={disabled} onClick={() => submit(false)}>Turn off voice</button>
      )}
      <div className={styles.choices}>
        <button className={styles.primary} data-testid="ava-save-consent"
          disabled={disabled || (!session.semantic && !semantic)} onClick={() => submit(session.audio,prepareDraft)}>
          {session.semantic ? semantic ? "Save choices" : "Withdraw permission" : "Continue"}
        </button>
        {session.semantic && <button disabled={disabled} onClick={close}>Cancel</button>}
      </div>
      {initial && !session.voiceCheck && !prepareDraft && (
        <button className={styles.prepareLink} data-testid="ava-prepare"
          disabled={disabled || !semantic} onClick={() => submit(false, true)}>
          Add a name, logo or files first <span aria-hidden="true">↗</span>
        </button>
      )}
    </section>
  );
}

export default function AvaConsultation({ token, onExit, onMaterialsHandled }: { token: string; onExit: () => void; onMaterialsHandled?: () => void }) {
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    if (!session || !onMaterialsHandled) return;
    const { materials, startingFromScratch, turns, done } = session.memory;
    if (materials || startingFromScratch || turns.length || done || session.expiresAt ||
        (!session.semantic && session.revision > 0)) onMaterialsHandled();
  }, [session, onMaterialsHandled]);
  const [panel, setPanel] = useState<Panel>(null);
  // Restoring saved materials never resumes recording or replays a file review.
  const [prepareFirst, setPrepareFirst] = useState(false);
  const [operation, setOperation] = useState<Intent["action"] | "restore" | null>("restore");
  const [offline, setOffline] = useState<"network" | "access" | "server" | null>(null);
  const [typing, setTyping] = useState(false);
  const retryIndex = useRef(0);
  const recovery = useRef(false);
  const [notice, setNotice] = useState("");
  const [text, setText] = useState("");
  const replyBox=useRef<HTMLTextAreaElement>(null);
  const [suggestion,setSuggestion]=useState<{before:string; example:string}>();
  const [reworded,setReworded]=useState(false);
  // Keep edits above the closing panel, which unmounts during recovery.
  // Never persist unsent answers in browser storage or retry a write.
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState("");
  const [opening, setOpening] = useState(false);
  // The server saves the opening when audio is queued. The first listening
  // window is the signal that Ava has actually handed over to the founder.
  const [awaitingFirstListen, setAwaitingFirstListen] = useState(false);
  const [audioPhase, setAudioPhase] = useState<AudioPhase>("idle");
  const [now, setNow] = useState(Date.now());
  const [recordUntil, setRecordUntil] = useState(0);
  const [quiet, setQuiet] = useState(false);
  const [hesitating,setHesitating]=useState(false);
  const [voiceCutoff,setVoiceCutoff]=useState<{count:number;question:string;streamed:boolean}|null>(null);
  const [playbackBlocked,setPlaybackBlocked]=useState(false);
  const [handsFree, setHandsFree] = useState(false);
  // A spelling grant applies only to this exact list during the current voice
  // visit. Editing the list clears it even if the prior spelling is restored.
  const [spellings, setSpellings] = useState("");
  const [shareSpellings, setShareSpellings] = useState(false);
  const forgetSpellings = useCallback(() => {
    setSpellings("");
    setShareSpellings(false);
  }, []);
  const [continuing, setContinuing] = useState(false);
  const [naming, setNaming] = useState(false);
  const [logo,setLogo]=useState(false);
  const [localCapture,setLocalCapture]=useState(false);
  const continuation = useRef<AbortController | null>(null);
  const restart = useRef(0);
  const finishRequested = useRef(false);
  const audioInFlight = useRef(false);
  const answering = useRef(false);
  const [answerPending, setAnswerPending] = useState(false);
  const joinedVoice = useRef(false);
  const unconfirmedVoice = useRef<{ prior: Session; message: string } | null>(null);
  const deviceSpeech = useRef<AbortController | null>(null);
  const [deviceLine, setDeviceLine] = useState("");
  const playLocal = useCallback(async (line: string) => {
    if (document.hidden || !line || deviceSpeech.current) return false;
    const controller = new AbortController();
    deviceSpeech.current = controller;
    setDeviceLine(line);
    const played = await playAvaOnDevice(line, controller.signal);
    if (!played && !controller.signal.aborted && line === AVA_CLOSING_LINE) {
      // Leave the closing caption readable even on devices without speech.
      await new Promise<void>(resolve => {
        const timer = window.setTimeout(resolve, 4_000);
        controller.signal.addEventListener("abort", () => { window.clearTimeout(timer); resolve(); }, { once: true });
      });
    }
    if (deviceSpeech.current !== controller) return false;
    deviceSpeech.current = null;
    setDeviceLine("");
    return played;
  }, []);
  const pauseAuto = useCallback(() => {
    deviceSpeech.current?.abort();
    deviceSpeech.current = null;
    setDeviceLine("");
    continuation.current?.abort();
    continuation.current = null;
    window.clearTimeout(restart.current);
    setAwaitingFirstListen(false);
    setHandsFree(false);
    setLocalCapture(false);
    setContinuing(false);
  }, []);
  const level = useRef(0);
  const active = useRef<AbortController | null>(null);
  const recorder = useRef<AvaAudio<Session> | null>(null);
  const pending = useRef<{ id: string; text: string; count: number; revision: number } | null>(null);

  // Failed writes are reconciled against the server. Never automatically spend on a retry.
  const sync = useCallback(async (intent?: Intent, revision?: number, enterVoice = false, refreshFirst = false) => {
    if (active.current) return 0;
    if (intent?.action === "finish") finishRequested.current = true;
    let accepted = 0;
    const controller = new AbortController();
    active.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 135_000);
    setOperation(intent?.action || "restore");
    if (intent) setNotice("");
    async function restore() {
      // Limit each read separately. A legitimate server lease may last longer.
      const read = () => request(token, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]));
      let result = await read();
      while (result.busy && !controller.signal.aborted) {
        setSession(result);
        await new Promise(resolve => window.setTimeout(resolve, 1800));
        result = await read();
      }
      return result;
    }
    try {
      let next: Session;
      let failure = "";
      if (intent) {
        try {
          if (refreshFirst) revision = (await restore()).revision;
          next = await request(token, controller.signal, intent, revision);
          if (intent.action === "materials") {
            for (const upload of intent.uploads) {
              next = await request(token, controller.signal, { action: "material", upload }, next.revision);
              accepted++;
            }
          }
          if (enterVoice && next.mode !== "voice" && next.semantic && next.audio && next.voiceAvailable &&
              !next.memory.done && next.expiresAt && deadline(next) > Date.now() && !voiceLimit(next) && !answerLimit(next)) {
            next = await request(token, controller.signal, { action: "mode", mode: "voice" }, next.revision);
          }
          if (next.busy) next = await restore();
        } catch (error) {
          failure = error instanceof Error && error.message ? error.message : "unknown";
          next = await restore();
        }
      } else next = await restore();
      if (active.current !== controller) return accepted;
      // A response can be lost after the answer is committed. Reconcile
      // only this turn. A regular GET, including reload, never starts audio.
      const uncertain = unconfirmedVoice.current;
      unconfirmedVoice.current = null;
      if (uncertain && !intent) {
        const saved = next.memory.turns.length > uncertain.prior.memory.turns.length;
        if (!saved && !next.memory.done && next.semantic && next.mode === "voice") {
          setNotice(uncertain.message);
        } else {
          setNotice("");
          const fallback = localVoiceReply(uncertain.prior, next);
          if (fallback && joinedVoice.current) void playLocal(fallback);
        }
      }
      if (intent?.action === "finish" && joinedVoice.current && next.memory.done &&
          next.semantic && next.audio && next.mode === "voice" && !next.voiceCheck) {
        joinedVoice.current = false;
        void playLocal(AVA_CLOSING_LINE);
      }
      const sent = pending.current;
      if (sent && next.memory.turns[sent.count]?.answer === sent.text) {
        pending.current = null;
        setTyping(true);
        setSuggestion(undefined);
        setReworded(false);
        setText(draft => draft.trim() === sent.text ? "" : draft);
        failure = "";
      }
      if (intent?.action === "begin" && next.expiresAt && next.semantic) {
        setPrepareFirst(false);
        failure = "";
      }
      if (recovery.current) {
        if (voiceAnswerDeadline(next, deadline(next)) <= Date.now()) finishRequested.current = true;
        setNotice("");
        recovery.current = false;
      }
      if (!next.semantic || next.mode === "voice") setTyping(false);
      if(failure&&next.memory.done){
        setNotice(failure==="stale_revision"?"Another tab changed your answers. Check the latest version before saving.":
          failure==="review_locked"?"Research has already started with your saved answers.":
          failure==="private_answer"?privateNotice:"I couldn’t save that change. Check the wording and try again.");
      }
      setNow(Date.now());
      setSession(next);
      retryIndex.current = 0;
      setOffline(null);
      if (failure && !next.memory.done) {
        if (/^ai_provider_|^ai_settings_|^provider_http_/.test(failure)) {
          setNotice((next.aiProviderLabel||"The selected AI provider")+(failure==="ai_provider_key_missing"?" is selected, but its server key is missing. Ask the administrator to configure it or change the provider.":" could not complete the request. No alternative provider was used. Your answers are saved."));
        } else if(failure==="provider_consent_required") {
          setNotice("The AI provider settings changed. Review the updated provider and renew permission before continuing.");
        } else if (intent?.action === "review") {
          setNotice("Your file is saved. I couldn’t confirm the visual review. We can continue with your notes alone.");
        } else if (intent?.action === "materials") {
          const guidance: Record<string, string> = {
            private_answer: privateNotice,
            invalid_material: "Check the file format and description. PDFs must be simple and unencrypted.",
            invalid_materials: "Use plain descriptions without links or filenames. Add public HTTPS links only in reference fields.",
            too_large: "Choose a smaller file, up to 1 MB.",
            material_limit: "Shorten the combined notes or reduce the number of uploads.",
            stale_revision: "The session changed elsewhere. Reopen the editor to check your saved materials.",
            materials_closed: "Editing closes after your first answer.",
          };
          // A lost acknowledgement may mask a committed file. Never requeue
          // an uncertain upload. Let the founder inspect the canonical version.
          if (failure === "stale_revision" || !Object.hasOwn(guidance, failure)) setPanel(null);
          setNotice(Object.hasOwn(guidance, failure) ? guidance[failure] : "Check which materials were saved before trying again.");
        } else if (failure==="private_answer") setNotice(privateNotice);
        else setNotice("That change wasn’t confirmed. Check your saved conversation before trying again.");
      } else if (intent || next.memory.done) setPanel(null);
      if (failure && intent?.action === "consent") setPanel(null);
    } catch (error) {
      if (active.current !== controller) return accepted;
      recovery.current = true;
      const reason = error instanceof Error ? error.message : "";
      setOffline(reason === "restore_access" ? "access" : reason === "restore_server" ? "server" : "network");
      setNotice("");
    } finally {
      window.clearTimeout(timeout);
      if (active.current === controller) {
        active.current = null;
        setOperation(null);
      }
    }
    return accepted;
  }, [token, playLocal]);

  // A private tunnel can return without the browser firing "online".
  // Retry only the saved state. Never replay a paid request or reopen a mic.
  useEffect(() => {
    if (!offline || offline === "access" || operation) return;
    const recover = () => { if (!document.hidden && !active.current) void sync(); };
    const waits = [5000, 12000, 25000];
    const timer = window.setTimeout(() => {
      retryIndex.current++;
      recover();
    }, waits[Math.min(retryIndex.current, waits.length - 1)]);
    window.addEventListener("online", recover);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", recover);
    };
  }, [offline, operation, sync]);

  useEffect(() => {
    forgetSpellings();
    setVoiceCutoff(null);
    void sync();
    function suspend() {
      joinedVoice.current = false;
      unconfirmedVoice.current = null;
      pauseAuto();
      forgetSpellings();
      setOpening(false);
      recorder.current?.cancel();
      recorder.current = null;
    }
    function restoreVisible() {
      if (document.hidden) suspend();
      else void sync();
    }
    window.addEventListener("pagehide", suspend);
    document.addEventListener("visibilitychange", restoreVisible);
    return () => {
      document.removeEventListener("visibilitychange", restoreVisible);
      window.removeEventListener("pagehide", suspend);
      deviceSpeech.current?.abort();
      deviceSpeech.current = null;
      continuation.current?.abort();
      continuation.current = null;
      window.clearTimeout(restart.current);
      active.current?.abort();
      active.current = null;
      const audio = recorder.current;
      recorder.current = null;
      audio?.cancel();
    };
  }, [sync, pauseAuto, forgetSpellings]);

  useEffect(() => {
    if (session?.memory.done || (!session?.expiresAt && audioPhase !== "listening")) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [session?.expiresAt, session?.memory.done, audioPhase]);

  const phase: AudioPhase = deviceLine ? "speaking" : localCapture ? "listening" : audioPhase !== "idle" ? audioPhase
    : operation === "answer" || operation === "finish" || operation === "review" || session?.busy ? "thinking" : "idle";
  const waiting = Boolean(operation || offline || session?.busy);
  const recording = localCapture || audioPhase === "listening";
  const activeAudio = !!deviceLine || localCapture || opening || audioPhase !== "idle";
  // Hands-free stays in "listening" between turns. Let the founder finish
  // there without having to pause first, but never discard an answer or save.
  const canFinish = !waiting && !answerPending && (!activeAudio ||
    (session?.liveInterview && audioPhase === "listening" && !localCapture && !deviceLine));
  const submittingAudio = audioPhase === "thinking" || audioPhase === "speaking";
  const left = session ? deadline(session) - now : Infinity;
  const expired = !!session && voiceAnswerDeadline(session, deadline(session)) <= now;
  const lastQuestion = left <= 0 && !expired;
  const audioAllowed = session?.semantic && session.audio && session.voiceAvailable;
  useEffect(() => {
    if (!audioAllowed || session?.mode !== "voice" || session.memory.done || expired || panel) forgetSpellings();
  }, [audioAllowed, session?.mode, session?.memory.done, expired, panel, forgetSpellings]);
  const validSpelling = Boolean(spellingHeader(spellings, true));
  const capped = session && voiceLimit(session);
  const attemptsUsed = session && answerLimit(session);
  const canStart = !waiting && !activeAudio && !continuing && !expired && !session?.memory.done && !attemptsUsed && !(session && checkOver(session));
  useEffect(() => {
    // The clock closes silent listening, never an answer, a pending save
    // or playback. In particular the done event can precede audio drain.
    if (audioInFlight.current || deviceSpeech.current || answering.current || answerPending) return;
    if (!expired && !capped && !attemptsUsed && !session?.memory.done) return;
    if (handsFree) pauseAuto();
    if (recording || opening) {
      setOpening(false);
      recorder.current?.cancel();
    }
  }, [handsFree, expired, capped, attemptsUsed, session?.memory.done, recording, opening, audioPhase, deviceLine, answerPending, pauseAuto]);
  const turns = session?.memory.turns.length || 0;

  function stop(refresh = true) {
    pauseAuto();
    setOpening(false);
    recorder.current?.cancel();
    recorder.current = null;
    if (refresh && (submittingAudio || session?.streamExercise)) void sync();
  }

  function mode(next: AvaMode) {
    if (!session || waiting) return;
    if (next !== "voice") joinedVoice.current = false;
    stop(false);
    forgetSpellings();
    setNotice("");
    if (next === "write") setTyping(true);
    if (next === "voice" && !session.audio) setPanel("voice");
    else if (next !== session.mode) void sync({ action: "mode", mode: next }, session.revision, false, submittingAudio || !!session.streamExercise);
    else setTyping(next === "write");
  }

  function startConversation(current: Session) {
    if (!canStart || !voiceOpen(current) || document.hidden || continuation.current || active.current) return;
    joinedVoice.current = true;
    // Some browsers populate the installed voice list asynchronously on
    // first use. Request the list during the microphone gesture, without text.
    try { window.speechSynthesis?.getVoices(); } catch { /* Captions still work. */ }
    continuation.current = new AbortController();
    setAwaitingFirstListen(needsGreeting(current));
    setHandsFree(true);
    const playback = new ConversationAudio();
    continuation.current.signal.addEventListener("abort", () => playback.close(), { once: true });
    speak(current, playback);
  }

  function speak(current: Session, playback: ConversationAudio) {
    if (!voiceOpen(current) || active.current || document.hidden) return;
    const signal = continuation.current?.signal;
    const greeting = needsGreeting(current);
    let played = false;
    let completedTurn: Session | undefined;
    let replacement = "";

    // The transport also reports idle on cancellation. Require both actual playback
    // and a committed, matching script before considering another capture.
    function afterPlayback(audio: AvaAudio<Session>, localPlayed = false) {
      if (!signal || signal.aborted) return;
      const last = completedTurn?.receipts.at(-1);
      const matched = played && last?.mode === (greeting ? "opening" : "voice") && last.outcome === "complete" &&
        completedTurn?.revision === current.revision + 1;
      if ((!localPlayed && !matched) || !completedTurn || !voiceOpen(completedTurn)) {
        pauseAuto();
        return;
      }
      const revision = completedTurn.revision;
      setContinuing(true);
      restart.current = window.setTimeout(async () => {
        if (signal.aborted || recorder.current !== audio) return;
        try {
          // Consent, mode and the active revision may have changed in another tab.
          const freshness = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
          const fresh = await request(token, freshness);
          if (signal.aborted || recorder.current !== audio) return;
          if (document.hidden || active.current || fresh.revision !== revision || !voiceOpen(fresh)) {
            pauseAuto();
            void sync();
            return;
          }
          setContinuing(false);
          speak(fresh, playback);
        } catch {
          if (!signal.aborted) {
            pauseAuto();
            void sync();
          }
        }
      }, 0);
    }

    setOpening(true);
    setNotice("");
    setQuiet(false);
    setHesitating(false);
    setVoiceCutoff(null);
    const audio: AvaAudio<Session> = new AvaAudio<Session>({
      onAnswerStarted: () => {
        if (recorder.current !== audio) return;
        answering.current = true;
        setAnswerPending(true);
      },
      onPlaybackBlocked: value => { if (recorder.current===audio) setPlaybackBlocked(value); },
      onQuiet: value => { if (recorder.current === audio) setQuiet(value); },
      onHesitation: value => { if (recorder.current === audio) setHesitating(value); },
      onCutoff: streamed => {
        if(recorder.current!==audio)return;
        const saved=(completedTurn??current).memory;
        pauseAuto();
        setOpening(false);
        setVoiceCutoff({count:saved.turns.length,question:saved.question,streamed});
        // A streaming receipt can race a local timeout. Resolve the original
        // request before offering another answer. Never replay the audio.
        if(streamed)void sync();
      },
      onLevel: value => { if (recorder.current === audio) level.current = value; },
      onWindow: remaining => { if (recorder.current === audio) setRecordUntil(Date.now()+remaining); },
      onPhase: next => {
        if (recorder.current !== audio) return;
        setOpening(false);
        audioInFlight.current = next === "thinking" || next === "speaking";
        if (next !== "listening") {
          answering.current = false;
          setHesitating(false);
        }
        setLocalCapture(!current.streamExercise && next==="listening" && played);
        setAudioPhase(next);
        if (next === "listening") {
          setAwaitingFirstListen(false);
          setNow(Date.now());
          if (!current.streamExercise) setRecordUntil(Date.now() + AUDIO_LIMIT_SECONDS * 1000);
        }
        if (next === "speaking") played = true;
        if (next === "idle") {
          setAnswerPending(false);
          setHeard("");
          setReply("");
          if (replacement && signal && !signal.aborted) {
            // No unverified audio reached the speaker. The microphone is off
            // until the saved question plays and we confirm current consent.
            void playLocal(replacement).then(ok => afterPlayback(audio, ok));
          } else if (current.streamExercise) pauseAuto();
          else afterPlayback(audio);
        }
      },
      onEvent: event => {
        if (recorder.current !== audio) return;
        if (event.type === "heard") setHeard(event.transcript);
        if (event.type === "text") setReply(prior => prior + event.delta);
        if (event.type === "done") {
          replacement = localVoiceReply(completedTurn ?? current, event.state);
          completedTurn = event.state;
          // An interruption can have started while the prior answer saved.
          setAnswerPending(answering.current);
          setSession(event.state);
          setNow(Date.now());
          setHeard("");
          setReply("");
        }
      },
      onError: message => {
        if (recorder.current !== audio) return;
        setOpening(false);
        pauseAuto();
        // A transport failure can happen after a commit. Do not announce
        // a missing answer until the read-only reconciliation confirms it.
        unconfirmedVoice.current = { prior: completedTurn ?? current, message };
        void sync();
      },
    }, playback);
    recorder.current = audio;
    void audio.start({ token, greeting, revision: current.revision, consent: true,
      clientStream: !!current.liveInterview && !!current.streamExercise && !current.voiceCheck,
      stream: current.streamExercise ? s => {
        const next = s as Session;
        if (!next.streamExercise || !!next.voiceCheck!==!!current.voiceCheck ||
            !!next.liveInterview!==!!current.liveInterview || !voiceOpen(next)) return null;
        const last=next.receipts.at(-1);
        return last?.outcome==="complete" ? next.revision : null;
      } : undefined,
      spelling: spellingHeader(spellings, shareSpellings) });
  }

  const exampleOnly=!!suggestion?.example && unchangedExample(text,suggestion.example);
  function editReply(value:string) {
    setText(value);
    if (notice===privateNotice && !privateAvaText(value)) setNotice("");
  }
  function suggest(value:string) {
    if(!canStart)return;
    setSuggestion({before:suggestion?.before??text,example:value});
    editReply(value);
    replyBox.current?.focus();
  }
  function undoSuggestion() {
    if(!suggestion||!canStart)return;
    editReply(suggestion.before);
    setSuggestion(undefined);
    replyBox.current?.focus();
  }

  function submit() {
    const answer = text.trim();
    if (exampleOnly || !session || checkOver(session) || !canStart || !answer || !session.semantic || session.mode !== "write") return;
    if (privateAvaText(answer)) {setNotice(privateNotice);return;}
    if (pending.current?.text !== answer || pending.current.revision !== session.revision) {
      pending.current = { text: answer, count: turns, revision: session.revision, id: crypto.randomUUID() };
    }
    void sync({ action: "answer", text: answer, id: pending.current.id }, session.revision);
  }

  const privacy = session && (!session.semantic || panel === "privacy" || panel === "voice");
  function finishInterview(){
    if(!session || !canFinish || answering.current || audioInFlight.current)return;
    if(text.trim()){setNotice("Send your answer or clear the draft before you finish.");replyBox.current?.focus();return;}
    stop(false);
    void sync({action:"finish",text:"",id:crypto.randomUUID()},session.revision);
  }
  const completed = session?.memory.done;
  const preparing = !turns && !completed && (prepareFirst || (session?.semantic && session.expiresAt === null));
  const editing = !turns && !completed && (panel === "materials" || (preparing && !session?.memory.materials));
  function beginConversation() {
    if (!session?.semantic || waiting) return;
    setNotice("");
    if (session.expiresAt === null) {
      void sync({ action: "begin" }, session.revision);
    } else {
      setPanel(null);
      setPrepareFirst(false);
    }
  }

  // The server sets the deadline. Never auto-submit drafts, retry a failed
  // finish, or race a pending text answer, audio receipt or consent change.
  useEffect(() => {
    if (session?.voiceCheck || !expired || !session?.semantic || !turns || completed || privacy || waiting || activeAudio || continuing ||
        active.current || audioInFlight.current || document.hidden || finishRequested.current || session.receipts.some(r => r.mode === "finish")) return;
    void sync({ action: "finish", text: "", id: crypto.randomUUID() }, session.revision);
  }, [expired, session, turns, completed, privacy, waiting, activeAudio, continuing, sync]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [editing, preparing, session?.semantic, privacy, session?.mode]);
  const reconnecting = !!offline && operation === "restore";
  const qaEnded = !!session?.voiceCheck && expired && !activeAudio && !offline;
  const writing = !completed && session?.mode === "write" && (typing || !session.voiceAvailable || capped);
  const beforeQuestion = !writing && !turns && !!session?.voiceAvailable &&
    (needsGreeting(session) || awaitingFirstListen);
  const currentLine=session && !beforeQuestion ? deviceLine || reply || questionAt(session,turns) || "" : "";
  const guide=answerGuide(session?.memory.focus??"", currentLine, turns===0);
  const alternate=writing && reworded;
  // Keep the complete approved prompt available to assistive technology,
  // even when the visual example sits on its own line below the question.
  const prompt=alternate ? guide.again : phase==="speaking" || reply ? currentLine : guide.question;
  const lastAudio = session?.receipts.at(-1);
  // Historic receipts are diagnostic data, not a new interruption on reload.
  // A real capture failure is announced once by the current recorder instead.
  const recognitionFailed = session?.voiceCheck && !activeAudio && lastAudio?.mode === "voice" &&
    (lastAudio.outcome === "realtime_no_speech" || lastAudio.outcome.startsWith("realtime_transcription"));
  const voiceProblem = session?.voiceCheck && !activeAudio && !offline && lastAudio?.mode === "voice" &&
    (lastAudio.outcome === "audio_interrupted" || lastAudio.outcome === "speech_drift");
  const readyForClosing = !!session?.semantic && !offline && !session.busy && !activeAudio && !continuing &&
    turns > 0 && (completed || (session.voiceCheck && (qaEnded || capped)));
  const closing = readyForClosing && !privacy;
  const secondsLeft = Math.max(0, Math.ceil((recordUntil - now) / 1000));
  const atCutoff=voiceCutoff && !waiting && !activeAudio && !privacy && !completed &&
    session?.semantic && turns===voiceCutoff.count && session.memory.question===voiceCutoff.question;
  const showCountdown=recording && !localCapture && secondsLeft<=5 && secondsLeft>0;
  const label = reconnecting ? "Reconnecting…" : offline === "access" ? "Unavailable" : offline ? "Offline"
    : voiceProblem || recognitionFailed ? "Voice paused" : qaEnded ? "Session ended" : localCapture ? phaseLabels.listening : continuing ? "Getting ready" : opening ? "Waiting for microphone" : phase === "idle" && !session ? "Connecting"
    : beforeQuestion && phase === "thinking" ? "Getting ready"
    : phase === "idle" && completed ? "Complete" : phaseLabels[phase];
  const showTalk=session && !closing && !privacy && !editing && !preparing && !completed &&
    !qaEnded && !(session.voiceCheck && capped && !activeAudio);
  const voiceControls = (activeAudio || continuing) && (
      <div className={`${styles.actions} ${styles.call}`}>
        {playbackBlocked && <button className={styles.primary} data-testid="ava-resume-sound" onClick={()=>recorder.current?.resumePlayback()}>Tap to hear Ava</button>}
        <button data-testid="ava-stop" onClick={() => stop()}>
          <VoiceMark pause />Pause conversation
        </button>
        {session?.streamExercise && handsFree && !opening && !deviceLine && !completed && <small>Continuous microphone on</small>}
        {showCountdown && <small data-testid="ava-voice-seconds">{secondsLeft}s left</small>}
      </div>
  );
  const sessionActions=<>
          {session?.semantic && !privacy && (
            <button data-testid="ava-privacy" onClick={() => { stop(); setPanel("privacy"); }}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/></svg>
              Privacy
            </button>
          )}
          <button data-testid="ava-exit" onClick={() => { stop(false); onExit(); }}>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 3H3v14h5M8 10h10m-4-4 4 4-4 4"/>
            </svg>
            Exit
          </button>
  </>;
  // Cancelling Privacy should return to the same shortlist or story. Drop the
  // old view on consent changes and reload from the authorised session.
  const keepNaming=!!(readyForClosing && session && naming && namingEntry(session.memory)!=="closed" &&
    (!privacy || (panel==="privacy" && operation!=="consent")));
  const inNaming=keepNaming && !privacy;
  const stageTitle=panel==="voice"?"Speak with Ava":privacy?"Privacy":closing?"Your answers":editing||preparing?"Your brand":"Meet Ava";
  if(logo&&closing&&session)return <main><ClientLogo token={token} back={()=>setLogo(false)}/></main>;
  return (
    <main className={styles.page} data-testid="ava-consultation"
      data-before-question={showTalk && beforeQuestion || undefined}
      data-writing={writing || undefined} data-recap={closing&&!inNaming||undefined}
      data-stage={naming && closing ? "naming" : closing ? "complete" : privacy ? "privacy" : editing || preparing || completed ? "review" : "interview"}
      data-hands-free={String(handsFree)} data-mode={session?.mode} data-revision={session?.revision}>
      {!inNaming&&<div className={`${styles.bar} ${styles.sessionBar}`} data-testid="ava-header">
        <div className="imprint-brand-lockup"><ImprintMark decorative /><span className="wordmark">imprint.</span></div>
        {(showTalk||closing) ? <div className={styles.interviewTrail} aria-label="Your progress">
          <span><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d="m4 13 5 5L20 6"/></svg>Your brand</span>
          <i/><span aria-current="step">Meet Ava</span><i/><span>Directions</span>
        </div> : <span className={styles.sessionTitle} aria-current="step">
          {stageTitle}
        </span>}
        <div className={styles.sessionTools}><HeaderActions stage={stageTitle}>{sessionActions}</HeaderActions></div>
      </div>}
      {keepNaming && <NamingStudio key={session?.revision} standalone suspended={!inNaming} sessionActions={sessionActions}
        endpoint="/api/sessions/current/ava/naming" token={token} onLogo={()=>setLogo(true)} onClose={()=>setNaming(false)} />}
      {inNaming ? null : closing && session ? <ClosingPage token={token} session={session} unsentText={text}
        unheard={!!recognitionFailed} error={notice} operation={operation} waiting={waiting}
        send={intent=>void sync(intent,session.revision)}
        onOpenLogo={()=>setLogo(true)} onOpenNaming={()=>setNaming(true)} /> :
      <div className={styles.layout} data-files={editing||preparing?"yes":"no"}
        {...(panel==="voice" && session?.semantic && !session.audio
          ? {tabIndex:0,role:"region","aria-labelledby":"voice-title"} : {})}>
        <div className={styles.presence} data-state={phase}>
          <div className={styles.orbit}><AvaSphere phase={phase} level={level} /></div>
          <div className={styles.identity}>
            <strong>Ava</strong>
            <span>AI brand strategist</span>
            <div className={styles.status} role="status" data-testid="ava-status">{writing && label==="Ready"?"Ava":label}</div>
          </div>
        </div>
        <div className={styles.conversation}>
          {offline && <div role="alert" className={styles.notice} data-testid="ava-connection">
            {reconnecting ? "Checking your saved conversation…"
              : offline === "access" ? "This browser can’t access the session. Open your original invitation in the browser you used to start."
              : offline === "server" ? "The interview service is temporarily unavailable. I’ll check again shortly."
              : session?.voiceCheck ? "The private test connection was lost. Check the SSH tunnel. I’ll reconnect when it returns."
              : "Connection lost. I’ll check for saved answers when you’re back online."}
            <button data-testid="ava-reconnect" disabled={!!operation} onClick={() => void sync()}>
              {reconnecting ? "Reconnecting…" : "Reconnect"}
            </button>
          </div>}
          {notice && !offline && !voiceProblem && <div role="alert" className={styles.notice}>{notice}</div>}
          {atCutoff && <div role="alert" className={styles.notice} data-testid="ava-voice-cutoff">
            {voiceCutoff.streamed ? "I reached the voice limit. This question still needs an answer."
              : "I stopped at the voice limit. The unfinished recording wasn’t sent."}
            {!expired && !attemptsUsed && !checkOver(session) && (writing
              ? " Type the full answer below." : " Try a shorter answer or type the full answer.")}
          </div>}
          {recognitionFailed && !atCutoff && !notice && !privacy && !offline && (
            <div role="alert" className={styles.notice}>I couldn’t transcribe that answer. It wasn’t saved.</div>
          )}
          {voiceProblem && !atCutoff && session?.semantic && !privacy && (
            <div role="alert" className={styles.notice} data-testid="ava-voice-problem">
              Your answer is saved. Here’s the next question.
              {session.voiceCheck && !completed && session.memory.question &&
                <p data-testid="ava-saved-reply">Ava · {session.memory.question}</p>}
            </div>
          )}
          {!session && !offline && <p>Opening your conversation…</p>}
          {session?.semantic && session.memory.startingFromScratch && !privacy && !offline && !turns && !completed && !activeAudio &&
            <small data-testid="ava-naming-selected">Start from scratch selected · You can share any name ideas with Ava.</small>}
          {session && (privacy ? (
            <Consent key={session.revision + ":" + panel} session={session} disabled={waiting} voice={panel === "voice"}
              close={() => setPanel(null)}
              save={(intent, prepare) => {
                if (!session.semantic) setPrepareFirst(prepare);
                void sync(intent, session.revision, panel === "voice" && session.semantic);
              }} />
          ) : editing ? (
            <MaterialsEditor initial={session.memory.materials} busy={waiting}
              cancel={() => {
                if (!session.memory.materials) return beginConversation();
                setNotice("");
                setPanel(null);
              }}
              save={(context, uploads) => sync({ action: "materials", context, uploads }, session.revision)} />
          ) : preparing && session.memory.materials ? (
            <section className={styles.preparation} data-testid="ava-preparation">
              <div className={styles.overline}>Before we begin</div>
              <h1>Your brand materials</h1>
              <p>{session.memory.materials.uploads.length
                ? "Choose each file you’d like Ava to review. You can also begin with your notes alone. Nothing is sent for visual review without your permission."
                : "Check your notes before we start. You can still add a file or reference."}</p>
              <SavedMaterials providerLabel={session.aiProviderLabel} key={session.revision} value={session.memory.materials} preparing
                disabled={!canStart} receipts={session.receipts}
                onReview={index => void sync({ action: "review", index, reviewConsent:session.reviewScope??"" }, session.revision)} />
              {operation === "review" && <p role="status">Ava is reviewing your selected file…</p>}
              {left <= 60000 && <p role="status" className={styles.notice}>
                {expired ? "This session has ended. Your materials are saved." : "Less than a minute remains in this session."}
              </p>}
              <div className={styles.actions}>
                <button className={styles.primary} data-testid="ava-start-conversation" disabled={!canStart}
                  onClick={beginConversation}>
                  Start with what’s ready
                </button>
                <button data-testid="ava-materials" disabled={!canStart} onClick={() => { setNotice(""); setPanel("materials"); }}>
                  Edit materials
                </button>
              </div>
            </section>
          ) : (
            <>
              {qaEnded && !completed && !capped && (
                <p role="status" className={styles.notice} data-testid="ava-expired">
                  This microphone check has ended. {turns ? "Your saved answers are below." : "No answers were saved."} Reconnecting cannot restart its timer.
                </p>
              )}
              {!completed && !offline && !activeAudio && !voiceProblem && (attemptsUsed || capped) && (
                <p role="status" className={styles.notice}>
                  {session.voiceCheck ? "This microphone test has ended. Your microphone is off."
                    : attemptsUsed ? "The answer limit is reached. Review your saved answers to finish."
                    : "The voice limit is reached. Continue in text or review your saved answers."}
                </p>
              )}
              {!completed && !offline && !session.voiceCheck && left <= 0 && (
                <p role="status" className={styles.notice} data-testid="ava-timing">
                  {operation === "finish" ? "I’m getting your answers ready to review."
                    : lastQuestion || recording ? "Take your time finishing this last answer."
                    : activeAudio || operation === "answer" ? "I’ll finish saving your answer."
                    : turns ? "Let’s review your answers."
                    : "Our time is up. There are no saved answers to review."}
                </p>
              )}
              {completed ? (
                <>
                  <p className={styles.question} data-testid="ava-closing-line" role="status">{AVA_CLOSING_LINE}</p>
                  {voiceControls}
                </>
              ) : (qaEnded || (session.voiceCheck && capped && !activeAudio)) ? null : (
                <>
                  {heard && <p className={styles.heard}>You · {heard}</p>}
                  {!beforeQuestion && <div key={turns} className={styles.turnPrompt}>
                    <h1 className={styles.question} data-testid="ava-question" aria-live="polite" aria-busy={submittingAudio}
                      aria-label={!alternate && currentLine!==prompt ? currentLine : undefined}>{prompt}</h1>
                    {currentLine && !reply && phase!=="speaking" && <p data-testid="ava-question-context"
                      aria-hidden={!alternate && !!sampleText(currentLine) || undefined}>{alternate ? guide.hint : guide.context}</p>}
                  </div>}
                  {writing ? (
                    <>
                      <div className={styles.composer}>
                        <textarea ref={replyBox} autoFocus aria-label="Your answer" aria-describedby="ava-answer-hint"
                          data-testid="ava-answer" rows={3} maxLength={limit}
                          disabled={!canStart} value={text} onChange={event => editReply(event.target.value)}
                          placeholder={atCutoff?"Type your full answer here…":"Write as much or as little as you like…"}
                          onKeyDown={event => {
                            if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
                              event.preventDefault();
                              submit();
                            }
                          }} />
                        <div className={styles.composeFoot}>
                          <button type="button" className={styles.fill} data-testid="ava-fill" disabled={!canStart} onClick={()=>suggest(guide.fill)}>
                            <span className={styles.avaMini} aria-hidden="true">i.</span>Fill with Ava
                          </button>
                          {suggestion && <button type="button" data-testid="ava-undo-fill" disabled={!canStart} onClick={undoSuggestion}>Undo</button>}
                          <button type="button" className={styles.reword} data-testid="ava-reword" disabled={!canStart}
                            aria-pressed={reworded} onClick={()=>setReworded(value=>!value)}>
                            {reworded?"Original question":"Ask another way"}
                          </button>
                        </div>
                      </div>
                      <div className={styles.answerHint} id="ava-answer-hint" role="status">
                        {exampleOnly ? "Edit the example to make it yours before continuing."
                          : text.length ? text.length+" / "+limit : "Fill with Ava adds an editable example."}
                      </div>
                      {session.voiceAvailable && !capped && !expired && !attemptsUsed && (
                        <button className={styles.inlineChoice} data-testid="ava-mode-voice"
                          disabled={waiting} onClick={() => mode("voice")}><VoiceMark />Speak with Ava</button>
                      )}
                      {!session.voiceAvailable && <p>Voice is unavailable. You can type your answer here.</p>}
                    </>
                  ) : session.mode !== "voice" || !audioAllowed ? (
                    !expired && !attemptsUsed && <div className={styles.actions}>
                      {!capped && session.voiceAvailable && <button className={styles.primary} data-testid="ava-mode-voice"
                        disabled={waiting} onClick={() => mode("voice")}>
                        <VoiceMark />{needsGreeting(session) ? "Speak with Ava" : "Answer by voice"}
                      </button>}
                      <button className={styles.inlineChoice} data-testid="ava-mode-write"
                        disabled={waiting} onClick={() => mode("write")}>Type instead</button>
                    </div>
                  ) : (
                    <>
                      {voiceControls || (!capped && !attemptsUsed && !expired && (
                        <div className={styles.actions}>
                          <button data-testid="ava-mic" className={styles.primary} disabled={!canStart}
                            aria-describedby="ava-conversation" onClick={() => startConversation(session)}>
                            <VoiceMark />{atCutoff ? "Try a shorter answer" : needsGreeting(session) ? "Start conversation" : session.followUpCheck && !turns ? "Start listening" : "Resume conversation"}
                          </button>
                        </div>
                      ))}
                      {!expired && !lastQuestion && !attemptsUsed && !checkOver(session) && (
                        <button className={styles.inlineChoice} data-testid="ava-mode-write"
                          disabled={waiting} onClick={() => mode("write")}>{atCutoff?"Type full answer":"Type instead"}</button>
                      )}
                      {!capped && !attemptsUsed && !expired && (
                        <p id="ava-conversation" aria-live="polite">{opening ? "Waiting for microphone permission…"
                          : beforeQuestion && handsFree ? (audioPhase === "speaking" ? "" : "Ava will greet you first.")
                          : deviceLine ? "Your microphone is off while I speak."
                          : showCountdown ? "You can add more when we review your answers."
                          : hesitating && recording ? "Still listening. Keep going if there’s more."
                          : session.streamExercise ? handsFree ? quiet && recording
                            ? "Take your time. A quick example is enough. Pause turns off the microphone."
                            : audioPhase === "speaking" ? "You can interrupt me or ask me to rephrase."
                            : recording ? "I’m listening. Pause for two seconds when you’re done." : "I’m thinking…" : "Your microphone stays on while Ava speaks. You can interrupt her. Your spoken interruptions are sent with your answers."
                          : recording ? "I’m listening. Pause briefly when you’re finished."
                          : continuing ? "I’ll listen again in a moment."
                          : audioPhase === "thinking" ? "I’m thinking…" : activeAudio ? "Your microphone is off while I speak."
                          : atCutoff ? "Your microphone is off." : needsGreeting(session) ? "Ava will introduce herself, then listen after each reply. Pause anytime."
                          : "I’ll listen after each reply. You can pause anytime."}</p>
                      )}
                      {!capped && !attemptsUsed && !expired && (
                        <details className={styles.spelling}>
                          <summary data-testid="ava-spelling-toggle">Help Ava spell names
                            <span>{shareSpellings ? "Sharing with voice answers" : "Optional"}</span>
                          </summary>
                          <div className={styles.privacy}>
                            <label className={styles.spellingNames}>
                              Brand or city names
                              <input type="text" data-testid="ava-spelling" autoComplete="off" autoCorrect="off" spellCheck={false}
                                maxLength={1000} placeholder="Separate names with commas"
                                disabled={!canStart} value={spellings} aria-describedby="ava-spelling-help"
                                aria-invalid={!!spellings.trim() && !validSpelling}
                                onChange={event => { setSpellings(event.target.value); setShareSpellings(false); }} />
                            </label>
                            <small id="ava-spelling-help">{spellings.trim() && !validSpelling
                              ? "Check the list. Use up to 20 different names, each up to five words and 48 letters. Leave out numbers, links and instructions."
                              : "Use public names only. You can continue without sharing. Leaving voice clears this list."}</small>
                            <label>
                              <input type="checkbox" data-testid="ava-spelling-optin"
                                checked={shareSpellings} disabled={!validSpelling || !canStart}
                                onChange={event => setShareSpellings(event.target.checked)} />
                              Send these spellings to {session.aiProviderLabel} with each voice answer, to help transcribe names.
                            </label>
                          </div>
                        </details>
                      )}
                    </>
                  )}
                  {turns === 0 && !expired && !session.voiceCheck && !answerAttempts(session) && (
                    <>
                      <button data-testid="ava-materials" className={styles.materialEntry} disabled={!canStart}
                        onClick={() => { stop(false); setPrepareFirst(true); setNotice(""); setPanel("materials"); }}>
                        Existing brand &amp; references
                        <span>{session.memory.materials ? "Edit" : "Optional"} ↗</span>
                      </button>
                      {session.memory.materials && <SavedMaterials providerLabel={session.aiProviderLabel} value={session.memory.materials} />}
                    </>
                  )}
                  {turns > 0 && !session.voiceCheck && !writing && (
                    <button className={styles.review} data-testid="ava-review" disabled={!canFinish}
                      onClick={finishInterview}>Review & finish</button>
                  )}
                </>
              )}
              {turns > 0 && <Transcript session={session} expanded={false} />}
            </>
          ))}
        </div>
      </div>}
      {showTalk && writing && session && <div className={styles.answerDock}>
        {turns > 0 && !session.voiceCheck
          ? <button type="button" data-testid="ava-review" disabled={!canFinish}
              onClick={finishInterview}>Review &amp; finish</button>
          : session.voiceAvailable && !capped
          ? <button type="button" disabled={waiting} onClick={()=>setTyping(false)}><span aria-hidden="true">←</span> Back</button>
          : <span/>}
        <button type="button" disabled={!canStart} data-testid="ava-unsure" onClick={()=>{
          setSuggestion({before:suggestion?.before??text,example:""});
          editReply("I’m not sure yet.");
          replyBox.current?.focus();
        }}>I’m not sure</button>
        <button type="button" className={styles.primary} data-testid="ava-send" onClick={submit}
          disabled={!text.trim() || !canStart || exampleOnly}>
          {operation === "answer" ? "Sending…" : "Continue"} <span aria-hidden="true">→</span>
        </button>
      </div>}
    </main>
  );
}
