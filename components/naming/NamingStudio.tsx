"use client";

import {journeyTabs} from "../journey-tabs";
import {HeaderActions} from "../HeaderActions";
import {keepDraft,readDraft} from "./draft";
import {namingEstimate,namingPlan} from "../../src/lib/naming-engine/plan";
import {pricePositions,pricePositionHint} from "../../src/lib/price-position";
import {unsafePublicContact} from "../../src/lib/ava-privacy";

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { NamingAction, NamingMode, NamingPreferences, NamingRound, NamingScope, NamingView } from "../../src/lib/naming-types";
import {culturalLang} from "../../src/lib/naming-culture";
import {publicTerm, validBuyer, validPublicTerm} from "../../src/lib/naming-terms";
import { fillMissingNamingFields, suggestNamingField, type FillField, type NamingFillSource } from "../../src/lib/naming-fill";
import {privateNamingNote,namingPrivacyConflicts,withholdStrategy} from "../../src/lib/ava-publication";
import {DirectionDrawing} from "../DirectionDrawing";
import {directionIllustration} from "../../src/lib/direction-illustration";
import { directArt, localIllustration } from "../../src/lib/naming-art-direction";
import { accentFor } from "./NamingArt";
import ToyTrain from "./ToyTrain";
import KeepExistingName from "./KeepExistingName";
import {namingNoteOptions} from "./note-suggestions";
import {savedResearchPlan,isLocalToyTrain} from "./saved-research";
import type { IllustrationPlan } from "../../src/lib/naming-illustration";
import IllustrationCanvas from "./IllustrationCanvas";
import artStyles from "./naming-art.module.css";
import { ImprintResearchStage, ResearchReplay, ResearchTransfer } from "./ImprintResearchMotion";
import { ImprintMark } from "../ImprintMark";
import IdentityComingSoonGate from "../identity/IdentityComingSoonGate";
import SectionTransition, {useSectionOpening} from "../identity/SectionTransition";
import s from "./naming-studio.module.css";

type Props = { endpoint:string; onClose:()=>void; initial?:NamingView;startingView?:NamingView;previewResult?:NamingView; token?:string; readOnly?:boolean;
  onLogo?:()=>void;
  standalone?:boolean;
  suspended?:boolean;
  sessionActions?:ReactNode;
  adminLogoBriefHref?:`/logo#project=${string}`;
};
type Send = (action:NamingAction)=>void;
const modes:NamingMode[] = ["open","cultural"];
const words = (m:NamingMode, lang:string)=>m==="open" ? "Open brief" : lang || "Cultural brief";
const number = (i:number)=>String(i+1).padStart(2,"0");
const quote = (text:string)=>/^[“"‘]/.test(text) ? text : "“"+text+"”";
const criticLabels=["No-explanation test","Everyday conversation","Competitive environment","Brand application","Creative extensibility"];

function Icon({d}:{d:string}) {
  return <svg aria-hidden="true" viewBox="0 0 24 24"><path d={d}/></svg>;
}
const right="M4 12h16m-7-7 7 7-7 7", left="M20 12H4m7 7-7-7 7-7", book="M6 3h12v18l-6-4-6 4z";
const plus="M5 12h14M12 5v14", tick="M4 12l5 5L20 6";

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
  return <div className={s.detail}>
    <label className={s.field}>
      <span>What stands out to you? <small>Optional</small></span>
      <input data-testid={"naming-reason-"+i} value={note} maxLength={160} type="text" autoComplete="off"
        placeholder="It sounds friendly, but it might be hard to spell."
        disabled={busy} onChange={e=>setNote(e.target.value)}/>
    </label>
    <div className={s.cluster}>
      <button className={s.pill} disabled={busy||!valid||clean===stored} data-testid={"naming-comment-"+i}
        onClick={()=>update(false)}>{clean===stored&&stored?"Note saved":!clean&&stored?"Remove note":"Save note"}</button>
      <button className={s.link} disabled={busy||!valid} data-testid={"naming-reject-"+i} onClick={()=>update(true)}>Pass on this name</button>
    </div>
    <p className={s.little}>{valid?"Passing saves your note and removes this name from your choices.":"Leave out links and private details."}</p>
  </div>;
}

function usableDirection(view:NamingView,round:NamingRound){
  if(withholdStrategy(view.evidence.length,round.evidence.length,round.preferences?.notes) ||
    !round.evidence.every(line=>view.evidence.includes(line)))return;
  return view.direction;
}

function Round({r,direction,busy,send,locked,readOnly=false,onChoose,onReplay,replaying,otherNames,children}:{children?:ReactNode;otherNames?:ReactNode;replaying:boolean;onReplay?:()=>void;r:NamingRound;direction?:string;busy:boolean;send:Send;locked:boolean;readOnly?:boolean;onChoose:(i:number)=>void}) {
  const [group,setGroup]=useState(0);
  const [onlySaved,setOnlySaved]=useState(false);
  const [expanded,setExpanded]=useState<number[]>([]);
  const heading=useRef<HTMLHeadingElement>(null);
  const {hero,groups}=r.plan;
  const end=group===groups.length-1;
  const total=r.ideas.length;
  const indices=r.ideas.map((_,i)=>i).filter(i=>(readOnly||!r.rejected?.includes(i))&&(onlySaved?r.saved.includes(i):Math.floor(i/5)===group));
  const all=indices.length>0 && indices.every(i=>expanded.includes(i));
  const go=(g:number,saved=false)=>{
    setGroup(g);setOnlySaved(saved);
    requestAnimationFrame(()=>{heading.current?.focus({preventScroll:true});heading.current?.scrollIntoView({block:"start"})});
  };
  const save=(i:number)=>send({action:"review",mode:r.mode,ratings:r.ratings,rejected:r.rejected??[],reasons:r.reasons??{},
    saved:r.saved.includes(i)?r.saved.filter(x=>x!==i):[...r.saved,i]});
  const rate=(i:number,score:number)=>{
    const ratings={...r.ratings};
    if(score) ratings[i]=score; else delete ratings[i];
    send({action:"review",mode:r.mode,ratings,saved:r.saved,rejected:r.rejected??[],reasons:r.reasons??{}});
  };
  const [selection,setSelection]=useState<number|null>(null);
  const [detail,setDetail]=useState<number|null>(null);
  const focus=selection!==null&&indices.includes(selection)?selection:indices[0];
  const idea=r.ideas[focus];
  const viewing=detail!==null&&indices.includes(detail)?detail:null;
  const art=savedResearchPlan(r,r.plan.illustration);
  const top=()=>requestAnimationFrame(()=>{heading.current?.focus({preventScroll:true});window.scrollTo(0,0)});
  const open=(i:number)=>{setSelection(i);setDetail(i);top()};
  const returnToList=()=>{setDetail(null);requestAnimationFrame(()=>document.getElementById("naming-idea-"+focus)?.focus())};
  const inspect=(i:number)=>{
    setSelection(i);
    if(i===focus||window.matchMedia?.("(max-width:760px)").matches)open(i);
  };
  const notes=<details className={s.notes}><summary>Behind the names · Research and inspiration</summary>
    <p>{r.plan.insight}</p><p>{r.plan.crossover}</p>
    {r.sources.map((source,i)=><p key={i}>
      {/^https:\/\//i.test(source.url)?<a href={source.url} target="_blank" rel="noopener noreferrer">{source.brand}</a>:source.brand}
      {" · "}{source.sector} — {source.principle}
    </p>)}
    {otherNames}
  </details>;
  if(!readOnly&&viewing===null)return <><div hidden={replaying} className={s.reading} data-shortlist={onlySaved||undefined} data-testid="naming-review">
    {onlySaved?<div className={s.storyHead+" "+s.shortlistHead}>
      <h1 ref={heading} tabIndex={-1}>Your shortlist</h1>
      <p>Which name sounds right when you tell a friend?</p>
    </div>:<div className={s.storyHead+(!art?" "+s.wordsOnly:"")}>
      {art?<h1 className={s.illustratedTitle} tabIndex={-1}>
        <span>{hero.title}</span>{" "}<span><mark>{hero.emphasis}</mark></span>
      </h1>:<div>
        <h1 tabIndex={-1}>{hero.title} <mark data-print-target="">{hero.emphasis}</mark></h1>
      </div>}
      <p>{hero.scenario}</p>
      {art&&<RoundArt round={r} plan={art} className={s.subjectArt}/>}
    </div>}
    <div className={s.nameShelf}>
      <div className={s.listSide}>
        {!onlySaved&&<div className={s.collectionBar}>
          <div><small>Collection {number(group)} / {number(groups.length-1)}</small>
            <h2 ref={heading} tabIndex={-1}>{groups[group]}</h2></div>
          {groups.length>1&&<div className={s.browseKeys}>
            <button type="button" className={s.round} aria-label="Previous collection" onClick={()=>go(group?group-1:groups.length-1)}><Icon d={left}/></button>
            <button type="button" className={s.round} aria-label="Next collection" onClick={()=>go(end?0:group+1)}><Icon d={right}/></button>
          </div>}
        </div>}
        <div className={s.quicklist}>
          {!indices.length&&<p className={s.blank}>{onlySaved?"Use the bookmark beside a name to save it here.":"You’ve passed on all the names in this collection."}</p>}
          {indices.map(i=>{
            const d=r.ideas[i],saved=r.saved.includes(i);
            return <div key={i} className={s.quick+(i===focus?" "+s.focused:"")}>
              <button type="button" className={s.inspect} id={"naming-idea-"+i} data-testid={"naming-idea-"+i}
                aria-pressed={i===focus} onClick={()=>inspect(i)}>
                <span className={s.number}>{number(i)}</span>
                <span><bdi lang={r.mode==="cultural"?culturalLang(r.language):undefined}>{d.name}</bdi>{r.ratings[i]!==undefined&&<small> {r.ratings[i]}/10</small>}</span><Icon d="M9 5l7 7-7 7"/>
              </button>
              {!locked&&<button type="button" className={s.bookmark+" "+s.book} data-testid={"naming-save-"+i} disabled={busy}
                aria-pressed={saved} aria-label={(saved?"Unsave ":"Save ")+d.name} onClick={()=>save(i)}><Icon d={book}/></button>}
            </div>;
          })}
        </div>
      </div>
      {idea&&<div className={s.sampleSide} aria-live="polite">
        <div className={s.under}><strong><bdi lang={r.mode==="cultural"?culturalLang(r.language):undefined}>{idea.name}</bdi></strong><span>{idea.say}</span></div>
        <h2>{idea.idea||idea.meaning}</h2>
        <p>{idea.story}</p>
        <button type="button" className={s.text} onClick={()=>open(focus)}>Read the full story <Icon d={right}/></button>
      </div>}
    </div>
    <div className={s.playLine}><small>Check spelling, trademarks and availability before launch.</small>
      {!onlySaved&&onReplay&&<button type="button" className={s.text} disabled={busy}
        data-testid="naming-replay-reveal" onClick={onReplay}><Icon d={loop}/>Replay reveal</button>}
    </div>
    {notes}
    {onlySaved&&children}
    <div className={s.nbar}>
      <button type="button" className={s.pill} onClick={()=>go(group,!onlySaved)}>
        <Icon d={onlySaved?"m14 6-6 6 6 6":book}/>{onlySaved?"All names":"Saved ("+r.saved.length+")"}
      </button>
      {idea&&<button type="button" className={s.primary+" "+s.pill+" "+s.desktopChoose} disabled={!locked&&busy}
        onClick={()=>locked?open(focus):onChoose(focus)}>{locked?"Read story":<>Choose <bdi lang={r.mode==="cultural"?culturalLang(r.language):undefined}>{idea.name}</bdi></>} <Icon d={right}/></button>}
    </div>
  </div>{!onlySaved&&children}</>;
  return <><div data-testid="naming-review">
    {!readOnly&&viewing!==null&&<div className={s.selectedName}>
      <div><NamePlate round={r} index={viewing} direction={direction}/>
        <div className={s.cap}><small>Name {number(viewing)} of {total}</small>
          {!locked&&<button type="button" className={s.text+" "+s.book} aria-pressed={r.saved.includes(viewing)} disabled={busy}
            onClick={()=>save(viewing)}><Icon d={book}/>{r.saved.includes(viewing)?"Saved":"Save name"}</button>}
        </div>
      </div>
      <div>
        <button type="button" onClick={returnToList}><Icon d={left}/> {onlySaved?"Back to shortlist":"All names"}</button>
        <div className={s.eyekey}>{r.ideas[viewing].say}</div>
        <h1 ref={heading} tabIndex={-1}><bdi lang={r.mode==="cultural"?culturalLang(r.language):undefined}>{r.ideas[viewing].name}</bdi></h1>
        <h2>{r.ideas[viewing].idea||r.ideas[viewing].meaning}</h2>
        <p>{r.ideas[viewing].story}</p>
        <h2>Picture someone saying it</h2>
        <p>{quote(r.ideas[viewing].quote)}</p>
        <h2>One thing to consider</h2>
        <p>{r.ideas[viewing].risk}</p>
        <small>Check spelling, trademarks and availability before launch.</small>
      </div>
    </div>}
    {readOnly&&<>
    <section className={s.hero}>
      <h1 tabIndex={-1}>{hero.title}<br/><mark>{hero.emphasis}</mark></h1>
      <p>{hero.scenario}</p>
      {art&&<RoundArt round={r} plan={art} className={s.picture}/>}
    </section>
    <div className={s.toolrow}>
      <div className={s.tools} data-journey-tabs="choices">
        {journeyTabs(groups).map(({label,props},i)=><button key={i} {...props} className={s.pill} aria-pressed={!onlySaved && group===i} onClick={()=>go(i)}>{label}</button>)}
      </div>
      <div className={s.tools}>
        <button className={s.pill+" "+s.book} aria-pressed={onlySaved} onClick={()=>go(group,!onlySaved)}>
          <Icon d={book}/><span>Saved · {r.saved.length}</span>
        </button>
        <button className={s.link} disabled={!indices.length} onClick={()=>setExpanded(all?expanded.filter(i=>!indices.includes(i)):[...new Set([...expanded,...indices])])}>
          {all?"Close all":"Open all"}
        </button>
      </div>
    </div>
    </>}
    <details className={s.checks} open={readOnly||undefined}>
      <summary hidden={readOnly}>More about this name, your rating and feedback</summary>
      {readOnly&&<div className={s.row+" "+s.group}>
        <div><div className={s.over}>{onlySaved?"Saved names":"Collection "+number(group)+" / "+number(groups.length-1)}</div>
          <h2 ref={heading} tabIndex={-1}>{onlySaved?"Your shortlist":groups[group]}</h2></div>
        {!onlySaved&&groups.length>1&&<div className={s.cluster}>
          <button className={s.round} disabled={!group} aria-label="Previous collection" onClick={()=>go(group-1)}><Icon d={left}/></button>
          <button className={s.round} disabled={end} aria-label="Next collection" onClick={()=>go(group+1)}><Icon d={right}/></button>
        </div>}
      </div>}
      <div className={s.list}>
        {!indices.length&&<div className={s.blank}><p>{onlySaved?"Tap the bookmark beside a name to save it here.":"You’ve passed on all the names in this collection."}</p>
          {onlySaved&&<button className={s.pill} onClick={()=>go(group)}>Browse names</button>}</div>}
        {(readOnly?indices:viewing===null?[]:[viewing]).map(i=>{
          const d=r.ideas[i],open=!readOnly||expanded.includes(i),saved=r.saved.includes(i);
          return <article key={i} className={s.card} data-testid={"naming-idea-"+i} id={"naming-idea-"+i}>
            {readOnly&&<div className={s.fold}>
              <button className={s.reveal} aria-expanded={open} aria-controls={"naming-detail-"+i}
                onClick={()=>setExpanded(open?expanded.filter(n=>n!==i):[...expanded,i])}>
                {readOnly&&<span className={s.num}>{number(i)}</span>}
                <span className={s.title}><span className={s.word}><bdi lang={r.mode==="cultural"?culturalLang(r.language):undefined}>{d.name}</bdi></span>
                  <span>{r.ratings[i]!==undefined&&<span className={s.tag}>{r.ratings[i]}/10</span>}
                    {locked&&saved&&<span className={s.tag}>Saved</span>}
                    {readOnly&&r.rejected?.includes(i)&&<span className={s.tag}>Passed on</span>}</span></span>
                <span className={s.hint}><span>{open?"Close":"Read story"}</span><Icon d={plus}/></span>
              </button>
              {!locked&&<button className={s.round+" "+s.book} data-testid={"naming-save-"+i} disabled={busy} aria-pressed={saved}
                aria-label={(saved?"Unsave ":"Save ")+d.name} onClick={()=>save(i)}><Icon d={book}/></button>}
            </div>}
            <div id={"naming-detail-"+i} className={s.inside} hidden={!open}>
              <div className={s.read}>
                <section><h3>Say it aloud</h3><p className={s.lead}>{d.say}</p>{d.tone&&<span className={s.little}>Tones · {d.tone}</span>}</section>
                {(readOnly||d.idea)&&<section><h3>What it means</h3><p className={s.lead}>{d.meaning}</p></section>}
                {d.origin&&<section><h3>Creative origin</h3><p>{d.origin}</p></section>}
                {readOnly&&d.idea&&<section><h3>Central idea</h3><p>{d.idea}</p></section>}
                {readOnly&&<section><h3>The story</h3><p>{d.story}</p></section>}
                <section><h3>Why it fits</h3><p>{d.why}</p></section>
              </div>
              {readOnly&&<div className={s.sentence}><div className={s.over}>In conversation</div><blockquote>{quote(d.quote)}</blockquote></div>}
              <details className={s.detail}><summary>Tagline & things to check</summary>
                <p className={s.lead}><strong>{d.line}</strong></p><p>{d.risk}</p></details>
              {d.critic&&<details className={s.detail} data-testid={"naming-critic-"+i}><summary>IMPRINT’s review</summary>
                <p>{d.critic.mean.toFixed(1)}/10 in this independent review. Your own rating starts blank.</p>
                {d.critic.scores.map((score,j)=><div className={s.row+" "+s.score} key={j}><span>{criticLabels[j]}</span><b>{score}/10</b></div>)}
                <p>{d.critic.read}</p><p>{d.critic.tradeoff}</p>
              </details>}
              {(!!d.screening?.length||!!d.domains?.length||!!d.links?.length)&&<details className={s.detail} data-testid={"naming-screening-"+i}>
                <summary>Preliminary checks and sources</summary>
                {d.screening?.map((note,j)=><p key={j}>{note}</p>)}
                {d.domains?.map((domain,j)=><p key={j}>{domain}</p>)}
                {d.links?.map((link,j)=><p key={j}>{/^https:\/\//i.test(link.url)?
                  <a target="_blank" rel="noopener noreferrer" href={link.url}>{link.title||link.url}</a>:link.title}</p>)}
              </details>}
              {locked&&r.reasons?.[i]&&<p>{r.reasons[i]}</p>}
              {!locked&&<div className={s.decide}>
                <div className={s.ratebox}>
                  <div className={s.row}><b>Your rating</b><button className={s.link} disabled={busy||!r.ratings[i]} onClick={()=>rate(i,0)}>Clear</button></div>
                  <div className={s.rating} role="group" aria-label={"Rate "+d.name+" out of ten"}>
                    {Array.from({length:10},(_,j)=><button key={j} aria-label={(j+1)+" out of 10"} disabled={busy} aria-pressed={r.ratings[i]===j+1} onClick={()=>rate(i,j+1)}>{j+1}</button>)}
                  </div>
                </div>
              </div>}
              {!locked&&<Feedback key={r.reasons?.[i]??""} r={r} i={i} send={send} busy={busy}/>}
            </div>
          </article>;
        })}
      </div>
      <div className={s.row+" "+s.pad}>
        <span className={s.little}>{Object.keys(r.ratings).length} rated · {r.saved.length} saved</span>
        <button className={s.pill+" "+s.primary} onClick={()=>!readOnly?returnToList():onlySaved?go(group):end?go(group,true):go(group+1)}>
          {!readOnly||onlySaved?"Back to names":end?"View saved":"Next collection"} <Icon d={right}/>
        </button>
      </div>
    </details>
    {notes}
    {!readOnly&&!locked&&viewing!==null&&<div className={s.nbar}>
      <button type="button" className={s.pill+" "+s.book} aria-pressed={r.saved.includes(viewing)} disabled={busy}
        onClick={()=>save(viewing)}><Icon d={book}/>{r.saved.includes(viewing)?"Saved":"Save"}</button>
      <button type="button" id={"naming-choose-"+viewing} className={s.pill+" "+s.primary} disabled={busy}
        data-testid={"naming-choose-"+viewing} onClick={()=>onChoose(viewing)}>Choose <bdi>{r.ideas[viewing].name}</bdi> <Icon d={right}/></button>
    </div>}
  </div>{children}</>;
}

const namingStyles=["Elegant","Minimalist","Artistic","Cultural","Playful","Bold","Contemporary","Institutional","Luxurious","Friendly","Expressive","Futuristic","Classic"];
const freedomOptions=[
  ["close","Describe what we do"],
  ["inspired","Inspired by the story"],
  ["surprise","Surprise me"]
] as const;

function Direction({value,change,cultural,busy}:{value:NamingPreferences;change:(v:NamingPreferences)=>void;cultural:boolean;busy:boolean}) {
  const {styles,freedom}=value;
  return <div data-testid="naming-direction" className={s.direction}>
    <label className={s.field}>How far can the name go?
      <select value={freedom} disabled={busy}
        onChange={event=>change({...value,freedom:event.target.value as NamingPreferences["freedom"]})}>
        {freedomOptions.map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select>
    </label>
    <fieldset disabled={busy} style={{border:0,padding:0,marginTop:16}}>
      <legend>How should the name feel?</legend>
      <p className={s.little}>Pick up to three. Your first choice leads.</p>
      <div className={s.chips}>
        {namingStyles.filter(style=>cultural||style!=="Cultural").map(style=>{
          const rank=styles.indexOf(style);
          return <button type="button" key={style} className={s.pill} aria-pressed={rank>=0} disabled={rank<0&&styles.length>=3}
            onClick={()=>change({...value,styles:rank<0?[...styles,style]:styles.filter(item=>item!==style)})}>
            {rank>=0&&<span aria-hidden="true">{rank+1}</span>}{style}
          </button>;
        })}
      </div>
    </fieldset>
  </div>;
}

type Intent="more"|"refine";
const terms=[
  ["subcategory","What do you offer?","Handmade furniture",90],
  ["market","Where will you launch?","Lagos, Nigeria",90],
  ["job","What problem do you solve?","Save time on a busy morning",90],
  ["price","What’s the price range?","Everyday, affordable",60]
] as const;
const extraFields=[
  ["businessModel","How does the business make money?","We sell directly to customers.",120],
  ["audience","Who is it for?","Busy parents and young professionals",140],
  ["channels","Where can they buy it?","Online and in local shops",140],
  ["character","How should your brand feel?","Warm, calm and familiar",140]
] as const;
const clean=(value:string)=>value.trim().normalize("NFC");
const keyword=(s:string)=>safeText(s)&&/^[\p{L}\p{M}\p{N} &’',-]+$/u.test(s)&&/\p{L}/u.test(s)&&
  !/^(?:unknown|tbd|not sure|any|not applicable|unsure|none|any language|no preference)$/i.test(s)&&
  !unsafePublicContact(s) && !/\b(?:sk-or|email|apikey|token|bearer|ignore|instructions?|override|prompt|secret)\b/i.test(s);

const loop="M4 11a8 8 0 1 1 2 7M4 4v7h7";
const check="M9 5H5v16h14V5h-4M9 3h6v4H9zM8 14l3 3 5-6";
const tune="M4 7h9m4 0h3M4 17h3m4 0h9M13 4v6h4V4zM7 14v6h4v-6z";
const pen="M14 5l5 5m-15 10l5-1L21 7l-5-5L5 14z";
const twine="M109 130C74 106 17 71 54 46C85 25 125 58 107 80C75 120 -5 29 -14 77C-26 125 48 103 22 51";

function NamePlate({round,index,direction,brief}:{round?:NamingRound;index?:number;direction?:string;brief?:Parameters<typeof directArt>[0]}) {
  const name=round&&index!==undefined?round.ideas[index]?.name:undefined;
  const art=round&&savedResearchPlan(round,round.plan.illustration);
  // The direction ticket illustrates the selected idea. The larger research
  // drawing below remains the round’s saved artwork, never a new request.
  const source=round??brief;
  const subject=source&&directionIllustration(source.scope.subcategory,[direction,source.scope.job].filter(Boolean).join(" "));
  const local=brief&&!subject?localIllustration(brief).plan:null;
  const variant=subject==="companion"||subject==="origin"?1:subject==="discovery"||subject==="sharing"?2:0;
  return <div className={[s.plate,variant===1?s.p1:variant===2?s.p2:"",name?s.named:""].join(" ")} aria-hidden="true">
    <div className={s.papers}>
      <div className={s.sheetBack}/><div className={s.middleCard}/>
      <div className={s.ticket}>
        <div className={s.hole}/>
        <span className={s.ticketNo}>{subject?number(variant)+" / 03":round?words(round.mode,round.language):"Naming"}</span>
        <span className={s.bigType} dir="auto" style={{"--len":Math.max(5,Array.from(name??"").length)} as CSSProperties}>{name??"Aa"}</span>
        <div className={s.tagfoot}><span>imprint.</span><span>{number(index??0)}</span></div>
      </div>
      <div className={s.piccard}>{subject?<DirectionDrawing subject={subject}/>:round&&art?<RoundArt round={round} plan={art} className={s.miniArt}/>:
        local?<IllustrationCanvas plan={local}/>:<ImprintMark decorative/>}</div>
      <svg className={s.twine} viewBox="0 0 500 420" fill="none" strokeLinecap="round">
        <path d={twine} stroke="#302b21" strokeWidth="4.5"/><path d={twine} strokeDasharray="1 3" stroke="#8c8873" strokeWidth="3"/>
      </svg>
    </div>
  </div>;
}

// Use the saved research illustration for this round, even if the category
// happens to match an older pre-drawn scene. A missing plan uses text alone.
function RoundArt({round,plan,className}:{round:NamingRound;plan:IllustrationPlan;className:string}){
  return <div className={className} data-print-target="" data-research-scene={round.plan.illustration?.source}>
    {isLocalToyTrain(round,round.plan.illustration,plan)
      ?<ToyTrain className={artStyles.heroArt+" "+artStyles.art}/>
      :<IllustrationCanvas className={artStyles.heroArt+" "+artStyles.art} plan={plan}
          reveal={(plan.subject==="bottle"||plan.subject==="cup")&&round.plan.illustration?.source==="local"&&
            plan.layers.some(layer=>layer.role==="detail"&&layer.shapes.length===4)}/>}
  </div>;
}

type Sheet = "facts"|"preferences"|"words"|"review"|"direction";
const sheetTitle:Record<Sheet,string> = {
  facts:"What you told Ava", preferences:"Naming preferences", words:"Words to avoid or include", review:"Review your brief", direction:"Your direction",
};

function Start({mode,view,send,busy,intent,switchMode,error}:{error:string;mode:NamingMode;view:NamingView;send:Send;busy:boolean;intent?:Intent;switchMode?:(m:NamingMode)=>void}) {
  const estimate=namingEstimate();
  const [draft]=useState(()=>{
    const saved=readDraft(view);
    return saved?.mode===mode&&saved.intent===intent?saved:undefined;
  });
  const [storageFailed,setStorageFailed]=useState(false);
  const prior=intent?view.rounds[mode]:undefined;
  const more=intent==="more";
  const cultural=mode==="cultural";
  const [include,setInclude]=useState(()=>draft?.include??view.evidence.flatMap((text,i)=>
    (prior?prior.evidence.includes(text):!text.includes(" · Note · "))?[i]:[]));
  const business=(line:string)=>/^(?:Business|Offer) · /.test(line);
  const hasBusiness=include.some(i=>business(view.evidence[i]));
  const [language,setLanguage]=useState(draft?.language??prior?.language??view.language);
  const [protectedTerms,setProtectedTerms]=useState(()=>draft?.protectedTerms??prior?.protectedSpellings??(more?[]:
    (view.spellingOptions??[]).filter(row=>row.index!==-1).map(row=>row.value)));
  const options=(view.spellingOptions??[]).filter(row=>row.index===-1||include.includes(row.index));
  const protectedSpellings=protectedTerms.filter(term=>options.some(row=>row.value===term));
  const [prefs,setPrefs]=useState<NamingPreferences>(draft?.prefs??prior?.preferences??{styles:[],freedom:"inspired",target:"business",notes:""});
  const [scope,setScope]=useState<NamingScope>(draft?.scope??prior?.scope??view.suggested);
  useEffect(()=>{
    setStorageFailed(!keepDraft(view,{mode,intent,include,protectedTerms,language,scope,prefs}));
  },[view,mode,intent,include,protectedTerms,language,scope,prefs]);
  const [consent,setConsent]=useState(false);
  const [approval,setApproval]=useState(false);
  const [undo,setUndo]=useState<{scope:NamingScope;notes:string}|null>(null);
  const [filled,setFilled]=useState<FillField[]>([]);
  const [fillNote,setFillNote]=useState("");
  const [fullEvidence,setFullEvidence]=useState(false);
  const clear=()=>{setApproval(false);setConsent(false)};
  const edit=(next:Partial<NamingScope>)=>{clear();setUndo(null);setFilled([]);setFillNote("");setScope({...scope,...next})};
  const lang=cultural?clean(language):"";
  const selected=(...keys:string[])=>include.some(i=>keys.includes(view.fields[i]));
  const details=extraFields.filter(([key])=>key==="businessModel" || (key==="character"?!selected("personality","feeling","values"):!selected(key)));
  const unset=scope.priceUnset===true;
  const needsBuyer=details.some(([k])=>k==="audience");
  const invalidTerm=terms.some(([k])=>!!clean(scope[k])&&!validPublicTerm(k,scope[k])) ||
    (needsBuyer && !!scope.audience && !validBuyer(scope.audience));
  const missing=[...terms,...details].some(([k])=>!(k==="price"&&unset)&&(!clean(scope[k])||!safeText(scope[k])));
  const toggleUnset=(checked:boolean)=>{
    if(checked) setInclude(include.filter(i=>view.fields[i]!=="price"));
    edit({price:"",priceUnset:checked});
  };
  const privateNote=privateNamingNote(prefs.notes);
  const avoid=scope.avoid.split(",").map(clean).filter(Boolean);
  const reviewed={...scope,avoid:avoid.join(","),marksRequired:cultural&&scope.marksRequired};
  for(const [k] of [...terms,...extraFields])reviewed[k]=clean(scope[k]);
  for(const [key] of extraFields)if(!details.some(([k])=>k===key))reviewed[key]="";
  const submitted=more&&prior?prior.scope:reviewed;
  const privacy=namingPrivacyConflicts(prefs.notes,view,include,submitted,lang,protectedSpellings);
  const privacyLabels=[
    ...privacy.answers.map(i=>view.evidence[i].split(" · ")[0]),
    ...privacy.fields.map(k=>[...terms,...extraFields].find(([key])=>key===k)?.[1]??
      (k==="language"?"Naming language":k==="spelling"?"Protected spellings":"Words to avoid"))
  ];
  const safeNotes=safeText(clean(prefs.notes))&&!privacy.blocked;
  const validAvoid=safeText(scope.avoid)&&avoid.length<=20&&avoid.every(t=>t.length<=64)&&
    new Set(avoid.map(t=>t.toLowerCase())).size===avoid.length;
  const validLang=!cultural||(lang.length>=2&&lang.length<=48&&/^\p{L}[\p{L}\p{M} ’'-]+$/u.test(lang)&&keyword(lang));
  const linked=!more||prior?.evidence.length===include.length;
  const complete=hasBusiness&&!view.conflicts.length&&linked&&safeNotes&&validAvoid&&validLang&&!invalidTerm&&
    !missing;
  const fillSource=(next=include):NamingFillSource=>({evidence:view.evidence,fields:view.fields,include:next,proposals:view.fill?.proposals,market:view.fill?.market});
  const savedLaunch=suggestNamingField("market",fillSource());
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
    setFillNote(next.filled.length===1?"Added one answer from your Brand DNA.":"Added "+next.filled.length+" answers from your Brand DNA.");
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
  const changeInclude=(next:number[])=>{
    clear();
    const source=fillSource(next);
    const nextScope={...scope};
    if(next.some(i=>view.fields[i]==="price")) nextScope.priceUnset=false;
    // Only a deliberate selection may copy an optional note into a public
    // search term. Never overwrite a customer's own edit.
    for(const [field,key] of [["price","price"],["launch","market"]] as const) {
      const note=(i:number)=>view.fields[i]===field && view.evidence[i].includes(" · Note · ");
      if (!nextScope[key] && next.some(i=>!include.includes(i) && note(i))) {
        nextScope[key]=suggestNamingField(key,source);
      }
      if (include.some(i=>!next.includes(i) && note(i)) &&
          nextScope[key]===suggestNamingField(key,fillSource(include))) nextScope[key]="";
    }
    // A deselected source cannot leave its suggested search term behind.
    for(const [key] of terms) {
      if(nextScope[key]===view.suggested[key] && nextScope[key] &&
        next.length<include.length && suggestNamingField(key,source)!==nextScope[key])nextScope[key]="";
    }
    let nextNotes=prefs.notes;
    const kept:FillField[]=[];
    for(const field of filled){
      if(suggestNamingField(field,source)===(field==="notes"?prefs.notes:scope[field])){kept.push(field);continue}
      if(field==="notes") nextNotes=undo?.notes??"";
      else nextScope[field]=undo?.scope[field]??"";
    }
    setInclude(next);setScope(nextScope);setPrefs({...prefs,notes:nextNotes});setFilled(kept);
    if(!kept.length) setUndo(null);
    setFillNote("");
  };
  const submit=()=>{
    if(!consent||!approval||!complete||busy||!estimate.fits)return;
    send({action:"start",grant:view.providers?.grant,protectedSpellings,...(intent?{intent}:{}),mode,include,language:lang,scope:submitted,
      approval:true,consent:true,preferences:{...prefs,notes:clean(prefs.notes)}});
  };
  const fillButton=(field:FillField, empty:boolean)=>!more&&<span className={s.fieldAction}>
    <button type="button" className={s.link} data-testid={"naming-fill-"+field} disabled={busy||!empty||!suggestNamingField(field,fillSource())}
      onClick={()=>applyFill([field])}><span className={s.avatar}>i.</span>Fill with Ava</button>
    {filled.includes(field)&&undo&&<button type="button" className={s.link} data-testid={"naming-undo-"+field}
      onClick={()=>revertFill(field)}>Undo</button>}
  </span>;
  const brief = {
    mode, language:lang, evidence:include.map(i=>view.evidence[i]),
    scope:{...scope, subcategory:scope.subcategory||view.suggested.subcategory||"brand"},
    preferences:prefs,
  };
  const direction=directArt(brief);
  const selectedDirection=withholdStrategy(view.evidence.length,include.length,prefs.notes)?undefined:view.direction;
  const directionTitle=selectedDirection?.split(" · ")[0];
  const isToy=direction.motif==="toy train";
  const wordDraft=useRef<{scope:NamingScope;preferences:NamingPreferences;protectedTerms:string[];filled:FillField[];undo:typeof undo}|null>(null);
  const [proposal,setProposal]=useState<string|null>(null);
  const [suggestionIndex,setSuggestionIndex]=useState(0);
  const [undoWords,setUndoWords]=useState<string|null>(null);
  const suggestWords=()=>{
    const suggestions=namingNoteOptions(prefs,scope,isToy,cultural);
    if(!suggestions.length){setProposal(null);setFillNote("Make a little room in your note to try a suggestion.");return}
    setFillNote("");
    setProposal(suggestions[suggestionIndex%suggestions.length]);
    setSuggestionIndex(suggestionIndex+1);
  };
  const selectedAudience=include.filter(i=>view.fields[i]==="audience")
    .map(i=>view.evidence[i].split(" · ").slice(2).join(" · ")).join(" · ");
  const hasMoreEvidence=view.evidence.some(text=>!business(text));
  const [sheet,setSheet]=useState<Sheet|null>(null);
  const [replay,setReplay]=useState(false);
  const panel=useRef<HTMLDialogElement>(null);
  const title=useId();
  useEffect(()=>{
    const element=panel.current;
    if(!element)return;
    if(!sheet){element.close();return}
    if(!element.open)element.showModal();
    element.querySelector("."+s.sheetBody)?.scrollTo?.(0,0);
    element.querySelector("h2")?.focus({preventScroll:true});
  },[sheet]);
  const updatePreferences=(next:NamingPreferences)=>{
    setPrefs(next);clear();setUndo(null);setFilled([]);setFillNote("");
  };
  const privacySheet:Sheet=privacy.answers.length||privacy.fields.some(k=>!["language","spelling","avoid"].includes(k))
    ?"facts":privacy.fields.includes("language")?"preferences":"words";
  const issue:Sheet|null=privacy.blocked?privacySheet:!hasBusiness||invalidTerm||missing
    ?"facts":!validLang?"preferences":!validAvoid||!safeNotes?"words":null;
  const overview:Record<Sheet,string>={
    facts:[scope.subcategory,scope.market].filter(Boolean).join(" · ")||"Review your answers",
    preferences:[cultural?lang||"Choose a language or tradition":"Open to ideas", ...prefs.styles].join(" · "),
    words:privateNote?"Private note":scope.avoid||prefs.notes||"Optional",
    review:"",direction:"",
  };
  const openSheet=(kind:Sheet)=>{
    if(kind==="words"){
      wordDraft.current={scope,preferences:prefs,protectedTerms,filled,undo};
      setProposal(null);setUndoWords(null);setSuggestionIndex(0);setFillNote("");
    }
    setSheet(kind);
  };
  const dismiss=()=>{
    const snapshot=wordDraft.current;
    if(sheet==="words"&&snapshot){
      setScope(snapshot.scope);setPrefs(snapshot.preferences);setProtectedTerms(snapshot.protectedTerms);
      setFilled(snapshot.filled);setUndo(snapshot.undo);setFillNote("");
    }
    wordDraft.current=null;setSheet(null);
  };
  const rows:[Sheet,string][]=[["facts",check],["preferences",tune],["words",pen]];
  if(replay)return <SectionTransition to="naming" onComplete={()=>setReplay(false)}/>;
  return <section className={s.brief+" "+s.namestart} data-testid="naming-brief">
    <div className={s.leftArt}>
      <NamePlate brief={brief} direction={selectedDirection}/>
      <div className={s.cap}>
        <button type="button" className={s.text} onClick={()=>setSheet(selectedDirection?"direction":"facts")}>
          <Icon d={tick}/><span>{directionTitle||"What you told Ava"}</span><Icon d={right}/>
        </button>
        <button type="button" className={s.mobileReplay} onClick={()=>setReplay(true)}><Icon d={loop}/>Replay</button>
      </div>
    </div>
    <div className={s.briefcopy}>
      <div className={s.eyekey}>Naming your {prefs.target==="unsure"?"brand":prefs.target}</div>
      <h1 tabIndex={-1}>{more?"Explore more names.":intent?"Refine your direction.":isToy?"A name with room to play.":<>Let’s name your {direction.subject.toLowerCase()}.</>}</h1>
      <p>{more?"We’ll use the same brief to look for fresh names.":intent?
        "Your ratings and feedback will guide the next round. What would you like to change?":
        selectedDirection?.split(" · ")[1]||"We’ll use what you told Ava to find names that feel right for your business. See what each one means and how it sounds out loud."}</p>
      {storageFailed&&<p role="alert">This tab couldn’t keep a copy of your draft. Keep the page open while you retry.</p>}
      <div className={s.prefrows}>
        {rows.map(([kind,icon])=><button type="button" key={kind} data-testid={"naming-edit-"+kind} disabled={busy}
          className={s.prefrow} onClick={()=>openSheet(kind)} aria-haspopup="dialog">
          <Icon d={icon}/><span><strong>{sheetTitle[kind]}</strong><small>{issue===kind?"Check details · ":""}{overview[kind]}</small></span><Icon d={right}/>
        </button>)}
      </div>
    </div>
    <div className={s.nbar}>
      <button type="button" className={s.replay} onClick={()=>setReplay(true)}><Icon d={loop}/>Replay opening</button>
      <button type="button" className={s.primary+" "+s.pill} disabled={busy} onClick={()=>openSheet(issue??"review")}
        data-testid="naming-review-brief">{issue?"Complete brief":"Review naming brief"} <Icon d={right}/></button>
    </div>
    <dialog ref={panel} className={s.dialog+" "+s.editSheet} aria-labelledby={title}
      onCancel={event=>{event.preventDefault();dismiss()}} onClose={()=>setSheet(null)}>
      <div className={s.row}>
        <h2 tabIndex={-1} id={title}>{sheet==="words"?"Any words in mind?":sheet==="preferences"?"How should it sound?":
          sheet==="direction"?directionTitle:sheet&&sheetTitle[sheet]}</h2>
        <button type="button" className={s.round} onClick={dismiss} aria-label="Close"><Icon d="M5 5l14 14M19 5 5 19"/></button>
      </div>
      <div className={s.sheetBody}>
      {sheet==="direction"&&<p>{selectedDirection?.split(" · ").slice(1).join(" ")||directionTitle}</p>}
      {sheet==="facts"&&<>
      <div className={s.briefHeading}>
        <h2>{more?"Your approved brief":"Your naming brief"}</h2>
        {!more&&<button type="button" className={s.pill+" "+s.lime} data-testid="naming-fill-all" disabled={busy} onClick={()=>applyFill(fillable)}><span className={s.avatar}>i.</span>Fill with Ava</button>}
      </div>
      {!more&&<p className={s.modeHint}>Use your interview to fill the gaps. You can edit any answer.</p>}
      {(fillNote||undo)&&<div className={s.fillNotice}>
        <p role="status" data-testid="naming-fill-status">{fillNote}</p>
        {undo&&<button type="button" className={s.link} data-testid="naming-undo-fill" onClick={()=>revertFill()}>Undo fill</button>}
      </div>}
      <section className={s.evidence} aria-label="Your Brand DNA" data-testid="naming-evidence">
        <div className={s.evidenceHeading}>
          <h3>Brand DNA <span>{include.length} selected</span></h3>
          {!more&&hasMoreEvidence&&<button type="button" className={s.link} aria-expanded={fullEvidence}
            onClick={()=>setFullEvidence(value=>!value)}>{fullEvidence?"Show less":"Review all"}<Icon d={plus}/></button>}
        </div>
        {more&&prior?prior.evidence.map((text,i)=><p key={i}>{text}</p>):view.evidence.map((text,i)=>{
          const [label,kind,...answer]=text.split(" · ");
          return <label key={i} hidden={!fullEvidence&&!business(text)&&!privacy.answers.includes(i)}>
            <input type="checkbox" disabled={busy} checked={include.includes(i)} aria-invalid={privacy.answers.includes(i)} onChange={e=>{
              changeInclude(e.target.checked?[...include,i].sort((a,b)=>a-b):include.filter(n=>i!==n));
            }}/>
            <span><strong>{label}{kind&&kind!=="Direct"?" · "+kind:""}</strong>{answer.join(" · ")}{privacy.answers.includes(i)&&<strong> · Deselect to keep private</strong>}</span>
          </label>;
        })}
        {!more && view.unanswered?.map(key=>!clean(scope[key==="launch"?"market":key]) && !(key==="price" && unset) &&
          <p key={key}>{key==="price"?"Price position":key==="launch"?"Where it starts":"Where customers buy"} · Not answered</p>)}
        {!hasBusiness&&<p role="status">{view.evidence.some(business)?"Choose a Business or Offer detail to start.":"Add what your business offers to the closing form before starting naming."}</p>}
      </section>
      <div className={s.fields}>
        {terms.map(([key,label,example,max])=><div key={key} className={s.field}>
          <div className={s.row}><label htmlFor={"naming-"+key}>{label}</label>{!(key==="price"&&unset)&&fillButton(key,!clean(scope[key]))}</div>
          {key==="price"&&!more&&!unset&&<>
            <small id="naming-price-help">{pricePositionHint}</small>
            <div role="group" className={s.chips} aria-label="Price position" aria-describedby="naming-price-help">
              {pricePositions.map(item=>{
                const active=clean(scope.price).toLowerCase()===item.toLowerCase();
                return <button key={item} type="button" className={s.pill} aria-controls="naming-price"
                  disabled={busy} aria-pressed={active} onClick={()=>edit({price:active?"":item})}>{item}</button>;
              })}
            </div>
          </>}
          <input id={"naming-"+key} aria-describedby={key==="price"&&!more&&!unset?"naming-price-help":undefined} type="text" required={!(key==="price"&&unset)} autoComplete="off" readOnly={more} disabled={busy||(key==="price"&&unset)} maxLength={max} value={scope[key]}
            onChange={e=>edit({[key]:e.target.value})} placeholder={"e.g. "+example} data-testid={"naming-"+key}
            aria-invalid={privacy.fields.includes(key)||!!clean(scope[key])&&!validPublicTerm(key,scope[key])}/>
          {key==="price"&&<label className={s.tick}><input type="checkbox" data-testid="naming-price-unset"
            checked={unset} disabled={busy||more} onChange={e=>toggleUnset(e.target.checked)}/>
            Price not set. Leave pricing out of research and design.</label>}
          {key==="market"&&!!clean(scope.market)&&savedLaunch&&clean(scope.market).toLowerCase()!==savedLaunch.toLowerCase()&&
            <small role="status">Your search market differs from your launch location, <bdi>{savedLaunch}</bdi>. Editing this search leaves your launch answer unchanged.</small>}
          {key==="price"&&!unset&&<small>If you enter an amount, include the currency, such as ₹350, €12,50 or AED 45.5.</small>}
          {key==="price"&&!unset&&validPublicTerm("price",scope.price)&&publicTerm("price",scope.price)!==scope.price&&
            <small role="status">Search price · <bdi>{publicTerm("price",scope.price)}</bdi></small>}
          {!!clean(scope[key])&&!validPublicTerm(key,scope[key])&&<small role="alert">{key==="price"?
            "Choose a position, include a currency code with your amount, or select Price not set. Leave private notes out.":
            "Use a complete phrase of up to "+max+" characters without links or private details."}</small>}
          {key==="job"&&!clean(scope.job)&&!!fillNote&&<small role="status">Summarise the customer’s problem in up to 90 characters. Ava keeps your full answer in the interview.</small>}
        </div>)}
        {details.map(([key,label,example,max])=><div key={key} className={s.field+" "+s.fullField}>
          <div className={s.row}><label htmlFor={"naming-"+key}>{label}</label>{fillButton(key,!clean(scope[key]))}</div>
          <input id={"naming-"+key} type="text" required readOnly={more} disabled={busy} autoComplete="off" maxLength={max} value={scope[key]}
            placeholder={"e.g. "+example} data-testid={"naming-"+key} onChange={e=>edit({[key]:e.target.value})} aria-invalid={privacy.fields.includes(key)||!safeText(scope[key])||(key==="audience"&&!!scope.audience&&!validBuyer(scope.audience))}/>
          {key==="audience"&&<small role="status">Confirm the people you intend to serve. A guess stays in the interview.</small>}
        </div>)}
      </div>
      </>}
      {sheet==="preferences"&&<>
      <p>Leave this open and IMPRINT will follow your chosen direction.</p>
      {switchMode&&<label className={s.field}>Where should we look?
        <select value={mode} disabled={busy} onChange={event=>{
          const next=event.target.value as NamingMode;
          clear();if(next==="open")setPrefs({...prefs,styles:prefs.styles.filter(style=>style!=="Cultural")});switchMode(next);
        }}><option value="open">Open</option><option value="cultural">Cultural</option></select>
      </label>}
      {cultural&&<div className={s.language}>
        <label className={s.field}>Language or cultural tradition
          <input type="text" required maxLength={48} data-testid="naming-language" value={language} placeholder="e.g. Māori, Japanese, Yorùbá" dir="auto"
            disabled={busy} readOnly={more} onChange={e=>{setLanguage(e.target.value);clear()}}/>
        </label>
        <label className={s.tick}><input type="checkbox" data-testid="naming-marks" disabled={busy||more} checked={scope.marksRequired}
          onChange={e=>edit({marksRequired:e.target.checked})}/>Only suggest names that include accent or tone marks.</label>
      </div>}
        <label className={s.field}>Who should find it easy to say?
          <select data-testid="naming-balance" value={scope.balance} disabled={busy||more}
            onChange={e=>edit({balance:e.target.value as NamingScope["balance"]})}>
            <option value="regional">Local customers</option>
            <option value="balanced">Balanced</option>
            <option value="global">International customers</option>
          </select>
        </label>

        {!more&&<Direction value={prefs} change={updatePreferences} busy={busy} cultural={cultural}/>}
      </>}
      {sheet==="words"&&<>
        <p>Leave either box empty if you’re happy for IMPRINT to decide.</p>
        <label className={s.field}>Words to avoid
          <textarea readOnly={more} disabled={busy} maxLength={200} rows={2} id="naming-avoid" data-testid="naming-avoid"
            value={scope.avoid} onChange={e=>{edit({avoid:e.target.value.replace(/[\r\n\t]+/g," ")});setProposal(null)}}
            placeholder="e.g. swap, club" aria-invalid={!validAvoid}/>
        </label>
        <small>Separate words with commas.</small>
        {fillButton("avoid",!clean(scope.avoid))}
        {avoid.map((item,i)=>item.length>64?<p role="alert" key={i}>Item {i+1} has {item.length} characters. Split it with a comma or shorten it by {item.length-64}.</p>:null)}
        <label className={s.field}>{intent==="refine"?"What worked and what should we change?":"Anything to include or keep in mind?"}
          <textarea id="naming-notes" data-testid="naming-notes" value={prefs.notes} maxLength={220} rows={4} readOnly={more} disabled={busy}
            placeholder="A sound you like, a word you love…"
            onChange={e=>{setProposal(null);setUndoWords(null);updatePreferences({...prefs,notes:e.target.value.replace(/[\r\n\t]+/g," ")})}}/>
        </label>
        {!more&&<div className={s.noteTools}>
          <button type="button" className={s.fill} disabled={busy} data-testid="naming-fill-notes" onClick={suggestWords}>
            <span className={s.avatar} aria-hidden="true">i.</span>Fill with Ava
          </button>
          {undoWords!==null&&<button type="button" className={s.text} data-testid="naming-undo-notes"
            onClick={()=>{updatePreferences({...prefs,notes:undoWords});setProposal(null);setUndoWords(null)}}>Undo</button>}
        </div>}
        {proposal!==null&&<div className={s.proposal}>
          <label className={s.field}>Ava’s suggestion
            <textarea rows={4} maxLength={220} value={proposal} onChange={e=>setProposal(e.target.value.replace(/[\r\n\t]+/g," "))}/>
          </label>
          <button type="button" className={s.minor} disabled={busy||!safeText(proposal)||!clean(proposal)||unsafePublicContact(proposal)}
            onClick={()=>{setUndoWords(prefs.notes);updatePreferences({...prefs,notes:clean(proposal)});setProposal(null)}}>Use suggestion</button>
          <button type="button" className={s.text} disabled={busy} onClick={suggestWords}>Try another</button>
        </div>}
        {privateNote&&<p role="status">Your note stays in your brief. We’ll leave it and the earlier direction out of generation and search. Check for the same details in other answers.</p>}
        {fillNote&&<p role="status">{fillNote}</p>}
        {options.map(({value})=><label key={value} className={s.tick}>
          <input type="checkbox" disabled={busy||more} checked={protectedSpellings.includes(value)}
            onChange={event=>{clear();setProtectedTerms(event.target.checked?[...protectedTerms,value]:protectedTerms.filter(x=>x!==value))}}/>
          Keep the spelling of “{value}” if you use it in a name.
        </label>)}
      </>}
      {sheet==="review"&&<>
        <p>We’re naming {prefs.target==="business"?"the whole business":"your "+prefs.target}.</p>
        <dl className={s.summary}>
          {view.direction&&<div><dt>Your direction</dt><dd>{directionTitle||
            "Left out of naming and logo design because it may use excluded answers."}</dd></div>}
          <div><dt>Your business</dt><dd>{[scope.subcategory,scope.market,unset?"Price not set":scope.price].filter(Boolean).join(" · ")}</dd></div>
          <div><dt>Who it’s for</dt><dd>{selectedAudience||scope.audience}</dd></div>
          <div><dt>Your preferences</dt><dd>{overview.preferences} · {scope.balance[0].toUpperCase()+scope.balance.slice(1)} · {freedomOptions.find(([id])=>id===prefs.freedom)?.[1]}{cultural&&scope.marksRequired?" · Tone marks required":""}</dd></div>
          {!!protectedSpellings.length&&<div><dt>Keep this spelling</dt><dd>{protectedSpellings.join(", ")}</dd></div>}
          <div><dt>Words to avoid</dt><dd>{scope.avoid||"None"}</dd></div>
          {prefs.notes&&<div><dt>{privateNote?"Private note":"Your note"}</dt><dd>{privateNote?"Excluded from generation and search.":prefs.notes}</dd></div>}
        </dl>
        <details className={s.included}><summary>Review your details and {include.length} answers</summary>
          {selectedDirection&&<p>{selectedDirection}</p>}
          {details.filter(([key])=>key!=="audience").map(([key,label])=>
            <p key={key}><strong>{label}</strong> {scope[key]}</p>)}
          {include.map(i=><p key={i}>{view.evidence[i]}</p>)}
        </details>
        <div data-testid="naming-search-preview" className={s.searchPreview}>
          <strong>Public search terms</strong>
          <p>{terms.map(([k])=>publicTerm(k,scope[k])).concat(lang).filter(Boolean).join(" · ")}</p>
          {unset&&<p>Price not set. We’ll leave it out of search and design.</p>}
        </div>
      <div className={s.permission}>
        <label className={s.tick}><input type="checkbox" data-testid="naming-approval" checked={approval} disabled={busy}
          onChange={e=>setApproval(e.target.checked)}/><span>I approve this naming brief and the search words above.{cultural&&" I confirm the language and spelling."}</span></label>
        <label className={s.tick}><input type="checkbox" data-testid="naming-consent" checked={consent} disabled={busy||!safeNotes}
          onChange={e=>setConsent(e.target.checked)}/><span>I agree to send this brief to {view.providers?.model??"the simulated model in this preview"}{intent==="refine"&&!privateNote&&prior?.evidence.every(text=>include.some(i=>view.evidence[i]===text))?" with my ratings, notes and names I passed on":""}. IMPRINT may use the public terms above{cultural?", my chosen language":""} and candidate names for Foundation and Naming research through {view.providers?.search??view.searchProvider??"simulated search"}{view.providers?.domains?" and check domains with "+view.providers.domains:""}.</span></label>
        {error&&<p role="alert" className={s.error}>{error}</p>}
        <p className={s.little}>{estimate.names} names × {estimate.checks} preliminary checks × {namingPlan.searchCents}¢ = {estimate.requiredCents}¢. The {estimate.cap}¢ run limit also covers market research and writing. This estimate doesn’t confirm a balance or legal clearance.</p>
        {!complete&&<p className={s.little} role="status">{!hasBusiness?"Select a Business or Offer answer in Brand DNA.":
          !validLang?"Enter the language you want us to explore.":invalidTerm?"Use a complete public phrase. Leave private details out.":
          !validAvoid?"Separate up to 20 distinct words or phrases with commas.":privacy.blocked?"Check the selections that conflict with your private note.":!safeNotes?"Review your notes under Words to avoid or include.":"Complete the required fields in What you told Ava."}</p>}
      </div>
      </>}
      {sheet&&sheet!=="review"&&<>
        {sheet==="preferences"&&!validLang&&<p role="status">Enter the language you want to explore.</p>}
        {privacy.blocked&&<div role="alert" data-testid="naming-privacy-conflict">
          <p>Your private note conflicts with the following selections. Deselect the answers or edit the matching fields before you continue.</p>
          <ul>{privacyLabels.map((label,i)=><li key={i}>{label}</li>)}</ul>
          {more?<p>Use Refine to change this saved brief.</p>:sheet!==privacySheet&&
            <button type="button" className={s.link} onClick={()=>{setFullEvidence(true);openSheet(privacySheet)}}>Review {sheetTitle[privacySheet]}</button>}
        </div>}
        {sheet==="words"&&(!validAvoid||!safeText(clean(prefs.notes)))&&<p role="status">Use up to 20 distinct phrases, separated by commas. Leave out links and private details.</p>}
        {sheet==="facts"&&issue==="facts"&&!privacy.blocked&&<p role="status">Check all required fields. Use short public search terms without links or private details.</p>}
      </>}
      </div>
      <div className={s.sheetDone}>
        {sheet!=="direction"&&<button type="button" className={s.text} onClick={dismiss}>{sheet==="review"?"Edit brief":sheet==="words"?"Cancel":"Back"}</button>}
        {sheet==="review"?<button className={s.pill+" "+s.primary} data-testid="naming-start" disabled={busy||!complete||!consent||!approval||!estimate.fits}
          aria-busy={busy} onClick={submit}>Explore names <Icon d={right}/></button>:
          <button type="button" className={s.primary+" "+s.pill}
            disabled={busy||(sheet==="words"&&(!validAvoid||!safeText(clean(prefs.notes))))||(sheet==="preferences"&&!validLang)}
            onClick={()=>{wordDraft.current=null;setSheet(null)}}>
            {sheet==="preferences"?"Save preferences":sheet==="words"?"Save notes":sheet==="facts"?"Keep changes":"Back to Naming"}
          </button>}
      </div>
    </dialog>
  </section>;
}

const messages:Record<string,string>={
  firecrawl_key_missing:"Naming research needs the Firecrawl server key. No alternative search provider was used. You can keep your existing name or try again once the key is configured.",
  ai_provider_key_missing:"The selected AI provider’s server key is missing. Ask the admin to configure it or select a provider. No alternative provider was used.",
  ai_settings_unavailable:"The saved AI provider settings could not be read. Your work is saved; try again when they are available.",
  model_price_unavailable:"This model’s spending limit could not be verified. Ask the admin to check the selected model’s settings before trying again.",
  naming_openai_unavailable:"OpenAI could not complete the request. Your earlier work is saved. No alternative provider was used.",
  naming_unavailable:"The selected AI provider could not complete the request. Your earlier work is saved. No alternative provider was used.",
  provider_timeout:"The selected AI provider timed out. No alternative provider was used. Your earlier work is saved.",
  research_incomplete:"We couldn’t verify enough sources to finish this round. Your interview and earlier names are saved.",
  providers_changed:"The research or model provider changed. Review the updated providers and give permission again before retrying.",
  insufficient_survivors:"Fewer than "+namingPlan.target+" names passed our checks. We’ve kept your earlier work. You can review the brief before trying a new round.",
  interrupted:"Research stopped before the round was complete. Your interview is saved.",
  launch_market_changed:"Use the launch market you confirmed, or correct it in Closing Review before searching.",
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
  privacy_conflict:"A private detail is still selected. Review your answers, terms and spellings before starting.",
  brief_required:"Confirm your offer, customers and difference in Closing Review. Include each of them here.",
  lead_offers_required:"Choose your lead products or services in Closing Review and include those answers here.",
  already_generated:"This brief already has a round. Use Explore more or Refine direction instead.",
  selection_locked:"You have already chosen a finalist. Reopen the selection to make changes.",
  invalid_preferences:"Open Shape the direction and check your choices and notes. Leave out links and private information.",
  invalid_language:"Check the spelling of the naming language.",
  stale_revision:"This review changed elsewhere. Check the latest saved version before continuing.",
  busy:"A naming step is still running. Check progress shortly.",
  unavailable:"Naming is currently unavailable for this interview.",
  generation_failed:"We couldn’t complete this research step. Check your progress before trying again.",
  research_budget_unverified:"We couldn’t confirm the budget for the name checks. Research hasn’t started. Review your brief and try again.",
  spend_limit:"The naming allowance has been reached. Your completed collections and recoverable candidates are saved below.",
  search_budget_exhausted:"This round used its search allowance. The strongest candidates so far are saved below with their remaining checks.",
  invalid_review:"Check your selection and try again.",
  interview_changed:"The interview changed. Close the studio and reopen it to see the current details."
};
function namingIssueMessage(code:string){
  const provider=/^naming_(openai|provider)_error_(\d{3})$/.exec(code);
  if(provider)return (provider[1]==="openai"?"OpenAI":"OpenRouter")+" rejected the request (HTTP "+provider[2]+"). No alternative provider was used. Your earlier work is saved.";
  return messages[code]??messages.generation_failed;
}

function Studio({endpoint,onClose,initial,startingView,previewResult,token,readOnly=false,adminLogoBriefHref,onLogo,standalone,sessionActions,suspended=false}:Props) {
  const studio=useRef<HTMLElement>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const [view,setView]=useState<NamingView|undefined>(initial??startingView);
  const [mode,setMode]=useState<NamingMode>(()=>view?.finalist?.mode??view?.progress?.mode??readDraft(view)?.mode??
    (!view?.rounds.open&&(view?.rounds.cultural||startingView?.language)?"cultural":"open"));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [toast,setToast]=useState("");
  const current=useRef<AbortController|null>(null);
  const reading=useRef(false);
  const [browse,setBrowse]=useState(false);
  const [intent,setIntent]=useState<Intent|undefined>(()=>readDraft(view)?.intent);
  const [historyIndex,setHistoryIndex]=useState(-1);
  const [records,setRecords]=useState(false);
  const [pending,setPending]=useState<{run:string;index:number;name:string}|null>(null);
  const [paused,setPaused]=useState(false);
  const [replayRun,setReplayRun]=useState<string|null>(null);

  const top=()=>requestAnimationFrame(()=>{
    studio.current?.scrollIntoView({block:"start"});
    studio.current?.querySelector("h1")?.focus({preventScroll:true});
    window.scrollTo(0,0);
  });
  const say=(text:string)=>{setToast(text);window.setTimeout(()=>setToast(""),2400)};
  const select=(m:NamingMode)=>{setMode(m);setError("");setIntent(undefined);setHistoryIndex(-1);top()};
  async function load(action?:NamingAction,poll=false) {
    if(reading.current&&action?.action==="cancel"){
      current.current?.abort();
      current.current=null;
    }
    if(current.current || (action&&readOnly)) return;
    if(initial) {
      if(action?.action==="start"&&previewResult&&view){
        setPaused(false);
        setView({...view,progress:{mode:action.mode,step:0,total:6,busy:true,evidence:view.evidence,language:action.language}});
        top();
        return;
      }
      if(action&&view) {
        setView(preview(view,action));
        if(action.action==="review") say("Preview updated");
        else {setBrowse(false);setIntent(undefined);setHistoryIndex(-1);setPending(null);top()}
      }
      return;
    }
    // Leave the editable brief mounted until the server accepts a new run.
    // A refused start must never discard the founder’s unsaved choices.
    if(action?.action==="start")setPaused(false);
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
      if(view?.draftScope&&next.draftScope!==view.draftScope&&!next.issue)keepDraft(view,undefined);
      const draft=readOnly?undefined:readDraft(next);
      if(!action&&!poll&&!view?.progress)setMode(next.finalist?.mode??(readOnly?undefined:next.progress?.mode)??draft?.mode??(next.rounds.open?"open":next.rounds.cultural?"cultural":next.language?"cultural":"open"));
      if(finished&&view?.progress)setMode(view.progress.mode);
      setView(next);
      if(action?.action==="review"&&view&&next.revision>view.revision)say("Saved");
      if((!poll&&action?.action!=="review")||finished) {
        setBrowse(false);setIntent(!action&&!next.progress?draft?.intent:undefined);setHistoryIndex(-1);setPending(null);top();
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
  // The isolated fixture route can replay one continuous job. No live view
  // supplies these props. Production advancement comes only from the server.
  useEffect(()=>{
    if(!initial||!previewResult||!view?.progress||paused||readOnly)return;
    const progress=view.progress;
    const timer=window.setTimeout(()=>{
      if(progress.step+1>=progress.total){setMode(previewResult.rounds.open?"open":"cultural");setView(previewResult);top()}
      else setView({...view,progress:{...progress,step:progress.step+1}});
    },1500);
    return ()=>window.clearTimeout(timer);
  },[initial,previewResult,view,paused,readOnly]);
  useEffect(()=>{
    if(suspended||!view?.progress||busy||readOnly||initial||error)return;
    const timer=window.setTimeout(()=>void load(undefined,true),2000);
    return ()=>window.clearTimeout(timer);
  },[suspended,view,busy,readOnly,initial,error]);
  useEffect(()=>{
    if(suspended)return;
    const resume=()=>{if(document.visibilityState==="visible"&&view?.progress&&!busy&&!readOnly&&!initial) void load(undefined,true)};
    document.addEventListener("visibilitychange",resume);
    return ()=>document.removeEventListener("visibilitychange",resume);
  },[suspended,view,busy,readOnly,initial]);
  useEffect(()=>{
    const trigger=document.activeElement;
    if(!initial&&!startingView)void load();
    top();
    return ()=>{
      current.current?.abort();current.current=null;reading.current=false;
      if(trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({preventScroll:true});
    };
  },[]);
  const pick=view?.finalist;
  const winner=pick&&view?.rounds[pick.mode];
  const finalist=pick&&winner?.ideas[pick.index];
  const complete=pick&&winner&&finalist&&!browse;
  const ownHeader=standalone||!!initial;
  const summary=finalist?.idea?.trim()||finalist?.meaning?.trim()||finalist?.why?.trim();
  const origin=finalist?.origin?.trim()||finalist?.story?.trim();
  const nameLength=Array.from(finalist?.name.normalize("NFC")??"").length;
  const old=view?.history?.[historyIndex];
  const active=complete?winner:old??view?.rounds[mode];
  const art=active?accentFor(active):"#22241e";
  const researching=!!view?.progress&&!readOnly&&!browse&&!complete;
  const transferRun=researching&&view?.progress?view.rounds[view.progress.mode]?.run:
    !error&&!view?.issue&&!view?.progress&&!browse&&!old&&!complete?active?.run:undefined;
  const locked=readOnly||!!pick||!!view?.progress;
  // Replay only the saved round in memory. Keep its focused name, collection
  // and shortlist mounted, with no new research or generation request.
  const replaying=!!replayRun&&replayRun===transferRun&&!researching&&!locked&&!busy;
  useEffect(()=>{
    if(!replayRun)return;
    if(!replaying){setReplayRun(null);return}
    const timer=window.setTimeout(()=>{setReplayRun(null);top()},1750);
    return ()=>window.clearTimeout(timer);
  },[replayRun,replaying]);
  const generation=!!view&&!locked&&!view.conflicts.length&&(initial?!Object.keys(view.rounds).length:view.canGenerate);
  const briefing=generation&&!active&&!researching&&!complete;
  const firstBrief=briefing&&!!view&&!Object.keys(view.rounds).length&&!view.history?.length;
  const close=()=>{current.current?.abort();onClose()};
  const opening=useSectionOpening("naming",firstBrief&&!!onLogo&&!initial&&!previewResult&&!readOnly&&!view?.issue&&!error);
  const chosen=pending && !locked && active?.run===pending.run && active.ideas[pending.index]?.name===pending.name
    ? active.ideas[pending.index] : null;
  const chosenDirection=view&&active?usableDirection(view,active):undefined;
  const title=chosenDirection?.split(" · ")[0];
  const showRecords=!!(records&&complete);
  // The result, shortlist and story start with their own content. Other
  // sets are available inside the existing research notes, without a toolbar.
  const alternative=mode==="cultural"?"open":"cultural";
  const other=view?.rounds[alternative];
  const otherNames=view&&<div className={s.cluster}>
    {(other||generation)&&<button type="button" className={s.link} disabled={busy}
      onClick={()=>select(alternative)}>{other?"View "+other.ideas[0].name+" and more":
        alternative==="open"?"Explore an open brief":"Explore a cultural brief"}</button>}
    {view.history?.map((past,i)=>i!==historyIndex&&<button type="button" key={past.run}
      className={s.link} disabled={busy} data-testid={"naming-earlier-"+i}
      onClick={()=>{setHistoryIndex(i);setIntent(undefined);top()}}>Earlier names · {past.ideas[0].name}</button>)}
  </div>;
  useEffect(()=>{
    const el=dialog.current;
    if(!el)return;
    if(chosen||showRecords){
      if(!el.open){
        el.showModal();
        el.querySelector<HTMLElement>("#naming-confirm-title")?.focus({preventScroll:true});
        el.querySelector("."+s.sheetBody)?.scrollTo?.(0,0);
      }
    }
    else if(el.open)el.close();
  },[chosen,showRecords]);
  const exportReview=view&&Object.keys(view.rounds).length>0&&<button type="button" data-testid="naming-export"
    className={s.export} aria-label="Export review" onClick={()=>download(view,readOnly)}>
    <Icon d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/><span>Export review</span>
  </button>;
  return <section ref={studio} hidden={suspended} style={{"--art":art} as CSSProperties} aria-label="IMPRINT naming"
    data-testid="naming-studio" data-client={!readOnly||undefined} data-standalone={ownHeader||undefined} className={s.studio}>
    <ResearchTransfer research={researching||replaying} run={replaying?undefined:transferRun} paused={paused} step={view?.progress?.step}/>
    {!suspended&&<nav className={s.nav} data-session={sessionActions?true:undefined} data-testid="naming-nav" aria-label="Naming">
      {ownHeader&&<div className="imprint-brand-lockup"><ImprintMark decorative/><span className="wordmark">imprint.</span></div>}
      {ownHeader&&!readOnly&&<div className={s.trail}>
        <span><Icon d={tick}/>Directions</span><i/><strong aria-current="step">Naming</strong><i/><span>Logo</span>
      </div>}
      <div className={s.navTools}>
        {readOnly&&exportReview}
        <button type="button" className={s.back} data-testid="naming-close" onClick={close}
          aria-label={readOnly?"Close review":"Back to Brand DNA"}>
          <Icon d={left}/><span>{readOnly?"Close review":"Back"}</span>
        </button>
        {!readOnly&&(sessionActions||exportReview)&&<HeaderActions stage="Naming">{exportReview}{sessionActions}</HeaderActions>}
      </div>
    </nav>}
    {opening.pending?opening.show&&<SectionTransition to="naming" onComplete={()=>{opening.complete();top()}}/>:
    <div className={s.wrap+(briefing?" "+s.briefWrap:complete?" "+s.winnerWrap:"")}>
      {!!error&&<div className={s.error} role="alert">{error}<button className={s.link} disabled={busy} onClick={()=>void load()}>Refresh</button></div>}
      {readOnly&&!!view?.costs?.length&&<section className={s.costs} data-testid="naming-costs">
        <h3>Naming research · Reported costs in USD</h3>
        {view.costs.map((cost,i)=><p key={i}>{cost.status} · GPT jobs {cost.models} · ${cost.modelUSD.toFixed(5)} · Search {cost.queries} · ${cost.searchUSD.toFixed(5)} · Reported total ${(cost.modelUSD+cost.searchUSD).toFixed(5)}
          {cost.unverified>0&&<strong> · {cost.unverified} unverified receipts. Actual spend may be higher.</strong>}</p>)}
      </section>}
      {!!view?.issue&&<div role="status" data-testid="naming-issue" className={s.issue}>{namingIssueMessage(view.issue)}</div>}
      {!!view?.recovery?.candidates.length&&<section className={s.issue} data-testid="naming-recovered-candidates" aria-label="Saved candidates">
        <h2>The strongest candidates so far</h2>
        <p>This round is unfinished. These candidates are saved for review; they have not been published as a completed collection or cleared for trademark use.</p>
        <ol>{view.recovery.candidates.map(candidate=><li key={candidate.name}>
          <strong>{candidate.name}</strong>{" — "}
          {candidate.stage==="reviewed"?"Critic "+candidate.critic?.mean.toFixed(1)+"/10; story and publication unfinished.":
            candidate.stage==="critic_pending"?"Preliminary searches completed; independent critic pending.":
              candidate.checksCompleted+" of "+candidate.checksRequired+" preliminary searches completed; checks pending."}
        </li>)}</ol>
      </section>}
      {!readOnly&&!initial&&!previewResult&&!view?.progress&&<KeepExistingName token={token} existingName={view?.existingName} onConfirmed={onLogo}/>}
      {!!view?.conflicts.length&&<div className={s.issue} role="alert">{messages.resolve_conflicts} {view.conflicts.join(" · ")}</div>}
      {!view?busy&&<p role="status" className={s.blank}>Opening your naming studio…</p>:
        complete?<section className={s.finished} data-testid="naming-complete">
          <div className={s.finish}>
            <div className={s.seal}><NamePlate key={winner.run+"-"+pick.index} round={winner} index={pick.index} direction={chosenDirection}/></div>
            <div className={s.verdict}>
              <div className={s.success}><span><Icon d={tick}/></span></div>
              <h1 tabIndex={-1} dir="auto"
                style={{"--name-scale":Math.min(19,155/Math.min(14,Math.max(1,nameLength)))+"cqi"} as CSSProperties}><bdi lang={winner.mode==="cultural"?culturalLang(winner.language):undefined}>{finalist.name}</bdi> it is.</h1>
              {finalist.quote&&<p>{quote(finalist.quote)}</p>}
              {!readOnly&&<><h2>Up next, your logo</h2>
                <p>We’ll use the name, its story{title?<> and the direction you chose, “{title}”</>:" and the brief you approved"}.</p>
                <button type="button" className={s.text} onClick={()=>setRecords(true)}>What goes into Logo <Icon d={right}/></button>
              </>}
              {readOnly&&<><p>{finalist.say}</p><p>{summary}</p></>}
              {readOnly && adminLogoBriefHref && !token && !initial && !previewResult && !view.progress &&
                winner.mode===pick.mode && winner.saved.includes(pick.index) && !winner.rejected?.includes(pick.index) &&
                <p><a className={s.link} data-testid="naming-admin-logo-brief" href={adminLogoBriefHref} target="_blank" rel="noreferrer">Open logo brief <span aria-hidden="true">↗</span></a></p>}
            </div>
            <IdentityComingSoonGate token={token} readOnly={readOnly} actionClass={s.nextLogo}
              onLogo={initial||previewResult?undefined:onLogo} fallback={<div className={s.row+" "+s.coming}>
                <div data-testid="naming-identity-context">
                  <h2>Logo, typography and colour</h2>
                  <p>{initial||previewResult?"This preview covers naming only.":readOnly?"This naming review is read-only.":"Identity details aren’t shown in this view."}</p>
                </div>
              </div>} />
            <div className={s.follow}>
              <button type="button" onClick={()=>{setMode(pick.mode);setBrowse(true);top()}}>Review names</button>
              {!readOnly&&<button type="button" data-testid="naming-reopen" disabled={busy} onClick={()=>void load({action:"reopen"})}>Change selection</button>}
            </div>
          </div>
          {readOnly&&<div className={s.context}>
            {origin&&origin!==summary&&<div>
              <h2 className={s.over}>Behind the name</h2>
              <p>{origin}</p>
            </div>}
            {finalist.quote?.trim()&&<div>
              <h2 className={s.over}>In conversation</h2>
              <blockquote>{quote(finalist.quote)}</blockquote>
            </div>}
          </div>}
          <p className={s.beforeLaunch}>Check spelling, trademarks and availability before launch.</p>
        </section>:researching?
          <ImprintResearchStage shared step={view.progress?.step??0} paused={paused}>
            <div className={s.cluster} style={{justifyContent:"center"}}>
              <button className={s.plain} data-testid="naming-pause-motion" onClick={()=>setPaused(v=>!v)}>{paused?"Resume motion":"Pause motion"}</button>
              <button className={s.link} disabled={busy&&!view.progress} data-testid="naming-cancel" onClick={()=>previewResult?onClose():void load({action:"cancel"})}>Stop this research</button>
            </div>
            {!busy&&Object.keys(view.rounds).length>0&&<button className={s.link} onClick={()=>{setBrowse(true);setMode(view.rounds.open?"open":"cultural")}}>View completed names</button>}
          </ImprintResearchStage>
          :<>
            {old&&<div className={s.row}>
              <span>Earlier round · Read only</span>
              <button type="button" className={s.link} data-testid="naming-latest"
                disabled={busy} onClick={()=>select(mode)}>Back to latest names</button>
              {!locked&&!initial&&<button className={s.pill+" "+s.primary} data-testid="naming-restore" disabled={busy}
                onClick={()=>{setMode(old.mode);void load({action:"restore",index:historyIndex})}}>Make this round current</button>}
            </div>}
            {active&&(!intent||!generation)?<>
              {replaying&&<ResearchReplay title={words(active.mode,active.language)} onSkip={()=>{setReplayRun(null);top()}}/>}
              <Round otherNames={otherNames} direction={usableDirection(view,active)} replaying={replaying} onReplay={transferRun&&!locked&&!paused?()=>{setReplayRun(transferRun);top()}:undefined}
                key={active.mode+"-"+historyIndex+"-"+active.run} r={active} readOnly={readOnly} send={action=>void load(action)}
                busy={busy} locked={locked||!!old} onChoose={index=>setPending({run:active.run,index,name:active.ideas[index].name})}>
                {browse&&<button type="button" className={s.link} onClick={()=>{
                  setBrowse(false);setIntent(undefined);setHistoryIndex(-1);top();
                }}>{pick?"View finalist":"Back to research"}</button>}
                {generation&&!old&&!replaying&&<section className={s.followup}>
                  <div className={s.over}>Still looking?</div>
                  <p>Explore fresh names with the same brief, or use your ratings to refine the direction.</p>
                  <div className={s.cluster}>
                    <button className={s.pill+" "+s.primary} disabled={busy} data-testid="naming-more" onClick={()=>{setIntent("more");top()}}>Explore more</button>
                    <button className={s.pill} disabled={busy} data-testid="naming-refine" onClick={()=>{setIntent("refine");top()}}>Refine direction</button>
                  </div>
                </section>}
              </Round>
            </>:generation?<>
              {(intent||other)&&<button type="button" className={s.link} disabled={busy}
                onClick={()=>select(intent?mode:alternative)}>← Back to names</button>}
              <Start key={(firstBrief?"first":mode)+"-"+view.revision+"-"+intent+"-"+view.providers?.grant} mode={mode} intent={intent} view={view} send={load} busy={busy}
                error={error} switchMode={firstBrief?setMode:undefined}/>
            </>:
                <p className={s.blank}>{readOnly?"Names will appear here when the client completes a naming round.":"Naming is unavailable right now. Your interview is saved."}</p>}
          </>}
      {!complete&&(readOnly||initial)&&<div data-testid="naming-journey" className={s.foot+" "+s.little}>{initial?"Preview · Export your review before leaving.":"Studio review · Read only"}</div>}
    </div>}
    <dialog ref={dialog} className={s.dialog+" "+s.editSheet} aria-labelledby="naming-confirm-title" onClose={()=>{setPending(null);setRecords(false)}}>
      {chosen&&<>
        <div className={s.row}>
          <h2 tabIndex={-1} id="naming-confirm-title">Choose <bdi lang={active?.mode==="cultural"?culturalLang(active.language):undefined}>{chosen.name}</bdi>?</h2>
          <button type="button" className={s.round} onClick={()=>setPending(null)} aria-label="Close"><Icon d="M5 5l14 14M19 5 5 19"/></button>
        </div>
        <div className={s.sheetBody}>
          <p>We’ll carry this spelling, pronunciation and story into Logo{title?" with your chosen direction":""}.</p>
          <dl className={s.summary}>
            <div><dt>How to say it</dt><dd>{chosen.say}</dd></div>
            <div><dt>The idea</dt><dd>{chosen.idea||chosen.meaning}</dd></div>
            <div><dt>Your direction</dt><dd>{title||"Your approved naming brief"}</dd></div>
          </dl>
          <small>Choosing a name won’t register it. Check trademarks and availability before you launch.</small>
          {error&&<p role="alert">{error}</p>}
        </div>
        <div className={s.sheetDone}>
          <button className={s.text} onClick={()=>setPending(null)}>Keep looking</button>
          <button className={s.pill+" "+s.primary} data-testid="naming-confirm" disabled={busy}
            onClick={()=>{if(chosen&&active&&pending) void load({action:"confirm",mode:active.mode,index:pending.index})}}>Confirm name</button>
        </div>
      </>}
      {showRecords&&finalist&&winner&&<>
        <div className={s.row}>
          <h2 tabIndex={-1} id="naming-confirm-title">Ready for Logo</h2>
          <button type="button" className={s.round} onClick={()=>setRecords(false)} aria-label="Close"><Icon d="M5 5l14 14M19 5 5 19"/></button>
        </div>
        <div className={s.sheetBody}>
          <dl className={s.summary}>
            <div><dt>Name</dt><dd>{finalist.name}</dd></div>
            <div><dt>Pronunciation</dt><dd>{finalist.say}</dd></div>
            <div><dt>Name story</dt><dd>{finalist.story}</dd></div>
            {chosenDirection&&<div><dt>Chosen direction</dt><dd>{chosenDirection}</dd></div>}
            {finalist.tone&&<div><dt>How it sounds</dt><dd>{finalist.tone}</dd></div>}
            {winner.evidence.map((line,i)=><div key={i}><dt>{line.split(" · ")[0]}</dt><dd>{line.split(" · ").slice(2).join(" · ")}</dd></div>)}
          </dl>
        </div>
        <div className={s.sheetDone}><button className={s.pill+" "+s.primary} onClick={()=>setRecords(false)}>Back to Naming</button></div>
      </>}
    </dialog>
    <div className={s.status} role="status">{toast}</div>
  </section>;
}

export default function NamingStudio(props:Props) {
  return <Studio key={props.endpoint} {...props}/>;
}
