"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { INTRO_RIDGES, INTRO_SEEN_KEY, nextIntroPhase, type IntroPhase } from "../src/lib/client-intro";
import { playOpening } from "./client-opening";

type IntroProps = { invitation?: boolean; restoring?: boolean; publicEntry?: boolean; suspended?: boolean; onEnter?: () => void } & (
  | { onStart: () => void; children?: never }
  | { children: React.ReactElement; onStart?: never }
);

/** The landing button only reveals the existing intake. Session creation remains in Interview. */
export function ClientIntro({ onStart, onEnter, invitation = false, children, restoring = false, publicEntry = false, suspended = false }: IntroProps) {
  const root = useRef<HTMLElement>(null);
  const landing = useRef<HTMLDivElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const [entered, setEntered] = useState(false);
  const [phase, setPhase] = useState<IntroPhase>("intro");
  const playing = phase !== "ready";
  const embedded = !!children;
  const finish = useCallback(() => {
    setPhase("ready");
    try { sessionStorage.setItem(INTRO_SEEN_KEY, "1"); } catch { /* Storage is optional. */ }
  }, []);

  useEffect(() => {
    if (playing || restoring) return;
    if (entered) landing.current?.querySelector<HTMLElement>("input:enabled, button:enabled")?.focus({ preventScroll: true });
    else start.current?.focus({ preventScroll: true });
  }, [entered, playing, restoring]);

  // A resume lookup can settle mid-animation. Keep this effect independent
  // of its result so the opening continues from the frame already on screen.
  useEffect(() => {
    if (suspended || !playing || !root.current) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let seen = false;
    try { seen = !publicEntry && sessionStorage.getItem(INTRO_SEEN_KEY) === "1"; } catch { /* Continue without storage. */ }
    if (preference.matches || seen) {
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
    return () => {
      stop();
      preference.removeEventListener("change", changed);
      window.removeEventListener("keydown", key);
    };
  }, [playing, embedded, finish, publicEntry, suspended]);

  if (entered && children && !restoring) return <div ref={landing}>{children}</div>;
  return (
    <main ref={root} id="introRoot" className="imprint-entry" data-intro-phase={phase} data-restoring={restoring || undefined}
      aria-label={invitation ? "Your invitation to IMPRINT" : "Welcome to IMPRINT"}>
      <div className="introHead" inert={phase !== "ready"}>
        <div className="brand"><b aria-hidden="true">i.</b>imprint.</div>
      </div>
      <div className="introMain" inert={phase !== "ready"}>
        <div className="introFolio" aria-hidden="true">
          <i><svg viewBox="0 0 100 100"><path fill="none" stroke="#343629" strokeWidth="3" d="M14 65Q1 48 36 31T64 52T25 66T53 34T92 43"/></svg></i>
          <i><svg viewBox="0 0 100 100" fill="#fffcf6"><circle cx="31" cy="31" r="19"/><circle cx="69" cy="69" r="19"/><circle cx="69" cy="31" r="19"/><circle cx="31" cy="69" r="19"/></svg></i>
          <i><span>Aa</span></i>
        </div>
        <h1>Let’s talk about<br/>your brand.</h1>
        <p>Bring what you have, even if it’s just an idea. Ava will help you build from there.</p>
        <button ref={start} type="button" disabled={restoring} data-testid="intro-start" className="primary"
          onClick={children ? () => { setEntered(true); onEnter?.(); } : onStart}>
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
      </section>}
    </main>
  );
}
