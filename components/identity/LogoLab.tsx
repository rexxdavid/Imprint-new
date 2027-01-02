"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { LogoAction, LogoBrief, LogoDirection, LogoLabView, LogoLayout, LogoStyle } from "../../src/lib/identity-engine/logo-contract";
import { ImprintMark } from "../ImprintMark";
import s from "./logo-lab.module.css";

type Props = { token?: string; standalone?: boolean };
type Page = 1 | 2 | 3 | "gallery";
type Variant = "colour" | "mono" | "dark";
type Save = (action: LogoAction) => void;
const storageKey = "imprint:logo-preview:v1";
const styles: Record<LogoStyle, string> = {
  editorial: "Editorial", kinetic: "Kinetic", geometric: "Geometric", warm: "Warm",
};
const formats: Record<LogoLayout, string> = {
  horizontal: "Horizontal", stacked: "Stacked", monogram: "Monogram", symbol: "Symbol",
};
const sample: LogoBrief = {
  name: "Folio Press", business: "A small print workshop making hand-bound photo books.",
  audience: "Photographers producing their first limited editions.",
  personality: "Quiet, precise, tactile", meaning: "A folio is a sheet folded once to make two leaves.",
  positioning: "Each book is sewn and finished by hand, even in runs of ten.",
  use: "A blind impression on a linen cover", avoid: "Open-book icons and pen nibs",
  research: "", format: "open", preference: "open",
};
const serial = (n: number) => String(n).padStart(2, "0");
const dataUri = (svg: string) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);

function Study() {
  return <svg className={s.study} viewBox="0 0 370 200" fill="none" aria-hidden="true">
    <g stroke="currentColor" opacity=".34" strokeWidth=".7">
      <path d="M0 18H370M0 182H370M18 0V200M352 0V200M185 0V200M0 100H370" strokeDasharray="3 4" />
      <circle cx="185" cy="100" r="82"/>
    </g>
    <circle cx="202" cy="100" r="82" fill="#d6f36a"/>
    {Array.from({length: 13}, (_, i) => <ellipse key={i} cx="165" cy="100" rx="34" ry="82"
      transform={"rotate(" + (i * 11 - 68) + " 165 100)"} stroke="currentColor" strokeWidth="4.2" />)}
    <path stroke="currentColor" d="M11 18h14M18 11v14M345 18h14M352 11v14M11 182h14M18 175v14M345 182h14M352 175v14"/>
  </svg>;
}

function LayoutOptions({ name }: { name: string }) {
  const words = name.trim().split(/\s+/u).filter(Boolean).length;
  return <>{(Object.keys(formats) as LogoLayout[]).map(key =>
    <option key={key} value={key} disabled={(key === "stacked" && words < 2) || (key === "monogram" && (words < 1 || words > 3))}>
      {formats[key]}
    </option>)}</>;
}

function StyleOptions() {
  return <>{(Object.keys(styles) as LogoStyle[]).map(key =>
    <option key={key} value={key}>{styles[key]}</option>)}</>;
}

function BriefForm({ view, standalone, step, go, save, busy }: {
  view: LogoLabView; standalone: boolean; step: 1 | 2 | 3;
  go: (page: Page) => void; save: Save; busy: boolean;
}) {
  const [brief, setBrief] = useState(view.brief);
  const [confirmed, setConfirmed] = useState(false);
  const Heading = standalone ? "h1" : "h2";
  function update<K extends keyof LogoBrief>(field: K, value: LogoBrief[K]) {
    setBrief(previous => ({ ...previous, [field]: value,
      ...(field === "name" ? {format: "open" as const} : {}) }));
    setConfirmed(false);
  }
  function textField(key: keyof Omit<LogoBrief, "format" | "preference">, label: string, example: string, rows = 1, optional = false) {
    const props = {
      name: key, value: brief[key], placeholder: example, required: !optional,
      maxLength: key === "name" ? 48 : key === "research" ? 800 : 320,
      readOnly: key === "name" && view.lockedName,
      onChange: (e: {currentTarget: {value: string}}) => update(key, e.currentTarget.value),
    };
    return <label className={s.field}>{label}{optional && " (optional)"}
      {rows > 1 ? <textarea {...props} rows={rows}/> : <input {...props} type="text" pattern={optional ? undefined : ".*\\S.*"} autoComplete="off" />}
    </label>;
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (step === 1 && !brief.business.trim()) {
      const business = e.currentTarget.elements.namedItem("business") as HTMLTextAreaElement;
      business.setCustomValidity("Please describe your business.");
      business.reportValidity(); business.setCustomValidity(""); return;
    }
    if (step !== 3) return go(step === 1 ? 2 : 3);
    if (confirmed) save({action: "explore", brief, confirmed: true});
  }
  return <div className={s.split}>
    <div className={s.intro}>
      <span className={s.sub}>Identity System / {standalone ? "Vector test" : "Vector layout"}</span>
      <Heading className={s.headline}>Vector<br/><em>layouts.</em></Heading>
      <p className={s.summary}>This tool arranges a fixed set of letters and symbols. Use it to compare layouts, adjust spacing and export SVGs. It does no web research or AI sketching.</p>
      <Study/>
    </div>
    <form onSubmit={submit} className={s.form} data-testid="logo-brief">
      <div>
        <div className={s.line}>
          <span className={s.index}>Brief / {serial(step)} of 03</span>
          <div className={s.progress} aria-hidden="true">{[1,2,3].map(n => <i key={n} data-active={n <= step}/>)}</div>
        </div>
        <h3 className={s.formTitle}>{step === 1 ? "The brand" : step === 2 ? "The point of view" : "The design brief"}</h3>
        {step === 1 && view.lockedName && <p className={s.note}>Your approved name carries over from Naming.</p>}
      </div>
      <fieldset disabled={busy} key={step} className={s.fields}>
        {step === 1 && <>
          {textField("name", "Brand name", "Exactly as it should appear")}
          {textField("business", "What do you make or do?", "Hand-bound books, printed in small runs", 2)}
          {textField("audience", "Who is it for?", "First-time photo book makers")}
          {standalone && !brief.name && !brief.business && !brief.audience &&
            <div><button type="button" className={s.text} onClick={() => { setBrief(sample); setConfirmed(false); }}>Try an example</button></div>}
        </>}
        {step === 2 && <>
          {textField("meaning", "What does the name mean to you?", "The story, language or association behind it", 2, true)}
          {textField("personality", "How should it feel?", "Quiet, precise, tactile")}
          {textField("positioning", "What sets the business apart?", "Even our smallest editions are sewn by hand.", 2, true)}
          {textField("research", "Research or references", "A detail from the market or a point of inspiration", 2, true)}
        </>}
        {step === 3 && <>
          {textField("use", "Where will the logo appear most?", "Stamped on a book cover")}
          <div className={s.pair}>
            <label className={s.field}>Character<select value={brief.preference} onChange={e => update("preference", e.target.value as LogoBrief["preference"])}>
              <option value="open">Explore freely</option><StyleOptions/>
            </select></label>
            <label className={s.field}>Layout<select value={brief.format} onChange={e => update("format", e.target.value as LogoBrief["format"])}>
              <option value="open">Explore freely</option><LayoutOptions name={brief.name}/>
            </select></label>
          </div>
          {textField("avoid", "What should we avoid?", "Pen nibs and open-book icons", 1, true)}
          <details><summary>Review the full brief</summary>
            <div className={s.copy}>
              <p><strong>{brief.name}</strong> · {brief.business}</p>
              <p>{brief.meaning}</p><p>{brief.audience} · {brief.personality}</p><p>{brief.positioning}</p>
              {brief.research && <p>{brief.research}</p>}
            </div>
          </details>
          {view.approvedId && <p className={s.note}>Starting a new exploration reopens the logo decision. Your earlier approval stays in version history.</p>}
          <label className={s.check}><input type="checkbox" required checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
            <span>I confirm the spelling of <strong>{brief.name}</strong> and want to explore this brief.</span>
          </label>
        </>}
      </fieldset>
      <div className={s.line}>
        <div className={s.group}>
          {step > 1 && <button type="button" className={s.secondary} disabled={busy} onClick={() => go(step === 3 ? 2 : 1)}>Back</button>}
          {!!view.directions.length && <button type="button" className={s.text} disabled={busy} onClick={() => go("gallery")}>Cancel</button>}
        </div>
        <button type="submit" className={s.primary} data-testid="logo-continue" disabled={busy || (step === 3 && !confirmed)}>
          {busy ? "Drawing layouts…" : step === 3 ? "Preview layouts" : "Continue"}<span aria-hidden="true">→</span>
        </button>
      </div>
    </form>
  </div>;
}

function lightInk(ink: string) {
  const [r,g,b] = [1,3,5].map(i=>Number.parseInt(ink.slice(i,i+2),16)/255)
    .map(v=>v<=0.04045 ? v/12.92 : ((v+0.055)/1.055)**2.4);
  return 0.2126*r+0.7152*g+0.0722*b > 0.27;
}

function Direction({ d, index, view, save, busy, standalone }: {
  d: LogoDirection; index: number; view: LogoLabView; save: Save; busy: boolean; standalone: boolean;
}) {
  const [mode, setMode] = useState<Variant>("colour");
  const [panel, setPanel] = useState<"approve" | "refine" | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [spacing, setSpacing] = useState(d.spacing);
  const [ink, setInk] = useState(d.ink);
  const [style, setStyle] = useState(d.style);
  const [layout, setLayout] = useState(d.layout);
  const selected = d.id === view.approvedId;
  const approved = selected && !view.stale;
  const unchanged = spacing === d.spacing && ink.toLowerCase() === d.ink.toLowerCase() && style === d.style && layout === d.layout;
  const src = dataUri(mode === "mono" ? d.black : mode === "dark" ? d.white : d.svg);
  const filename = view.brief.name.replace(/[^\p{L}\p{M}0-9_-]+/gu, "-").slice(0, 48) + "-" + serial(index + 1) + "-v" + view.revision + "-" + mode + ".svg";
  const canChange = !view.stale && !(standalone && view.approvedId);
  const proofLabel: Record<Variant,string> = {colour:"Colour", mono:"Black", dark:"Reversed"};
  function open(which: "approve" | "refine" | null) {
    setReviewed(false);
    setPanel(which);
  }
  return <section className={s.spread} aria-label={"Direction " + (index + 1) + ", " + d.title} data-testid="logo-direction">
    <figure>
      <div className={s.canvas} data-mode={mode === "colour" && lightInk(d.ink) ? "dark" : mode}>
        <span className={s.index}>{serial(index+1)} / {proofLabel[mode]}</span>
        <img src={src} alt={view.brief.name + " — " + d.title + ", " + proofLabel[mode]} />
      </div>
      <figcaption className={s.caption}>
        <div className={s.modes} role="group" aria-label={"Preview " + d.title}>
          {(["colour", "mono", "dark"] as const).map(m =>
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>{proofLabel[m]}</button>)}
        </div>
        <a href={src} download={filename} aria-label={"Download " + d.title + " " + proofLabel[mode] + " SVG"}>Download SVG <span aria-hidden="true">↓</span></a>
      </figcaption>
    </figure>
    <div>
      <div className={s.line}>
        <span className={s.index}>{styles[d.style]} / {formats[d.layout]}</span>
        {selected && <span className={s.approval}>{approved ? (standalone ? "Test approval" : "Approved") : "Review needed"}</span>}
      </div>
      <h3 className={s.concept}>{d.title}</h3>
      <div className={s.copy}>
        <p>{d.story}</p>
        <details>
          <summary>Design notes</summary>
          <div className={s.copy}>
            <p>{d.rationale}</p>
            <h3>What to look for</h3><p>{d.review}</p>
            <p className={s.note}>Ink {d.ink} · Spacing {d.spacing}</p>
          </div>
        </details>
        {!panel && canChange && <div className={s.group}>
          {!approved && <button className={s.primary} type="button" disabled={busy} onClick={() => open("approve")}>Select direction</button>}
          <button className={s.secondary} type="button" disabled={busy} onClick={() => open("refine")}>Refine</button>
        </div>}
        {panel === "approve" && <div className={s.decision}>
          <h3>Approve “{d.title}”?</h3>
          <p>{d.review}</p>
          <p>This selects the original colour logo and both single-colour versions.
            {standalone ? " This test approval stays in this tab until you clear it." : view.approvedId ? " Your old approval stays in version history." : ""}</p>
          <label className={s.check}>
            <input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} />
            <span>I’ve checked the artwork and spelling for <strong>{view.brief.name}</strong>.</span>
          </label>
          <div className={s.group}>
            <button type="button" className={s.primary} disabled={!reviewed || busy}
              onClick={() => save({action: "approve", id: d.id, digest: d.digest, confirmed: true})}>
              {standalone ? "Confirm test approval" : "Approve logo"}</button>
            <button type="button" className={s.text} disabled={busy} onClick={() => open(null)}>Cancel</button>
          </div>
        </div>}
        {panel === "refine" && <form className={s.decision} onSubmit={e => {
          e.preventDefault();
          if (!busy && !unchanged) save({action: "refine", id: d.id, ink, spacing, style, layout});
        }}>
          <h3>Refine this direction</h3>
          <label className={s.field}>Character
            <select value={style} onChange={e => setStyle(e.target.value as LogoStyle)}><StyleOptions/></select>
          </label>
          <label className={s.field}>Layout
            <select value={layout} onChange={e => setLayout(e.target.value as LogoLayout)}><LayoutOptions name={view.brief.name}/></select>
          </label>
          <label className={s.field}>Ink · {ink}
            <input type="color" value={ink} onChange={e => setInk(e.target.value)} />
          </label>
          <label className={s.field}>Spacing · {spacing}
            <input type="range" min="-2" max="6" step="1" value={spacing} onChange={e => setSpacing(Number(e.target.value))}/>
          </label>
          {view.approvedId && <p>Saving reopens the logo decision. Your previous approval stays in version history.</p>}
          <div className={s.group}>
            <button type="submit" className={s.primary} disabled={unchanged || busy}>Apply changes</button>
            <button type="button" className={s.text} disabled={busy} onClick={() => open(null)}>Cancel</button>
          </div>
        </form>}
      </div>
    </div>
  </section>;
}

function Versions({ view, save, busy }: {view: LogoLabView; save: Save; busy: boolean}) {
  const [restore, setRestore] = useState<number | null>(null);
  if (!view.history.length) return null;
  return <details className={s.history}>
    <summary>Version history ({view.history.length})</summary>
    {view.history.map(h => <div className={s.line} key={h.revision}>
      <div><span className={s.index}>Version {h.revision}</span><p>{h.name} · {h.title}</p></div>
      {h.revision !== view.revision && !view.stale && (restore === h.revision ?
        <div className={s.decision}>
          <p>Make version {h.revision} the current logo for {h.name}?</p>
          <div className={s.group}>
            <button className={s.primary} type="button" disabled={busy} onClick={() => save({action:"restore", version:h.revision})}>Confirm restore</button>
            <button className={s.text} type="button" disabled={busy} onClick={() => setRestore(null)}>Cancel</button>
          </div>
        </div> :
        <button type="button" disabled={busy} className={s.secondary} onClick={() => setRestore(h.revision)}>Restore version {h.revision}</button>)}
    </div>)}
  </details>;
}

class LabError extends Error {
  constructor(message: string, readonly stale: boolean) { super(message); }
}

function readTest(): LogoLabView | null {
  try {
    const test = JSON.parse(sessionStorage.getItem(storageKey) || "null") as LogoLabView | null;
    if (!test?.brief?.name || !Number.isSafeInteger(test.revision) || !Array.isArray(test.directions) ||
      !test.directions.length || !test.directions.every(d => [d.svg, d.black, d.white].every(svg =>
        typeof svg === "string" && svg.length < 50000 &&
        /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+">(?:<path fill="#[A-Fa-f0-9]{6}" fill-rule="evenodd" d="[MLCQZ0-9. ,\-]+"\/>)+<\/svg>$/.test(svg)))) return null;
    return test;
  } catch { return null; }
}

export default function LogoLab({ token, standalone = false }: Props) {
  const [view, setView] = useState<LogoLabView | null>(null);
  const [page, setPage] = useState<Page>(1);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState("");
  const [clearing, setClearing] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const requestInFlight = useRef(false);
  const session = useRef(0);

  const request = useCallback(async (body?: LogoAction & {revision: number; sourceRevision?: string; recipe?: unknown}, signal?: AbortSignal) => {
    const headers: Record<string, string> = {};
    if (token && !standalone) headers.authorization = "Bearer " + token;
    if (body) headers["content-type"] = "application/json";
    const response = await fetch(standalone ? "/api/identity/logo?preview=1" : "/api/identity/logo", {
      method: body ? "POST" : "GET", headers, cache: "no-store", credentials: standalone ? "omit" : "include", signal,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.brief || !Array.isArray(data?.directions)) {
      const stale = response.status === 409 && /revision|stale|conflict|changed/.test(String(data?.error));
      const hint = stale ? "Your saved brief has changed. Reload it before continuing."
        : response.status === 401 ? "Open your interview link again to resume your logo."
        : response.status === 404 ? "Logo design is unavailable for this session."
        : response.status === 429 ? "Please wait a moment before trying again."
        : typeof data?.message === "string" ? data.message
        : "We couldn’t complete this request. Check the brief and try again.";
      throw new LabError(hint, stale);
    }
    return data as LogoLabView;
  }, [standalone, token]);

  useEffect(() => {
    const controller = new AbortController();
    session.current++;
    requestInFlight.current = false;
    setView(null); setError(""); setBusy(false); setConflict(false); setClearing(false); setNotice("");
    request(undefined, controller.signal).then(fresh => {
      if (controller.signal.aborted) return;
      const current = (standalone && readTest()) || fresh;
      setView(current);
      setPage(current.directions.length ? "gallery" : 1);
    }).catch(err => {
      if (!controller.signal.aborted) setError(err instanceof LabError ? err.message : "Couldn’t open the logo brief. Check your connection and retry.");
    });
    return () => { controller.abort(); session.current++; };
  }, [refresh, request, standalone]);

  function focusTop() {
    requestAnimationFrame(() => {
      root.current?.focus({preventScroll:true});
      root.current?.scrollIntoView({block:"start"});
    });
  }
  function go(next: Page) {
    setPage(next); setNotice(""); setError(""); focusTop();
  }
  function clearTest() {
    try { sessionStorage.removeItem(storageKey); } catch { /* Storage may be disabled in private browsing. */ }
    setRefresh(n => n + 1);
  }

  async function save(action: LogoAction) {
    if (!view || requestInFlight.current || conflict) return;
    requestInFlight.current = true;
    const current = session.current;
    setBusy(true); setError(""); setNotice("");
    try {
      const next = await request({...action, revision: view.revision, ...(standalone ? {recipe:view.recipe} : {sourceRevision:view.sourceRevision})});
      if (current !== session.current) return;
      setView(next);
      setPage(next.directions.length ? "gallery" : 1);
      let message = action.action === "restore" ? "Version restored. Review the current artwork."
        : action.action === "approve" ? (standalone ? "Logo approved for this test only." : "Your logo approval is saved.")
        : action.action === "refine" ? "Updated. Review the new drawing before approving it." : "";
      if (standalone) {
        try { sessionStorage.setItem(storageKey, JSON.stringify(next)); }
        catch { message += " This browser couldn’t keep your test. Download the artwork before leaving."; }
      }
      setNotice(message); focusTop();
    } catch (err) {
      if (current !== session.current) return;
      setConflict(err instanceof LabError && err.stale);
      setError(err instanceof LabError ? err.message : "We couldn’t confirm the result. Check your connection and reload before retrying.");
      focusTop();
    } finally {
      if (current === session.current) { setBusy(false); requestInFlight.current = false; }
    }
  }
  const blocked = busy || conflict;
  const Heading = standalone ? "h1" : "h2";
  return <section className={s.lab} data-standalone={standalone} data-testid="logo-lab" aria-label="Logo design">
    <div className={s.wrap} ref={root} tabIndex={-1}>
      <div className={s.top}>
        {standalone ? <div className="imprint-brand-lockup"><ImprintMark decorative/><span className={s.wordmark}>IMPRINT</span></div> :
          <span className={s.sub}>Your logo</span>}
        <div className={s.group}>
          {standalone && <a className={s.text} href="/logo">AI sketchbook</a>}
          <span className={s.index}>Lab 02 / {standalone ? "Test session" : "Logo design"}</span>
          {standalone && view && <button type="button" disabled={busy} className={s.text} onClick={() => setClearing(!clearing)}>Clear test</button>}
        </div>
      </div>
      {clearing && <div className={s.decision}>
        <p>Clear this tab’s test brief, drawings and approval? Download any versions you want to keep first.</p>
        <div className={s.group}>
          <button type="button" className={s.primary} disabled={busy} onClick={clearTest}>Clear this test</button>
          <button type="button" className={s.text} onClick={() => setClearing(false)}>Cancel</button>
        </div>
      </div>}
      {error && <div className={s.error} role="alert">{error}
        <div><button type="button" className={s.text} onClick={() => setRefresh(n => n + 1)}>Reload logo brief</button></div>
      </div>}
      <div aria-live="polite" role="status">
        {(busy || notice) && <p className={s.message}>{busy ? "Working on your logo…" : notice}</p>}
      </div>
      {!view && !error && <div className={s.loading}><p>Opening the brief…</p></div>}
      {view?.stale && <p className={s.error} role="alert">The brief or artwork changed. Review the new details before exploring again.</p>}
      {view && page !== "gallery" &&
        <BriefForm view={view} standalone={standalone} step={page} go={go} save={save} busy={blocked}/>}
      {view && page === "gallery" && <div key={view.revision} className={s.gallery}>
        <span className={s.sub}>Vector layouts / Version {view.revision}</span>
        <Heading className={s.headline}>{view.brief.name}</Heading>
        <div className={s.bar}>
          <span className={s.note}>{view.directions.length} vector layouts</span>
          {!standalone || !view.approvedId ?
            <button className={s.text} type="button" disabled={blocked} onClick={() => go(1)}>Edit brief & explore again</button>
            : <button type="button" className={s.text} disabled={blocked} onClick={() => setClearing(true)}>Start another test</button>}
        </div>
        {view.directions.map((d, index) => <Direction key={d.id + d.digest} d={d} index={index} view={view}
          standalone={standalone} save={save} busy={blocked}/>)}
        {!standalone && <Versions view={view} save={save} busy={blocked}/>}
      </div>}
      <p className={s.foot}>{standalone ? "Test session · Drawings are generated on the server. Only this tab saves the test. Customer projects stay unchanged. " : ""}
        These are layout tests. Review spelling, legibility and originality before production.</p>
    </div>
  </section>;
}
