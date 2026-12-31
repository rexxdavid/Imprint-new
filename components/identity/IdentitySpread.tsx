"use client";

import {useId,useRef,type ReactNode} from "react";
import s from "./identity-spread.module.css";

type Tabs={
  label:string; testId:string; active:number; choose:(i:number)=>void;
  options:{title:string;short?:string;detail?:string}[]; disabled?:boolean;
};
export function numberLabel(index:number){return String(index+1).padStart(2,"0")}

// Keep the full direction in the accessible name even on narrow screens.
export function tabLabel(title:string,short?:unknown){
  if(typeof short==="string"&&short.trim())return short.trim();
  if(title.length<=11)return title;
  const words=title.replace(/[,.:!?]/g,"").trim().split(/\s+/);
  return words.find(word=>word.length>=4&&word.length<=10)??words[0];
}

// Tabs only preview. The separate action in the dock saves the choice.
export function IdentitySpread({tabs,children,actions,testId,catalogue=false}:{
  tabs?:Tabs;children:ReactNode;actions:ReactNode;testId?:string;catalogue?:boolean;
}){
  const uid=useId(),panel=uid+"-panel";
  const pane=useRef<HTMLDivElement>(null);
  const preview=(i:number)=>{
    if(pane.current)pane.current.scrollTop=0;
    tabs?.choose(i);
  };
  const tabId=(i:number)=>uid+"-"+i;
  return <section className={s.frame} data-testid={testId}>
    {tabs&&<div className={s.tabs} data-journey-tabs="choices" role="tablist" aria-label={tabs.label}>
      {tabs.options.map(({title,short,detail},i)=><button key={i} type="button" role="tab" id={tabId(i)}
        disabled={tabs.disabled} aria-label={detail??title} title={title} data-testid={tabs.testId}
        aria-controls={panel} aria-selected={tabs.active===i} tabIndex={tabs.active===i?0:-1}
        onClick={()=>preview(i)} onKeyDown={event=>{
          const n=tabs.options.length;
          const next=event.key==="ArrowRight"?(i+1)%n:event.key==="ArrowLeft"?(i+n-1)%n:
            event.key==="Home"?0:event.key==="End"?n-1:undefined;
          if(next===undefined)return;
          event.preventDefault();preview(next);document.getElementById(tabId(next))?.focus();
        }}><small>{numberLabel(i)}</small><span>{title}</span><span>{short??title}</span></button>)}
    </div>}
    <div ref={pane} className={s.pane} id={panel} role={tabs?"tabpanel":undefined}
      aria-labelledby={tabs?tabId(tabs.active):undefined}>
      <div className={catalogue?s.catalogue:s.split}>{children}</div>
    </div>
    {actions&&<div className={s.dock}><div>{actions}</div></div>}
  </section>;
}
export function PreviewPicks<T extends string>({options,active,set,label="Preview",disabled}:{
  options:readonly (readonly [T,string])[];active:T;set:(value:T)=>void;label?:string;disabled?:boolean;
}){
  return <div role="group" aria-label={label} data-journey-tabs="preview" className={s.picks}>
    {options.map(([value,title])=><button key={value} type="button" disabled={disabled}
      aria-pressed={active===value} onClick={()=>set(value)}>{title}</button>)}
  </div>;
}
export function Preference({kind,title,detail,open,disabled}:{
  kind:"brief"|"feeling"|"notes"|"logo"|"type"|"colour";title:string;detail:string;open:()=>void;disabled?:boolean;
}){
  const paths={
    brief:"M6 3h12v18H6z M9 8h6m-6 4h6m-6 4h3",
    feeling:"M3 7h5m4 0h9M3 17h10m4 0h4M8 5h4v4H8zm5 10h4v4h-4z",
    notes:"M4 16L17 3l4 4L8 20l-5 1zM14 6l4 4",
    logo:"M12 2l9 6-4 12H7L3 8z M12 2v10m-9-4 9 4 9-4m-9 4-5 8m5-8 5 8",
    type:"M3 7V4h18v3M12 4v16m-4 0h8",
    colour:"M12 3a9 9 0 1 0 0 18c3 0-1-6 4-6 7 0 6-12-4-12zM7 10h.2M11 7h.2M16 9h.2"
  };
  return <button className={s.row} type="button" onClick={open} disabled={disabled}>
    <svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={paths[kind]}/></svg>
    <span><strong>{title}</strong><small>{detail}</small></span>
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m9 5 7 7-7 7"/></svg>
  </button>;
}
