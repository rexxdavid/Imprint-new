"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import AvaConsultation, { AvaWelcome } from "./AvaConsultation";
import { ImprintMark } from "./ImprintMark";
import { ClientIntro } from "./ClientIntro";
import ClientIntake from "./ClientIntake";
import { IntakeContext } from "./AvaMaterials";
import type { IntakeDraft } from "./client-intake";
import { readDraft, saveDraft, discardDraft, intakeDraftKey, type PublicIntakeDraft } from "./intake-cache";
import { DISCOVERY_ENTRY_LABEL } from "../src/lib/client-intro";
import "./client-intro.css";
import { savedToken, checkPublicResume, forgetMissingPublic, STORE, inviteStore, PUBLIC_STORE, PUBLIC_LOCATION } from "../src/lib/client-resume";
import { readClientLocation, saveClientLocation, reviewWasOpen, rememberReviewOpen, tabStorage } from "../src/lib/client-navigation";
import { FollowupPanel } from "./FollowupPanel";
import { ColourFields, FontFields, UploadFields } from "./AssetFields";
import { reviewMatches, type ReviewItem } from "../src/lib/review";
import { PRICE_PLACEHOLDER, CHANNEL_PLACEHOLDER, STATUS_PLACEHOLDERS } from "../src/lib/questions";
import { ASSET_DEFS, STATUS_HEADING, STATUS_SUB, emptyStatus, proposeRoute, type AssetKey, type BrandStatus, type Disposition } from "../src/lib/status";
import { INTRO, inputMethod, methodLabel, playSpoken, startCapture, stopSpeaking, watchSpeaking, whenQuiet, type Capture } from "./voice";

type Guide = { tips: string[]; example: string };
type Prompt = {
  phase: string;
  questionId: number;
  subKey: string;
  chapter: string;
  lead: string;
  ask: string;
  hint: string;
  steps: { clip?: string; say?: string }[];
  guide: Guide | null;
  choices: string[] | null;
  input: "text" | "split10" | "choice" | "none";
  aside: string;
  playIntro: boolean;
  placeholder?: string;
};
type HistoryItem = {
  questionId: number;
  lead: string;
  ask: string;
  answer: string;
  source: string;
  deferred: boolean;
  followups: { prompt: string; answer: string }[];
};
type View = {
  avaAvailable?: boolean;
  id: string;
  phase: string;
  mode: "write" | "voice";
  followupEnabled?: boolean;
  interviewRevision?: number | null;
  semanticAvailable?: boolean;
  semanticConsent?: boolean;
  respondentName: string;
  respondentEmail: string;
  identity: string;
  scope: string;
  creativeFreedom: string;
  progress: { done: number; total: number };
  brandStatus: BrandStatus;
  route: { steps: { id: string; label: string }[]; note: string };
  history: HistoryItem[];
  prompt: Prompt | null;
  suggestions: { text: string }[];
  linkLabel: string;
  files?: { id: string; assetKey: string; filename: string }[];
};

function hasTabDraft() {
  try { return Boolean(tabStorage()?.getItem(intakeDraftKey)); } catch { return false; }
}

function bubbles(prompt: { lead?: string; ask?: string; aside?: string; playIntro?: boolean }, withIntro: boolean): string[] {
  return [withIntro && prompt.playIntro ? INTRO : "", prompt.lead ?? "", prompt.ask ?? "", prompt.aside ?? ""].filter((line) => line.trim());
}

async function api(token: string, path: string, method: string, body?: unknown, signal?: AbortSignal) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(path, { signal, method, headers, credentials: "include", cache: "no-store", body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

export function Interview({ linkCode = "", avaInvitation = false }: { linkCode?: string; avaInvitation?: boolean }) {
  const [view, setView] = useState<View | null>(null);
  const [discoveryStarted, setDiscoveryStarted] = useState(false);
  const discoveryHeading = useRef<HTMLHeadingElement>(null);
  const publicAva = avaInvitation && !linkCode;
  // A new public consultation must never replace the previous direct interview.
  const resumeStore = publicAva ? PUBLIC_STORE : inviteStore(linkCode);
  const locationKey = publicAva ? PUBLIC_LOCATION : linkCode;
  // Drafts belong to this tab. They never go in the shared resume shortcut.
  // After session creation only that exact session may see the draft.
  const [intake, setIntake] = useState<IntakeDraft>({});
  const [reviewingIntake, setReviewingIntake] = useState(false);
  const [pending, setPending] = useState<PublicIntakeDraft["pending"]>();
  const [cacheNotice, setCacheNotice] = useState("");
  const [intakeReady, setIntakeReady] = useState(false);
  const [draftOwner, setDraftOwner] = useState("");
  function resetIntakeState() {
    setIntake({});
    setReviewingIntake(false);
    setPending(undefined);
    setCacheNotice("");
    setIntakeReady(false);
    setDraftOwner("");
  }
  function clearIntake() {
    resetIntakeState();
    if (publicAva) discardDraft();
  }
  const [startingFresh, setStartingFresh] = useState(false);
  const [previousToken, setPreviousToken] = useState("");
  const [token, setToken] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [homeNote, setHomeNote] = useState("");
  const [checkingResume,setCheckingResume]=useState(true);
  const startLock=useRef(false);
  const [draft, setDraft] = useState<BrandStatus>(emptyStatus());
  const [text, setText] = useState("");
  const [price, setPrice] = useState("");
  const [channel, setChannel] = useState("");
  const [line, setLine] = useState("");
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const uploadLock = useRef(false);
  const [voiceOn, setVoiceOn] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [methodNote, setMethodNote] = useState("");
  const [avaSpeaking, setAvaSpeaking] = useState(false);
  const capture = useRef<Capture | null>(null);
  const captureEpoch = useRef(0);
  const micActive = useRef(false);
  const retrySubmission=useRef<{signature:string;id:string}|null>(null);
  const sending = useRef(false);
  const rawTranscript = useRef("");
  const [micReady, setMicReady] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const speakAfter = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusSaving = useRef<Promise<unknown>>(Promise.resolve());
  const screenStart = useRef<HTMLDivElement>(null);
  // Navigation identity, not the entire view: autosaves, voice toggles and review edits must not move the viewport.
  const navigationKey = view ? JSON.stringify([view.id, view.phase, view.prompt?.phase, view.prompt?.questionId, view.prompt?.subKey, view.prompt?.ask, view.interviewRevision]) : discoveryStarted ? "discovery-entry" : "home";
  useLayoutEffect(() => {
    setShowAll(false);
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    if (navigationKey === "discovery-entry") discoveryHeading.current?.focus({ preventScroll: true });
    else if (navigationKey !== "home") screenStart.current?.focus({ preventScroll: true });
  }, [navigationKey]);

  useEffect(() => {
    setMethodNote(methodLabel());
    const stop = watchSpeaking(setAvaSpeaking);
    return () => {
      stop();
      captureEpoch.current++;
      capture.current?.cancel();
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    setCheckingResume(true);
    setHomeNote("");
    setToken("");
    setPreviousToken("");
    resetIntakeState();
    setStartingFresh(false);
    setView(null);
    setDiscoveryStarted(false);
    async function restoreLocation() {
      const current = readClientLocation(locationKey);
      const cached = publicAva ? readDraft() : undefined;
      const lookup = (credential: string) => api(credential, "/api/sessions/current", "GET", undefined, controller.signal);
      let location = current;
      let credential = "";
      let checkedView: View | undefined;
      let restoringLegacy = false;
      if (publicAva) {
        // A shortcut can survive the end of a tab, or a server-side reset.
        // Check both scopes independently, even without a navigation marker.
        const [saved, previous] = await Promise.all([
          checkPublicResume<View>(PUBLIC_STORE, lookup, controller.signal),
          checkPublicResume<View>(STORE, lookup, controller.signal),
        ]);
        if (!active) return;
        setToken(saved.token);
        setPreviousToken(previous.view ? previous.token : "");
        const legacy = readClientLocation("");
        if (!previous.token && legacy?.screen === "session") saveClientLocation("", null);
        restoringLegacy = !current && !cached && !!previous.view && legacy?.screen === "session";
        if (restoringLegacy) location = legacy;
        else if (cached && !cached.sessionId && current?.screen !== "session") {
          location = { screen: "discovery" };
          setIntake(cached.items);
          setReviewingIntake(Boolean(cached.reviewing));
          setPending(cached.pending);
          setIntakeReady(cached.ready);
          setStartingFresh(Boolean(saved.token));
        } else if (!saved.token && !saved.failed && current?.screen === "session") {
          // Even if the browser lost its credential, do not replay the
          // opening over a tab that was already in a consultation.
          location = { screen: "discovery" };
          saveClientLocation(locationKey, location);
          if (cached) discardDraft();
        }
        const candidate = restoringLegacy ? previous : saved;
        credential = candidate.token;
        checkedView = candidate.view;
        if (saved.failed) setHomeNote("We couldn’t verify your saved interview. Use Resume to try again.");
        else if (previous.failed) setHomeNote("We couldn’t check your earlier interview. Reload to try again.");
      } else {
        credential = savedToken(resumeStore, linkCode) || (linkCode ? savedToken(STORE, linkCode) : "");
        setToken(credential);
        setPreviousToken("");
      }
      if (location || credential || (publicAva && savedToken(STORE))) setDiscoveryStarted(true);
      if (location?.screen === "session" && credential) {
        try {
          const restored = publicAva ? checkedView : (await lookup(credential))?.view;
          if (!active) return;
          if (!restored || restored.id !== location.sessionId) throw new Error("Saved session no longer matches this page.");
          if (cached && restored.avaAvailable && cached.sessionId === restored.id) {
            setDraftOwner(credential);
            setIntake(cached.items);
          } else if (cached) discardDraft();
          setToken(credential);
          setView(restored);
          setDraft(restored.brandStatus);
          // Reload may restore a voice screen, never automatically play or record.
          setVoiceOn(false);
          speakAfter.current = false;
        } catch {
          if (!active) return;
          setHomeNote("We couldn't restore your saved interview. Use Resume to try again.");
          saveClientLocation(restoringLegacy ? "" : locationKey, { screen: "discovery" });
        }
      } else if (location?.screen === "session") {
        saveClientLocation(locationKey, { screen: "discovery" });
      }
      if (active) setCheckingResume(false);
      window.clearTimeout(timeout);
    }
    void restoreLocation();
    return () => { active = false; controller.abort(); window.clearTimeout(timeout); };
  }, [linkCode, publicAva, resumeStore, locationKey]);

  useEffect(() => {
    if (!publicAva || checkingResume || !discoveryStarted || view || (token && !startingFresh)) return;
    let current = true;
    if (intakeReady || pending || Object.keys(intake).length) {
      void saveDraft({items: intake, ready: intakeReady, pending, reviewing: reviewingIntake && !intakeReady}).then(saved => {
        if (current) setCacheNotice(saved ? "" : "This tab can’t keep all your materials after a refresh. Keep it open until you save with Ava.");
      });
    } else {
      discardDraft();
      setCacheNotice("");
    }
    return () => { current = false; };
  }, [publicAva, checkingResume, discoveryStarted, view, token, startingFresh, intake, intakeReady, pending, reviewingIntake]);

  function enterDiscovery() {
    saveClientLocation(locationKey, { screen: "discovery" });
    setDiscoveryStarted(true);
  }
  function backToWelcome() {
    saveClientLocation(locationKey, null);
    setDiscoveryStarted(false);
  }


  useEffect(() => {
    if (!view || view.phase === "status" || view.mode !== "voice" || !speakAfter.current) return;
    if (!voiceOn) { speakAfter.current = false; return; }
    speakAfter.current = false;
    if (view.prompt) void playSpoken(bubbles(view.prompt, true), setLine);
  }, [view, voiceOn]);

  function remember(next: string) {
    setToken(next);
    try { localStorage.setItem(resumeStore, JSON.stringify({ token: next, linkCode })); } catch { setHomeNote("This browser could not save a resume credential. Keep this interview open."); }
  }

  async function begin(mode: "write" | "voice") {
    if(startLock.current || checkingResume || (linkCode && token)) return;
    startLock.current=true;
    setBusy(true);
    setHomeNote("");
    try {
      const identity = avaInvitation && linkCode?.length === 8
        ? { name: "Fictional Founder", email: "ava-" + crypto.randomUUID() + "@example.invalid" }
        : { name, email };
      const data = await api("", "/api/sessions", "POST", { ...identity, mode, linkCode, ...(publicAva ? { publicAva: true } : {}) });
      remember(data.token);
      if (data.view.avaAvailable && intakeReady && Object.keys(intake).length) {
        setDraftOwner(data.token);
        if (publicAva) void saveDraft({items: intake, ready: true, sessionId: data.view.id});
      } else clearIntake();
      setStartingFresh(false);
      if (avaInvitation) { setName(""); setEmail(""); }
      setView(data.view);
      setDraft(data.view.brandStatus);
      saveClientLocation(locationKey, { screen: "session", sessionId: data.view.id });
      setVoiceOn(mode === "voice");
      if (mode === "voice") {
        speakAfter.current = false;
        void playSpoken([STATUS_HEADING, STATUS_SUB], setLine);
      }
    } catch (error) {
      setHomeNote(error instanceof Error ? error.message : "Could not start.");
    } finally {
      startLock.current=false;
      setBusy(false);
    }
  }

  async function resume(credential = token, earlier = false) {
    if (!credential) return;
    setBusy(true);
    try {
      const data = await api(credential, "/api/sessions/current", "GET");
      if (publicAva && data?.view === null) {
        if (earlier) {
          setPreviousToken(forgetMissingPublic(STORE, credential));
          saveClientLocation("", null);
        } else setToken(forgetMissingPublic(PUBLIC_STORE, credential));
        setStartingFresh(false);
        setHomeNote("That interview is no longer available. You can start a new one.");
        enterDiscovery();
        return;
      }
      if (!data.view) throw new Error("No saved interview was found on this device.");
      const cached = publicAva && !earlier ? readDraft() : undefined;
      if (cached && data.view.avaAvailable && cached.sessionId === data.view.id) {
        setDraftOwner(credential);
        setIntake(cached.items);
      } else clearIntake();
      setToken(credential);
      setView(data.view);
      setDraft(data.view.brandStatus);
      if (earlier) saveClientLocation(locationKey, null);
      saveClientLocation(earlier ? "" : locationKey, { screen: "session", sessionId: data.view.id });
      setVoiceOn(data.view.mode === "voice");
    } catch (error) {
      setHomeNote(error instanceof Error ? error.message : "Could not resume.");
    } finally {
      setBusy(false);
    }
  }

  function updateDraft(next: BrandStatus) {
    setDraft(next);
    if (!token) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      statusSaving.current = statusSaving.current.then(() => api(token, "/api/sessions/current/status", "POST", { status: next, continue: false })).catch(() => setLine("Could not save that yet. We'll try again when you continue."));
    }, 400);
  }

  function toggleAsset(key: AssetKey | "scratch") {
    if (key === "scratch") {
      const next = emptyStatus();
      next.startingFromScratch = !draft.startingFromScratch;
      updateDraft(next);
      return;
    }
    const next = emptyStatus();
    next.startingFromScratch = false;
    next.assets = draft.assets.map((asset) => {
      if (asset.key !== key) return { ...asset };
      const exists = !asset.exists;
      return { ...asset, exists, disposition: exists ? asset.disposition : null, approved: exists && asset.disposition === "keep", detail: exists ? asset.detail : "" };
    });
    updateDraft(next);
  }

  function setDisposition(key: AssetKey, disposition: Disposition) {
    updateDraft({
      ...draft,
      startingFromScratch: false,
      assets: draft.assets.map((asset) => (asset.key === key ? { ...asset, exists: true, disposition, approved: disposition === "keep" } : asset)),
    });
  }

  function setDetail(key: AssetKey, detail: string) {
    updateDraft({ ...draft, assets: draft.assets.map((asset) => (asset.key === key ? { ...asset, detail } : asset)) });
  }

  async function upload(key: AssetKey, file: File) {
    if (!token || uploadLock.current || busy) return;
    if (!["image/jpeg","image/png","image/webp","application/pdf"].includes(file.type)) {setLine("Choose a PNG, JPG, WebP or PDF file.");return;}
    if (file.size > 1200000 || file.size === 0) {setLine("Choose a non-empty file of no more than 1.2 MB.");return;}
    if ((view?.files?.length ?? 0) >= 4) {setLine("This interview already has four uploaded files.");return;}
    uploadLock.current = true;setUploading(true);setLine("Saving "+file.name+"…");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      const data = await api(token, "/api/sessions/current/files", "POST", { kind:"asset", assetKey:key, filename:file.name, mime:file.type, data:btoa(binary) });
      if (!data.view) throw new Error("The upload could not be verified.");
      setView(current=>current?{...current,files:data.view.files}:current);
      setLine(file.name+" saved for your consultant.");
    } catch(error) {
      setLine(error instanceof Error?error.message:"The file could not be saved.");
    } finally {uploadLock.current=false;setUploading(false);}
  }

  async function continueInterview() {
    if (avaSpeaking || sending.current || uploadLock.current || busy) return;
    stopSpeaking();
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const missing = draft.assets.filter((asset) => asset.exists && !asset.disposition);
    if (!draft.startingFromScratch && missing.length) {
      setLine("For each thing you've already got, choose keep, refine, or replace.");
      return;
    }
    setBusy(true);
    try {
      await statusSaving.current;
      const data = await api(token, "/api/sessions/current/status", "POST", { status: draft, continue: true });
      if (data.view.mode === "voice" && voiceOn) speakAfter.current = true;
      setView(data.view);
    } catch (error) {
      setLine(error instanceof Error ? error.message : "Could not continue.");
    } finally {
      setBusy(false);
    }
  }

  async function changeSemanticConsent(consent:boolean) {
    if(!view||busy||sending.current||micActive.current||transcribing||avaSpeaking)return;
    setBusy(true);
    try {
      const data=await api(token,"/api/sessions/current/semantic-consent","POST",{consent});
      if(!data.view)throw new Error("Could not update your preference.");
      setView(data.view);
      setLine(consent?"AI-assisted clarification enabled.":"AI-assisted clarification disabled.");
    }catch(error){setLine(error instanceof Error?error.message:"Could not update your preference.");}
    finally{setBusy(false);}
  }

  async function send(extra: Record<string, unknown> = {}) {
    if (!view?.prompt || sending.current || micActive.current || transcribing || avaSpeaking) return;
    sending.current = true;
    setBusy(true);
    stopSpeaking();
    capture.current?.cancel();
    setRecording(false);
    const source = extra.source || (rawTranscript.current ? (text === rawTranscript.current ? "voice" : "voice + edited") : "typed");
    try {
      const payload = { text, price, channel, source, rawTranscript: rawTranscript.current, questionId: view.prompt.questionId, subKey: view.prompt.subKey, ...extra, revision: view.interviewRevision ?? null };
      // Retain the same submission identity when retrying an unchanged draft.
      const signature=JSON.stringify(payload);
      if(retrySubmission.current?.signature!==signature)retrySubmission.current={signature,id:crypto.randomUUID()};
      const data = await api(token, "/api/sessions/current/answers", "POST", {...payload,submissionId:retrySubmission.current.id});
      retrySubmission.current=null;
      if (data.view.mode === "voice" && voiceOn) speakAfter.current = true;
      setView(data.view);
      rawTranscript.current = "";
      setText("");
      setPrice("");
      setChannel("");
     
    } catch (error) {
      setLine(error instanceof Error ? error.message : "Could not save that answer.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function listen(preferRecorder = false) {
    if (micActive.current || avaSpeaking || sending.current) return;
    micActive.current = true;
    const epoch = ++captureEpoch.current;
    setRecording(true); setMicReady(false);
    await whenQuiet();
    if (epoch !== captureEpoch.current) return;
    const previous = text;
    try {
      const session = await startCapture({
        preferRecorder,
        onStatus: value => { if (epoch === captureEpoch.current) setLine(value); },
        onText: (value) => { if (epoch === captureEpoch.current) setText(value); },
      });
      if (epoch !== captureEpoch.current) { session.cancel(); return; }
      capture.current = session; setMicReady(true);
      rawTranscript.current = "";
    } catch (error) {
      if (epoch === captureEpoch.current) {
        micActive.current = false; setRecording(false); setMicReady(false); setText(previous);
        setLine(error instanceof Error ? error.message : "The microphone could not start.");
      }
    }
  }

  async function stopListen() {
    const session = capture.current;
    if (!session || transcribing) return;
    const epoch = captureEpoch.current;
    setMicReady(false); setTranscribing(true);
    try {
      const result = await session.stop();
      if (epoch === captureEpoch.current && result.text) {
        rawTranscript.current = result.text;
        setText(result.text);
      }
    } catch { if (epoch === captureEpoch.current) setLine("Transcription could not finish. Check the text or try again."); }
    finally {
      if (epoch === captureEpoch.current) {
        capture.current = null; micActive.current = false; setRecording(false); setTranscribing(false);
      }
    }
  }

  function cancelListen() {
    captureEpoch.current++; capture.current?.cancel(); capture.current = null;
    micActive.current = false; setRecording(false); setMicReady(false); setTranscribing(false);
    setLine("Microphone stopped. You can type or try again.");
  }
  const inputLocked = busy || recording || transcribing || avaSpeaking;

  const route = proposeRoute(draft);
  const history = view?.history ?? [];
  const focusInterview = !!(view && view.phase !== "status" && view.prompt && view.prompt.phase !== "review");
  const threadRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (threadRef.current) threadRef.current.scrollTop = 0; }, [navigationKey]);

  if (view?.avaAvailable) {
    return <IntakeContext.Provider value={draftOwner && draftOwner === token ? intake : undefined}>
      <AvaConsultation key={token} token={token} onMaterialsHandled={draftOwner ? clearIntake : undefined} onExit={() => {
        clearIntake();
        setView(null);
        enterDiscovery();
      }} />
    </IntakeContext.Provider>;
  }
  const suspended = checkingResume && Boolean(readClientLocation(locationKey) || savedToken(resumeStore, linkCode)
    || savedToken(STORE, linkCode) || (publicAva && hasTabDraft()));
  if (avaInvitation && !view) {
    const shouldResume = Boolean(token) && !startingFresh;
    const welcome = <AvaWelcome intake={!shouldResume && intakeReady ? intake : undefined} resume={shouldResume} busy={busy || checkingResume} notice={homeNote || cacheNotice}
      sample={linkCode.length === 8} contact={{name,email,setName,setEmail}}
      resumePrevious={publicAva && previousToken ? () => void resume(previousToken, true) : undefined}
      switchStart={publicAva && token ? () => {
        clearIntake();
        enterDiscovery();
        setStartingFresh(shouldResume);
        setHomeNote(shouldResume ? "Starting a new interview replaces this browser’s resume shortcut. Download your previous transcript first." : "");
      } : undefined}
      onStart={() => void (shouldResume ? resume() : begin("write"))} />;
    if (shouldResume) return welcome;
    const entry = intakeReady ? welcome : <ClientIntake items={intake} change={setIntake} pending={pending} edit={setPending}
      review={reviewingIntake} setReview={setReviewingIntake}
      notice={homeNote || cacheNotice} next={useDraft => { if (!useDraft) clearIntake(); setIntakeReady(true); }}
      resume={publicAva && token ? () => { clearIntake(); setStartingFresh(false); setHomeNote(""); } :
        publicAva && previousToken ? () => void resume(previousToken, true) : undefined} />;
    return token || discoveryStarted ? entry : <ClientIntro invitation restoring={checkingResume} publicEntry={publicAva}
      suspended={suspended} onEnter={enterDiscovery}>{entry}</ClientIntro>;
  }
  if (!view && !discoveryStarted) {
    return <ClientIntro invitation={Boolean(linkCode)} restoring={checkingResume} suspended={suspended} onStart={enterDiscovery} />;
  }

  return (
    <>
      <header className={`client-header${focusInterview ? " focus-header" : ""}${!view ? " entry-header" : ""}`}>
        <div>
          <div className="imprint-brand-lockup"><ImprintMark decorative/><span className="wordmark">imprint.</span></div>
        </div>
        <div className="client-header-right"><span className="client-stage">{!view?DISCOVERY_ENTRY_LABEL:view.phase==="status"?"02 / Brand assets":view.prompt?.phase==="review"?"04 / Review":"03 / Interview"}</span></div>
      </header>
      <main className={`shell interview-shell${focusInterview ? " focus-interview" : ""}${!view ? " client-entry-shell" : ""}`}>
        <div ref={screenStart} tabIndex={-1} className="screen-start" aria-label="Start of current interview step" />
        {!view && (
          <section className="client-welcome client-entry-layout" aria-labelledby="brand-discovery-title">
            <div className="client-welcome-form">
              <button type="button" className="entry-back" onClick={backToWelcome}>← Back to welcome</button>
              {linkCode && <div className="eyebrow">Your personal invitation</div>}
              <h1 id="brand-discovery-title" ref={discoveryHeading} tabIndex={-1}>Brand discovery<span>.</span></h1>
              <p className="client-intro">Meet Ava, your discovery guide. We'll explore what you have, what you need and where you want to go.</p>
              <div className="client-facts"><span>About 15 minutes</span><span>20 question slots</span><span>Save as you go</span></div>
              {checkingResume?<p role="status">Checking for a saved interview…</p>:token&&linkCode?<div className="client-resume"><h3>Your interview is saved.</h3><p>Continue where you left off. This invitation is for one interview only.</p><button className="primary" disabled={busy} onClick={()=>void resume()}>Resume saved interview →</button></div>:<>
              {token&&<button className="client-resume-link" disabled={busy} onClick={()=>void resume()}>Resume saved interview →</button>}
              <div className="client-details">
                <label>Your name <small>Optional</small><input value={name} maxLength={200} onChange={e=>setName(e.target.value)} placeholder="Your name" autoComplete="name"/></label>
                <label>Email <small>Optional</small><input type="email" value={email} maxLength={200} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email"/></label>
              </div>
              <div className="client-mode-label">Choose how to begin</div>
              <div className="client-modes">
                <button className="mode" disabled={busy} onClick={()=>void begin("write")}><strong>Write with Ava <span>↗</span></strong><span>Answer at your own pace.</span></button>
                <button className="mode voice" disabled={busy} onClick={()=>void begin("voice")}><strong>Speak with Ava <span>↗</span></strong><span>Hear questions and speak or type.</span></button>
              </div>
              </>}
              {linkCode&&<p className="client-invite-note">One invitation, one interview. Return using this browser to resume; the link alone does not unlock saved answers.</p>}
              <details className="client-privacy"><summary>How your answers are used</summary><p>Your submitted text is saved for your IMPRINT consultant. You can download a copy. Please don't include secrets you wouldn't want stored. In standard discovery, browser speech services may process your voice. Local recording is temporary and not uploaded. Optional AI-assisted clarification may use Google Gemini or OpenRouter when enabled. You can choose whether to enable it before answering.</p></details>
              <p className="status" role="status">{homeNote}</p>
            </div>
          </section>
        )}

        {view?.phase === "status" && (
          <section className="panel client-assets interview-enter">
            <div className="client-step-heading"><div><h2>{STATUS_HEADING}</h2><p>{STATUS_SUB}</p></div></div>
            {view.linkLabel && <p>This conversation is labelled {view.linkLabel}.</p>}
            <div className="asset-grid">
              {ASSET_DEFS.map((item) => {
                const asset = draft.assets.find((entry) => entry.key === item.key)!;
                return (
                  <div key={item.key} className={`asset-card ${asset.exists ? "selected" : ""}`}>
                    <button disabled={uploading||busy} type="button" className={`asset ${asset.exists ? "on" : ""}`} aria-pressed={asset.exists} aria-expanded={asset.exists} onClick={() => toggleAsset(item.key)}><span>{item.label}</span><span aria-hidden="true">{asset.exists?"✓":"+"}</span></button>
                    {asset.exists && (
                      <div className="field">
                        <div className="disposition">
                          {(["keep", "refine", "replace"] as Disposition[]).map((choice) => (
                            <button key={choice} type="button" disabled={uploading||busy} aria-pressed={asset.disposition===choice} className={`small ${asset.disposition === choice ? "accent" : ""}`} onClick={() => setDisposition(item.key, choice)}>{choice[0].toUpperCase() + choice.slice(1)} it</button>
                          ))}
                        </div>
                        {item.detail === "name" && <label>Existing brand name<input value={asset.detail} maxLength={500} disabled={uploading||busy} placeholder={STATUS_PLACEHOLDERS.name} onChange={(event) => setDetail(item.key, event.target.value)} /></label>}
                        {item.detail === "url" && <label>{item.key==="social"?"Social profile URLs or handles":"Website address"}<textarea rows={2} maxLength={500} disabled={uploading||busy} value={asset.detail} placeholder={item.key === "social" ? STATUS_PLACEHOLDERS.social : STATUS_PLACEHOLDERS.website} onChange={(event) => setDetail(item.key, event.target.value)} /></label>}
                        {item.key==="colours" && <ColourFields value={asset.detail} onChange={value=>setDetail(item.key,value)} disabled={uploading||busy}/>}
                        {item.key==="typography" && <FontFields value={asset.detail} onChange={value=>setDetail(item.key,value)} disabled={uploading||busy}/>}
                        {item.detail==="upload" && <UploadFields assetKey={item.key} files={view.files??[]} onUpload={file=>void upload(item.key,file)} disabled={uploading||busy}/>}
                        <p className="asset-help">You can continue if you don't have the exact details or files handy.</p>
                      </div>
                    )}
                  </div>
                );
              })}
              <button disabled={uploading||busy} type="button" className={`asset scratch ${draft.startingFromScratch ? "on" : ""}`} aria-pressed={draft.startingFromScratch} onClick={() => toggleAsset("scratch")}>I'm starting from scratch</button>
            </div>
            <div className="route">
              <strong>Proposed route</strong>
              <ol>{route.steps.map((step) => <li key={step.id}>{step.label}</li>)}</ol>
              <p className="bar-note">{route.note}</p>
            </div>
            {(view.semanticAvailable||view.semanticConsent)&&<div className="client-privacy"><strong>Optional AI-assisted clarification</strong><p>Allow Ava to assess your submitted answers together to ask more relevant questions. Submitted text may be processed by Google Gemini or OpenRouter. You can continue without this and change your preference later. Turning it off stops future semantic assessment; it does not recall text already processed.</p><button type="button" className="small" disabled={busy||uploading||recording||transcribing||avaSpeaking} onClick={()=>void changeSemanticConsent(!view.semanticConsent)}>{view.semanticConsent?"Turn off AI-assisted clarification":"Enable AI-assisted clarification"}</button></div>}
            {line === "Ava is typing" && <p className="typing">Ava is typing</p>}
            <div className="actions">
              <button className="primary" disabled={busy || uploading || avaSpeaking} onClick={() => void continueInterview()}>Continue →</button>
              {avaSpeaking && <button type="button" onClick={() => { stopSpeaking(); setLine("Audio skipped by you."); }}>Skip audio</button>}
              {view.mode === "voice" && <button type="button" disabled={avaSpeaking || busy} onClick={() => void playSpoken([STATUS_HEADING, STATUS_SUB], setLine)}>▶ Hear it again</button>}
            </div>
            <p className="status" aria-live="polite">{recording && <span className="rec-dot" />}{line}</p>
          </section>
        )}

        {view && view.phase !== "status" && view.prompt && (
          <div className="layout interview-enter">
            <details className="discovery-menu" key={navigationKey}>
              <summary>
                <span className="discovery-label"><strong>Your discovery</strong><span>{view.prompt.phase==="review"?"Review":"Interview"}</span></span>
                <span className="discovery-count">{view.progress.done} / {view.progress.total} <span className="discovery-chevron" aria-hidden="true">⌄</span></span>
                <span className="progress" role="progressbar" aria-label="Question progress" aria-valuenow={view.progress.done} aria-valuemin={0} aria-valuemax={view.progress.total}><i style={{width:`${view.progress.total ? view.progress.done / view.progress.total * 100 : 0}%`}} /></span>
              </summary>
              <div className="discovery-options">{(view.semanticAvailable||view.semanticConsent)&&<div className="client-privacy"><strong>Optional AI-assisted clarification</strong><p>Allow Ava to assess your submitted answers together to ask more relevant questions. Submitted text may be processed by Google Gemini or OpenRouter. You can continue without this and change your preference later. Turning it off stops future semantic assessment; it does not recall text already processed.</p><button type="button" className="small" disabled={busy||uploading||recording||transcribing||avaSpeaking} onClick={()=>void changeSemanticConsent(!view.semanticConsent)}>{view.semanticConsent?"Turn off AI-assisted clarification":"Enable AI-assisted clarification"}</button></div>}<ol className="client-journey"><li className="finished">01 <span>Brand discovery</span></li><li className="finished">02 <span>Brand assets</span></li><li className={view.prompt.phase==="review"?"finished":"current"}>03 <span>Interview</span></li><li className={view.prompt.phase==="review"?"current":""}>04 <span>Review</span></li></ol></div>
            </details>
            <section className="panel chat" aria-label="Conversation">
              <div className="chat-head">
                <div>
                  <span className="eyebrow">{view.prompt.chapter ? `Chapter / ${view.prompt.chapter}` : "Review"}</span>
                  <div className="qnum">{view.prompt.phase === "review" ? "ALL DONE" : `QUESTION ${String(view.prompt.questionId).padStart(2, "0")} / 20`}</div>
                </div>
                <button className="small pill" disabled={inputLocked} onClick={() => void switchMode()}>{view.mode === "voice" ? "Switch to typing" : "Switch to voice"}</button>
              </div>
              <div className="thread" ref={threadRef} aria-label="Current question and optional transcript" tabIndex={0}>
                <div key={navigationKey} className="current-prompt">
                  {view.prompt.phase !== "review" ? (
                    <div className="client-active-question"><div className="client-ava"><ImprintMark decorative/><span>Ava / IMPRINT</span></div><h2>{view.prompt.ask}</h2>{view.prompt.hint&&<p>{view.prompt.hint}</p>}</div>
                  ) : <>
                    {view.prompt.lead && <Bubble text={view.prompt.lead} />}
                    <Bubble text={view.prompt.ask} />
                    {view.prompt.aside && <Bubble text={view.prompt.aside} />}
                  </>}
                </div>
                {view.prompt.guide && view.prompt.phase !== "review" && (
                  <details className="guide" key={navigationKey + ":guide"}>
                    <summary>How to answer</summary>
                    <ul>{view.prompt.guide.tips.map((tip) => <li key={tip}>{tip}</li>)}</ul>
                    <p className="example"><span className="fictional">Example, fictional brand</span>{view.prompt.guide.example.replace(/^Example, fictional brand Harbour & Clay\. /, "")}</p>
                  </details>
                )}
                <button type="button" className="transcript-toggle small" aria-expanded={showAll} aria-controls="conversation-transcript" onClick={()=>setShowAll(value=>!value)}>{showAll ? "Hide transcript" : "View transcript"}</button>
                {showAll && <div id="conversation-transcript" className="transcript-content" role="region" aria-label="Conversation transcript">
                  <Bubble text={INTRO} />
                  {history.map((item) => (
                    <div key={item.questionId}>
                      {item.lead && <Bubble text={item.lead} />}
                      <Bubble text={item.ask} hint="" strong />
                      <div className="msg me"><div className={`bub ${item.deferred ? "skipped" : ""}`}>{item.deferred ? "Skipped for now" : item.answer}</div><div className="meta"><span>{item.source}</span></div></div>
                      {item.followups.map((follow,i) => <div key={i}><Bubble text={follow.prompt} /><div className="msg me"><div className="bub">{follow.answer}</div></div></div>)}
                    </div>
                  ))}
                  {view.prompt.phase !== "review" && <>
                    {view.prompt.lead && <Bubble text={view.prompt.lead} />}
                    <Bubble text={view.prompt.ask} />
                    {view.prompt.aside && <Bubble text={view.prompt.aside} />}
                  </>}
                  {rawTranscript.current && <div><span className="eyebrow">Original speech transcript</span><div className="msg me"><div className="bub">{rawTranscript.current}</div></div></div>}
                </div>}
                {focusInterview && view.prompt.input !== "choice" && <details className="voice-settings" key={navigationKey + ":voice"}>
                  <summary>Voice settings</summary>
                  {view.mode === "voice" && <label><input type="checkbox" checked={voiceOn} disabled={recording || transcribing || busy} onChange={(event) => { setVoiceOn(event.target.checked); if (event.target.checked && view.prompt) void playSpoken(bubbles(view.prompt, true), setLine); else stopSpeaking(); }} /> Let Ava read aloud automatically.</label>}
                  <p>Speech captions may use your browser's speech service. Audio is temporary and is not uploaded by this version. Local speech models may be downloaded. You can always type.</p>
                  {view.prompt.input === "text" && inputMethod() === "webspeech" && <button type="button" className="small" onClick={() => void listen(true)} disabled={inputLocked}>Record instead</button>}
                </details>}
              </div>
              {avaSpeaking && view.prompt.input === "choice" && <button type="button" onClick={()=>{stopSpeaking();setLine("Audio skipped by you.");}}>Skip audio</button>}
              {view.prompt.input !== "none" && (
                <form className="composer" onSubmit={(event) => { event.preventDefault(); void send(); }}>
                  {view.prompt.input !== "choice" && (
                    <div className="voice-controls">
                      {avaSpeaking ? <button type="button" onClick={()=>{stopSpeaking();setLine("Audio skipped by you.");}}>Skip audio</button> : <button type="button" disabled={inputLocked} onClick={() => view.prompt && void playSpoken(bubbles(view.prompt, true), setLine)}>▶ Hear it again</button>}
                      {recording || transcribing ? <button type="button" className="accent" onClick={() => void stopListen()} disabled={!micReady || transcribing}>{transcribing?"Transcribing…":micReady?"Stop recording":"Starting mic…"}</button> : <button type="button" className="accent" onClick={() => { if(view.prompt?.input === "split10"){ if(price.trim() || channel.trim()){setLine("Send or clear these drafts before switching to voice.");return;} void switchMode(); } else void listen(false); }} disabled={inputLocked || inputMethod() === "typing"}>{view.prompt.input === "split10"?"● Switch to voice to answer":"● Speak my answer"}</button>}
                      {(recording || transcribing) && <button type="button" className="voice-cancel" onClick={cancelListen}>Cancel mic</button>}
                    </div>
                  )}
                  {view.prompt.input === "choice" && (
                    <div className="choices">
                      {view.prompt.choices?.map((choice) => <button type="button" key={choice} disabled={inputLocked} className={view.creativeFreedom === choice ? "accent" : ""} onClick={() => void send({ choice })}>{choice}</button>)}
                    </div>
                  )}
                  {view.prompt.input === "split10" && (
                    <>
                      <label className="field">Price<input value={price} onChange={(event) => setPrice(event.target.value)} placeholder={PRICE_PLACEHOLDER} /></label>
                      <label className="field">Where they buy<textarea value={channel} onChange={(event) => setChannel(event.target.value)} placeholder={CHANNEL_PLACEHOLDER} /></label>
                    </>
                  )}
                  {view.prompt.input === "text" && (
                    <textarea value={text} disabled={recording || transcribing || busy} aria-label={`Your answer to question ${view.prompt.questionId}`} placeholder={view.prompt.placeholder || "e.g. A rough answer is fine."} onChange={(event) => { setText(event.target.value); }} />
                  )}
                  {focusInterview && <p className="compact-status" role="status" aria-live="polite">{recording && <span className="rec-dot" />}{line || (inputMethod()==="typing"?methodNote:"")}</p>}
                  {view.prompt.input !== "choice" && (
                    <div className="response-actions">
                      <button className="primary" disabled={inputLocked || (view.prompt.input === "split10" ? !price.trim() && !channel.trim() : !text.trim())}>Send →</button>
                      <button type="button" className="small" disabled={inputLocked} onClick={() => void send({ text: "Not sure yet", price: price || "Not sure yet", channel: channel || "Not sure yet", source: "typed" })}>Not sure yet</button>
                      <button type="button" className="small" disabled={inputLocked} onClick={() => void send({ text: "Not applicable", price: price || "Not applicable", channel: channel || "Not applicable", source: "typed" })}>Not applicable</button>
                      <button type="button" className="small" disabled={inputLocked} onClick={() => void send({ defer: true, source: "deferred" })}>Skip for now</button>
                    </div>
                  )}
                </form>
              )}
              {view.prompt.phase === "review" && (
                <Review view={view} token={token} onView={setView} onLine={setLine} />
              )}
              {view.mode === "voice" && view.prompt.phase === "review" && <div className="actions"><button type="button" onClick={() => void playSpoken(bubbles(view.prompt!, false), setLine)}>▶ Hear the wrap-up</button></div>}
              {!focusInterview && <p className="status" aria-live="polite">{line}</p>}
            </section>
          </div>
        )}
      </main>
      <footer className="client-footer"><span>IMPRINT / Brand discovery</span><span>Your submitted answers are saved for your consultant.</span></footer>
    </>
  );

  async function switchMode() {
    if (!view || inputLocked) return;
    const mode = view.mode === "voice" ? "write" : "voice";
    const data = await api(token, "/api/sessions/current", "PATCH", { mode });
    setView(data.view);
    setVoiceOn(mode === "voice");
    if (mode === "voice" && data.view.prompt) void playSpoken(bubbles(data.view.prompt, true), setLine);
    else stopSpeaking();
  }
}

function Bubble({ text, hint, strong }: { text: string; hint?: string; strong?: boolean }) {
  return (
    <div className="msg ai">
      <ImprintMark decorative/>
      <div>
        <div className={`bub ${strong ? "q" : ""}`}>{text}</div>
        {hint && <p className="hint">{hint}</p>}
      </div>
    </div>
  );
}

function Review({ view, token, onView, onLine }: { view: View; token: string; onView: (view: View) => void; onLine: (line: string) => void }) {
  const [identity, setIdentity] = useState(view.identity);
  const [scope, setScope] = useState(view.scope);
  const [review, setReview] = useState<{evidenceHash:string;status:string;stale:boolean;items:ReviewItem[];gaps:string[]} | null>(null);
  const [reviewBusy,setReviewBusy] = useState(false);
  const [dirty,setDirty] = useState(false);
  useEffect(() => { if (reviewWasOpen(view.id)) void openReview(); }, [view.id]);
  async function openReview() {
    setReviewBusy(true);
    try { const data = await api(token,"/api/sessions/current/review","GET"); setReview(data.review);setDirty(false);rememberReviewOpen(view.id, true); }
    catch(error){onLine(error instanceof Error?error.message:"Unable to load review.");}
    finally{setReviewBusy(false);}
  }
  function changeItem(key:string,reviewed:string,confirmed=false){
    setReview(old=>old?{...old,items:old.items.map(item=>item.key===key?{...item,reviewed,status:confirmed?"confirmed":"pending"}:item)}:old);setDirty(true);
  }
  async function saveDraft(){
    if(!review || reviewBusy)return;
    const submitted=review;setReviewBusy(true);
    try{
      const data=await api(token,"/api/sessions/current/review","POST",{evidenceHash:submitted.evidenceHash,items:submitted.items});
      const fresh=await api(token,"/api/sessions/current/review","GET");
      if(!data.review || !fresh.review || fresh.review.stale || data.review.stale ||
        data.review.evidenceHash!==submitted.evidenceHash || fresh.review.evidenceHash!==submitted.evidenceHash ||
        !reviewMatches(submitted.items,data.review.items) || !reviewMatches(submitted.items,fresh.review.items)) {
        throw new Error("Your draft could not be verified. Your edits are still here; please try saving again.");
      }
      setReview(fresh.review);setDirty(false);onLine("Review draft saved and verified. Your original answers are unchanged. This is not final brand approval.");
    }catch(error){setDirty(true);onLine(error instanceof Error?error.message:"Review could not be saved.");}
    finally{setReviewBusy(false);}
  }
  async function saveNotes() {
    if(dirty){onLine("Save the review draft before changing notes.");return;}
    const data = await api(token, "/api/sessions/current", "PATCH", { identity, scope });
    onView(data.view);
    if(review){setReview(null);setDirty(false);rememberReviewOpen(view.id, false);onLine("Notes changed. Reopen review to use the latest source answers.");}
  }
  async function download(kind: "json" | "txt") {
    if(dirty || reviewBusy){onLine("Save the review draft before exporting.");return;}
    const data = await api(token, "/api/sessions/current/export", "GET");
    if(review && (!data.record?.review_draft || data.record.review_draft.stale || data.record.review_draft.evidenceHash!==review.evidenceHash || !reviewMatches(review.items,data.record.review_draft.items))) {
      throw new Error("Export does not match the saved review. Reload the review and check it before downloading.");
    }
    const content = kind === "json" ? JSON.stringify(data.record, null, 2) : data.text;
    const blob = new Blob([content], { type: kind === "json" ? "application/json" : "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `IMPRINT_${view.id}_Responses.${kind === "json" ? "json" : "txt"}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    onLine("Download started. Your consultant can also read this from their side.");
  }
  return (
    <div className="composer review-composer">
      <div className="review-notes">
        <label>Any existing name, logo or identity notes?<textarea value={identity} onChange={(event) => setIdentity(event.target.value)}  /></label>
        <label>Anything about scope, or who decides?<textarea value={scope} onChange={(event) => setScope(event.target.value)}  /></label>
      </div>
      <button type="button" disabled={dirty || reviewBusy} onClick={()=>void saveNotes().catch(error=>onLine(error instanceof Error?error.message:"Notes could not be saved."))}>Save identity and scope notes</button>
      {view.followupEnabled && !dirty && !reviewBusy && <FollowupPanel token={token} mode={view.mode} onChanged={()=>{setReview(null);setDirty(false);rememberReviewOpen(view.id, false);}}/>}
      <div className="route">
        <strong>Your brand, in your words.</strong>
        <p>Review your original submitted answers beside a proposed wording. This first review uses conservative text cleanup and manual confirmation, not AI-generated strategy. No final brief approval is recorded yet.</p>
        {!review && <button type="button" disabled={reviewBusy} onClick={()=>void openReview()}>{reviewBusy?"Loading…":"Start discovery review"}</button>}
        {review && <>
          {review.stale && <p>Source answers changed. This review is based on the latest evidence, not the previous draft.</p>}
          <p>{review.items.filter(item=>item.status==="confirmed").length} / {review.items.length} answers confirmed in draft</p>
          {review.items.map(item=><div className="review-notes" key={item.key} style={{marginBottom:18}}>
            <strong>{item.question}</strong>
            <div className="bub">Original: {item.original}</div>
            <label>Proposed wording<textarea value={item.reviewed} disabled={reviewBusy} onChange={event=>changeItem(item.key,event.target.value)}/></label>
            <p className="muted">{item.note}</p>
            <div className="actions"><button type="button" disabled={reviewBusy||!item.reviewed.trim()} onClick={()=>changeItem(item.key,item.reviewed,true)}>{item.status==="confirmed"?"Confirmed in draft":"Confirm wording"}</button><button type="button" disabled={reviewBusy} onClick={()=>changeItem(item.key,item.original)}>Restore original</button></div>
          </div>)}
          {review.gaps.length>0&&<div><strong>Questions for your consultant to clarify</strong><ul>{review.gaps.map(gap=><li key={gap}>{gap}</li>)}</ul></div>}
          <div className="actions"><button type="button" disabled={reviewBusy} onClick={()=>void saveDraft()}>Save review draft</button><button type="button" disabled={reviewBusy||dirty} onClick={()=>void openReview()}>Reload review</button></div>
        </>}
      </div>
      <div className="footer-actions">
        <button className="primary" type="button" disabled={dirty||reviewBusy} onClick={() => void download("json").catch(error=>onLine(error instanceof Error?error.message:"Download failed."))}>Download answers (.json)</button>
        <button type="button" disabled={dirty||reviewBusy} onClick={() => void download("txt").catch(error=>onLine(error instanceof Error?error.message:"Download failed."))}>Download readable brief (.txt)</button>
      </div>
    </div>
  );
}
