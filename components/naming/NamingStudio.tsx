"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { NamingAction, NamingMode, NamingPreferences, NamingRound, NamingView } from "../../src/lib/naming-types";
import NamingArt, { ImprintResearchMotion } from "./NamingArt";
import s from "./naming-studio.module.css";

type Props = { endpoint:string; onClose:()=>void; initial?:NamingView; token?:string; readOnly?:boolean };
type Send = (action:NamingAction)=>void;
const colours = {forest:"#005e58", clay:"#9d3f24", plum:"#693f67", ocean:"#155780", ink:"#343951", berry:"#923952"};
const modes:NamingMode[] = ["open","cultural"];
const words = (m:NamingMode, lang:string)=>m==="open" ? "Open brief" : lang || "Cultural brief";
const number = (i:number)=>String(i+1).padStart(2,"0");
const quote = (text:string)=>/^[“"‘]/.test(text) ? text : "“"+text+"”";
const cls = (...names:(string|false)[])=>names.filter(Boolean).join(" ");
const primary=cls(s.pill,s.dark);
const row=cls(s.flex,s.between);
const eyebrow=cls(s.tiny,s.rust);

function Bookmark() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
    <path d="M5 4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17l-7-5-7 5z"/>
  </svg>;
}

function download(view:NamingView) {
  const pick=view.finalist;
  const lines=["IMPRINT · Naming studio", "", pick ? "Finalist · "+view.rounds[pick.mode]?.ideas[pick.index].name : "No finalist selected",""];
  const rounds=[...modes.map(m=>view.rounds[m]),...(view.history??[])];
  for(const [n,r] of rounds.entries()) {
    if(!r) continue;
    lines.push((n>=2?"Earlier round "+(n-1)+" · ":"")+words(r.mode,r.language),r.plan.insight,r.plan.crossover,"");
    r.ideas.forEach((d,i)=>{
      if(i%5===0) lines.push(r.plan.groups[i/5].toUpperCase(),"");
      lines.push(number(i)+"  "+d.name+(r.saved.includes(i)?" · Saved":"")+(r.ratings[i]?" · "+r.ratings[i]+"/10":""),
        [d.say,d.tone,d.meaning].filter(Boolean).join(" · "),d.story,d.why,d.line,quote(d.quote),d.risk,"");
    });
    for(const ref of r.sources) lines.push(ref.brand+" · "+ref.sector,ref.principle,ref.url,"");
  }
  lines.push("Check pronunciation, meaning, business names, trademarks and availability before launch.");
  const url=URL.createObjectURL(new Blob(["\ufeff",lines.join("\n")],{type:"text/plain;charset=utf-8"}));
  const a=document.createElement("a");
  a.href=url;a.download="IMPRINT_Naming_Review.txt";document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

// Preview actions stay in memory and never contact the provider or change a live interview.
function preview(view:NamingView, action:NamingAction):NamingView {
  if(action.action==="reopen") return {...view,finalist:null};
  if(action.action!=="confirm" && action.action!=="review") return view;
  const round=view.rounds[action.mode];
  if(!round || view.finalist) return view;
  const next=action.action==="confirm"
    ? {...round,saved:[...new Set([...round.saved,action.index])]}
    : {...round,saved:action.saved,ratings:action.ratings};
  return {...view,rounds:{...view.rounds,[action.mode]:next},
    finalist:action.action==="confirm"?{mode:action.mode,index:action.index}:null};
}

function Round({r,busy,send,locked}:{r:NamingRound;busy:boolean;send:Send;locked:boolean}) {
  const [group,setGroup]=useState(0);
  const [onlySaved,setOnlySaved]=useState(false);
  const [expanded,setExpanded]=useState<number[]>([]);
  const [pick,setPick]=useState<number|null>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const toolbar=useRef<HTMLElement>(null);
  const confirm=useRef<HTMLHeadingElement>(null);
  const before=useRef<HTMLButtonElement|null>(null);
  const {hero,groups}=r.plan;
  const indices=r.ideas.map((_,i)=>i).filter(i=>onlySaved?r.saved.includes(i):Math.floor(i/5)===group);
  const all=indices.length>0 && indices.every(i=>expanded.includes(i));
  const go=(g:number,saved=false)=>{
    setGroup(g);setOnlySaved(saved);
    requestAnimationFrame(()=>{heading.current?.focus({preventScroll:true});toolbar.current?.scrollIntoView({block:"start"})});
  };
  const save=(i:number)=>send({action:"review",mode:r.mode,ratings:r.ratings,
    saved:r.saved.includes(i)?r.saved.filter(x=>x!==i):[...r.saved,i]});
  const rate=(i:number,score:number)=>{
    const ratings={...r.ratings};
    if(score) ratings[i]=score; else delete ratings[i];
    send({action:"review",mode:r.mode,ratings,saved:r.saved});
  };
  useEffect(()=>{ if(pick!==null) confirm.current?.focus() },[pick]);
  if(pick!==null&&!locked) {
    const idea=r.ideas[pick];
    return <section className={s.decision}>
      <div className={eyebrow}>One name · All collections</div>
      <h1 ref={confirm} tabIndex={-1}>Choose <i>{idea.name}</i>?</h1>
      <blockquote>{quote(idea.quote)}</blockquote>
      <p>This will be your one finalist across all briefs. You can revisit your decision later. Your saved names and ratings will stay here.</p>
      <p className={s.little}>A creative choice still needs language, trademark and availability checks before launch.</p>
      <div className={s.flex}>
        <button className={primary} disabled={busy} data-testid="naming-confirm"
          onClick={()=>send({action:"confirm",mode:r.mode,index:pick})}>Confirm finalist</button>
        <button className={s.pill} disabled={busy} onClick={()=>{
          const id=before.current?.id;
          setPick(null);
          requestAnimationFrame(()=>{if(id) document.getElementById(id)?.focus()});
        }}>Keep exploring</button>
      </div>
    </section>;
  }
  return <div data-testid="naming-review">
    <div className={s.hero}>
      <div className={eyebrow}>{words(r.mode,r.language)} &nbsp; / &nbsp; 20 {hero.subject} names</div>
      <h1 tabIndex={-1}>{hero.title}<br/><i>{hero.emphasis}</i></h1>
      <div className={s.intro}><p>{hero.scenario}</p></div>
      <div className={s.art}><NamingArt art={hero.art} accent={colours[hero.palette]}/></div>
    </div>
    <details className={s.notes}>
      <summary>Behind the names · Research and inspiration</summary>
      <p>{r.plan.insight}</p><p>{r.plan.crossover}</p>
      {r.sources.map((source,i)=><p key={i}>
        {/^https:\/\//i.test(source.url)?<a href={source.url} target="_blank" rel="noopener noreferrer">{source.brand}</a>:source.brand}
        {" · "}{source.sector} — {source.principle}
      </p>)}
      <p>Sound guides are approximate. Check meaning and pronunciation with fluent speakers before choosing.</p>
    </details>
    <nav className={cls(row,s.toolbar)} ref={toolbar} aria-label="Name collections">
      <div className={s.tabs}>
        {groups.map((name,i)=><button key={i} aria-pressed={!onlySaved && group===i} onClick={()=>go(i)}><span>{number(i)}</span>{name}</button>)}
      </div>
      <div className={cls(s.flex,s.barActions)}>
        <button className={cls(s.pill,s.saved)} aria-pressed={onlySaved} onClick={()=>go(group,!onlySaved)}>
          <Bookmark/>{onlySaved?"Show collections":"Saved · "+r.saved.length}
        </button>
        <button className={s.link} disabled={!indices.length} onClick={()=>setExpanded(all?expanded.filter(i=>!indices.includes(i)):[...new Set([...expanded,...indices])])}>
          {all?"Close all":onlySaved?"Open all saved":"Open all five"}
        </button>
      </div>
    </nav>
    <div className={cls(row,s.collection)}>
      <div><div className={eyebrow}>{onlySaved?r.saved.length+" of 20 saved":"Collection "+number(group)+" / 04"}</div>
        <h2 ref={heading} tabIndex={-1}>{onlySaved?"Your shortlist":groups[group]}</h2></div>
      {!onlySaved&&<div className={cls(s.flex,s.pager)}>
        <button className={s.icon} disabled={!group} aria-label="Previous collection" onClick={()=>go(group-1)}>←</button>
        <button className={s.icon} disabled={group===3} aria-label="Next collection" onClick={()=>go(group+1)}>→</button>
      </div>}
    </div>
    <div className={s.cards}>
      {!indices.length&&<p className={s.blank}>{locked?"No saved names yet.":"Select the bookmark beside a name to save it here."}</p>}
      {indices.map(i=>{
        const d=r.ideas[i],open=expanded.includes(i),saved=r.saved.includes(i);
        return <article key={i} className={cls(s.card,open && s.open)} data-testid={"naming-idea-"+i}>
          <div className={s.headline}>
            <button className={s.reveal} aria-expanded={open} aria-controls={"naming-detail-"+i}
              onClick={()=>setExpanded(open?expanded.filter(n=>n!==i):[...expanded,i])}>
              <span className={s.n}>{number(i)}</span>
              <span className={s.word}><span className={s.name}>{d.name}</span><span className={s.descriptor}>{hero.subject}</span></span>
              <span className={s.expand}><span className={s.more}>{open?"Close":"Read story"}</span><span className={s.cross}/></span>
              {r.ratings[i]!==undefined && <span className={s.badges}><span className={s.tag}>{r.ratings[i]}/10</span></span>}
            </button>
            {!locked&&<button className={cls(s.icon,s.saved)} data-testid={"naming-save-"+i} disabled={busy} aria-pressed={saved}
              aria-label={(saved?"Unsave ":"Save ")+d.name} onClick={()=>save(i)}><Bookmark/></button>}
          </div>
          <div id={"naming-detail-"+i} className={s.detail} hidden={!open}>
            <div className={s.pron}>
              <div><h3 className={eyebrow}>Say it aloud</h3><p>{d.say}</p>{d.tone&&<span className={s.little}>Tones · {d.tone}</span>}</div>
              <div><h3 className={eyebrow}>{r.mode==="open"?"The idea":"Meaning"}</h3><p>{d.meaning}</p></div>
            </div>
            <div className={s.story}>
              <div><h3 className={eyebrow}>The story</h3><p>{d.story}</p></div>
              <div><h3 className={eyebrow}>Why it fits</h3><p>{d.why}</p></div>
              <div><h3 className={eyebrow}>Proposed tagline</h3><p className={s.example}>{quote(d.line)}</p></div>
              <div><h3 className={eyebrow}>Worth checking</h3><p>{d.risk}</p></div>
            </div>
            <div className={s.excerpt}><h3 className={eyebrow}>In conversation</h3><blockquote>{quote(d.quote)}</blockquote></div>
            {!locked&&<div className={s.choose}>
              <div className={s.rate}>
                <div className={s.ratehead}>Your rating · optional <button className={s.clear} disabled={busy||!r.ratings[i]} onClick={()=>rate(i,0)}>Clear</button></div>
                <div className={s.points} role="group" aria-label={"Rate "+d.name}>
                  {Array.from({length:10},(_,j)=><button key={j} disabled={busy} aria-label={j+1+" out of 10"}
                    aria-pressed={r.ratings[i]===j+1} onClick={()=>rate(i,j+1)}>{j+1}</button>)}
                </div>
              </div>
              <div className={s.vote}>
                <button className={cls(s.pill,s.saved)} aria-pressed={saved} disabled={busy} onClick={()=>save(i)}><Bookmark/>{saved?"Unsave":"Save"}</button>
                <button id={"naming-choose-"+i} className={primary} disabled={busy} data-testid={"naming-choose-"+i}
                  onClick={e=>{before.current=e.currentTarget;setPick(i)}}>Choose finalist</button>
              </div>
            </div>}
          </div>
        </article>;
      })}
    </div>
    <div className={cls(row,s.bottom)}>
      <span className={s.little} role="status">{Object.keys(r.ratings).length} of 20 rated · {r.saved.length} saved</span>
      <button className={primary} onClick={()=>onlySaved?go(group):group===3?go(group,true):go(group+1)}>
        {onlySaved?"Back to collections":group===3?"Review saved names":"Next · "+groups[group+1]} →
      </button>
    </div>
    <div className={s.after}>
      <div><h3 className={s.tiny}>Your review</h3><p>{locked?"The saved names and ratings here are read only.":"Open a story to rate a name or choose a finalist."} Your export includes every completed brief.</p></div>
      <div><h3 className={s.tiny}>Before launch</h3><p>Confirm pronunciation, local associations, business names, trademarks, domains and social handles.</p></div>
    </div>
  </div>;
}

const consentText="Allow IMPRINT to send my selected details, language, preferences and any notes to OpenRouter for naming research and generation.";
const namingStyles=["Elegant","Minimalist","Artistic","Cultural","Playful","Bold","Contemporary","Institutional","Luxurious","Friendly","Expressive","Futuristic","Classic"];
const freedomOptions=[
  ["close","Stay close to my ideas","Follow the ideas and references I’ve given you."],
  ["inspired","Use my ideas as inspiration","Use my ideas as a starting point and explore other directions."],
  ["surprise","Surprise me","Use my Brand DNA and give me room to discover something unexpected."]
] as const;
const targets=[["unsure","No preference"],["business","Whole business"],["product","Product"],["service","Service"],["collection","Collection"]] as const;

// Put useful starting points first. Never infer a preference from the category.
function orderStyles(offer:string,cultural:boolean){
  const first=/\b(law|legal|finance|banking|insurance|tax|accounting|medical|clinic|healthcare)\b/i.test(offer)?["Institutional","Classic","Contemporary"]:
    /\b(fashion|clothing|beauty|skincare|interior|jewellery|jewelry|hotel|spa|fragrance)\b/i.test(offer)?["Elegant","Artistic","Luxurious"]:
    /\b(software|app|digital|technology|tech|fintech|platform)\b/i.test(offer)?["Minimalist","Futuristic","Bold"]:
    /\b(food|bakery|coffee|snack|drink|juice|restaurant|chocolate|children|toys)\b/i.test(offer)?["Friendly","Playful","Expressive"]:
    ["Contemporary","Friendly","Bold"];
  return [...new Set([...(cultural?["Cultural"]:[]),...first,...namingStyles])];
}

function Direction({value,change,offer,cultural,busy,refining}:{refining:boolean;value:NamingPreferences;change:(v:NamingPreferences)=>void;offer:string;cultural:boolean;busy:boolean}) {
  const {styles,freedom,target,notes}=value;
  return <details open={refining||undefined} data-testid="naming-direction" className={s.direction}>
    <summary>Shape the direction <span>Optional</span></summary>
    <fieldset disabled={busy}>
      <legend>What are we naming?</legend>
      <div className={s.chips}>
        {targets.map(([id,label])=><button type="button" key={id} aria-pressed={target===id} className={s.pill}
          onClick={()=>change({...value,target:id})}>{label}</button>)}
      </div>
    </fieldset>
    <fieldset disabled={busy}>
      <legend>How much freedom should we take?</legend>
      <div className={s.freedom}>
        {freedomOptions.map(([id,label,detail])=><label key={id}>
          <input type="radio" name="naming-freedom" value={id} checked={freedom===id} onChange={()=>change({...value,freedom:id})}/>
          <span><strong>{label}</strong>{detail}</span>
        </label>)}
      </div>
    </fieldset>
    <fieldset disabled={busy}>
      <legend>How should the name feel?</legend>
      <p>Pick up to three. Your first choice leads. Tap a choice again to remove it.</p>
      <div className={s.chips}>
        {orderStyles(offer,cultural).map(style=>{
          const rank=styles.indexOf(style);
          return <button type="button" key={style} className={s.pill} aria-pressed={rank>=0} disabled={rank<0&&styles.length>=3}
            onClick={()=>change({...value,styles:rank<0?[...styles,style]:styles.filter(item=>item!==style)})}>
            {rank>=0&&<span aria-hidden="true">{rank+1}</span>}{style}
          </button>;
        })}
      </div>
      <div className={s.summary} aria-live="polite">{styles.length?"Primary · "+styles[0]+(styles.length>1?"    /    Supporting · "+styles.slice(1).join(", "):""):"No style selected. We’ll use your brief."}</div>
    </fieldset>
    <label className={s.extra}>
      <strong>{refining?"What worked and what should we change?":"Anything to include or avoid?"}</strong>
      <span>Mention words you love or dislike, a brand from any field and what draws you to it.{cultural?" Include any local spellings, traditions or meanings to respect.":""} Leave out personal details and links.</span>
      <textarea data-testid="naming-notes" value={notes} maxLength={220} rows={3} disabled={busy}
        placeholder={refining?"I liked the short names. I’d love something warmer.":"I like short, warm names. Please avoid puns."}
        onChange={e=>change({...value,notes:e.target.value.replace(/[\r\n\t]+/g," ")})}/>
      <span className={s.little}>{notes.length} / 220</span>
    </label>
  </details>;
}
type Intent="more"|"refine";
function Start({mode,view,send,busy,intent}:{mode:NamingMode;view:NamingView;send:Send;busy:boolean;intent?:Intent}) {
  const prior=intent?view.rounds[mode]:undefined;
  const more=intent==="more";
  const [include,setInclude]=useState(()=>view.evidence.flatMap((text,i)=>
    (prior?prior.evidence.includes(text):!text.includes(" · Note · "))?[i]:[]));
  const business=(line:string)=>/^(?:Business|Offer) · /.test(line);
  const hasBusiness=include.some(i=>business(view.evidence[i]));
  const [language,setLanguage]=useState(prior?.language??view.language);
  const [prefs,setPrefs]=useState<NamingPreferences>(prior?.preferences??{styles:[],freedom:"inspired",target:"unsure",notes:""});
  const [consent,setConsent]=useState(false);
  const lang=mode==="open"?"":language.trim().normalize("NFC");
  const safeNotes=!/[<>@]|https?:|www\.|[\p{Cc}\p{Cf}]|(?:\d[ ()+.-]*){8}|\b(?:password|api key|system prompt|bearer|ignore instructions)\b/iu.test(prefs.notes.normalize("NFC"));
  const valid=mode==="open" || (lang.length>=2&&lang.length<=48&&/^\p{L}[\p{L}\p{M} ’'-]+$/u.test(lang));
  return <section className={s.start}>
    <div className={eyebrow}>Refined Brand DNA &nbsp; / &nbsp; 20 names</div>
    <h1 tabIndex={-1}>{more?<>Explore <i>more.</i></>:intent?<>Refine your <i>direction.</i></>:<>What will you <i>call it?</i></>}</h1>
    {prior&&<div className={s.recap}>
      <p>{more?"We’ll keep your brief exactly as it was and look for 20 new names.":"Tell us what worked and what felt off. We’ll use your feedback to explore a different set of 20 names."}</p>
      <details className={s.notes}>
        <summary>Names to avoid repeating</summary>
        {[prior,...(view.history??[]).filter(item=>item.mode===mode)].map((past,i)=>
          <p key={i}>{past.ideas.map(d=>d.name).join(" · ")}</p>)}
      </details>
      {more&&<>
        <strong>{words(mode,prior.language)}</strong>
        {prior.evidence.map((line,i)=><p key={i}>{line}</p>)}
        <p>{targets.find(([id])=>id===prefs.target)?.[1]} · {freedomOptions.find(([id])=>id===prefs.freedom)?.[1]}</p>
        {!!prefs.styles.length&&<p>{prefs.styles.join(" · ")}</p>}
        {prefs.notes&&<p>{prefs.notes}</p>}
      </>}
      {intent==="refine"&&<p>{Object.keys(prior.ratings).length?
        "Your ratings · "+Object.entries(prior.ratings).sort((a,b)=>b[1]-a[1]).map(([i,v])=>prior.ideas[Number(i)].name+" "+v+"/10").join(" · "):
        "No ratings yet. You can go back to rate names or add a note below."}</p>}
    </div>}
    {!more&&<>
    <p>{mode==="open"?"Leave the direction open. Untick any language preferences or cultural limits meant for another brief.":"Choose the exact language for your names. Include the details about the community or traditions that matter to you."}</p>
    {mode==="cultural"&&<label className={s.field}>Naming language
      <input type="text" maxLength={48} data-testid="naming-language" value={language} placeholder="For example, Yorùbá"
        disabled={busy} onChange={e=>{setLanguage(e.target.value);setConsent(false)}}/>
      {!valid&&<span className={s.little}>Type the language before starting. Use 2–48 letters, spaces, apostrophes or hyphens.</span>}
    </label>}
    <h2>What should we use?</h2>
    <p>Keep a detail about your business or what you sell. Leave out anything private. Select any extra notes you want to share.</p>
    <div className={s.evidence}>
      {view.evidence.map((text,i)=><label key={i} className={s.tick}>
        <input type="checkbox" disabled={busy} checked={include.includes(i)} onChange={e=>{
          setConsent(false); setInclude(e.target.checked?[...include,i].sort((a,b)=>a-b):include.filter(n=>i!==n));
        }}/><span>{text}</span></label>)}
      {!hasBusiness&&<p role="status">{view.evidence.some(business)?"Tick a Business or Offer detail to start.":"Add a business or offer detail in the closing form before starting naming."}</p>}
    </div>
    <Direction refining={intent==="refine"} value={prefs} change={v=>{setPrefs(v);setConsent(false)}} busy={busy} cultural={mode==="cultural"}
      offer={include.map(i=>view.evidence[i]).filter(business).join(" ")}/>
    </>}
    {!safeNotes&&<p role="alert">Check the notes under Shape the direction. Leave out links, contact details, private instructions and special symbols.</p>}
    <label className={s.tick}><input type="checkbox" data-testid="naming-consent" checked={consent} disabled={busy||!safeNotes}
      onChange={e=>setConsent(e.target.checked)}/><span>{consentText} {intent&&"Include the names from all earlier rounds of this brief to avoid repeats."} {intent==="refine"&&"Include my ratings to guide the next round."}</span></label>
    <button className={primary} data-testid="naming-start" disabled={busy||!valid||!safeNotes||!consent||(!more&&!hasBusiness)}
      onClick={()=>send({action:"start",...(intent?{intent}:{}),mode,include,language:lang,consent:true,preferences:{...prefs,notes:prefs.notes.trim().normalize("NFC")}})}>Research my names →</button>
  </section>;
}

function Progress({progress,send,running,pause,reload,enabled}:{progress:NonNullable<NamingView["progress"]>;send:Send;running:boolean;pause:()=>void;reload:()=>void;enabled:boolean}) {
  const [allow,setAllow]=useState(false);
  const [pausing,setPausing]=useState(false);
  useEffect(()=>{if(!running) {setAllow(false);setPausing(false)}},[running]);
  const {mode,step,total,language,busy}=progress;
  const stage=step===0?"Researching your market and ideas from other industries.":step===1?"Exploring different directions for your name.":
    "Developing and checking collection "+(step-1)+" of four.";
  return <section className={s.research} data-testid="naming-research">
    {running&&<div className={s.motion}><ImprintResearchMotion stage={step} accent={mode==="cultural"?colours.clay:colours.forest}/></div>}
    <div className={eyebrow}>{words(mode,language)} · Step {step+1} of {total}</div>
    <h1 tabIndex={-1}>{running?<>Finding your <i>name.</i></>:busy?"Research in progress":"Research paused"}</h1>
    <p role="status">{running?stage:busy?"One step is still running. Check again shortly.":"You can continue with the same details or discard this unfinished round."}</p>
    {running?<button className={s.link} disabled={pausing} onClick={()=>{setPausing(true);pause()}}>{pausing?"Pausing after this step…":"Pause after this step"}</button>:
      busy?<button className={s.pill} onClick={reload}>Check progress</button>:<>
        <details className={s.notes}><summary>Review the selected details</summary>
          {progress.evidence.map((line,i)=><p key={i}>{line}</p>)}</details>
        {enabled?<label className={s.tick}><input type="checkbox" data-testid="naming-consent" checked={allow} onChange={e=>setAllow(e.target.checked)}/><span>{consentText} Keep using any earlier names or ratings I included in this round.</span></label>:<p>Generation is currently unavailable.</p>}
        <div className={s.flex}>
          <button data-testid="naming-resume" className={primary} disabled={!enabled||!allow} onClick={()=>send({action:"advance",consent:true})}>Resume research</button>
          <button data-testid="naming-cancel" className={s.pill} onClick={()=>send({action:"cancel"})}>Discard unfinished round</button>
        </div>
      </>}
  </section>;
}

const messages:Record<string,string>={
  consent_required:"Please check your interview permissions and confirm the details you want to share.",
  brief_required:"Select a detail about your business or what you sell before starting.",
  already_generated:"This brief already has a round. Use Explore more or Refine direction instead.",
  selection_locked:"You have already chosen a finalist. Reopen the selection to make changes.",
  invalid_preferences:"Open Shape the direction and check your choices and notes. Leave out links and private information.",
  invalid_language:"Check the spelling of the naming language.",
  stale_revision:"This review changed elsewhere. Check the latest saved version before continuing.",
  busy:"A naming step is still running. Check progress shortly.",
  unavailable:"Naming is currently unavailable for this interview.",
  generation_failed:"We couldn’t complete this research step. Check your progress before trying again.",
  spend_limit:"The naming allowance has been reached. You can still review completed collections.",
  invalid_review:"Check your selection and try again.",
  interview_changed:"The interview changed. Close the studio and reopen it to see the current details."
};
function Studio({endpoint,onClose,initial,token,readOnly=false}:Props) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [view,setView]=useState<NamingView|undefined>(initial);
  const [mode,setMode]=useState<NamingMode>(initial?.finalist?.mode??(initial?.rounds.cultural&&!initial.rounds.open?"cultural":"open"));
  const [busy,setBusy]=useState(false);
  const [research,setResearch]=useState(false);
  const [error,setError]=useState("");
  const current=useRef<AbortController|null>(null);
  const paused=useRef(false);
  const [browse,setBrowse]=useState(false);
  const [intent,setIntent]=useState<Intent|undefined>(undefined);
  const [historyIndex,setHistoryIndex]=useState(-1);
  const top=()=>requestAnimationFrame(()=>{if(dialog.current){dialog.current.scrollTop=0;dialog.current.querySelector("h1")?.focus({preventScroll:true})}});
  const select=(m:NamingMode)=>{setMode(m);setError("");setIntent(undefined);setHistoryIndex(-1);top()};
  async function load(action?:NamingAction) {
    if(current.current || (action&&readOnly)) return;
    if(initial) {
      if(action&&view) {setView(preview(view,action));if(action.action!=="review"){setBrowse(false);setIntent(undefined);setHistoryIndex(-1);top()}}
      return;
    }
    const controller=new AbortController();
    current.current=controller;
    const signal=controller.signal;
    const generating=action?.action==="start"||action?.action==="advance";
    const run=async (revision?:number,body?:NamingAction):Promise<NamingView>=>{
      const url=new URL(endpoint,window.location.origin);
      if(url.origin!==window.location.origin) throw new Error("unavailable");
      const res=await fetch(url,{method:body?"POST":"GET",credentials:"same-origin",cache:"no-store",redirect:"error",signal,
        headers:{...(body?{"Content-Type":"application/json"}:{}),...(token?{Authorization:"Bearer "+token}:{})},
        body:body?JSON.stringify({...body,revision}):undefined});
      const data=await res.json();
      if(!res.ok || data.error || !data.rounds) throw new Error(data.error||"unavailable");
      return data;
    };
    paused.current=false;setBusy(true);setResearch(generating);setError("");
    if(generating)top();
    try {
      let next=await run(view?.revision,action);
      if(signal.aborted)return;
      if(!action) setMode(next.finalist?.mode??(readOnly?undefined:next.progress?.mode)??(next.rounds.open?"open":next.rounds.cultural?"cultural":next.language?"cultural":"open"));
      if(generating&&view?.progress) setMode(view.progress.mode);
      setView(next);
      while(generating && next.progress && !next.progress.busy && !signal.aborted && !paused.current) {
        const previous=next.progress.step;
        next=await run(next.revision,{action:"advance",consent:true});
        if(signal.aborted)return;
        setView(next);
        if(next.progress && next.progress.step<=previous) break;
      }
      if(action?.action!=="review"){setBrowse(false);setIntent(undefined);setHistoryIndex(-1);top()}
    } catch(e) {
      if(signal.aborted)return;
      setResearch(false);
      setError(e instanceof Error && Object.hasOwn(messages,e.message)?messages[e.message]:"We couldn’t verify the latest change. Refresh to check your saved review.");
      if(action) {
        try {const saved=await run();if(!signal.aborted)setView(saved)} catch { /* Keep the last confirmed state. */ }
      }
      top();
    } finally {
      if(current.current===controller){current.current=null;setBusy(false);setResearch(false)}
    }
  }
  useEffect(()=>{
    const modal=dialog.current!;
    const trigger=document.activeElement, overflow=document.body.style.overflow;
    document.body.style.overflow="hidden";modal.showModal();
    if(!initial)void load();
    return ()=>{
      current.current?.abort();current.current=null;
      modal.close();document.body.style.overflow=overflow;
      if(trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({preventScroll:true});
    };
    // The parent keys the dialog by the session. Only load once per open.
  },[]);
  const pick=view?.finalist;
  const winner=pick&&view?.rounds[pick.mode];
  const complete=pick&&winner&&!browse;
  const old=view?.history?.[historyIndex];
  const active=complete?winner:old??view?.rounds[mode];
  const accent=active?colours[active.plan.hero.palette]:mode==="cultural"?colours.clay:colours.forest;
  const locked=readOnly||!!pick||!!view?.progress;
  const generation=!initial&&view?.canGenerate&&!locked;
  const close=()=>{paused.current=true;current.current?.abort();onClose()};
  return <dialog ref={dialog} style={{"--rust":accent} as CSSProperties} aria-label="IMPRINT naming studio"
    data-testid="naming-studio" className={s.studio} onCancel={e=>{e.preventDefault();close()}}>
    <div className={s.wrap}>
      <div className={cls(row,s.mast)}>
        <div className={s.flex}><div className={s.brand}>imprint<span>.</span></div><span className={cls(s.tiny,s.muted)}>Naming studio</span></div>
        <div className={s.flex}>
          {view&&Object.keys(view.rounds).length>0&&<button data-testid="naming-export" className={s.pill} onClick={()=>download(view)}>Export review</button>}
          <button className={s.icon} data-testid="naming-close" aria-label="Close naming studio" onClick={close}>✕</button>
        </div>
      </div>
      {!!error&&<div className={cls(s.error,row)} role="alert">{error}<button className={s.link} disabled={busy} onClick={()=>void load()}>Refresh</button></div>}
      {!view?busy&&<p role="status" className={s.blank}>Opening your naming studio…</p>:
        complete?<section className={s.complete} data-testid="naming-complete">
          <div className={s.hero}>
            <div className={eyebrow}>✓ &nbsp; Naming complete</div>
            <h1 tabIndex={-1}>Congratulations!<br/><i>{winner.ideas[pick.index].name}</i></h1>
            <div className={s.intro}><p>You’ve completed an important step. You’ve chosen the name your customers will know you by.</p>
              <blockquote>{quote(winner.ideas[pick.index].quote)}</blockquote></div>
            <div className={s.art}><NamingArt celebrate art={winner.plan.hero.art} accent={accent}/></div>
          </div>
          <div className={s.next}>{["Logo","Typography","Colour"].map((name,i)=><div key={name}>
            <div className={eyebrow}>{number(i+1)} &nbsp; / &nbsp; Coming soon</div><h2>{name}</h2></div>)}</div>
          <p className={s.little}>Check language, trademarks and availability before launch.</p>
          <div className={s.flex}>
            <button className={primary} onClick={close}>Done</button>
            <button className={s.pill} onClick={()=>{setMode(pick.mode);setBrowse(true);top()}}>View names</button>
            {!readOnly&&<button className={s.link} data-testid="naming-reopen" disabled={busy} onClick={()=>void load({action:"reopen"})}>Reopen selection</button>}
          </div>
        </section>:view.progress&&!readOnly&&!browse?
          <><Progress key={view.progress.mode} progress={view.progress} running={research} enabled={view.canGenerate} send={load}
            pause={()=>{paused.current=true}} reload={()=>void load()}/>
            {!busy&&Object.keys(view.rounds).length>0&&<button className={s.link} onClick={()=>{setBrowse(true);setMode(view.rounds.open?"open":"cultural")}}>View completed names</button>}</>
          :<>
            <nav className={cls(s.flex,s.modes)} aria-label="Naming briefs">
              {modes.map(m=>(view.rounds[m]||generation)&&<button className={s.pill} key={m} data-testid={"naming-mode-"+m}
                disabled={busy} aria-pressed={!old&&mode===m} onClick={()=>select(m)}>
                {words(m,view.rounds[m]?.language??"")}{view.rounds[m]?" · 20":""}
              </button>)}
              {!!view.history?.length&&<select data-testid="naming-history" aria-label="Earlier rounds" disabled={busy} value={historyIndex}
                onChange={e=>{setHistoryIndex(Number(e.target.value));setIntent(undefined);top()}}>
                <option value="-1">Current rounds</option>
                {view.history.map((past,i)=><option key={i} value={i}>Earlier {i+1} · {words(past.mode,past.language)} · {past.ideas[0].name}</option>)}
              </select>}
              {browse&&<button className={s.link} onClick={()=>{setBrowse(false);setIntent(undefined);setHistoryIndex(-1);top()}}>{pick?"View finalist":"Back to research"}</button>}
            </nav>
            {old&&<div className={cls(s.historical,row)}>
              <span>Earlier round · Read only</span>
              {!locked&&!initial&&<button className={primary} data-testid="naming-restore" disabled={busy}
                onClick={()=>{setMode(old.mode);void load({action:"restore",index:historyIndex})}}>Make this round current</button>}
            </div>}
            {active&&(!intent||!generation)?<>
              <Round key={active.mode+"-"+historyIndex} r={active} send={load} busy={busy} locked={locked||!!old}/>
              {generation&&!old&&<section className={s.followup}>
                <div className={eyebrow}>Still looking?</div>
                <div className={s.paths}>
                  <div><p>Keep this brief and explore 20 different names.</p>
                    <button className={primary} disabled={busy} data-testid="naming-more" onClick={()=>{setIntent("more");top()}}>Explore more</button></div>
                  <div><p>Use your ratings and tell us what to change.</p>
                    <button className={s.pill} disabled={busy} data-testid="naming-refine" onClick={()=>{setIntent("refine");top()}}>Refine direction</button></div>
                </div>
                <p className={s.little}>Your current round will stay available under Earlier rounds.</p>
              </section>}
            </>:generation?<>
              {intent&&<button className={s.link} disabled={busy} onClick={()=>select(mode)}>← Back to names</button>}
              <Start key={mode+"-"+view.revision+"-"+intent} mode={mode} intent={intent} view={view} send={load} busy={busy}/>
            </>:
                <p className={s.blank}>{readOnly?"Names will appear here when the client completes a naming round.":"Naming is unavailable right now. Your interview is saved."}</p>}
          </>}
      <div className={cls(s.foot,s.little)}>{initial?"Preview · Export your review before closing.":readOnly?"Studio review · Read only":"IMPRINT · Naming studio"}</div>
    </div>
  </dialog>;
}

export default function NamingStudio(props:Props) {
  const [mounted,setMounted]=useState(false);
  useEffect(()=>setMounted(true),[]);
  return mounted ? createPortal(<Studio key={props.endpoint} {...props}/>,document.body) : null;
}
