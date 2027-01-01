"use client";

import {AvaAnswerReview, QuickChoices} from "./AvaAnswerReview";
import { TestingFeedback } from "./TestingFeedback";
import { privateAvaText } from "../src/lib/ava-privacy";
import { resolveLaunch, reviewedDna, reviewLaunch } from "../src/lib/ava-current";

import {ClosingRange} from "./ClosingRange";
import {currentOffers,rangeMatchesOffers,type ProductRange} from "../src/lib/product-range";
import {Strategy} from "./Strategy";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AvaMemory, AvaMode } from "../src/lib/ava-supervisor";
import type { AvaMaterialContext } from "../src/lib/ava-materials";
import { MaterialsEditor, SavedMaterials, useIntakeDraft, type Upload } from "./AvaMaterials";
import { FIELD_LABELS } from "../src/lib/questions";
import ClientLogo from "./identity/ClientLogo";
import {LogoAccess} from "./identity/LogoAccess";
import NamingStudio from "./naming/NamingStudio";
import { sampleText, withoutExample } from "../src/lib/ava-examples";
import { canConfirmExistingName, namingEntry } from "../src/lib/naming-access";
import { refinedBrief } from "../src/lib/ava-refinement";
import { discoveryReach } from "../src/lib/ava-report";
import { spellingHeader } from "../src/lib/ava-spelling";
import { ImprintMark } from "./ImprintMark";
import { HeaderActions } from "./HeaderActions";
import { AvaAudio, ConversationAudio, AUDIO_LIMIT_SECONDS, type AudioPhase } from "./ava-audio";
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
  // A phone keyboard can shrink the visual viewport without changing dvh.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const fit = () => {
      const root = page.current;
      if (!root) return;
      if (viewport.scale !== 1 || viewport.height >= window.innerHeight - 1) {
        root.style.removeProperty("--welcome-height");
        return;
      }
      root.style.setProperty("--welcome-height", viewport.height + "px");
      const field = document.activeElement;
      if (field instanceof HTMLInputElement && root.contains(field)) {
        field.scrollIntoView({ block: "nearest" });
      }
    };
    fit();
    viewport.addEventListener("resize", fit);
    return () => viewport.removeEventListener("resize", fit);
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
        <div className={styles.welcomeDetails} data-testid="ava-welcome-details">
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
        <p className={styles.boundary}>We can take up to 2 extra minutes if needed. Finish anytime. Return in this browser to review saved answers.</p>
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
  busy: boolean;
  memory: AvaMemory;
  topUp?: {field:string; question:string}[];
  topUpSaved?: boolean;
  closing?: {missing:string[];before:{count:number;total:number;percent:number};after:{count:number;total:number;percent:number}};
  corrections?: {field:string;question:string;missing:boolean;label:string}[];
  spoken: Record<string, string>;
  receipts: { mode: string; outcome: string }[];
};
type ExtraAnswer = {field:string; answer:string};
type ExtraDraft = { values:Record<string,string>; status:"editing"|"skipped"|"submitted"|"invalid"|"saved"; edit?:string };
type Intent =
  | { action: "consent"; semantic: boolean; audio: boolean; audioScope?:string;providerScope?:string; prepare?: true; startingFromScratch?: true }
  | { action: "begin" }
  | { action: "spellings"; values: string[] }
  | { action: "range"; range: ProductRange|null; confirm:true }
  | { action: "topup"; answers: ExtraAnswer[]; confirm:true }
  | { action: "mode"; mode: AvaMode }
  | { action: "materials"; context: AvaMaterialContext; uploads: Upload[] }
  | { action: "review"; index: number; reviewConsent:string }
  | { action: "answer" | "finish"; text: string; id: string };
type Panel = "privacy" | "voice" | "review" | "materials" | null;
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
    !s.busy && !voiceLimit(s) && !answerLimit(s) && !!s.expiresAt && deadline(s) > Date.now();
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
  if (index===turns.length && question && session.receipts.at(-1)?.outcome==="speech_drift") return question;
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
        <h3>Additional answers for consultant review</h3>
        <p>These notes were added after the interview.</p>
        {session.memory.topUp.map(row=><div key={row.field}>
          <b>{row.question}</b><p>{row.answer}</p>
        </div>)}
      </section>}
    </details>
  );
}

function AdditionalAnswers({ session, draft, change, save, waiting, saving }: {
  session: Session; draft: ExtraDraft; change: (value:ExtraDraft)=>void;
  save: (answers:ExtraAnswer[])=>void; waiting: boolean; saving: boolean;
}) {
  const heading=useRef<HTMLHeadingElement>(null);
  const saved=session.topUpSaved || !!session.memory.topUp?.length;
  useEffect(()=>{
    if (saved && draft.status==="saved") heading.current?.focus();
  },[saved,draft.status]);
  if (!session.memory.done) return null;
  const launchNote=session.memory.topUp?.find(item=>item.field==="launch");
  const savedPlace=launchNote && resolveLaunch(launchNote.answer)?.place;
  const unanswered=session.memory.coverage.filter(row=>{
    if (!["price","channels","launch"].includes(row.field)) return false;
    const note=session.memory.topUp?.find(item=>item.field===row.field);
    if(session.topUp?.some(q=>q.field===row.field))return true;
    if (row.field==="launch" && note && !resolveLaunch(note.answer)?.place) return true;
    return !note && reviewLaunch(row,session.memory.turns).status==="missing";
  });
  const omitted=unanswered.length>0 && <small>Not answered · {unanswered.map(row=>FIELD_LABELS[row.field]).join(" · ")}</small>;
  const corrections=session.corrections??[];
  const previous=session.memory.topUp??[];
  const edit=corrections.find(q=>q.field===draft.edit);
  const questions=edit?[edit]:[...corrections.filter(q=>q.missing),...(session.topUp??[])].slice(0,7);
  const savedSummary=saved && (
    <section className={styles.nameCheck} data-testid="ava-topup-saved" role="status">
      <h2 tabIndex={-1} ref={heading}>Additional answers saved</h2>
      <p>Your latest notes are in your transcript. You can add details or correct an answer below.</p>
      {savedPlace && <p>Launch location · <bdi>{savedPlace}</bdi></p>}
      {omitted}
    </section>
  );
  const editable=corrections.filter(q=>!q.missing);
  const controls=editable.length>0 && !edit && (
    <details className={styles.savedDraft}>
      <summary>Correct a saved answer</summary>
      <div className={styles.tools}>
        {editable.map(q=><button type="button" key={q.field} disabled={waiting} onClick={()=>
          change({...draft,status:"editing",edit:q.field})}>{q.label}</button>)}
      </div>
    </details>
  );
  if (!questions.length) return <>{savedSummary}{controls}</>;
  if (draft.status==="skipped") return (
    <>{savedSummary}{controls}<section className={styles.nameCheck}>
      <p>Your interview is saved as it is.</p>
      {omitted}
      <button type="button" data-testid="ava-reopen-topup" onClick={()=>change({...draft,status:"editing"})}>Add details</button>
    </section></>
  );
  const answers=questions.map(({field})=>({field,answer:(draft.values[field] ?? "").trim().normalize("NFC")}))
    .filter(row=>row.answer.length>0);
  return (
    <>{savedSummary}{controls}<form className={styles.nameCheck} data-testid="ava-topup" aria-labelledby="ava-topup-title" aria-busy={saving}
      onSubmit={event=>{
        event.preventDefault();
        if (waiting || !answers.length) return;
        const safe=answers.filter(row=>!privateAvaText(row.answer));
        if (!safe.length) return change({...draft,status:"invalid"});
        change({...draft,status:"submitted"});
        save(safe);
      }}>
      <div className={styles.tools}>
        <span className={styles.overline}>{edit?"Written correction":questions.length+(questions.length===1?" question":" questions")}</span>
        <button type="button" data-testid="ava-skip-topup" disabled={waiting}
          onClick={()=>change({...draft,edit:undefined,status:edit?"editing":"skipped"})}>{edit?"Back to questions":"Leave as is"}</button>
      </div>
      <h2 id="ava-topup-title">{edit?"Correct your answer":"Fill in the gaps"}</h2>
      <p>Confirm the details you want in your brief. You can return to change them. Your original interview stays as it is.</p>
      <div className={styles.materials}>
        {questions.map(({field,question},i)=>{
          const example=sampleText(question);
          const id="ava-topup-"+i;
          const prior=previous.find(note=>note.field===field)?.answer;
          const value=draft.values[field] ?? "";
          const update=(text:string)=>change({...draft,values:{...draft.values,[field]:text},status:"editing"});
          const quick=field==="price" || field==="channels" || field==="launch";
          const launch=field==="launch" && value.trim()?resolveLaunch(value):undefined;
          const background=field==="launch" && !!value.trim() && !launch;
          const launchHint=background?id+"-background":launch?id+"-preview":"";
          return <div className={styles.extraField} key={field}>
            <label htmlFor={id}>
              <span id={id+"-question"}>{i+1}. {withoutExample(question)}</span>
              {field!=="launch" && example && <small>For example, “{example}”</small>}
            </label>
            {prior && <small>Last saved · {prior}</small>}
            {quick && <QuickChoices field={field} id={id} value={value} change={update} waiting={waiting}/>}
            {field==="launch"
              ? <input id={id} data-testid="ava-topup-answer" data-field={field} type="text" maxLength={480}
                  aria-describedby={[id+"-hint",launchHint].filter(Boolean).join(" ")} autoComplete="off" disabled={waiting} value={value} placeholder="City or place"
                  onKeyDown={event=>{if(event.key==="Enter" && !event.nativeEvent.isComposing)event.preventDefault();}}
                  onChange={event=>update(event.target.value)} />
              : <textarea id={id} data-testid="ava-topup-answer" data-field={field} rows={quick?1:2} maxLength={480}
                  aria-describedby={field==="price"?id+"-hint":undefined}
                  autoComplete="off" disabled={waiting} value={value} placeholder="Your answer"
                  onChange={event=>update(event.target.value)} />}
            {launch && <small id={id+"-preview"} role="status" data-testid="ava-launch-preview">
              {launch.place ? <>Launch location · <bdi>{launch.place}</bdi>. Edit the field if this is wrong.</>
                : "You’ve listed two places. Enter one if you want it suggested in Naming."}
            </small>}
            {background && <small id={id+"-background"} role="status" data-testid="ava-launch-background">
              Your launch location is still missing. Enter a city, clear the field to choose Online only, or save this as a note.
            </small>}
          </div>;
        })}
      </div>
      <small>Up to 480 characters each. Leave out links, contact details, passwords and keys.</small>
      {draft.status==="invalid" && !waiting && <p role="alert" className={styles.notice}>
        Check for links, filenames, contact details, passwords or keys and try again. Your answers are still here.
      </p>}
      {draft.status==="submitted" && !waiting && <p role="alert" className={styles.notice}>
        We couldn’t confirm the save. Your answers are still here. Check your connection and try again.
      </p>}
      <button type="submit" className={styles.primary} data-testid="ava-save-topup" disabled={waiting || !answers.length}>
        {saving ? "Saving…" : "Confirm and save answers"}
      </button>
    </form></>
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

function ClosingPage({ token, session, unsentText, interrupted, unheard, save, waiting, extra, changeExtra, saveExtra, savingExtra, saveRange, onOpenNaming, onOpenLogo }: {
  token: string; session: Session; unsentText: string; interrupted: boolean; unheard: boolean; save: (values: string[]) => void; waiting: boolean;
  extra: ExtraDraft; changeExtra: (value:ExtraDraft)=>void; saveExtra:(answers:ExtraAnswer[])=>void; savingExtra:boolean;
  saveRange:(range:ProductRange|null)=>void; onOpenNaming:()=>void; onOpenLogo:()=>void;
}) {
  const { spellings = [] } = session.memory;
  const entry=namingEntry(session.memory);
  const review=refinedBrief(session.memory);
  const [draft, setDraft] = useState<string[]>([]);
  const [attempted, setAttempted] = useState(false);
  const pending = spellings.filter(row => row.value === undefined);
  const values = pending.map((_,i) => (draft[i] ?? "").trim().normalize("NFC"));
  const heading = useRef<HTMLHeadingElement>(null);
  const [failed, setFailed] = useState(false);
  const { turns, done, dna, question, range } = session.memory;
  const offers=done?currentOffers(session.memory):[];
  const rangeReady=rangeMatchesOffers(range,offers);
  const editOffer=session.corrections?.some(q=>q.field==="offer");
  const canConfirm=offers.length>0||editOffer||session.topUp?.some(q=>q.field==="offer");
  function reviewLeadOffers(){
    if(!offers.length)changeExtra({...extra,status:"editing",edit:editOffer?"offer":undefined});
    requestAnimationFrame(()=>{
      const editor=document.getElementById("ava-lead-offers");
      if(offers.length&&editor instanceof HTMLDetailsElement)editor.open=true;
      const input=offers.length?editor?.querySelector("input"):document.querySelector<HTMLElement>('[data-field="offer"]');
      input?.focus();
      input?.scrollIntoView({block:"center"});
    });
  }
  const last = session.spoken[String(turns.length)];
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);
  function download() {
    setFailed(false);
    const lines = ["IMPRINT  /  Your conversation with Ava", ""];
    turns.forEach((turn,i) => {
      lines.push("Ava", questionAt(session,i), "", turn.mode === "voice" ? "You · Voice" : "You · Text", turn.answer, "");
    });
    if (last) lines.push("Ava",last,"");
    else if (!done && interrupted && question) lines.push("Ava · Saved follow-up",question,"");
    for (const row of spellings) if (row.value)
      lines.push("Confirmed spelling · Answer " + row.turn, "“" + row.heard + "” → " + row.value, "");
    if (session.memory.topUp?.length) {
      lines.push("Additional answers for consultant review", "These notes were added after the interview.", "");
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
  return (
    <section className={styles.closing} data-testid="ava-closing" aria-labelledby="ava-closing-title">
      <div className={styles.signoff}>
        <span className={styles.overline} data-testid="ava-status">{interrupted || unheard ? "Voice paused" : session.memory.pacing ? "Discovery · Ready for review" : "Discovery · Session ended"}</span>
        <h1 id="ava-closing-title" tabIndex={-1} ref={heading}>Your brand starts <em>here.</em></h1>
        {session.memory.pacing && <p role="status" data-testid="ava-paced-close">
          {session.memory.pacing.reason==="review"
            ? "We were close to seven minutes. I saved your answers and stopped before asking another question."
            : "We reached seven minutes. Your submitted answers are saved."}
        </p>}
        {!!unsentText.trim() && <div className={styles.notice} data-testid="ava-unsent">
          <p role="alert">Your last draft wasn’t sent. Copy it before leaving this page if you want to keep it.</p>
          <div className={styles.composer}><textarea aria-label="Unsent draft" readOnly rows={3} value={unsentText}/></div>
        </div>}
        <p>{done && session.topUp?.length && !session.topUpSaved && !session.memory.topUp?.length && extra.status!=="skipped"
          ? session.memory.pacing ? "You can add details in writing below, at your own pace."
            : "Your conversation is saved. Fill in any missing details below at your own pace."
          : "You’ve put the idea behind your brand into words. Keep a copy of the conversation and come back to it as your brand takes shape."}</p>
        {review&&<div className={styles.notice} data-testid="ava-evidence-review">
          {session.closing && <>
            <strong>Interview coverage · {session.closing.before.count}/{session.closing.before.total} ({session.closing.before.percent}%)</strong>
            <p>After Closing Review · {session.closing.after.count}/{session.closing.after.total} ({session.closing.after.percent}%)</p>
            {!!session.closing.missing.length && <p data-testid="ava-required-details">Still needed before generation · {session.closing.missing.map(f=>FIELD_LABELS[f]).join(" · ")}</p>}
          </>}
          {!rangeReady&&done&&<div data-testid="ava-required-offers">
            <p>{offers.length?"Confirm which products or services should lead before starting new naming or design work.":
              "A confirmed offer is needed before starting new naming or design work. You can still review saved work."}</p>
            {canConfirm&&<button type="button" disabled={waiting||savingExtra} onClick={reviewLeadOffers}>
              {offers.length?"Choose lead offers":"Review my offer"}
            </button>}
          </div>}
          <strong>Brief coverage · {review.score}%</strong>
          <p>{review.confidence.direct} of {review.confidence.total} decisions have direct answers. Coverage alone cannot confirm accuracy.</p>
          {!!review.confidence.review.length&&<p>Check these details before you approve your brief · {review.confidence.review.join(" · ")}</p>}
          {review.unresolved.includes(FIELD_LABELS.audience)&&<p>Your intended customers still need confirmation in Closing Review.</p>}
          {session.topUp?.length&&!session.topUpSaved?<p>Return to this saved conversation to add written details below.</p>:null}
        </div>}
        {unheard && <p role="alert" className={styles.notice}>I couldn’t transcribe your last answer. Only earlier answers are in this transcript.</p>}
        {interrupted && <div role="alert" className={styles.notice} data-testid="ava-voice-problem">
          {session.receipts.at(-1)?.outcome === "speech_drift"
            ? "Ava’s spoken reply differed from the saved question."
            : "Your answer is saved. We couldn’t verify Ava’s full spoken reply."}
          {!done && question && <p data-testid="ava-saved-reply">Ava · {question}</p>}
        </div>}
        <button className={done ? undefined : styles.primary} data-testid="ava-download-transcript" type="button" onClick={download}>
          Download transcript <span aria-hidden="true">↓</span>
        </button>
        {failed && <p role="alert">Open the transcript below to copy your answers.</p>}
      </div>
      <AdditionalAnswers session={session} draft={extra} change={changeExtra} save={saveExtra}
        waiting={waiting} saving={savingExtra} />
      {done && <ClosingRange offers={offers} saved={range} ready={rangeReady} waiting={waiting} save={saveRange}/>}
      {pending.length > 0 ? (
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
      ) : spellings.length > 0 && (
        <section role="status" className={styles.nameCheck} data-testid="ava-names-saved">
          <h2>{spellings.some(row => row.value) ? "Spellings saved" : "Spelling check skipped"}</h2>
          {spellings.map((row,i) => row.value && <p key={i}>Answer {row.turn} · “{row.heard}” → <b>{row.value}</b></p>)}
        </section>
      )}
      {done && dna && <details className={styles.savedDraft}>
        <summary data-testid="ava-show-dna">Review your Brand DNA <span>Draft</span></summary>
        <BrandDNA memory={session.memory} />
      </details>}
      <Transcript session={session} expanded={false} />
      {done && <TestingFeedback token={token} stage="ava" item="Brand DNA" version={String(session.revision)}/>}
      {done && <Strategy next={entry} key={session.revision} enabled={session.strategyAvailable} token={token} interview={session.revision}
        waiting={waiting||savingExtra} unfinished={pending.length>0||!!(session.topUp?.length&&!session.topUpSaved&&!session.memory.topUp?.length&&extra.status!=="skipped")}>
      <section className={styles.nextPhase} aria-labelledby="ava-next-title">
        {!rangeReady&&<p>For new work, return to Closing Review to confirm {offers.length?"your lead offers":"what you offer and which products or services should lead"}. You can still open a saved brief or identity.</p>}
        {entry==="requested" ? <>
          <h2 id="ava-next-title">Find a name that feels like you.</h2>
          <p>Choose a language or cultural tradition, or leave it open. You’ll check your Brand DNA and approve the search before IMPRINT explores names in groups of five.</p>
          <button type="button" className={styles.primary} data-testid="ava-open-naming" disabled={waiting||savingExtra}
            onClick={onOpenNaming}>Continue to naming →</button>
        </> : <>
          {entry==="optional"&&<>
            <h2>Still looking for a name?</h2>
            <p>Explore names for your business, product or service. You can review your brief before you decide to start research.</p>
            <button type="button" className={styles.primary} data-testid="ava-request-naming" disabled={waiting||savingExtra}
              onClick={onOpenNaming}>Continue to naming →</button>
          </>}
          <LogoAccess token={token} disabled={waiting||savingExtra} open={onOpenLogo}
            fallback={<>
          <span className={styles.overline}>Visual identity</span>
          <h2 id="ava-next-title">Logo, typography and colour</h2>
          <p>Your interview is saved. Review your answers above before you start any design work.</p>
          </>}/>
        </>}
        {entry==="requested"&&<LogoAccess token={token} disabled={waiting||savingExtra} open={onOpenLogo}/>}
      </section></Strategy>}
      {done&&canConfirmExistingName(session.memory)&&<section className={styles.nextPhase}>
        <ConfirmExistingName token={token} session={session} open={onOpenLogo}/>
      </section>}
    </section>
  );
}

function BrandDNA({ memory }: { memory: AvaMemory }) {
  const dna=reviewedDna(memory);
  if (!dna) return <p>Strategic analysis is unavailable. The interview transcript is below.</p>;
  const { explored, total, conditional } = discoveryReach(memory);
  const sections = [
    ["Confirmed", dna.facts], ["Plans", dna.plans], ["Assumptions", dna.assumptions],
    ["Open questions", dna.unresolved.filter(r=>!conditional.has(r.field))], ["For research", dna.research],
  ] as const;
  return (
    <section className={styles.dna} data-testid="ava-dna">
      <h2>Brand DNA</h2>
      <p>We explored {explored} of {total} discovery areas in the interview. Each quote points to an answer in your transcript. These proposals still need your consultant’s review.</p>
      {!!conditional.size && <p>We only explore naming preferences if you need a new name.</p>}
      {!!memory.topUp?.length && <p>Your additional answers are saved separately for your strategist to review.</p>}
      {memory.materials && <SavedMaterials value={memory.materials} dna={dna} />}
      {!!dna.voiceChecks?.length && <details open data-testid="ava-voice-clarifications">
        <summary>Voice clarifications <span>{dna.voiceChecks.length}</span></summary>
        {dna.voiceChecks.map(check => (
          <article key={check.turn}>
            <h3>Answer #{check.turn} <small>{check.status}</small></h3>
            <p>{check.question}</p>
            <p>{check.status === "clarified" && check.replyTurn ? "Clarified in answer #" + check.replyTurn + "."
              : check.status === "declined" ? "Skipped. We left this out."
              : "This detail is still open. No decision was assumed."}</p>
          </article>
        ))}
      </details>}
      {dna.proposals.length > 0 && <h2>Strategic proposals</h2>}
      {dna.proposals.map((item, i) => (
        <article key={i}>
          <h3>{item.title}</h3>
          <p>{item.proposal}</p>
          {item.evidence.map((source, j) => <blockquote key={j}>“{source.quote}” <small>#{source.turn}</small></blockquote>)}
        </article>
      ))}
      {sections.map(([title, group]) => group.length > 0 && (
        <details key={title}>
          <summary>{title} <span>{group.length}</span></summary>
          {group.map(item => (
            <article key={item.field}>
              <h3>{FIELD_LABELS[item.field]} <small>{item.status}</small></h3>
              {item.evidence.map((source, j) => <blockquote key={j}>“{source.quote}” <small>#{source.turn}</small></blockquote>)}
            </article>
          ))}
        </details>
      ))}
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
      <p>{needsGreeting(session) ? "Ava will introduce herself first." : "Start when you’re ready to answer."} {session.streamExercise ? (session.voiceCheck ? "Start once for a greeting and two listening windows. Pause or type to stop the microphone." : "Take your time before answering. Speak in short turns and pause for two seconds when you’re done. Pause, type or leave to stop your microphone.") : "Your microphone opens after each reply. Ava replies when you pause, with a little more time for longer answers."} Each spoken answer has a {AUDIO_LIMIT_SECONDS}-second limit. For a longer answer, switch to text.</p>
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

export default function AvaConsultation({ token, onExit }: { token: string; onExit: () => void }) {
  const [session, setSession] = useState<Session | null>(null);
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
  const [extra, setExtra] = useState<ExtraDraft>({values:{},status:"editing"});
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState("");
  const [opening, setOpening] = useState(false);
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
  const pauseAuto = useCallback(() => {
    continuation.current?.abort();
    continuation.current = null;
    window.clearTimeout(restart.current);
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
        if (deadline(next) <= Date.now()) finishRequested.current = true;
        setNotice("");
        recovery.current = false;
      }
      if (!next.semantic || next.mode === "voice") setTyping(false);
      if (!next.semantic || !next.memory.done) setExtra({values:{},status:"editing"});
      else if (intent?.action==="topup" || !intent) setExtra(prev=>{
        if(prev.status!=="submitted")return prev;
        // A restore is read-only. Discard a draft only after its exact value
        // appears in the saved revision, including after a lost acknowledgement.
        const values=Object.fromEntries(Object.entries(prev.values).filter(([field,value])=>value.trim() &&
          !next.memory.topUp?.some(n=>n.field===field && n.answer===value.trim().normalize("NFC"))));
        if(!Object.keys(values).length)return {values,status:"saved"};
        const edit=prev.edit && values[prev.edit]?prev.edit:undefined;
        return {values,edit,status:failure==="invalid_topup"||!failure?"invalid":"submitted"};
      });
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
  }, [token]);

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

  const phase: AudioPhase = localCapture ? "listening" : audioPhase !== "idle" ? audioPhase
    : operation === "answer" || operation === "finish" || operation === "review" || session?.busy ? "thinking" : "idle";
  const waiting = Boolean(operation || offline || session?.busy);
  const recording = localCapture || audioPhase === "listening";
  const activeAudio = localCapture || opening || audioPhase !== "idle";
  const submittingAudio = audioPhase === "thinking" || audioPhase === "speaking";
  const standardLeft = session?.expiresAt ? Date.parse(session.expiresAt) - now : Infinity;
  const left = session ? deadline(session) - now : Infinity;
  const expired = left <= 0;
  const extraTime = standardLeft <= 0 && !expired;
  const audioAllowed = session?.semantic && session.audio && session.voiceAvailable;
  useEffect(() => {
    if (!audioAllowed || session?.mode !== "voice" || session.memory.done || expired || panel) forgetSpellings();
  }, [audioAllowed, session?.mode, session?.memory.done, expired, panel, forgetSpellings]);
  const validSpelling = Boolean(spellingHeader(spellings, true));
  const capped = session && voiceLimit(session);
  const attemptsUsed = session && answerLimit(session);
  const canStart = !waiting && !activeAudio && !continuing && !expired && !session?.memory.done && !attemptsUsed && !(session && checkOver(session));
  useEffect(() => {
    if (handsFree && (expired || capped || attemptsUsed || session?.memory.done)) pauseAuto();
    // Do not interrupt a submitted audio response or ongoing playback.
    if (expired && !audioInFlight.current && (recording || opening)) {
      setOpening(false);
      recorder.current?.cancel();
    }
  }, [handsFree, expired, capped, attemptsUsed, session?.memory.done, recording, opening, pauseAuto]);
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
    continuation.current = new AbortController();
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

    // The transport also reports idle on cancellation. Require both actual playback
    // and a committed, matching script before considering another capture.
    function afterPlayback(audio: AvaAudio<Session>) {
      if (!signal || signal.aborted) return;
      const last = completedTurn?.receipts.at(-1);
      if (!played || !completedTurn || last?.mode !== (greeting ? "opening" : "voice") || last.outcome !== "complete" ||
          completedTurn.revision !== current.revision + 1 || !voiceOpen(completedTurn)) {
        pauseAuto();
        if (last?.outcome === "speech_drift") setNotice("The spoken reply differed from the planned question. The conversation is paused.");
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
            setNotice("Conversation paused. Recheck your saved conversation before continuing.");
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
        if (next !== "listening")setHesitating(false);
        if (next !== "idle") setLocalCapture(!current.streamExercise && next==="listening" && played);
        setAudioPhase(next);
        if (next === "listening") {
          setNow(Date.now());
          if (!current.streamExercise) setRecordUntil(Date.now() + AUDIO_LIMIT_SECONDS * 1000);
        }
        if (next === "speaking") played = true;
        if (next === "idle") { setHeard(""); setReply(""); if (current.streamExercise) pauseAuto(); else afterPlayback(audio); }
      },
      onEvent: event => {
        if (recorder.current !== audio) return;
        if (event.type === "heard") setHeard(event.transcript);
        if (event.type === "text") setReply(prior => prior + event.delta);
        if (event.type === "done") {
          completedTurn = event.state;
          setSession(event.state);
          setHeard("");
          setReply("");
        }
      },
      onError: message => {
        if (recorder.current !== audio) return;
        setOpening(false);
        pauseAuto();
        setNotice(message);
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
        const savedDrift=next.liveInterview && !next.voiceCheck && last?.mode==="voice" &&
          last.outcome==="speech_drift" && next.memory.question.trim() &&
          next.memory.turns.length===(completedTurn ?? current).memory.turns.length+1;
        return last?.outcome==="complete" || savedDrift ? next.revision : null;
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
  const reviewing = panel === "review";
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
  const writing = session?.mode === "write" && (typing || !session.voiceAvailable || capped);
  const currentLine=session ? reply || questionAt(session,turns) || "" : "";
  const guide=answerGuide(session?.memory.focus??"", currentLine, turns===0);
  const alternate=writing && reworded;
  // Keep the complete approved prompt available to assistive technology,
  // even when the visual example sits on its own line below the question.
  const prompt=alternate ? guide.again : phase==="speaking" || reply ? currentLine : guide.question;
  const lastAudio = session?.receipts.at(-1);
  const recognitionFailed = !activeAudio && lastAudio?.mode === "voice" &&
    (lastAudio.outcome === "realtime_no_speech" || lastAudio.outcome.startsWith("realtime_transcription"));
  const voiceProblem = !activeAudio && !offline && lastAudio?.mode === "voice" &&
    (lastAudio.outcome === "audio_interrupted" || lastAudio.outcome === "speech_drift");
  const readyForClosing = !!session?.semantic && !offline && !session.busy && !activeAudio && !continuing &&
    turns > 0 && (completed || (session.voiceCheck && (qaEnded || capped)));
  const closing = readyForClosing && !privacy;
  const secondsLeft = Math.max(0, Math.ceil((recordUntil - now) / 1000));
  const atCutoff=voiceCutoff && !waiting && !activeAudio && !privacy && !completed && !reviewing &&
    session?.semantic && turns===voiceCutoff.count && session.memory.question===voiceCutoff.question;
  const showCountdown=recording && !localCapture && secondsLeft<=5;
  const label = reconnecting ? "Reconnecting…" : offline === "access" ? "Unavailable" : offline ? "Offline"
    : voiceProblem || recognitionFailed ? "Voice paused" : qaEnded ? "Session ended" : localCapture ? phaseLabels.listening : continuing ? "Getting ready" : opening ? "Waiting for microphone" : phase === "idle" && !session ? "Connecting"
    : phase === "idle" && completed ? "Complete" : phaseLabels[phase];
  const showTalk=session && !closing && !privacy && !editing && !preparing && !completed && !reviewing &&
    !qaEnded && !(session.voiceCheck && capped && !activeAudio);
  const voiceControls = (activeAudio || continuing) && (
      <div className={`${styles.actions} ${styles.call}`}>
        {playbackBlocked && <button className={styles.primary} data-testid="ava-resume-sound" onClick={()=>recorder.current?.resumePlayback()}>Tap to hear Ava</button>}
        <button data-testid="ava-stop" onClick={() => stop()}>
          <VoiceMark pause />Pause conversation
        </button>
        {session?.streamExercise && handsFree && !opening && <small>Continuous microphone on</small>}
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
  const stageTitle=panel==="voice"?"Speak with Ava":privacy?"Privacy":closing?"Brand DNA":editing||preparing?"Your brand":"Meet Ava";
  if(logo&&closing&&session)return <main><ClientLogo token={token} back={()=>setLogo(false)}/></main>;
  return (
    <main className={styles.page} data-testid="ava-consultation"
      data-writing={writing || undefined} data-recap={reviewing&&!closing&&!completed||undefined}
      data-stage={naming && closing ? "naming" : closing ? "complete" : privacy ? "privacy" : editing || preparing || completed || reviewing ? "review" : "interview"}
      data-hands-free={String(handsFree)} data-mode={session?.mode} data-revision={session?.revision}>
      {!inNaming&&<div className={`${styles.bar} ${styles.sessionBar}`} data-testid="ava-header">
        <div className="imprint-brand-lockup"><ImprintMark decorative /><span className="wordmark">imprint.</span></div>
        {(showTalk||reviewing&&!closing&&!completed) ? <div className={styles.interviewTrail} aria-label="Your progress">
          <span><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d="m4 13 5 5L20 6"/></svg>Your brand</span>
          <i/><span aria-current="step">Meet Ava</span><i/><span>Directions</span>
        </div> : <span className={styles.sessionTitle} aria-current="step">
          {stageTitle}
        </span>}
        <div className={styles.sessionTools}><HeaderActions stage={stageTitle}>{sessionActions}</HeaderActions></div>
      </div>}
      {keepNaming && <NamingStudio key={session?.revision} standalone suspended={!inNaming} sessionActions={sessionActions}
        endpoint="/api/sessions/current/ava/naming" token={token} onLogo={()=>setLogo(true)} onClose={()=>setNaming(false)} />}
      {inNaming ? null : closing && session ? <ClosingPage token={token} session={session} unsentText={text} interrupted={!!voiceProblem} unheard={!!recognitionFailed}
        extra={extra} changeExtra={setExtra} savingExtra={operation==="topup"}
        saveExtra={answers=>void sync({action:"topup",answers,confirm:true},session.revision)}
        saveRange={range=>void sync({action:"range",range,confirm:true},session.revision)}
        waiting={waiting} save={values => void sync({action:"spellings", values},session.revision)}
        onOpenLogo={()=>setLogo(true)} onOpenNaming={()=>setNaming(true)} /> :
      <div className={styles.layout} data-files={editing||preparing?"yes":"no"}
        {...(panel==="voice" && session?.semantic && !session.audio
          ? {tabIndex:0,role:"region","aria-labelledby":"voice-title"} : {})}>
        {!reviewing&&<div className={styles.presence} data-state={phase}>
          <div className={styles.orbit}><AvaSphere phase={phase} level={level} /></div>
          <div className={styles.identity}>
            <strong>Ava</strong>
            <span>AI brand strategist</span>
            <div className={styles.status} role="status" data-testid="ava-status">{writing && label==="Ready"?"Ava":label}</div>
          </div>
        </div>}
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
              {lastAudio?.outcome === "audio_interrupted"
                ? "Your answer is saved. Ava’s spoken reply was interrupted."
                : "Your answer is saved. The spoken reply differed from Ava’s question."}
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
              {!completed && !offline && !session.voiceCheck && (standardLeft <= 60000 || expired) && (
                <p role="status" className={styles.notice} data-testid="ava-timing">
                  {expired ? operation === "finish" ? "Thank you. I’m preparing your Brand DNA from the answers you shared."
                    : activeAudio || operation === "answer" ? "I’ll let this answer finish before I wrap up."
                    : turns ? "We’ve reached the end. You can still review and finish with your saved answers."
                    : "Our time is up. There are no saved answers to summarise."
                    : left<=30000 ? "Less than 30 seconds left. Check who you serve and what you offer. You can add details in writing after the interview."
                    : extraTime ? "A few details are still open. We can take up to two extra minutes, or finish now."
                    : "We’re approaching five minutes. We can keep going a little longer if there’s more to cover."}
                </p>
              )}
              {completed ? (
                <>{voiceControls}<BrandDNA memory={session.memory} /></>
              ) : (qaEnded || (session.voiceCheck && capped && !activeAudio)) ? null : reviewing ? (
                <AvaAnswerReview
                  rows={session.memory.turns.map((turn,i)=>({
                    field:turn.focus,value:turn.answer,question:questionAt(session,i),limit
                  }))}
                  waiting={waiting}
                  correcting
                  primary={operation==="finish"?"Preparing Brand DNA…":"Finish & see Brand DNA"}
                  back={()=>setPanel(null)}
                  next={()=>void sync({action:"finish",text:"",id:crypto.randomUUID()},session.revision)}
                  save={canStart&&!text.trim()?(_,draft)=>{
                    // A correction is a new, explicit answer. The founder reviews
                    // it in the composer before the ordinary send action.
                    setPanel(null);
                    setSuggestion(undefined);
                    setReworded(false);
                    mode("write");
                    editReply(draft);
                  }:undefined}>
                  {text.trim()&&<p className={styles.notice}>You have an unsent draft. Go back to send it before you finish.</p>}
                  <Transcript session={session} expanded={false}/>
                </AvaAnswerReview>
              ) : (
                <>
                  {heard && <p className={styles.heard}>You · {heard}</p>}
                  {handsFree && !reply && lastAudio?.outcome==="speech_drift" && (
                    <p className={styles.heard} role="status">Your answer is saved. Please use the question below.</p>
                  )}
                  <div key={turns} className={styles.turnPrompt}>
                    <h1 className={styles.question} data-testid="ava-question" aria-live="polite" aria-busy={submittingAudio}
                      aria-label={!alternate && currentLine!==prompt ? currentLine : undefined}>{prompt}</h1>
                    {currentLine && !reply && phase!=="speaking" && <p data-testid="ava-question-context"
                      aria-hidden={!alternate && !!sampleText(currentLine) || undefined}>{alternate ? guide.hint : guide.context}</p>}
                  </div>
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
                      {!expired && !attemptsUsed && !checkOver(session) && (
                        <button className={styles.inlineChoice} data-testid="ava-mode-write"
                          disabled={waiting} onClick={() => mode("write")}>{atCutoff?"Type full answer":"Type instead"}</button>
                      )}
                      {!capped && !attemptsUsed && !expired && (
                        <p id="ava-conversation" aria-live="polite">{opening ? "Waiting for microphone permission…"
                          : showCountdown ? "Please finish this thought now. You can switch to text for a longer answer."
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
                    <button className={styles.review} data-testid="ava-review" disabled={waiting || activeAudio}
                      onClick={() => { stop(false); setPanel("review"); }}>Review & finish</button>
                  )}
                </>
              )}
              {turns > 0 && !reviewing && <Transcript session={session} expanded={false} />}
            </>
          ))}
        </div>
      </div>}
      {showTalk && writing && session && <div className={styles.answerDock}>
        {turns > 0 && !session.voiceCheck
          ? <button type="button" data-testid="ava-review" disabled={waiting || activeAudio}
              onClick={()=>{ stop(false); setPanel("review"); }}>Review &amp; finish</button>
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
