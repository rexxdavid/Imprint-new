"use client";

import React, { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { ImprintMark } from "./ImprintMark";
import { INTRO_BUBBLES, INTRO_EXIT_MS, INTRO_HOLD_MS, INTRO_SEEN_KEY, nextIntroPhase, type IntroPhase } from "../src/lib/client-intro";

/** A short, skippable welcome. Get started only changes the visible screen. */
type IntroProps = { invitation?: boolean } & (
  | { onStart: () => void; children?: never }
  | { children: React.ReactElement; onStart?: never }
);

export function ClientIntro({ onStart, invitation = false, children }: IntroProps) {
  const landing = useRef<HTMLDivElement>(null);
  const Frame = children ? "div" : "main";
  const [phase, setPhase] = useState<IntroPhase>("intro");
  const start = useRef<HTMLButtonElement>(null);
  const finish = useCallback(() => {
    setPhase("ready");
    try { sessionStorage.setItem(INTRO_SEEN_KEY, "1"); } catch { /* Animation must never depend on browser storage. */ }
  }, []);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let seen = false;
    try { seen = sessionStorage.getItem(INTRO_SEEN_KEY) === "1"; } catch { /* Continue without storage. */ }
    if (preference.matches || seen) finish();
    const changed = () => { if (preference.matches) finish(); };
    preference.addEventListener("change", changed);
    return () => preference.removeEventListener("change", changed);
  }, [finish]);

  useEffect(() => {
    if (phase === "ready") {
      (start.current ?? landing.current?.querySelector("button"))?.focus({ preventScroll: true });
      return;
    }
    const timer = window.setTimeout(() => {
      if (phase === "intro") setPhase(current => nextIntroPhase(current, "hold-finished"));
      else finish();
    }, phase === "intro" ? INTRO_HOLD_MS : INTRO_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [phase, finish]);

  return (
    <Frame className="imprint-entry" data-intro-phase={phase} onKeyDown={(event: React.KeyboardEvent<HTMLElement>) => {
      if (event.key === "Escape" && phase !== "ready") { event.preventDefault(); finish(); }
    }}>
      {children ? (
        <div ref={landing} aria-hidden={phase !== "ready"} inert={phase !== "ready"}>{children}</div>
      ) : (
        <section className="imprint-entry-ready" aria-labelledby="entry-title" aria-hidden={phase !== "ready"} inert={phase !== "ready"}>
          <div className="entry-topline"><div className="imprint-brand-lockup"><ImprintMark decorative /><span className="wordmark">imprint.</span></div><span className="entry-caption">Make your mark</span></div>
          <div className="entry-ready-content">
            <span className="entry-eyebrow">{invitation ? "YOUR PERSONAL INVITATION" : "A CONVERSATION WITH AVA"}</span>
            <h1 id="entry-title">Let’s talk about<br />your brand<span>.</span></h1>
            <p>What makes it yours?<br />That’s where we begin.</p>
            <button ref={start} className="entry-start" type="button" onClick={onStart}>Get started <span aria-hidden="true">↗</span></button>
            <span className="entry-next">Next: 01 / Brand discovery</span>
          </div>
          <div className="entry-bottomline"><span>YOUR STORY. YOUR DIRECTION.</span><span>With Ava / IMPRINT</span></div>
        </section>
      )}
      {phase !== "ready" && <section className={`imprint-intro-veil${phase === "dissolving" ? " is-dissolving" : ""}`} aria-labelledby="intro-title">
        <div className="intro-bubbles" aria-hidden="true">{INTRO_BUBBLES.map(bubble => <i key={bubble.id} style={{ "--bubble-delay": `${bubble.delay}ms` } as CSSProperties} />)}</div>
        <div className="intro-brand-content">
          <div className="intro-overline"><span>IMPRINT / DISCOVERY</span><span>MAKE IT YOURS</span></div>
          <div className="intro-message"><div className="intro-original-mark"><ImprintMark decorative /></div><h1 id="intro-title">Make your<br />mark<span>.</span></h1><p>Every distinctive brand begins with understanding what makes it yours.</p></div>
          <div className="intro-baseline"><span>Brand assets</span><span>Interview</span><span>Review</span></div>
        </div>
        <button className="intro-skip" type="button" onClick={finish}>Skip introduction <span aria-hidden="true">↗</span></button>
      </section>}
    </Frame>
  );
}
