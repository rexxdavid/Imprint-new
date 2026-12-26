"use client";

import { useCallback, useLayoutEffect, useRef, type CSSProperties } from "react";
import s from "./logo-type-transition.module.css";

const duration = 1800;

export default function LogoTypeTransition({name, onComplete}: {name:string; onComplete:()=>void}) {
  const latest = useRef(onComplete);
  const completed = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { latest.current = onComplete; }, [onComplete]);
  const finish = useCallback(() => {
    if (completed.current) return;
    completed.current = true;
    latest.current();
  }, []);

  useLayoutEffect(() => {
    const preference = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (preference?.matches) {
      finish();
      return;
    }
    heading.current?.focus({preventScroll:true});
    const timer = window.setTimeout(finish, duration);
    const skipMotion = () => { if (preference?.matches) finish(); };
    preference?.addEventListener?.("change", skipMotion);
    return () => {
      window.clearTimeout(timer);
      preference?.removeEventListener?.("change", skipMotion);
    };
  }, [finish]);

  return <section className={s.stage} data-testid="logo-to-type"
    style={{"--sequence":duration+"ms"} as CSSProperties}>
    <svg viewBox="0 0 480 260" className={s.art} aria-hidden="true" focusable="false">
      <g className={s.guides} fill="none" stroke="currentColor">
        <path d="M39 48H441M39 210H441" />
        <path d="M46 90H434M46 41V217M434 41V217" strokeDasharray="4 6" />
        <path d="M46 41V55M46 203V217M434 41V55M434 203V217" strokeWidth="2" />
      </g>
      <circle className={s.ring} cx="240" cy="129" r="98" fill="none" stroke="currentColor" strokeDasharray="1 7" strokeWidth="2" />
      {/* The selection seal becomes the full stop on the specimen baseline. */}
      <circle className={s.seal} cx="240" cy="129" r="84" fill="var(--accent, #d9f476)" />
      <path className={s.check} d="M201 130l26 26 53-56" fill="none" stroke="currentColor"
        strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" pathLength="1" />
      <g fill="currentColor" fillRule="evenodd">
        <path className={s.cap} d="M74 210 135 48H178L239 210H198L186 175H125L113 210ZM136 144H175L156 88Z" />
        <path className={s.lower} d="M322 106C319 94 311 87 298 87C266 87 237 133 237 174C237 199 248 213 266 213C283 213 298 198 308 179C303 201 311 213 327 213C342 213 354 199 363 179L356 175C350 187 344 193 339 193C335 193 334 189 337 178L360 88L327 91ZM303 99C313 99 316 109 313 126C308 155 288 193 276 193C270 193 268 186 268 177C268 151 287 99 303 99Z" />
      </g>
    </svg>
    <div className={s.copy}>
      <p role="status" aria-atomic="true">Logo selected for <bdi>{name}</bdi></p>
      <h1 tabIndex={-1} ref={heading}>Next, typography.</h1>
      <button type="button" onClick={finish}>Skip
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M2 10h15m-6-6 6 6-6 6" />
        </svg>
      </button>
    </div>
  </section>;
}
