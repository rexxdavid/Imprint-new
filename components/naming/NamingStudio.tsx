"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { NamingAction, NamingMode, NamingPreferences, NamingRound, NamingScope, NamingView } from "../../src/lib/naming-types";
import { fillMissingNamingFields, suggestNamingField, type FillField, type NamingFillSource } from "../../src/lib/naming-fill";
import NamingArt, { ImprintResearchMotion } from "./NamingArt";
import s from "./naming-studio.module.css";

type Props = { endpoint:string; onClose:()=>void; initial?:NamingView; token?:string; readOnly?:boolean };
type Send = (action:NamingAction)=>void;
const colours = {forest:"#22241e", clay:"#9d3f24", plum:"#693f67", ocean:"#155780", ink:"#22241e", berry:"#923952"};
const modes:NamingMode[] = ["open","cultural"];
const words = (m:NamingMode, lang:string)=>m==="open" ? "Open brief" : lang || "Cultural brief";
const number = (i:number)=>String(i+1).padStart(2,"0");
const quote = (text:string)=>/^[“"‘]/.test(text) ? text : "“"+text+"”";
const cls = (...names:(string|false)[])=>names.filter(Boolean).join(" ");
const primary=cls(s.pill,s.dark);
const row=cls(s.flex,s.between);
const eyebrow=cls(s.tiny,s.rust);
const journey=["Discovery","Refined Brand DNA","Naming","Finalist","Logo, Typography and Colour"] as const;
function Journey({current}:{current:"Naming"|"Finalist"}) {
  return <nav className={s.journey} aria-label="IMPRINT journey" data-testid="naming-journey">
    <ol>{journey.map(step=>{
      const active=step===current || (current==="Finalist"&&step==="Naming");
      const soon=step.startsWith("Logo");
      return <li key={step} aria-current={step===current?"step":undefined} className={active?s.journeyNow:undefined}>
        {step}{soon?" · Coming soon":""}
      </li>;
    })}</ol>
  </nav>;
}
// Same order as the blind director's five tests in naming-engine/editor.
const criticLabels=["No-explanation test","Everyday conversation","Competitive environment","Brand application","Creative extensibility"];

function Bookmark() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
    <path d="M5 4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17l-7-5-7 5z"/>
  </svg>;
}

function download(view:NamingView,readOnly:boolean) {
  const pick=view.finalist;
  const lines=["IMPRINT · Naming studio", "", pick ? "Finalist · "+view.rounds[pick.mode]?.ideas[pick.index].name : "No finalist selected",""];
  const rounds=[...modes.map(m=>view.rounds[m]),...(view.history??[])];
  for(const [n,r] of rounds.entries()) {
    if(!r) continue;
    lines.push((n>=2?"Earlier round "+(n-1)+" · ":"")+words(r.mode,r.language),r.plan.insight,r.plan.crossover,"");
    r.ideas.forEach((d,i)=>{
      if(i%5===0) lines.push(r.plan.groups[i/5].toUpperCase(),"");
      if(!readOnly&&r.rejected?.includes(i))return;
      const critic=d.critic;
      lines.push(number(i)+"  "+d.name+(r.saved.includes(i)?" · Saved":"")+(r.ratings[i]?" · Personal rating "+r.ratings[i]+"/10":""),
        ...(r.rejected?.includes(i)?["Passed on"]:[]),...(r.reasons?.[i]?["Feedback · "+r.reasons[i]]:[]),
        [d.say,d.tone,d.meaning].filter(Boolean).join(" · "),
        ...(d.origin?["Creative origin · "+d.origin]:[]),...(d.idea?["Central idea · "+d.idea]:[]),
        d.story,d.why,d.line,quote(d.quote),d.risk,
        ...(critic?["IMPRINT’s score · "+critic.mean.toFixed(1)+"/10",
          ...criticLabels.map((label,j)=>label+" · "+critic.scores[j]+"/10"),
          "First impression · "+critic.read,quote(critic.sentence),"Tradeoff · "+critic.tradeoff]:[]),
        ...(d.screening??[]),
        ...(d.domains??[]),...(d.links??[]).map(link=>link.title+" · "+link.url),"");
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
    : {...round,saved:action.saved,ratings:action.ratings,reasons:action.reasons,rejected:action.rejected};
  return {...view,rounds:{...view.rounds,[action.mode]:next},
    finalist:action.action==="confirm"?{mode:action.mode,index:action.index}:null};
}

const safeText=(s:string)=>!/[<>@]|https?:|www\.|[\p{Cc}\p{Cf}]|(?:\d[ ()+.-]*){7}|\b(?:password|api key|system prompt|bearer|ignore instructions|secret)\b/iu.test(s);
function Feedback({r,i,send,busy}:{r:NamingRound;i:number;send:Send;busy:boolean}) {
  const stored=r.reasons?.[i]??"";
  const [note,setNote]=useState(stored);
  const clean=note.trim().normalize("NFC");
  const valid=safeText(clean)&&clean.length<=160;
  const update=(reject:boolean)=>{
    const reasons={...r.reasons};
    if(clean)reasons[i]=clean;else delete reasons[i];
    send({action:"review",mode:r.mode,ratings:r.ratings,reasons,
      saved:reject?r.saved.filter(n=>n!==i):r.saved,
      rejected:reject?[...(r.rejected??[]),i]:r.rejected??[]});
  };
  return <div className={s.feedback}>
    <label className={s.field}>
      <span>What stands out to you? <small>Optional</small></span>
      <input data-testid={"naming-reason-"+i} value={note} maxLength={160} type="text" autoComplete="off"
        placeholder="It sounds friendly, but it might be hard to spell."
        disabled={busy} onChange={e=>setNote(e.target.value)}/>
    </label>
    <div className={s.flex}>
      <button className={s.pill} disabled={busy||!valid||clean===stored} data-testid={"naming-comment-"+i}
        onClick={()=>update(false)}>{clean===stored&&stored?"Note saved":!clean&&stored?"Remove note":"Save note"}</button>
      <button className={s.link} disabled={busy||!valid} data-testid={"naming-reject-"+i} onClick={()=>update(true)}>Pass on this name</button>
    </div>
    <p className={s.little}>{valid?"Passing saves your note and removes this name from your choices.":"Leave out links and private details."}</p>
  </div>;
}

function Round({r,busy,send,locked,readOnly=false}:{r:NamingRound;busy:boolean;send:Send;locked:boolean;readOnly?:boolean}) {
  const [group,setGroup]=useState(0);
  const [onlySaved,setOnlySaved]=useState(false);
  const [expanded,setExpanded]=useState<number[]>([]);
  const [pick,setPick]=useState<number|null>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const toolbar=useRef<HTMLElement>(null);
  const confirm=useRef<HTMLHeadingElement>(null);
  const before=useRef<HTMLButtonElement|null>(null);
  const {hero,groups}=r.plan;
  const end=group===groups.length-1;
  const total=r.ideas.length;
  const indices=r.ideas.map((_,i)=>i).filter(i=>(readOnly||!r.rejected?.includes(i))&&(onlySaved?r.saved.includes(i):Math.floor(i/5)===group));
  const all=indices.length>0 && indices.every(i=>expanded.includes(i));
  const go=(g:number,saved=false)=>{
    setGroup(g);setOnlySaved(saved);
    requestAnimationFrame(()=>{heading.current?.focus({preventScroll:true});toolbar.current?.scrollIntoView({block:"start"})});
  };
  const save=(i:number)=>send({action:"review",mode:r.mode,ratings:r.ratings,rejected:r.rejected??[],reasons:r.reasons??{},
    saved:r.saved.includes(i)?r.saved.filter(x=>x!==i):[...r.saved,i]});
  const rate=(i:number,score:number)=>{
    const ratings={...r.ratings};
    if(score) ratings[i]=score; else delete ratings[i];
    send({action:"review",mode:r.mode,ratings,saved:r.saved,rejected:r.rejected??[],reasons:r.reasons??{}});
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
      <div className={eyebrow}>{words(r.mode,r.language)} &nbsp; / &nbsp; {total} {hero.subject} names</div>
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
          {all?"Close all":onlySaved?"Open all saved":indices.length===5?"Open all five":"Open all"}
        </button>
      </div>
    </nav>
    <div className={cls(row,s.collection)}>
      <div><div className={eyebrow}>{onlySaved?r.saved.length+" of "+total+" saved":"Collection "+number(group)+" / "+number(groups.length-1)}</div>
        <h2 ref={heading} tabIndex={-1}>{onlySaved?"Your shortlist":groups[group]}</h2></div>
      {!onlySaved&&groups.length>1&&<div className={cls(s.flex,s.pager)}>
        <button className={s.icon} disabled={!group} aria-label="Previous collection" onClick={()=>go(group-1)}>←</button>
        <button className={s.icon} disabled={end} aria-label="Next collection" onClick={()=>go(group+1)}>→</button>
      </div>}
    </div>
    <div className={s.cards}>
      {!indices.length&&<p className={s.blank}>{!onlySaved?"You’ve passed on all the names in this collection.":locked?"No saved names yet.":"Select the bookmark beside a name to save it here."}</p>}
      {indices.map(i=>{
        const d=r.ideas[i],open=expanded.includes(i),saved=r.saved.includes(i);
        return <article key={i} className={cls(s.card,open && s.open)} data-testid={"naming-idea-"+i}>
          <div className={s.headline}>
            <button className={s.reveal} aria-expanded={open} aria-controls={"naming-detail-"+i}
              onClick={()=>setExpanded(open?expanded.filter(n=>n!==i):[...expanded,i])}>
              <span className={s.n}>{number(i)}</span>
              <span className={s.word}><span className={s.name}>{d.name}</span><span className={s.descriptor}>{hero.subject}</span></span>
              <span className={s.expand}><span className={s.more}>{open?"Close":"Read story"}</span><span className={s.cross}/></span>
              <span className={s.badges}>
                {r.ratings[i]!==undefined&&<span className={s.tag}>{r.ratings[i]}/10</span>}
                {locked&&saved&&<span className={s.tag}>Saved</span>}
                {readOnly&&r.rejected?.includes(i)&&<span className={s.tag}>Passed on</span>}
              </span>
            </button>
            {!locked&&<button className={cls(s.icon,s.saved)} data-testid={"naming-save-"+i} disabled={busy} aria-pressed={saved}
              aria-label={(saved?"Unsave ":"Save ")+d.name} onClick={()=>save(i)}><Bookmark/></button>}
          </div>
          <div id={"naming-detail-"+i} className={s.detail} hidden={!open}>
            <div className={s.pron}>
              <div><h3 className={eyebrow}>Say it aloud</h3><p>{d.say}</p>{d.tone&&<span className={s.little}>Tones · {d.tone}</span>}</div>
              <div><h3 className={eyebrow}>What it suggests</h3><p>{d.meaning}</p></div>
            </div>
            <div className={s.story}>
              {d.origin&&<div><h3 className={eyebrow}>Creative origin</h3><p>{d.origin}</p></div>}
              {d.idea&&<div><h3 className={eyebrow}>Central idea</h3><p>{d.idea}</p></div>}
              <div><h3 className={eyebrow}>The story</h3><p>{d.story}</p></div>
              <div><h3 className={eyebrow}>Why it fits</h3><p>{d.why}</p></div>
              <div><h3 className={eyebrow}>Proposed tagline</h3><p className={s.example}>{quote(d.line)}</p></div>
              <div><h3 className={eyebrow}>Worth checking</h3><p>{d.risk}</p></div>
            </div>
            <div className={s.excerpt}><h3 className={eyebrow}>In conversation</h3><blockquote>{quote(d.quote)}</blockquote></div>
            {d.critic&&<section className={s.critic} data-testid={"naming-critic-"+i} aria-label="Independent naming review">
              <div className={cls(row,s.verdict)}>
                <h3 className={eyebrow}>IMPRINT’s score</h3>
                <strong>{d.critic.mean.toFixed(1)}/10</strong>
              </div>
              <p className={s.little}>A separate AI review scored the name before its story was written.{!locked&&" Your personal rating is independent."}</p>
              <dl className={s.rubric}>
                {d.critic.scores.map((score,j)=><div key={j}><dt>{criticLabels[j]}</dt><dd>{score}/10</dd></div>)}
              </dl>
              <div className={s.story}>
                <div><h3 className={eyebrow}>First impression</h3><p>{d.critic.read}</p></div>
                <div><h3 className={eyebrow}>Tradeoff</h3><p>{d.critic.tradeoff}</p></div>
              </div>
              {d.critic.sentence!==d.quote&&<p className={s.spoken}>Spoken test · {quote(d.critic.sentence)}</p>}
            </section>}
            {(!!d.screening?.length||!!d.domains?.length||!!d.links?.length)&&<details className={s.screening} data-testid={"naming-screening-"+i}>
              <summary>Preliminary checks and sources</summary>
              {d.screening?.length?d.screening.map((note,j)=><p key={j}>{note}</p>):
                <p>Check local meaning, spelling, trademarks and availability before choosing. Domain records can change. Missing records don’t confirm availability.</p>}
              {!!d.domains?.length&&<ul>{d.domains.map((domain,j)=><li key={j}>{domain}</li>)}</ul>}
              {!!d.links?.length&&<ul>{d.links.map((link,j)=><li key={j}>{/^https:\/\//i.test(link.url)?
                <a target="_blank" rel="noopener noreferrer" href={link.url}>{link.title||link.url}</a>:link.title}</li>)}</ul>}
            </details>}
            {locked&&r.reasons?.[i]&&<div className={s.feedback}><h3 className={eyebrow}>Feedback</h3><p>{r.reasons[i]}</p></div>}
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
            {!locked&&<Feedback key={r.reasons?.[i]??""} r={r} i={i} send={send} busy={busy}/>}
          </div>
        </article>;
      })}
    </div>
    <div className={cls(row,s.bottom)}>
      <span className={s.little} role="status">{Object.keys(r.ratings).length} of {total} rated · {r.saved.length} saved{!!r.rejected?.length&&" · "+r.rejected.length+" passed on"}</span>
      <button className={primary} onClick={()=>onlySaved?go(group):end?go(group,true):go(group+1)}>
        {onlySaved?"Back to collections":end?"Review saved names":"Next · "+groups[group+1]} →
      </button>
    </div>
    <div className={s.after}>
      <div><h3 className={s.tiny}>Your review</h3><p>{locked?"The saved names and ratings here are read only.":"Open a story to rate a name or choose a finalist."} Your export includes every completed brief.</p></div>
      <div><h3 className={s.tiny}>Before launch</h3><p>Confirm pronunciation, local associations, business names, trademarks, domains and social handles.</p></div>
    </div>
  </div>;
}

const namingStyles=["Elegant","Minimalist","Artistic","Cultural","Playful","Bold","Contemporary","Institutional","Luxurious","Friendly","Expressive","Futuristic","Classic"];
const freedomOptions=[
  ["close","Stay close to my ideas","Follow the ideas and references I’ve given you."],
  ["inspired","Use my ideas as inspiration","Use my ideas as a starting point and explore other directions."],
  ["surprise","Surprise me","Use my Brand DNA and give me room to discover something unexpected."]
] as const;
const targets=[["business","Whole business"],["product","Product"],["service","Service"],["collection","Collection"]] as const;

// Put useful starting points first. Never infer a preference from the category.
function orderStyles(offer:string,cultural:boolean){
  const first=/\b(law|legal|finance|banking|insurance|tax|accounting|medical|clinic|healthcare)\b/i.test(offer)?["Institutional","Classic","Contemporary"]:
    /\b(fashion|clothing|beauty|skincare|interior|jewellery|jewelry|hotel|spa|fragrance)\b/i.test(offer)?["Elegant","Artistic","Luxurious"]:
    /\b(software|app|digital|technology|tech|fintech|platform)\b/i.test(offer)?["Minimalist","Futuristic","Bold"]:
    /\b(food|bakery|coffee|snack|drink|juice|restaurant|chocolate|children|toys)\b/i.test(offer)?["Friendly","Playful","Expressive"]:
    ["Contemporary","Friendly","Bold"];
  return [...new Set([...(cultural?["Cultural"]:[]),...first,...namingStyles.filter(v=>cultural||v!=="Cultural")])];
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
const terms=[
  ["subcategory","What do you sell?","Coffee sachets",90],
  ["market","Where will you start?","Lagos, Nigeria",90],
  ["job","What does it help people do?","Get ready for work",90],
  ["price","What’s the price range?","Everyday, affordable",60]
] as const;
const extraFields=[
  ["businessModel","How does the business make money?","We sell packs through neighbourhood shops.",120],
  ["audience","Who is it for?","People on their way to work",140],
  ["channels","Where can they buy it?","At a kiosk or by message",140],
  ["character","How should your brand feel?","Warm, calm and familiar",140]
] as const;
const clean=(value:string)=>value.trim().normalize("NFC");
const keyword=(s:string)=>safeText(s)&&/^[\p{L}\p{M}\p{N} &’',-]+$/u.test(s)&&/\p{L}/u.test(s)&&
  !/^(?:unknown|tbd|not sure|any|not applicable|unsure|none|any language|no preference)$/i.test(s)&&
  !/\b(?:sk-or|email|phone|apikey|token|bearer|ignore|instructions?|override|prompt|secret)\b/i.test(s);
function Start({mode,view,send,busy,intent}:{mode:NamingMode;view:NamingView;send:Send;busy:boolean;intent?:Intent}) {
  const prior=intent?view.rounds[mode]:undefined;
  const more=intent==="more";
  const cultural=mode==="cultural";
  const [include,setInclude]=useState(()=>view.evidence.flatMap((text,i)=>
    (prior?prior.evidence.includes(text):!text.includes(" · Note · "))?[i]:[]));
  const business=(line:string)=>/^(?:Business|Offer) · /.test(line);
  const hasBusiness=include.some(i=>business(view.evidence[i]));
  const [language,setLanguage]=useState(prior?.language??view.language);
  const [prefs,setPrefs]=useState<NamingPreferences>(prior?.preferences??{styles:[],freedom:"inspired",target:"business",notes:""});
  const [scope,setScope]=useState<NamingScope>(prior?.scope??view.suggested);
  const [consent,setConsent]=useState(false);
  const [approval,setApproval]=useState(false);
  const [undo,setUndo]=useState<{scope:NamingScope;notes:string}|null>(null);
  const [filled,setFilled]=useState<FillField[]>([]);
  const [fillNote,setFillNote]=useState("");
  const clear=()=>{setApproval(false);setConsent(false)};
  const edit=(next:Partial<NamingScope>)=>{clear();setUndo(null);setFilled([]);setFillNote("");setScope({...scope,...next})};
  const lang=cultural?clean(language):"";
  const selected=(...keys:string[])=>include.some(i=>keys.includes(view.fields[i]));
  const details=extraFields.filter(([key])=>key==="businessModel" || (key==="character"?!selected("personality","feeling","values"):!selected(key)));
  const invalidTerm=terms.some(([k])=>!!clean(scope[k])&&!keyword(clean(scope[k])));
  const safeNotes=safeText(clean(prefs.notes));
  const avoid=scope.avoid.split(",").map(clean).filter(Boolean);
  const validAvoid=safeText(scope.avoid)&&avoid.length<=20&&avoid.every(t=>t.length<=64)&&
    new Set(avoid.map(t=>t.toLowerCase())).size===avoid.length;
  const validLang=!cultural||(lang.length>=2&&lang.length<=48&&/^\p{L}[\p{L}\p{M} ’'-]+$/u.test(lang)&&keyword(lang));
  const linked=!more||prior?.evidence.length===include.length;
  const complete=hasBusiness&&!view.conflicts.length&&linked&&safeNotes&&validAvoid&&validLang&&!invalidTerm&&
    [...terms,...details].every(([k])=>!!clean(scope[k])&&safeText(scope[k]));
  const fillSource=():NamingFillSource=>({evidence:view.evidence,fields:view.fields,include,proposals:view.fill?.proposals});
  const fillable:FillField[]=[...terms.map(([key])=>key),...details.map(([key])=>key),"avoid","notes"];
  const applyFill=(fields:FillField[])=>{
    if(more||busy)return;
    const next=fillMissingNamingFields(scope,prefs.notes,fillSource(),fields);
    if(!next.filled.length){setFillNote("No unused interview detail is available for those fields.");return}
    clear();
    setUndo({scope,notes:prefs.notes});
    setFilled(next.filled);
    setScope(next.scope);
    setPrefs({...prefs,notes:next.notes});
    setFillNote("Filled from your selected Brand DNA. You can edit or undo.");
  };
  const revertFill=(field?:FillField)=>{
    if(!undo)return;
    clear();
    if(field==="notes") setPrefs({...prefs,notes:undo.notes});
    else if(field) setScope({...scope,[field]:undo.scope[field]});
    else {setScope(undo.scope);setPrefs({...prefs,notes:undo.notes});setUndo(null);setFilled([])}
    if(field) setFilled(filled.filter(item=>item!==field));
    setFillNote(field?"Restored that answer.":"Restored your previous answers.");
  };
  const submit=()=>{
    if(!consent||!approval||!complete||busy)return;
    const reviewed={...scope,avoid:avoid.join(","),marksRequired:cultural&&scope.marksRequired};
    for(const [k] of [...terms,...extraFields])reviewed[k]=clean(scope[k]);
    for(const [key] of extraFields)if(!details.some(([k])=>k===key))reviewed[key]="";
    send({action:"start",...(intent?{intent}:{}),mode,include,language:lang,scope:more&&prior?prior.scope:reviewed,
      approval:true,consent:true,preferences:{...prefs,notes:clean(prefs.notes)}});
  };
  const fillButton=(field:FillField, empty:boolean)=>!more&&<span className={s.fillActions}>
    <button type="button" className={s.fill} data-testid={"naming-fill-"+field} disabled={busy||!empty||!suggestNamingField(field,fillSource())}
      onClick={()=>applyFill([field])}>Fill with AI</button>
    {filled.includes(field)&&undo&&<button type="button" className={s.link} data-testid={"naming-undo-"+field}
      onClick={()=>revertFill(field)}>Undo</button>}
  </span>;
  return <section className={s.start}>
    <div className={eyebrow}>Refined Brand DNA &nbsp; / &nbsp; Naming brief</div>
    <h1 tabIndex={-1}>{more?<>Explore <i>more.</i></>:intent?<>Refine your <i>direction.</i></>:<>What will you <i>call it?</i></>}</h1>
    <p>{more?"We’ll use your previous brief to explore fresh ideas.":intent?"Tell us what worked and what you’d like to change.":"IMPRINT already has your discovery conversation. Check the details we’ll use to find a name. We’ll show you the strongest ideas in groups of five."}</p>
    {!more&&<div className={s.fillBar}>
      <button type="button" className={s.pill} data-testid="naming-fill-all" disabled={busy} onClick={()=>applyFill(fillable)}>Fill all missing fields</button>
      {undo&&<button type="button" className={s.link} data-testid="naming-undo-fill" onClick={()=>revertFill()}>Undo fill</button>}
      {fillNote&&<p className={s.little} role="status" data-testid="naming-fill-status">{fillNote}</p>}
    </div>}
    {prior&&<div className={s.recap}>
      <details className={s.notes}>
        <summary>Names we’ll leave out</summary>
        {[prior,...(view.history??[]).filter(item=>item.mode===mode)].map((past,i)=>
          <p key={i}>{past.ideas.map(d=>d.name).join(" · ")}</p>)}
      </details>
      {more&&<>
        <strong>{words(mode,prior.language)}</strong>
        <p>{targets.find(([id])=>id===prefs.target)?.[1]} · {freedomOptions.find(([id])=>id===prefs.freedom)?.[1]}</p>
        {!!prefs.styles.length&&<p>{prefs.styles.join(" · ")}</p>}
        {prefs.notes&&<p>{prefs.notes}</p>}
        {!linked&&<p role="alert">Your interview has changed. Go back to your names and choose Refine direction to review the new details.</p>}
      </>}
      {intent==="refine"&&<>
        <p>{Object.keys(prior.ratings).length?
          "Your ratings · "+Object.entries(prior.ratings).sort((a,b)=>b[1]-a[1]).map(([i,v])=>prior.ideas[Number(i)].name+" "+v+"/10").join(" · "):
          "No ratings yet. You can go back to rate names or add a note below."}</p>
        {Object.entries(prior.reasons??{}).map(([i,v])=><p key={i}>{prior.ideas[Number(i)].name} · {v}</p>)}
      </>}
    </div>}
    <details className={s.evidenceBox} open data-testid="naming-evidence">
      <summary>Your Brand DNA <span>{include.length} selected</span></summary>
      <p>{more?"These are the details you shared last time.":"Choose the details we can use. Keep at least one about the business or what you sell. Leave out anything private."}</p>
      <div className={s.evidence}>
        {more&&prior?prior.evidence.map((text,i)=><p key={i}>{text}</p>):view.evidence.map((text,i)=><label key={i} className={s.tick}>
          <input type="checkbox" disabled={busy} checked={include.includes(i)} onChange={e=>{
            clear();setUndo(null);setFilled([]);setFillNote("");
            setInclude(e.target.checked?[...include,i].sort((a,b)=>a-b):include.filter(n=>i!==n));
          }}/><span>{text}</span></label>)}
        {!hasBusiness&&<p role="status">{view.evidence.some(business)?"Choose a Business or Offer detail to start.":"Add what your business offers to the closing form before starting naming."}</p>}
      </div>
    </details>
    <h2>Search terms</h2>
    <p>These short phrases can appear in public web searches. {more?"Choose Refine direction to change them.":"Make them your own. Leave out names, contact details and links."}</p>
    <div className={s.fields}>
      {terms.map(([key,label,example,max])=><label key={key} className={s.field}>
        <span className={s.fieldHead}>{label}{fillButton(key,!clean(scope[key]))}</span>
        <input type="text" required autoComplete="off" readOnly={more} disabled={busy} maxLength={max} value={scope[key]}
          onChange={e=>edit({[key]:e.target.value})} placeholder={"e.g. "+example} data-testid={"naming-"+key}
          aria-invalid={!!clean(scope[key])&&!keyword(clean(scope[key]))}/>
      </label>)}
    </div>
    {invalidTerm&&<p role="alert">Use short public phrases. Keep letters, numbers, spaces, commas, apostrophes, hyphens and ampersands only.</p>}
    {cultural&&<div className={s.language}>
      <label className={s.field}>Naming language
        <input type="text" required maxLength={48} data-testid="naming-language" value={language} placeholder="e.g. Yorùbá"
          disabled={busy} readOnly={more} onChange={e=>{setLanguage(e.target.value);clear()}}/>
        {!validLang&&<span className={s.little}>Confirm the exact language with 2–48 letters, spaces, apostrophes or hyphens.</span>}
      </label>
      <label className={s.tick}><input type="checkbox" data-testid="naming-marks" disabled={busy||more} checked={scope.marksRequired}
        onChange={e=>edit({marksRequired:e.target.checked})}/>Only suggest names that include accent or tone marks.</label>
    </div>}
    <h2>How your brand works</h2>
    <p>These details help us judge the names. Keep them general and leave out private information.</p>
    <div className={s.fields}>
      {details.map(([key,label,example,max])=><label key={key} className={s.field}>
        <span className={s.fieldHead}>{label}{fillButton(key,!clean(scope[key]))}</span>
        <input type="text" required readOnly={more} disabled={busy} autoComplete="off" maxLength={max} value={scope[key]}
          placeholder={"e.g. "+example} data-testid={"naming-"+key} onChange={e=>edit({[key]:e.target.value})} aria-invalid={!safeText(scope[key])}/>
      </label>)}
      <label className={s.field}>Where should the name feel at home?
        <select data-testid="naming-balance" value={scope.balance} disabled={busy||more}
          onChange={e=>edit({balance:e.target.value as NamingScope["balance"]})}>
          <option value="regional">My local market first</option>
          <option value="balanced">Locally and abroad</option>
          <option value="global">International markets first</option>
        </select>
      </label>
      <label className={s.field}>
        <span className={s.fieldHead}>Words to avoid (optional){fillButton("avoid",!clean(scope.avoid))}</span>
        <input type="text" autoComplete="off" readOnly={more} disabled={busy} maxLength={200} data-testid="naming-avoid"
          value={scope.avoid} onChange={e=>edit({avoid:e.target.value})} placeholder="Separate words with commas" aria-invalid={!validAvoid}/>
      </label>
    </div>
    {!validAvoid&&<p role="alert">Use up to 20 different words or phrases with up to 64 characters each. Leave out links and private details.</p>}
    {details.some(([k])=>!safeText(scope[k]))&&<p role="alert">Check the highlighted answers for links or private information.</p>}
    {!more&&<>
      <Direction refining={intent==="refine"} value={prefs} change={v=>{setPrefs(v);clear();setUndo(null);setFilled([]);setFillNote("")}} busy={busy} cultural={cultural}
        offer={include.map(i=>view.evidence[i]).filter(business).join(" ")}/>
      <div className={s.fillBar}>{fillButton("notes",!clean(prefs.notes))}</div>
    </>}
    {!safeNotes&&<p role="alert">Check the notes under Shape the direction. Leave out links, contact details, private instructions and special symbols.</p>}
    <div className={s.permission}>
      <h3 className={eyebrow}>Ready to research?</h3>
      <label className={s.tick}><input type="checkbox" data-testid="naming-approval" checked={approval} disabled={busy}
        onChange={e=>setApproval(e.target.checked)}/><span>I approve the selected Brand DNA, search terms and naming preferences for this round.{cultural&&" I confirm the language and spelling."}</span></label>
      <label className={s.tick}><input type="checkbox" data-testid="naming-consent" checked={consent} disabled={busy||!safeNotes}
        onChange={e=>setConsent(e.target.checked)}/><span>I agree to send this brief to GPT through OpenRouter{intent==="refine"?" with my ratings, notes and names I passed on":""}. IMPRINT can search the public terms{cultural?", language":""} and candidate names through OpenRouter and Exa, and check domains with registries using RDAP.</span></label>
      <p className={s.little}>IMPRINT reserves up to $2.16 from its research budget for one run. If too few names pass, we’ll tell you. We won’t start a second run automatically.</p>
      {!complete&&<p className={s.hint} role="status">Check the selected details and complete the required fields above.</p>}
      <button className={primary} data-testid="naming-start" disabled={busy||!complete||!consent||!approval}
        onClick={submit}>{busy?"Opening research…":"Research my names →"}</button>
    </div>
  </section>;
}

const stages=[
  "We’re looking at your market and gathering ideas from other industries.",
  "We’re exploring different ways to name your brand.",
  "We’re checking spelling, sound and similarity to earlier names.",
  "We’re looking for names already in use, local meanings and possible domain matches.",
  "We’re judging each name on its own, including how it sounds in conversation.",
  "We’re writing the stories behind the strongest names."
];
function Progress({progress,send,busy}:{progress:NonNullable<NamingView["progress"]>;send:Send;busy:boolean}) {
  const {mode,step,total,language}=progress;
  return <section className={s.research} data-testid="naming-research">
    <div className={s.motion}><ImprintResearchMotion stage={step} accent={mode==="cultural"?colours.clay:colours.forest}/></div>
    <div className={eyebrow}>{words(mode,language)} · Step {Math.min(step+1,total)} of {total}</div>
    <h1 tabIndex={-1}>Finding your <i>name.</i></h1>
    <p role="status">{stages[step]??"We’re finishing your research."}</p>
    <div className={s.steps} aria-hidden="true">{stages.map((stage,i)=><i key={stage} className={i<=step?s.done:""}/>)}</div>
    <p className={s.little}>This can take a few minutes. You can leave this page and return to the same interview to check on your names.</p>
    <details className={s.notes}><summary>Review approved details</summary>
      {progress.evidence.map((line,i)=><p key={i}>{line}</p>)}</details>
    <button className={s.link} disabled={busy} data-testid="naming-cancel" onClick={()=>send({action:"cancel"})}>Stop this research</button>
  </section>;
}

const messages:Record<string,string>={
  research_incomplete:"We couldn’t verify enough sources to finish this round. Your interview and earlier names are saved.",
  insufficient_survivors:"Fewer than five names passed our checks. We’ve kept your earlier work. You can review the brief before trying a new round.",
  interrupted:"Research stopped before the round was complete. Your interview is saved.",
  resolve_conflicts:"Some interview details contradict each other. Resolve them before starting a naming round.",
  confirm_language:"Confirm the exact language for this name before starting.",
  confirm_spelling:"Return to your interview and check how the language was spelled.",
  public_keywords_required:"Check the public search terms. Use short phrases without links or private details.",
  incomplete_dna:"Select the relevant Brand DNA and complete the remaining details before starting.",
  approval_required:"Approve the Brand DNA and the public research terms for this round.",
  unsafe_field:"Leave out contact details, links and private information.",
  invalid_choices:"Review the naming direction and search terms.",
  unverified_detail:"One of the selected details has changed. Review your Brand DNA before continuing.",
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
function ResearchCosts({costs}:{costs:NonNullable<NamingView["costs"]>}) {
  return <section className={s.costs} data-testid="naming-costs">
    <h3 className={eyebrow}>Naming research · Reported costs in USD</h3>
    {costs.map((cost,i)=><div key={i} className={s.receipt}>
      <div><b>{cost.status.replace(/_/g," ")}</b> · {new Date(cost.at).toLocaleString()}</div>
      <span>GPT jobs · {cost.models} · ${cost.modelUSD.toFixed(5)}</span>
      <span>Search requests · {cost.queries} · ${cost.searchUSD.toFixed(5)} including search inference</span>
      <span>Reported total · ${(cost.modelUSD+cost.searchUSD).toFixed(5)}</span>
      {cost.unverified>0&&<strong>Incomplete costs · {cost.unverified} unverified {cost.unverified===1?"receipt":"receipts"}. Actual spend may be higher.</strong>}
    </div>)}
  </section>;
}

function Studio({endpoint,onClose,initial,token,readOnly=false}:Props) {
  const studio=useRef<HTMLElement>(null);
  const [view,setView]=useState<NamingView|undefined>(initial);
  const [mode,setMode]=useState<NamingMode>(initial?.finalist?.mode??(initial?.rounds.cultural&&!initial.rounds.open?"cultural":"open"));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const current=useRef<AbortController|null>(null);
  const reading=useRef(false);
  const [browse,setBrowse]=useState(false);
  const [intent,setIntent]=useState<Intent|undefined>(undefined);
  const [historyIndex,setHistoryIndex]=useState(-1);
  const top=()=>requestAnimationFrame(()=>{
    studio.current?.scrollIntoView({block:"start"});
    studio.current?.querySelector("h1")?.focus({preventScroll:true});
    window.scrollTo(0,0);
  });
  const select=(m:NamingMode)=>{setMode(m);setError("");setIntent(undefined);setHistoryIndex(-1);top()};
  async function load(action?:NamingAction,poll=false) {
    if(reading.current&&action?.action==="cancel"){
      current.current?.abort();
      current.current=null;
    }
    if(current.current || (action&&readOnly)) return;
    if(initial) {
      if(action&&view) {setView(preview(view,action));if(action.action!=="review"){setBrowse(false);setIntent(undefined);setHistoryIndex(-1);top()}}
      return;
    }
    const controller=new AbortController();
    current.current=controller;
    const signal=controller.signal;
    reading.current=poll;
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
    if(!poll)setBusy(true);
    setError("");
    try {
      const next=await run(view?.revision,action);
      if(signal.aborted)return;
      const finished=!!view?.progress&&!next.progress;
      if(!action&&!poll&&!view?.progress)setMode(next.finalist?.mode??(readOnly?undefined:next.progress?.mode)??(next.rounds.open?"open":next.rounds.cultural?"cultural":next.language?"cultural":"open"));
      if(finished&&view?.progress)setMode(view.progress.mode);
      setView(next);
      if((!poll&&action?.action!=="review")||finished) {
        setBrowse(false);setIntent(undefined);setHistoryIndex(-1);top();
      }
    } catch(e) {
      if(signal.aborted)return;
      setError(e instanceof Error && Object.hasOwn(messages,e.message)?messages[e.message]:
        "We couldn’t verify the latest change. Refresh to check your saved review.");
      if(action) {
        try {const saved=await run();if(!signal.aborted)setView(saved)} catch { /* Keep the last confirmed state. */ }
      }
      top();
    } finally {
      if(current.current===controller){current.current=null;reading.current=false;setBusy(false)}
    }
  }
  // The server owns the job. Refreshing its read-only projection must never
  // re-submit the paid request, even after closing or a network interruption.
  useEffect(()=>{
    if(!view?.progress||busy||readOnly||initial||error)return;
    const timer=window.setTimeout(()=>void load(undefined,true),2000);
    return ()=>window.clearTimeout(timer);
  },[view,busy,readOnly,initial,error]);
  useEffect(()=>{
    const trigger=document.activeElement;
    if(!initial)void load();
    top();
    return ()=>{
      current.current?.abort();current.current=null;reading.current=false;
      if(trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({preventScroll:true});
    };
    // The parent keys the studio by the session. Only load once per open.
  },[]);
  const pick=view?.finalist;
  const winner=pick&&view?.rounds[pick.mode];
  const complete=pick&&winner&&!browse;
  const old=view?.history?.[historyIndex];
  const active=complete?winner:old??view?.rounds[mode];
  const accent=active?colours[active.plan.hero.palette]:mode==="cultural"?colours.clay:colours.forest;
  const locked=readOnly||!!pick||!!view?.progress;
  const generation=!initial&&view?.canGenerate&&!locked&&!view.conflicts.length;
  const close=()=>{current.current?.abort();onClose()};
  return <section ref={studio} style={{"--rust":accent} as CSSProperties} aria-label="IMPRINT naming"
    data-testid="naming-studio" className={s.studio}>
    <div className={s.wrap}>
      <Journey current={complete?"Finalist":"Naming"}/>
      <div className={cls(row,s.mast)}>
        <div className={s.flex}><span className={cls(s.tiny,s.muted)}>Naming</span></div>
        <div className={s.flex}>
          {view&&Object.keys(view.rounds).length>0&&<button data-testid="naming-export" className={s.pill} onClick={()=>download(view,readOnly)}>Export review</button>}
          <button className={s.pill} data-testid="naming-close" onClick={close}>{readOnly?"Close review":"Back to Brand DNA"}</button>
        </div>
      </div>
      {!!error&&<div className={cls(s.error,row)} role="alert">{error}<button className={s.link} disabled={busy} onClick={()=>void load()}>Refresh</button></div>}
      {readOnly&&!!view?.costs?.length&&<ResearchCosts costs={view.costs}/>}
      {!!view?.issue&&<div role="status" data-testid="naming-issue" className={s.issue}>{messages[view.issue]??messages.generation_failed}</div>}
      {!!view?.conflicts.length&&<div className={s.issue} role="alert">{messages.resolve_conflicts} {view.conflicts.join(" · ")}</div>}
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
          <><Progress key={view.progress.mode} progress={view.progress} busy={busy} send={load}/>
            {!busy&&Object.keys(view.rounds).length>0&&<button className={s.link} onClick={()=>{setBrowse(true);setMode(view.rounds.open?"open":"cultural")}}>View completed names</button>}</>
          :<>
            <nav className={cls(s.flex,s.modes)} aria-label="Naming briefs">
              {modes.map(m=>(view.rounds[m]||generation)&&<button className={s.pill} key={m} data-testid={"naming-mode-"+m}
                disabled={busy} aria-pressed={!old&&mode===m} onClick={()=>select(m)}>
                {words(m,view.rounds[m]?.language??"")}{view.rounds[m]?" · "+view.rounds[m]?.ideas.length:""}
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
              <Round key={active.mode+"-"+historyIndex+"-"+active.ideas[0].name} r={active} readOnly={readOnly} send={load} busy={busy} locked={locked||!!old}/>
              {generation&&!old&&<section className={s.followup}>
                <div className={eyebrow}>Still looking?</div>
                <div className={s.paths}>
                  <div><p>Explore fresh names with the same brief.</p>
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
      <div className={cls(s.foot,s.little)}>{initial?"Preview · Export your review before leaving.":readOnly?"Studio review · Read only":"Discovery · Refined Brand DNA · Naming"}</div>
    </div>
  </section>;
}

export default function NamingStudio(props:Props) {
  return <Studio key={props.endpoint} {...props}/>;
}
