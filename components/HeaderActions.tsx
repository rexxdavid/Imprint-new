"use client";

import {useEffect, useRef, type ReactNode} from "react";
import s from "./header-actions.module.css";

/** A disclosure with regular buttons, so Tab follows the visible reading order. */
export function HeaderActions({stage,children}:{stage:string;children:ReactNode}) {
  const disclosure=useRef<HTMLDetailsElement>(null);
  useEffect(()=>{
    const menu=disclosure.current!;
    function dismiss(event:Event) {
      if(menu.open&&!menu.contains(event.target as Node))menu.open=false;
    }
    function escape(event:KeyboardEvent) {
      if(event.key!=="Escape"||!menu.open)return;
      event.preventDefault();
      menu.open=false;
      menu.querySelector("summary")?.focus();
    }
    document.addEventListener("pointerdown",dismiss);
    document.addEventListener("focusin",dismiss);
    document.addEventListener("keydown",escape);
    return ()=>{
      document.removeEventListener("pointerdown",dismiss);
      document.removeEventListener("focusin",dismiss);
      document.removeEventListener("keydown",escape);
    };
  },[]);
  return <details className={s.more} ref={disclosure} data-header-actions="">
    <summary aria-label="More options" title="More options">
      <svg aria-hidden="true" viewBox="0 0 24 24">
        {[5,12,19].map(cx=><circle key={cx} cx={cx} cy="12" r="1.8"/>)}
      </svg>
    </summary>
    <div className={s.panel} onClick={e=>{
      if(!(e.target as Element).closest("button:enabled"))return;
      const menu=disclosure.current!;
      const restore=e.currentTarget.contains(document.activeElement);
      menu.open=false;
      if(restore)menu.querySelector("summary")?.focus({preventScroll:true});
    }}>
      <span className={s.stage} data-menu-stage="">{stage}</span>
      {children}
    </div>
  </details>;
}
