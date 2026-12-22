"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AvaMemory, AvaMode } from "../src/lib/ava-supervisor";
import type { AvaMaterialContext } from "../src/lib/ava-materials";
import { MaterialsEditor, SavedMaterials, type Upload } from "./AvaMaterials";
import { FIELD_LABELS } from "../src/lib/questions";
import { spellingHeader } from "../src/lib/ava-spelling";
import { ImprintMark } from "./ImprintMark";
import { AvaAudio, AUDIO_LIMIT_SECONDS, type AudioPhase } from "./ava-audio";
import { AvaSphere } from "./AvaSphere";
import styles from "./ava.module.css";

export function AvaWelcome({ resume, busy, notice, onStart }: {
  resume: boolean; busy: boolean; notice: string; onStart: () => void;
}) {
  const level = useRef(0);
  return <main className={styles.page} data-testid="ava-welcome">
    <div className={styles.bar}>
      <div className="imprint-brand-lockup"><ImprintMark decorative /><span className="wordmark">imprint.</span></div>
      <span className={styles.overline}>Make your mark</span>
    </div>
    <div className={styles.layout}>
      <div className={styles.presence} data-state="idle">
        <div className={styles.orbit}><AvaSphere phase="idle" level={level} /></div>
      </div>
      <section className={styles.welcome} aria-labelledby="ava-title">
        <div className={styles.overline}>Brand discovery</div>
        <h1 id="ava-title">{resume ? "Welcome back." : "Let’s talk about your brand."}</h1>
        <p>{resume ? "Your conversation is saved. Pick up where you left off, in voice or text." :
          "I’m Ava, IMPRINT’s AI brand strategist. Tell me what you’re building, and we’ll shape your first Brand DNA draft together."}</p>
        <div className={styles.actions}>
          <button data-testid="ava-start" disabled={busy} onClick={onStart}>
            {busy ? "Opening…" : resume ? "Resume with Ava" : "Start with Ava"} <span aria-hidden="true">↗</span>
          </button>
        </div>
        <small data-testid="ava-time-hint">Usually 3–5 minutes · Voice or text · Saved as you go</small>
        <p className={styles.boundary}>Finish whenever you’re ready. If key details are missing, we can take up to two extra minutes. Return in this browser to resume.</p>
        {notice && <div className={styles.notice} role="status">{notice}</div>}
      </section>
    </div>
  </main>;
}

type Session = {
  revision: number;
  mode: AvaMode;
  semantic: boolean;
  audio: boolean;
  voiceAvailable: boolean;
  expiresAt: string | null;
  hardEndsAt: string | null;
  busy: boolean;
  memory: AvaMemory;
  spoken: Record<string, string>;
  receipts: { mode: string; outcome: string }[];
};
type Intent =
  | { action: "consent"; semantic: boolean; audio: boolean; audioScope?: "openrouter-azure-mai-v2"; prepare?: true }
  | { action: "begin" }
  | { action: "mode"; mode: AvaMode }
  | { action: "materials"; context: AvaMaterialContext; uploads: Upload[] }
  | { action: "review"; index: number; reviewConsent: "openrouter-file-v1" }
  | { action: "answer" | "finish"; text: string; id: string };
type Panel = "privacy" | "voice" | "review" | "materials" | null;
const phaseLabels = { idle: "Ready", listening: "Listening", thinking: "Thinking", speaking: "Speaking" };
const limit = 1200;
const voiceLimit = (s: Session) => s.receipts.filter(r => r.mode === "voice").length >= 12;
const answerAttempts = (s: Session) => s.receipts.filter(r => r.mode === "voice" || r.mode === "write").length;
function deadline(s: Session) {
  return s.expiresAt ? Date.parse(s.hardEndsAt || s.expiresAt) : Infinity;
}
function voiceOpen(s: Session) {
  return s.semantic && s.audio && s.voiceAvailable && s.mode === "voice" && !s.memory.done &&
    !s.busy && !voiceLimit(s) && answerAttempts(s) < 20 && !!s.expiresAt && deadline(s) > Date.now();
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
  const { state, error } = await response.json();
  // A failed review can still commit a receipt and preserve the original file.
  if (intent?.action === "review" && response.status === 502 && state) return state;
  if (!response.ok || !state) throw new Error(error || "session_unavailable");
  return state;
}

// Audio replies follow an answer. The next turn's prompt is what Ava actually said.
function questionAt(session: Session, index: number) {
  const { turns, question } = session.memory;
  const prior = turns[index - 1];
  return (prior && session.spoken[prior.id]) || turns[index]?.question || question;
}

function Transcript({ session, expanded }: { session: Session; expanded: boolean }) {
  const turns = session.memory.turns;
  return (
    <details className={styles.transcript} data-testid="ava-transcript" open={expanded}>
      <summary>Transcript <span>{turns.length} {turns.length === 1 ? "answer" : "answers"}</span></summary>
      {!session.memory.done && session.memory.materials && <SavedMaterials value={session.memory.materials} />}
      <ol>
        {turns.map((turn, i) => (
          <li key={turn.id}>
            <b>Ava</b><p>{questionAt(session, i)}</p>
            <b>You · {turn.mode === "voice" ? "Voice" : "Text"}</b><p>{turn.answer}</p>
          </li>
        ))}
      </ol>
    </details>
  );
}

function BrandDNA({ memory }: { memory: AvaMemory }) {
  const { dna } = memory;
  if (!dna) return <p>Strategic analysis is unavailable. The interview transcript is below.</p>;
  const sections = [
    ["Confirmed", dna.facts], ["Plans", dna.plans], ["Assumptions", dna.assumptions],
    ["Open questions", dna.unresolved], ["For research", dna.research],
  ] as const;
  const addressed = new Set(memory.coverage.filter(item => item.evidence.length).map(item => item.area));
  return (
    <section className={styles.dna} data-testid="ava-dna">
      <h1>Brand DNA</h1>
      <p>We touched on {addressed.size} of 20 discovery areas. Each quote points to an answer in your transcript. These proposals still need your consultant’s review.</p>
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
  const initial = !session.semantic && !session.memory.turns.length && !session.memory.done;
  const allowVoice = session.semantic && session.voiceAvailable && !session.memory.done &&
    !voiceLimit(session) && answerAttempts(session) < 20 && !!session.expiresAt && deadline(session) > Date.now();
  function submit(audio: boolean, prepare = false) {
    if (disabled || (!session.semantic && !semantic) || (prepare && !initial)) return;
    if (audio && !session.audio && (!voice || !allowVoice || deadline(session) <= Date.now())) return;
    save({
      action: "consent", semantic, audio: semantic && audio,
      audioScope: semantic && audio ? "openrouter-azure-mai-v2" : undefined,
      prepare: prepare || (session.semantic && !session.expiresAt) ? true : undefined,
    }, prepare);
  }
  // Entering Voice never grants audio permission. Only this separate action
  // submits a new voice grant, and capture still needs a microphone gesture.
  if (voice && session.semantic && !session.audio) return (
    <section className={styles.permission} aria-labelledby="voice-title">
      <h1 id="voice-title">Speak with Ava</h1>
      <p id="voice-terms">Enabling voice sends your audio through OpenRouter to Microsoft Azure for OpenAI’s voice replies and Microsoft’s MAI-Transcribe 2.5 transcript. Providers may retain data for safety.</p>
      <p>You start the microphone. Unless you turn on hands-free, it stays off after each answer. Send when ready, or pause for 2.5 seconds. Audio sends automatically at {AUDIO_LIMIT_SECONDS} seconds.</p>
      <small>Turn voice off anytime in Privacy. You can always use text.</small>
      <div className={styles.choices}>
        <button className={styles.primary} data-testid="ava-audio-consent" aria-describedby="voice-terms"
          disabled={disabled || !allowVoice} onClick={() => submit(true)}>Enable voice</button>
        <button disabled={disabled} onClick={close}>Cancel</button>
      </div>
    </section>
  );
  return (
    <section className={styles.permission} aria-labelledby="privacy-title">
      <h1 id="privacy-title">{session.semantic ? "Your privacy" : "Before we begin"}</h1>
      <p id="privacy-terms">IMPRINT saves your transcript and analysis. Providers may retain data for safety.</p>
      <details>
        <summary>Privacy details</summary>
        <p>You can skip any topic. Leave out personal details, confidential information and client files. Exact retention terms are still under review.</p>
        <p>Voice is optional and needs separate permission. Audio goes through OpenRouter to Microsoft Azure for OpenAI’s voice replies and Microsoft’s MAI-Transcribe 2.5 transcript. You can withdraw permission in Privacy for future turns.</p>
      </details>
      <label>
        <input type="checkbox" data-testid="ava-semantic-consent" aria-describedby="privacy-terms"
          checked={semantic} disabled={disabled} onChange={event => setSemantic(event.target.checked)} />
        <span>I agree to send my answers and brand notes to OpenAI via OpenRouter for analysis and follow-ups.</span>
      </label>
      {session.audio && semantic && (
        <button data-testid="ava-revoke-voice" disabled={disabled} onClick={() => submit(false)}>Turn off voice</button>
      )}
      <div className={styles.choices}>
        <button className={styles.primary} data-testid="ava-save-consent"
          disabled={disabled || (!session.semantic && !semantic)} onClick={() => submit(session.audio)}>
          {session.semantic ? semantic ? "Save choices" : "Withdraw permission" : "Continue"}
        </button>
        {session.semantic && <button disabled={disabled} onClick={close}>Cancel</button>}
      </div>
      {initial && (
        <button className={styles.prepareLink} data-testid="ava-prepare"
          disabled={disabled || !semantic} onClick={() => submit(false, true)}>
          Add brand materials first <span aria-hidden="true">↗</span>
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
  const [offline, setOffline] = useState(false);
  const [notice, setNotice] = useState("");
  const [text, setText] = useState("");
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState("");
  const [ready, setReady] = useState(false);
  const [opening, setOpening] = useState(false);
  const [audioPhase, setAudioPhase] = useState<AudioPhase>("idle");
  const [now, setNow] = useState(Date.now());
  const [recordUntil, setRecordUntil] = useState(0);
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
  const continuation = useRef<AbortController | null>(null);
  const restart = useRef(0);
  const finishRequested = useRef(false);
  const audioInFlight = useRef(false);
  const pauseAuto = useCallback(() => {
    continuation.current?.abort();
    continuation.current = null;
    window.clearTimeout(restart.current);
    setHandsFree(false);
    setContinuing(false);
  }, []);
  const level = useRef(0);
  const active = useRef<AbortController | null>(null);
  const recorder = useRef<AvaAudio<Session> | null>(null);
  const micCheck = useRef(0);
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
      let result = await request(token, controller.signal);
      while (result.busy && !controller.signal.aborted) {
        setSession(result);
        await new Promise(resolve => window.setTimeout(resolve, 1800));
        result = await request(token, controller.signal);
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
              !next.memory.done && next.expiresAt && deadline(next) > Date.now() && !voiceLimit(next) && answerAttempts(next) < 20) {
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
        setText(draft => draft.trim() === sent.text ? "" : draft);
        failure = "";
      }
      if (intent?.action === "begin" && next.expiresAt && next.semantic) {
        setPrepareFirst(false);
        failure = "";
      }
      setSession(next);
      setOffline(false);
      if (failure && !next.memory.done) {
        if (intent?.action === "review") {
          setNotice("Your file is saved. I couldn’t confirm the visual review. We can continue with your notes alone.");
        } else if (intent?.action === "materials") {
          const guidance: Record<string, string> = {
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
        } else setNotice("That change wasn’t confirmed. Check your saved conversation before trying again.");
      } else if (intent || next.memory.done) setPanel(null);
      if (failure && intent?.action === "consent") setPanel(null);
    } catch {
      if (active.current !== controller) return accepted;
      setOffline(true);
      setNotice("I couldn’t reach your saved conversation. Reconnect to check what was saved.");
    } finally {
      window.clearTimeout(timeout);
      if (active.current === controller) {
        active.current = null;
        setOperation(null);
      }
    }
    return accepted;
  }, [token]);

  useEffect(() => {
    forgetSpellings();
    void sync();
    function suspend() {
      pauseAuto();
      forgetSpellings();
      micCheck.current++;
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
      micCheck.current++;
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

  const phase: AudioPhase = audioPhase !== "idle" ? audioPhase
    : operation === "answer" || operation === "finish" || operation === "review" || session?.busy ? "thinking" : "idle";
  const waiting = Boolean(operation || offline || session?.busy);
  const recording = audioPhase === "listening";
  const activeAudio = opening || audioPhase !== "idle";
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
  const attemptsUsed = session && answerAttempts(session) >= 20;
  const canStart = !waiting && !activeAudio && !continuing && !expired && !session?.memory.done && !attemptsUsed;
  useEffect(() => {
    if (handsFree && (expired || capped || attemptsUsed || session?.memory.done)) pauseAuto();
    // Do not interrupt a submitted audio response or ongoing playback.
    if (expired && !audioInFlight.current && (recording || opening)) {
      micCheck.current++;
      setOpening(false);
      recorder.current?.cancel();
    }
  }, [handsFree, expired, capped, attemptsUsed, session?.memory.done, recording, opening, pauseAuto]);
  const turns = session?.memory.turns.length || 0;

  function stop(refresh = true) {
    pauseAuto();
    micCheck.current++;
    setOpening(false);
    recorder.current?.cancel();
    recorder.current = null;
    if (refresh && submittingAudio) void sync();
  }

  function mode(next: AvaMode) {
    if (!session || waiting) return;
    stop(false);
    forgetSpellings();
    setReady(false);
    if (next === "voice" && !session.audio) setPanel("voice");
    else void sync({ action: "mode", mode: next }, session.revision, false, submittingAudio);
  }

  async function checkMic() {
    if (!audioAllowed || !canStart || document.hidden) return;
    const ticket = ++micCheck.current;
    setNotice("");
    setOpening(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      const live = stream.getAudioTracks().some(track => track.readyState === "live");
      stream.getTracks().forEach(track => track.stop());
      if (ticket === micCheck.current) {
        if (!live) throw new Error();
        setReady(true);
      }
    } catch {
      if (ticket === micCheck.current) setNotice("Check microphone permissions in this browser, or continue in text.");
    } finally {
      if (ticket === micCheck.current) setOpening(false);
    }
  }

  function speak(current: Session) {
    if (!voiceOpen(current) || active.current || document.hidden) return;
    const signal = continuation.current?.signal;
    let played = false;
    let completedTurn: Session | undefined;

    // The transport also reports idle on cancellation. Require both actual playback
    // and a committed, matching script before considering another capture.
    function afterPlayback(audio: AvaAudio<Session>) {
      if (!signal || signal.aborted) return;
      const last = completedTurn?.receipts.at(-1);
      if (!played || !completedTurn || last?.mode !== "voice" || last.outcome !== "complete" ||
          completedTurn.revision !== current.revision + 1 || !voiceOpen(completedTurn)) {
        pauseAuto();
        if (last?.outcome === "speech_drift") setNotice("The spoken reply differed from the planned question. Hands-free is paused.");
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
          speak(fresh);
        } catch {
          if (!signal.aborted) {
            pauseAuto();
            setNotice("Hands-free paused. Recheck your saved conversation before continuing.");
            void sync();
          }
        }
      }, 900);
    }

    setOpening(true);
    setNotice("");
    const audio: AvaAudio<Session> = new AvaAudio<Session>({
      onLevel: value => { if (recorder.current === audio) level.current = value; },
      onPhase: next => {
        if (recorder.current !== audio) return;
        setOpening(false);
        audioInFlight.current = next === "thinking" || next === "speaking";
        setAudioPhase(next);
        if (next === "listening") {
          setNow(Date.now());
          setRecordUntil(Date.now() + AUDIO_LIMIT_SECONDS * 1000);
        }
        if (next === "speaking") played = true;
        if (next === "idle") { setHeard(""); setReply(""); afterPlayback(audio); }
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
    });
    recorder.current = audio;
    void audio.start({ token, revision: current.revision, consent: true,
      spelling: spellingHeader(spellings, shareSpellings) });
  }

  function submit() {
    const answer = text.trim();
    if (!session || !canStart || !answer || !session.semantic || session.mode !== "write") return;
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
    if (!expired || !session?.semantic || !turns || completed || privacy || waiting || activeAudio || continuing ||
        active.current || audioInFlight.current || document.hidden || finishRequested.current || session.receipts.some(r => r.mode === "finish")) return;
    void sync({ action: "finish", text: "", id: crypto.randomUUID() }, session.revision);
  }, [expired, session, turns, completed, privacy, waiting, activeAudio, continuing, sync]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [editing, preparing, session?.semantic, privacy, session?.mode]);
  const label = offline ? "Offline" : opening ? "Waiting for microphone" : phase === "idle" && !session ? "Connecting"
    : phase === "idle" && completed ? "Complete" : phaseLabels[phase];
  const voiceControls = activeAudio && (
      <div className={styles.actions}>
        {recording && (
          <button data-testid="ava-send-voice" className={styles.primary}
            onClick={() => void recorder.current?.send()}>Send answer</button>
        )}
        <button data-testid="ava-stop" onClick={() => stop()}>
          {recording || opening ? "Cancel" : audioPhase === "speaking" ? "Stop playback" : "Stop"}
        </button>
        {recording && <small>{Math.max(0, Math.ceil((recordUntil - now) / 1000))}s left</small>}
      </div>
  );
  return (
    <main className={styles.page} data-testid="ava-consultation"
      data-stage={privacy ? "privacy" : editing || preparing || completed || reviewing ? "review" : "interview"}
      data-hands-free={String(handsFree)} data-mode={session?.mode} data-revision={session?.revision}>
      <div className={`${styles.bar} ${styles.sessionBar}`} data-testid="ava-header">
        <div className="imprint-brand-lockup"><ImprintMark decorative /><span className="wordmark">imprint.</span></div>
        <div className={styles.actions}>
          {session?.semantic && !privacy && (
            <button data-testid="ava-privacy" onClick={() => { stop(); setReady(false); setPanel("privacy"); }}>
              Privacy
            </button>
          )}
          <button data-testid="ava-exit" onClick={() => { stop(false); onExit(); }}>Exit</button>
        </div>
      </div>
      <div className={styles.layout}>
        <div className={styles.presence} data-state={phase}>
          <div className={styles.orbit}><AvaSphere phase={phase} level={level} /></div>
          <div className={styles.identity}>
            <strong>Ava</strong>
            <span>AI brand strategist</span>
            <div className={styles.status} role="status" data-testid="ava-status">{label}</div>
          </div>
        </div>
        <div className={styles.conversation}>
          {notice && <div role="alert" className={styles.notice}>{notice}
            {offline && <button disabled={!!operation} onClick={() => { setNotice(""); void sync(); }}>Reconnect</button>}
          </div>}
          {!session && !offline && <p>Opening your conversation…</p>}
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
              <SavedMaterials key={session.revision} value={session.memory.materials} preparing
                disabled={!canStart} receipts={session.receipts}
                onReview={index => void sync({ action: "review", index, reviewConsent: "openrouter-file-v1" }, session.revision)} />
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
              <div className={styles.tools}>
                <div className={styles.overline}>Brand discovery</div>
                {!completed && !reviewing && (
                  <div role="group" aria-label="How to answer" className={styles.modes}>
                    <button data-testid="ava-mode-write" aria-pressed={session.mode === "write"}
                      disabled={waiting} onClick={() => session.mode !== "write" && mode("write")}>Text</button>
                    <button data-testid="ava-mode-voice" aria-pressed={session.mode === "voice"}
                      disabled={waiting || !session.voiceAvailable || expired || !!capped || !!attemptsUsed} onClick={() => session.mode !== "voice" && mode("voice")}>Voice</button>
                  </div>
                )}
              </div>
              {!completed && (attemptsUsed || capped) && (
                <p role="status" className={styles.notice}>
                  {attemptsUsed ? "The answer limit is reached. Review your saved answers to finish."
                    : "The voice limit is reached. Continue in text or review your saved answers."}
                </p>
              )}
              {!completed && (standardLeft <= 60000 || expired) && (
                <p role="status" className={styles.notice} data-testid="ava-timing">
                  {expired ? operation === "finish" ? "Thank you. I’m preparing your Brand DNA from the answers you shared."
                    : activeAudio || operation === "answer" ? "I’ll let this answer finish before I wrap up."
                    : turns ? "We’ve reached the end. You can still review and finish with your saved answers."
                    : "Our time is up. There are no saved answers to summarise."
                    : extraTime ? "A few details are still open. We can take up to two extra minutes, or finish now."
                    : "We’re nearly there. You can add one last detail or finish now."}
                </p>
              )}
              {completed ? (
                <>{voiceControls}<BrandDNA memory={session.memory} /></>
              ) : reviewing ? (
                <>
                  <h1>Ready to wrap up?</h1>
                  <p>I’ll use the saved answers below to propose a brand direction and flag what’s still open. Finishing closes this conversation.</p>
                  {text.trim() && <p className={styles.notice}>Your unsent draft won’t be included.</p>}
                  <div className={styles.actions}>
                    <button className={styles.primary} data-testid="ava-finish" disabled={waiting}
                      onClick={() => void sync({ action: "finish", text: "", id: crypto.randomUUID() }, session.revision)}>
                      {operation === "finish" ? "Preparing Brand DNA…" : "Finish & see Brand DNA"}
                    </button>
                    <button disabled={waiting} onClick={() => setPanel(null)}>Go back</button>
                  </div>
                </>
              ) : (
                <>
                  {heard && <p className={styles.heard}>You · {heard}</p>}
                  <h1 data-testid="ava-question" aria-live="polite" aria-busy={submittingAudio}>
                    {reply || questionAt(session, turns)}
                  </h1>
                  {session.mode === "write" ? (
                    <>
                      <div className={styles.composer}>
                        <textarea aria-label="Your answer" data-testid="ava-answer" rows={3} maxLength={limit}
                          disabled={!canStart} value={text} onChange={event => setText(event.target.value)}
                          placeholder="Tell me in your own words…"
                          onKeyDown={event => {
                            if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
                              event.preventDefault();
                              submit();
                            }
                          }} />
                        <div className={styles.tools}>
                          <small>{text.length} / {limit}</small>
                          <button className={styles.primary} data-testid="ava-send" onClick={submit}
                            disabled={!text.trim() || !canStart}>
                            {operation === "answer" ? "Sending…" : "Send answer"}
                          </button>
                        </div>
                      </div>
                      {!session.voiceAvailable && <p>Voice is unavailable for this session. You can continue in text.</p>}
                    </>
                  ) : !audioAllowed ? (
                    <p>Voice needs permission and an active audio service. Switch to text to continue.</p>
                  ) : (
                    <>
                      {voiceControls || (!continuing && !capped && !attemptsUsed && !expired && (
                        <div className={styles.actions}>
                          {ready ? (
                            <button className={styles.primary} data-testid="ava-mic" disabled={!canStart} onClick={() => speak(session)}>
                              Start recording
                            </button>
                          ) : (
                            <button className={styles.primary} data-testid="ava-preflight" disabled={!canStart} onClick={checkMic}>
                              Check microphone
                            </button>
                          )}
                        </div>
                      ))}
                      {!capped && !attemptsUsed && !expired && <p>{opening ? "Waiting for the microphone…" : !ready ? "Allow a brief microphone check. It closes immediately and sends no audio."
                        : recording ? "Send when ready. A pause of 2.5 seconds or the time limit sends your answer automatically."
                        : activeAudio ? "Microphone off."
                        : `Microphone ready. Your answer sends after a 2.5-second pause or ${AUDIO_LIMIT_SECONDS} seconds, whichever comes first.`}</p>}
                      {ready && !capped && !attemptsUsed && !expired && (
                        <div className={styles.privacy}>
                          <label>
                            <input type="checkbox" checked={handsFree} data-testid="ava-hands-free"
                              disabled={!handsFree && !canStart}
                              onChange={event => {
                                if (!event.target.checked) return stop();
                                continuation.current = new AbortController();
                                setHandsFree(true);
                              }} />
                            Hands-free follow-ups. After I start, reopen my microphone after each successful reply.
                          </label>
                          {handsFree && <div className={styles.actions}>
                            <button data-testid="ava-pause" onClick={() => stop()}>Pause hands-free</button>
                            <small>{continuing ? "Listening again shortly…" : "Stops on leaving this tab, switching modes, withdrawing consent, an interruption, a speech error or a session limit."}</small>
                          </div>}
                        </div>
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
                              Send these spellings to Microsoft through OpenRouter with each voice answer, including hands-free answers, to help transcribe names.
                            </label>
                          </div>
                        </details>
                      )}
                    </>
                  )}
                  {turns === 0 && !expired && (
                    <>
                      <button data-testid="ava-materials" className={styles.materialEntry} disabled={!canStart}
                        onClick={() => { stop(false); setReady(false); setPrepareFirst(true); setNotice(""); setPanel("materials"); }}>
                        Existing brand &amp; references
                        <span>{session.memory.materials ? "Edit" : "Optional"} ↗</span>
                      </button>
                      {session.memory.materials && <SavedMaterials value={session.memory.materials} />}
                    </>
                  )}
                  {turns > 0 && (
                    <button className={styles.review} data-testid="ava-review" disabled={waiting || activeAudio}
                      onClick={() => { stop(false); setPanel("review"); }}>Review & finish</button>
                  )}
                </>
              )}
              {turns > 0 && <Transcript session={session} expanded={reviewing} />}
            </>
          ))}
        </div>
      </div>
    </main>
  );
}
