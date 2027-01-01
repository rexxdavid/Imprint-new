"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { INTRO_RIDGES, INTRO_SEEN_KEY, nextIntroPhase, type IntroPhase } from "../src/lib/client-intro";
import { playOpening } from "./client-opening";

type IntroProps = { invitation?: boolean } & (
  | { onStart: () => void; children?: never }
  | { children: React.ReactElement; onStart?: never }
);

/** The landing button only reveals the existing intake. Session creation remains in Interview. */
export function ClientIntro({ onStart, invitation = false, children }: IntroProps) {
  const root = useRef<HTMLElement>(null);
  const landing = useRef<HTMLDivElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const replay = useRef(false);
  const [entered, setEntered] = useState(false);
  const [phase, setPhase] = useState<IntroPhase>("intro");
  const playing = phase !== "ready";
  const embedded = !!children;
  const finish = useCallback(() => {
    setPhase("ready");
    try { sessionStorage.setItem(INTRO_SEEN_KEY, "1"); } catch { /* Storage is optional. */ }
  }, []);

  useEffect(() => {
    if (entered) {
      landing.current?.querySelector<HTMLElement>("input:enabled, button:enabled")?.focus({ preventScroll: true });
      return;
    }
    if (!playing) {
      start.current?.focus({ preventScroll: true });
      return;
    }
    if (!root.current) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let seen = false;
    try { seen = sessionStorage.getItem(INTRO_SEEN_KEY) === "1"; } catch { /* Continue without storage. */ }
    if (!replay.current && (preference.matches || seen)) {
      if (seen && embedded) setEntered(true);
      finish();
      return;
    }
    const changed = () => { if (preference.matches) finish(); };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); finish(); }
    };
    preference.addEventListener("change", changed);
    window.addEventListener("keydown", key);
    const stop = playOpening(root.current, preference.matches,
      () => setPhase(current => nextIntroPhase(current, "hold-finished")), finish);
    if (replay.current) root.current.querySelector<HTMLButtonElement>(".imSkip")?.focus({ preventScroll: true });
    return () => {
      stop();
      preference.removeEventListener("change", changed);
      window.removeEventListener("keydown", key);
    };
  }, [playing, entered, embedded, finish]);

  if (entered && children) return <div ref={landing}>{children}</div>;
  return (
    <main ref={root} id="introRoot" className="imprint-entry" data-intro-phase={phase}
      aria-label={invitation ? "Your invitation to IMPRINT" : "Welcome to IMPRINT"}>
      <div className="introHead" inert={phase !== "ready"}>
        <div className="brand"><b aria-hidden="true">i.</b>imprint.</div>
        <button type="button" onClick={() => { replay.current = true; root.current?.scrollTo(0, 0); setPhase("intro"); }}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 10a8.3 8.3 0 1 1 1 7M4 4v6h6"/></svg>
          Replay intro
        </button>
      </div>
      <div className="introMain" inert={phase !== "ready"}>
        <div className="introFolio" aria-hidden="true">
          <i><svg viewBox="0 0 100 100"><path fill="none" stroke="#343629" strokeWidth="3" d="M14 65Q1 48 36 31T64 52T25 66T53 34T92 43"/></svg></i>
          <i><svg viewBox="0 0 100 100" fill="#fffcf6"><circle cx="31" cy="31" r="19"/><circle cx="69" cy="69" r="19"/><circle cx="69" cy="31" r="19"/><circle cx="31" cy="69" r="19"/></svg></i>
          <i><span>Aa</span></i>
        </div>
        <h1>Let’s talk about<br/>your brand.</h1>
        <p>Bring what you have, even if it’s just an idea. Ava will help you build from there.</p>
        <button ref={start} type="button" data-testid="intro-start" className="primary"
          onClick={children ? () => setEntered(true) : onStart}>
          Start using IMPRINT
          <svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7"><path d="M4 12h16M13 5l7 7-7 7"/></svg>
        </button>
      </div>
      <div className="introFoot" inert={phase !== "ready"}><span>Up next</span><span>What you already have</span></div>
      {playing && <section className="introVeil imprint-intro-veil" aria-label="IMPRINT opening">
        <div className="imStock" aria-hidden="true"/>
        <div className="imOrbit" aria-hidden="true">
          <div className="imSun"/><canvas/>
          <div className="finger">
            <svg className="print" viewBox="0 0 285 264" fill="none" strokeLinecap="round" strokeWidth="3.8">
              {INTRO_RIDGES.map(path => <g key={path}><path d={path} pathLength="100" stroke="currentColor" className="trace"/></g>)}
            </svg>
          </div>
        </div>
        <div className="brand imLock" aria-hidden="true"><b>i.</b><span className="imType"><span>imprint.</span></span></div>
        <button className="imSkip" type="button" aria-label="Skip introduction" onClick={finish}>
          Skip intro
          <svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="12.8" opacity=".16"/><circle cx="14" cy="14" r="12.8" pathLength="100" strokeLinecap="round"/><path d="M9 14H19M15 10L19 14L15 18" strokeLinecap="round" strokeLinejoin="round"/></svg>
        </button>
      </section>}
    </main>
  );
}
