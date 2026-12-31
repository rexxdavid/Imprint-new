"use client";

import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
const STAGE_MS = 1650;
import { ImprintFingerprint } from "../naming/ImprintResearchMotion";
import s from "./studio-motion.module.css";
import {motionPaper} from "./project-motion";

const titles = {
  review: "Review your identity.",
  "core-elements": "Next, core elements.",
  "brand-applications": "Brand applications.",
  "brand-reveal": "Your brand reveal.",
};

export type StudioStage = keyof typeof titles;
type Completion = { onComplete: () => void };
export type StudioOpeningProps = Completion & {
  stage: StudioStage;
  brandName: string;
  /** Supply the approved project's renderable image, never a generated substitute. */
  logoUrl?: string;
  colours?: readonly {role:string;hex:string}[];
};

const paper = "#fffefa";
const lime = "#def67e";
const ink = "currentColor";

// Timers finish decorative transitions only. They never advance an approval or a job.
function useMotionEnd(duration: number, onComplete: () => void) {
  const latest = useRef(onComplete);
  const completed = useRef(false);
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
    const timer = window.setTimeout(finish, duration);
    const skip = () => { if (preference?.matches) finish(); };
    preference?.addEventListener?.("change", skip);
    return () => {
      window.clearTimeout(timer);
      preference?.removeEventListener?.("change", skip);
    };
  }, [duration, finish]);
  return finish;
}

function ReviewArt({paper}:{paper:string}) {
  return <>
    <g className={s.imProof} stroke={ink} strokeWidth="2.4">
      <rect x="90" y="43" width="250" height="175" fill={paper} rx="6" />
      <path fill={ink} fillRule="evenodd" d="M117 156L149 70H173L205 156H181L176 140H145L139 156ZM151 122H170L160 92Z" />
      <path d="M119 183h95m-95 11h72M220 83h84m-84 15h64" fill="none" strokeWidth="5" />
      <circle cx="236" cy="142" r="20" fill={ink} />
      <circle cx="268" cy="142" r="20" fill={paper} />
      <circle cx="300" cy="142" r="20" fill={lime} />
    </g>
    <g className={s.loupe} stroke={ink} strokeWidth="2.4">
      <path d="M344 165L395 216" strokeWidth="20" strokeLinecap="round" />
      <circle cx="300" cy="120" r="67" fill={paper} />
      <circle cx="300" cy="120" r="59" fill={lime} />
      <path className={s.tick} d="M268 119l21 21 41-45" strokeLinejoin="round" strokeWidth="11" pathLength="1" fill="none" />
    </g>
  </>;
}

function CoreArt({paper}:{paper:string}) {
  const cards = [
    { x: 92, y: 138, face: paper, shape: ink, motion: s.tile0 },
    { x: 240, y: 122, face: lime, shape: ink, motion: s.tile1 },
    { x: 388, y: 138, face: ink, shape: lime, motion: s.tile2 },
  ];
  return <>{cards.map(({ x, y, face, shape, motion }) =>
    <g key={x} className={s.tile + " " + motion} strokeWidth="2.3">
      <rect x={x-66} y={y-85} width="132" height="170" rx="7" fill={face} stroke={ink} />
      <g fill={shape} className={s.shape}>
        {[0, 45, 90, 135].map(turn =>
          <rect key={turn} x={x-8.36} y={y-44} width="16.72" height="88" rx="1" transform={`rotate(${turn} ${x} ${y})`} />
        )}
      </g>
    </g>
  )}</>;
}

function ApprovedMark({ logoUrl, onBag = false }: { logoUrl?: string; onBag?: boolean }) {
  const [failed, setFailed] = useState<string>();
  // A missing mark leaves only the framing and the actual name in the caption.
  if (!logoUrl || logoUrl === failed) return null;
  return <image data-approved-mark={onBag ? "bag" : "reveal"} className={onBag ? s.bagLogo : s.identityMark}
    x={onBag ? 143 : 90} y={onBag ? 109 : 52}
    width={onBag ? 126 : 300} height={onBag ? 98 : 156}
    href={logoUrl} preserveAspectRatio="xMidYMid meet" onError={() => setFailed(logoUrl)} />;
}

function ApplicationsArt({ logoUrl }: { logoUrl?: string }) {
  return <>
    <g className={s.bag} stroke={ink} strokeLinejoin="round" strokeWidth="2.4">
      <path d="M123 70l25-13h167l-25 13" fill={paper} />
      <path d="M290 70l25-13 11 157-28 16Z" fill={ink} />
      <path d="M123 70h167l8 160H114Z" fill={lime} />
      <path className={s.grip} d="M165 89V65a41 41 0 0 1 82 0v24" fill="none" strokeWidth="6" strokeLinecap="round" pathLength="1" />
      <circle cx="165" cy="89" r="4" /><circle cx="247" cy="89" r="4" />
    </g>
    <ApprovedMark logoUrl={logoUrl} onBag />
    <g className={s.hang} stroke={ink} strokeWidth="2.4">
      <path d="M248 75Q320 -23 352 111" fill="none" />
      <g transform="rotate(12 352 102)">
        <path d="M310 129L337 100H367L394 129V212H310Z" fill={paper} strokeLinejoin="round" />
        <circle cx="352" cy="115" r="5" fill={ink} />
        <path d="M325 176h54m-54 10h37" fill="none" strokeWidth="4" />
        <rect x="325" y="137" width="53" height="23" fill={ink} />
      </g>
    </g>
  </>;
}

function RevealArt({ logoUrl }: { logoUrl?: string }) {
  return <>
    <g className={s.framing} fill="none" stroke={ink} strokeWidth="2.5">
      <path d="M72 61V31H102M378 31H408V61M72 199V229H102M378 229H408V199" />
    </g>
    <ApprovedMark logoUrl={logoUrl} />
    {[72, 240].map(x =>
      <g key={x} className={s.curtain} style={{ ["--out" as string]: x === 72 ? -1 : 1 }}>
        <rect x={x} y="31" width="168" height="198" fill={x === 72 ? lime : paper} stroke={ink} strokeWidth="2" />
        <path d={`M${x+18} 31v198M${x+150} 31v198`} stroke={ink} strokeWidth="1.5" fill="none" />
      </g>
    )}
  </>;
}

function OpeningFrame({ stage, brandName, logoUrl, colours, onComplete }: StudioOpeningProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const finish = useMotionEnd(STAGE_MS, onComplete);
  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  return <section className={s.paired} data-testid={"transition-" + stage} data-identity="true"
    onKeyDown={event => { if (event.key === "Escape") finish(); }}>
    <svg viewBox="0 0 480 260" className={s.art} aria-hidden="true" focusable="false">
      {stage === "review" && <ReviewArt paper={motionPaper(colours)} />}
      {stage === "core-elements" && <CoreArt paper={motionPaper(colours)} />}
      {stage === "brand-applications" && <ApplicationsArt logoUrl={logoUrl} />}
      {stage === "brand-reveal" && <RevealArt logoUrl={logoUrl} />}
    </svg>
    <div className={s.copy}>
      <p role="status" aria-atomic="true"><bdi>{brandName}</bdi></p>
      <h1 ref={heading} tabIndex={-1}>{titles[stage]}</h1>
      <button type="button" onClick={finish}>Skip
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M2 10h15m-6-6 6 6-6 6" />
        </svg>
      </button>
    </div>
  </section>;
}

export function StudioOpening(props: StudioOpeningProps) {
  const mark = props.stage === "brand-applications" || props.stage === "brand-reveal";
  // A new asset or palette starts a fresh frame. The logo can load in the
  // background during core, without restarting the introductory timer.
  const asset = mark ? props.logoUrl : motionPaper(props.colours);
  return <OpeningFrame key={JSON.stringify([props.stage, props.brandName, asset])} {...props} />;
}

export type StudioResearchProps = {
  entrance?: "foundation" | "core";
  brandName: string;
  direction?: string;
  title: string;
  status: string;
  paused?: boolean;
};

/** Keep this mounted across progress updates. The job owns both status and completion. */
export function StudioResearch({ brandName, direction, title, status, paused, entrance }: StudioResearchProps) {
  return <section className={s.processing} data-entrance={entrance}>
    <ImprintFingerprint paused={paused} testId="studio-fingerprint" />
    <div className={s.beat} key={entrance ? title : "status"}>
      <small><bdi>{brandName}</bdi>{direction && <> / <bdi>{direction}</bdi></>}</small>
      <h1>{title}</h1>
      <p role="status" aria-live="polite" aria-atomic="true">{status}</p>
    </div>
  </section>;
}

/** Mount only after the case study is ready to open. */
export function StudioCountdown({ onComplete }: Completion) {
  useMotionEnd(2250, onComplete);
  return <section className={s.countIn} role="status" aria-label="Your case study is ready">
    <div className={s.roundel} />
    {[3, 2, 1].map(number => <b key={number} aria-hidden="true">{number}</b>)}
  </section>;
}

export function StudioUnveil({ children }: { children: ReactNode }) {
  return <div className={s.unveiled}>{children}</div>;
}
