"use client";

import {TestingFeedback} from "./TestingFeedback";
import {journeyTabs} from "./journey-tabs";

import {useCallback,useEffect,useRef,useState,type ReactNode} from "react";
import {omittedNamingDetail} from "../src/lib/naming-terms";
import {publicQuery} from "../src/lib/strategy-topic";
import {safeNote,type Answers} from "../src/lib/strategy-questions";
import type {StrategyView} from "../src/lib/strategy";
import {directionIllustration} from "../src/lib/direction-illustration";
import {DirectionConcept} from "./DirectionConcept";
import {DirectionDrawing} from "./DirectionDrawing";
import {StudioResearch} from "./motion/StudioMotion";
import {ImprintMark} from "./ImprintMark";
import {AvaSphere} from "./AvaSphere";
import s from "./strategy.module.css";

type Props={token:string;interview:number;waiting:boolean;unfinished:boolean;children:ReactNode;
  onReview?:()=>void;notes?:string[];next?:"requested"|"optional"|"closed"};
export function Strategy({enabled,...props}:Props&{enabled?:boolean}){
  return enabled?<Pilot {...props}/>:<>{props.children}</>;
}

function Arrow({back=false}:{back?:boolean}){
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={back?"M20 12H4m7-7-7 7 7 7":"M4 12h16m-7-7 7 7-7 7"}/>
  </svg>;
}
function Tick(){
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5L20 6"/></svg>;
}

// Editorial stationery belongs to IMPRINT's navigation. The lettering comes from
// the direction titles. It is never passed on as an identity or a logo proposal.
function Paper({index,title}:{index:number;title:string}){
  const first=Array.from(title.trim())[0]?.toLocaleUpperCase();
  return <svg aria-hidden="true" viewBox="0 0 270 205" fill="none" stroke="#27291e" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.6">
    <ellipse cx="136" cy="182" rx="88" ry="7" fill="#27291e" stroke="none" opacity=".09"/>
    {index===0?<g transform="rotate(-10 137 105)">
      <rect x="59" y="32" width="143" height="146" rx="8" fill="#fb7549"/>
      <rect x="65" y="28" width="142" height="143" rx="8" fill="#fffbed"/>
      {[81,104,127,150,173,196].map(x=><path key={x} d={`M${x} 36q-1 -26 8 -20q5 2 3 11`}/>)}
      <text x="132" y="121" textAnchor="middle" fontFamily="Newsreader,Georgia,serif" fontSize="86" fill="#27291e" stroke="none">{first}</text>
      <path d="M95 131q40 -8 74 -3m-61 12q29 -5 48 -2"/>
      <g transform="rotate(37 193 123)"><path d="M183 61h21v103l-11 24-10-24Z" fill="#f9d467"/>
        <path d="M183 164h21l-11 24Z" fill="#fffbed"/><path d="m190 180 6 0-3 8Z" fill="#27291e"/>
        <rect x="183" y="50" width="21" height="24" rx="5" fill="#ffa59a"/><path d="M189 83v70"/></g>
    </g>:index===1?<g transform="rotate(5 137 100)">
      <path d="M32 53q57 -17 103 6 47 -25 105 -6l-3 118q-57 -11 -102 7 -45 -21 -100 -4Z" fill="#818ee8"/>
      <path d="M39 41q55 -13 96 15 45 -28 96 -15l-3 119q-47 -9 -93 12 -36 -22 -92 -12Z" fill="#fffbed"/>
      <path d="M135 56v116m-76-44q35 -6 60 9m-60 4q35 -5 60 8"/>
      <text x="85" y="111" textAnchor="middle" fontFamily="Newsreader,Georgia,serif" fontSize="66" fill="#27291e" stroke="none">{first}</text>
      <path d="M153 75q33 -13 60 -12m-60 26q33 -13 60 -12m-60 26q33 -13 60 -12m-60 26q33 -13 60 -12m-60 26q16 -6 32 -8"/>
      <path d="M180 35q8-2 22-2l-1 39-11-7-10 11Z" fill="#fb7549"/>
    </g>:<g transform="rotate(-7 130 110)">
      <path d="M40 96l91-75 92 75v76H40Z" fill="#bcd76c"/>
      <rect x="65" y="32" width="137" height="128" rx="6" fill="#fffbed"/>
      <text x="133" y="109" textAnchor="middle" fontFamily="Newsreader,Georgia,serif" fontSize="84" fill="#27291e" stroke="none">{first}</text>
      <path d="M40 92l91 48 92-48v84H40Z" fill="#f9d467"/>
      <path d="m40 176 79-43q13-8 26 0l78 43" fill="#f9d467"/>
      <circle cx="132" cy="134" r="16" fill="#fb7549"/><path d="m126 134 4 4 8-9" stroke="#fffbed"/>
    </g>}
    <path d="m44 62-14-5m18-5-9-12m10 32-13 3M218 24q0 17 15 18q-14 2-15 18-1-16-15-18 14-2 15-18Z" fill="#fffbed"/>
  </svg>;
}

function highlights(lines:string[]){
  return lines.map(line=>{
    const [label,kind,...rest]=line.split(" · ");
    return {label,kind,body:rest.join(" · ")};
  }).filter(x=>x.body);
}

const promptsByField:Record<keyof Answers,[string,string,string]>={
  offer:["What can I buy or book with you?","Just tell me what’s included.","They get one main product and help choosing the right one."],
  audience:["Who are you making this for?","Sometimes people buy for someone else. Tell me who buys it and who uses it.","The person buying it is also the one who will use it."],
  channels:["How would someone get it from you?","Tell me where they would place an order or find you.","They can order directly from us on our website."],
  need:["What feels like hard work for them now?","Think about the last time someone needed your help.","It takes too long to compare the options and decide."],
  difference:["What would make someone come back to you?","A little detail about the experience can say a lot.","We help them choose and follow up after their first order."],
  launch:["Where can your first customers find you?","You can name a country, a town or just say online.","We’re starting online only."],
  feeling:["How would you like people to feel afterwards?","Imagine what they would say to a friend.","I want them to feel understood and confident about their choice."],
};

function Pilot({token,interview,waiting,unfinished,children,notes,next,onReview}:Props){
  const [view,setView]=useState<StrategyView>();
  const [category,setCategory]=useState(""),[region,setRegion]=useState("");
  const [answers,setAnswers]=useState<Answers>({});
  const [notice,setNotice]=useState("");
  const searchRegion=omittedNamingDetail(region,"market")?"":region.trim();
  const scope=publicQuery(category,searchRegion);
  const [step,setStep]=useState(0),[reword,setReword]=useState(false);
  const [undo,setUndo]=useState<string>();
  const [startNotes,setStartNotes]=useState(false);
  const [market,setMarket]=useState(false);
  const [busy,setBusy]=useState(false), [error,setError]=useState(false);
  const [index,setIndex]=useState(0);
  const [returned,setReturned]=useState(false);
  const [played,setPlayed]=useState(false);
  const [sheet,setSheet]=useState<"none"|"notes"|"dna"|"change"|null>(null);
  const pending=useRef<AbortController|null>(null);
  const saved=useRef<string[]>([]);
  const dialog=useRef<HTMLDialogElement>(null), details=useRef<HTMLDialogElement>(null);
  const pane=useRef<HTMLDivElement>(null),tabs=useRef<(HTMLButtonElement|null)[]>([]);
  const level=useRef(0);
  const load=useCallback(async(input?:Record<string,unknown>)=>{
    if(pending.current)return;
    const c=new AbortController();
    pending.current=c;
    setBusy(true);
    setError(false);setNotice("");
    try{
      const headers:Record<string,string>={};
      if(token)headers.authorization="Bearer "+token;
      if(input)headers["content-type"]="application/json";
      const r=await fetch("/api/strategy",{method:input?"POST":"GET",cache:"no-store",credentials:"same-origin",redirect:"error",headers,
        signal:AbortSignal.any([c.signal,AbortSignal.timeout(12_000)]),body:input?JSON.stringify(input):undefined});
      if(r.status===400){
        const {error:reason}=await r.json();
        if(c.signal.aborted)return;
        if(reason==="launch_market_changed"){setNotice("Leave the location blank or use your confirmed launch market. You can change it in your answers.");return;}
        if(reason==="private_topic"){setNotice("Keep names and private details out of your search. A general product or service is enough.");return;}
        if(reason==="invalid_notes"){setNotice("Check that each answer adds a different detail. Leave out names, links and private information.");return;}
      }
      if(!r.ok)throw Error();
      const response:StrategyView=await r.json();
      if(response.status!=="off"&&response.interview!==interview)throw Error();
      if(c.signal.aborted)return;
      if(response.status==="ready"||response.status==="failed"&&response.canRetryResearch){setCategory(response.category??"");setRegion(response.market??"");}
      if(response.status!=="clarify"&&response.status!=="ready")setAnswers({});
      if(response.status!=="off"&&response.facts.length)saved.current=response.facts;
      if(response.status!=="clarify"&&response.status!=="ready"&&response.status!=="failed"){
        setStep(0);setStartNotes(false);setUndo(undefined);setReword(false);
      }
      setView(response);
    }catch{if(!c.signal.aborted)setError(true);}
    finally{if(pending.current===c){pending.current=null;setBusy(false);}}
  },[token,interview]);
  useEffect(()=>{
    void load();
    return ()=>{pending.current?.abort();pending.current=null;};
  },[load]);
  const work=view?.status==="research"||view?.status==="creating";
  const stage=view?.status;
  const show=!!view&&stage!=="off"&&stage!=="skipped"&&!returned&&!(stage==="ready"&&unfinished)&&!error;
  const intro=show&&stage==="review"&&!played;
  useEffect(()=>{
    if(!work||busy||error)return;
    const timer=window.setTimeout(()=>void load(),1800);
    return ()=>clearTimeout(timer);
  // A fast response may batch both busy updates. Re-arm on each fresh study snapshot.
  },[view,work,busy,error,load]);
  useEffect(()=>{
    const el=dialog.current;
    if(show&&el){el.showModal();return ()=>el.close();}
  },[show]);
  useEffect(()=>{
    if(!show)return;
    pane.current?.scrollTo(0,0);
    pane.current?.focus({preventScroll:true});
    if(!intro)return;
    const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
    const skip=()=>{if(reduced.matches)setPlayed(true);};
    skip();
    const timer=window.setTimeout(()=>setPlayed(true),1650);
    reduced.addEventListener("change",skip);
    return ()=>{clearTimeout(timer);reduced.removeEventListener("change",skip);};
  },[stage,intro,show,step,startNotes]);
  useEffect(()=>{
    const el=details.current;
    if(!sheet||!el||!show)return;
    el.showModal();
    return ()=>el.close();
  },[sheet,show]);
  if(error)return <section className={s.wrap}><p role="alert">We couldn’t confirm the latest update. Check your saved progress before continuing.</p>
    <button type="button" disabled={busy} onClick={()=>void load()}>Check progress</button></section>;
  if(!view)return <p role="status">Checking your saved direction…</p>;
  if(view.status==="off"||view.status==="skipped")return <>{children}</>;
  const retry=stage==="failed"&&view.canRetryResearch;
  const research=(stage==="ready"||retry)&&!!view.canResearch&&market;
  const clarifying=stage==="clarify";
  const selected=stage==="selected";
  const active=selected?view.index!:index;
  const item=view.directions[active];
  const leave=()=>{
    setSheet(null);
    if(onReview&&stage==="ready"){onReview();return;}
    setReturned(true);
  };
  if(!show)return <section className={s.wrap}>
    {unfinished&&stage==="ready"?<p>Finish or skip the questions above to see three ways to tell your story.</p>:
    <button type="button" onClick={()=>setReturned(false)}>{selected?"View your direction":work?"Check research":"Continue to directions"} <Arrow/></button>}
    {selected&&children}
  </section>;
  const submit=(fields:Record<string,unknown>)=>void load({interview,revision:view.revision,...fields});
  const blocked=busy||waiting;
  const prompts=view.questions??[];
  const responseNotes=Object.fromEntries(prompts.map(({field})=>[field,(answers[field]??"").trim().normalize("NFC")]));
  const validAnswers=Object.values(responseNotes).every(text=>(clarifying&&!text)||safeNote(text));
  const q=prompts[step], last=step===prompts.length-1;
  const asking=!!q&&(clarifying||startNotes);
  const changeStep=(i:number)=>{if(q&&i<step&&undo!==undefined&&responseNotes[q.field]===promptsByField[q.field][2])setAnswers({...answers,[q.field]:undo});setStep(i);setReword(false);setNotice("");setUndo(undefined)};
  const endQuestions=()=>{changeStep(0);setStartNotes(false);if(clarifying)leave()};
  const answer=(value:string)=>{if(q){setNotice("");setAnswers({...answers,[q.field]:value})}};
  const advance=(pass=false)=>{
    if(!q||blocked)return;
    if(pass)answer("");
    if(!last)return changeStep(step+1);
    const result=pass?{...responseNotes,[q.field]:""}:responseNotes;
    if(clarifying)submit({action:"clarify",answers:result,confirm:true});
    else submit({action:"answers",answers:result});
  };
  const example=promptsByField[q?.field??"offer"];
  const untouched=q&&undo!==undefined&&responseNotes[q.field]===example[2].trim().normalize("NFC");
  const invalid=q&&!!responseNotes[q.field]&&!safeNote(responseNotes[q.field]);
  const question=asking&&<section className={s.quick} key={q.field}>
    <div className={s.sphere}><AvaSphere phase="idle" level={level}/></div>
    <span className={s.status}>Ava · {last?"One last detail":"Quick check"}</span>
    <h1 aria-live="polite">{reword?example[0]:q.question}</h1>
    <p>{example[1]}</p>
    <div className={s.composer}>
      <textarea aria-label="Your answer" maxLength={160} rows={3} autoComplete="off" value={answers[q.field]??""}
        placeholder="Write as much or as little as you like…" disabled={blocked} onChange={e=>answer(e.target.value)}/>
      <div className={s.composeFoot}>
        <button type="button" disabled={blocked} onClick={()=>{setUndo(undo??answers[q.field]??"");answer(example[2])}}>
          <span className={s.badge} aria-hidden="true">i.</span>Fill with Ava</button>
        {undo!==undefined&&<button type="button" disabled={blocked} onClick={()=>{answer(undo);setUndo(undefined)}}>Undo</button>}
        <button type="button" onClick={()=>setReword(!reword)}>{reword?"Original question":"Ask another way"}</button>
      </div>
    </div>
    <small role="status">{notice||(invalid?"Give a short answer without contact details or private information.":
      untouched?"Change the example to match your business before you continue.":undo!==undefined?"Check your answer before you continue.":"Fill with Ava adds an editable example.")}</small>
    {clarifying&&<button type="button" onClick={()=>setSheet("notes")}>Your answers and sources <Arrow/></button>}
  </section>;
  const facts=highlights(saved.current.length?saved.current:notes??[]);
  const notesList=<dl>{facts.map(({label,kind,body},i)=><div key={i}><dt>{label}{kind!=="Direct"?" · "+kind:""}</dt><dd>{body}</dd></div>)}</dl>;
  const find=(...names:string[])=>facts.slice().reverse().find(f=>f.kind==="Note"&&names.includes(f.label))??
    facts.find(f=>names.includes(f.label));
  const dna=(item?<dl>
    {([
      ["What you offer",find("Offer","Business")],
      ["Who it’s for",find("Customers")],
      ["What you stand for",find("What the brand stands for")],
      ["What comes first",{body:item.idea,kind:selected?"Selected":"Proposal"}],
      ["Why they’d pick you",find("Why people should pick it","What's missing for customers")],
      ["How you’d sound",find("Personality","How people should feel")],
      ["Where they’d find you",find("Where customers buy","Where it starts")]
    ] as const).map(([label,value])=>value&&<div key={label}>
      <dt>{label}</dt><dd>{value.kind==="Direct"?"":value.kind+" · "}{value.body}</dd></div>)}
    {facts.length<2&&<div><dt>The market</dt><dd>{view.scope}</dd></div>}
    {item.vision&&item.mission&&<>
      <div><dt>Vision</dt><dd>{item.vision}</dd></div>
      <div><dt>Mission</dt><dd>{item.mission}</dd></div>
    </>}
  </dl>:null);
  const tryTab=(n:number)=>{
    tabs.current[n]?.focus({preventScroll:true});
    setIndex(n);pane.current?.scrollTo(0,0);
  };
  const offer=find("Offer","Business")?.body??"";
  const illustration=(i:number)=>{
    const direction=view.directions[i];
    const story=view.sources.length?direction.example:direction.idea;
    const subject=directionIllustration(offer,story);
    return subject?<DirectionDrawing subject={subject}/>:
      <DirectionConcept offer={offer} title={direction.title} index={i}><Paper index={i} title={direction.title}/></DirectionConcept>;
  };
  const picture=(i:number)=><div className={s.picture} data-card={i}>{illustration(i)}</div>;
  return <dialog ref={dialog} aria-label="Your brand directions" className={s.frame} onCancel={event=>{
    event.preventDefault();
    if(intro)setPlayed(true);else leave();
  }}>
    <div className={s.top}>
      <div className={s.mark}><ImprintMark decorative/>imprint.</div>
      <div className={s.trail}><span><Tick/> Your brand</span><i/><span><Tick/> Meet Ava</span><i/><strong aria-current="step">Directions</strong></div>
      <button type="button" onClick={leave}><Arrow back/>Back</button>
    </div>
    {stage==="review"&&!intro&&<div className={s.tabs} data-journey-tabs="choices" role="tablist" aria-label="Three directions">
      {journeyTabs(view.directions,{numbered:true}).map(({number,label,props},i)=><button key={i} role="tab" id={"direction-"+i} type="button" {...props} aria-controls="direction-story"
        ref={node=>{tabs.current[i]=node;}} disabled={blocked} aria-selected={i===index} tabIndex={index===i?0:-1}
        onClick={()=>tryTab(i)} onKeyDown={event=>{
          const n=({ArrowLeft:(i+2)%3,ArrowRight:(i+1)%3,Home:0,End:2} as Record<string,number>)[event.key];
          if(n!==undefined){event.preventDefault();tryTab(n);}
        }}><small>{number}</small><span>{label}</span></button>)}
    </div>}
    <div ref={pane} tabIndex={-1} className={s.pane}>
      {work?<div className={s.work}><StudioResearch entrance="foundation" brandName={stage==="research"?"Market research":"Your directions"} title={stage==="research"?"Reviewing your answers":"Finding your direction"}
        status={stage==="research"?"What else can your customers choose today?":"Turning your answers into three ways to present your brand."}/></div>:
      intro?<div className={s.bridge} data-phase="intro">
        <div className={s.fan}>{view.directions.map((_,i)=><div key={i} data-card={i}>{illustration(i)}</div>)}</div>
        <h1>Three ways to tell your story.</h1>
      </div>:
      asking?question:
      (stage==="failed"&&!retry)||clarifying?<div className={s.bridge}><h1>Let’s get back to your direction.</h1>
        <p>{view.canUseAnswers?"We couldn’t finish the research. We can still explore three directions from your answers, without another search.":"We need a little more to work with. Review your answers with Ava."}</p></div>:
      stage==="ready"||retry?<section className={s.recap}>
        <div>
          <div className={s.sphere}><AvaSphere phase="idle" level={level}/></div>
          <h1>{retry?"Let’s try that again.":!research&&prompts.length?"A few details will help.":"Thanks, I’ve got it."}</h1>
          {retry&&<p>Research didn’t finish. You can start a fresh search or use just your answers.</p>}
          <p>{research?"I’ll compare what similar businesses offer and show you three directions"+(view.includePurpose?", each with a vision and mission.":"."):
            !view.canUseAnswers?"There isn’t enough detail for three distinct options. Review your answers with Ava.":
            prompts.length?"Tell me a little more so I can compare three directions using just your answers.":
            "I’ll use your answers to show you three ways to tell your story."}</p>
          {!research&&notice&&<p role="alert">{notice}</p>}
        </div>
        <div className={s.notes}>
          {view.canResearch&&<h2>How should I research?</h2>}
          {view.canResearch&&<label className={s.toggle}>
            <input type="checkbox" checked={market} disabled={blocked} onChange={e=>{setNotice("");setMarket(e.target.checked)}}/>
            Use public market research
          </label>}
          {!view.canResearch&&<><h2>From your answers</h2>{notesList}</>}
          {research&&<>
            <label className={s.field}>Product or service<input value={category} maxLength={55} autoComplete="off" placeholder="e.g. Tent repair"
              onChange={e=>{setNotice("");setCategory(e.target.value)}} disabled={blocked}/></label>
            <label className={s.field}>City or region (optional)<input value={region} maxLength={35} autoComplete="off" placeholder="Leave blank for a broader search"
              onChange={e=>{setNotice("");setRegion(e.target.value)}} disabled={blocked}/></label>
            {scope?<p className={s.note}>Public search for <strong>“{scope}”</strong>{!searchRegion&&" without a location filter"}</p>:
              <p className={s.note}>Enter a general product or service. If you’re online or still deciding where to launch, leave the location blank.</p>}
            {notice&&<p role="alert">{notice}</p>}
            <p className={s.note}>Leave out names and private details. Firecrawl searches only the terms shown here. The selected AI provider uses your notes and the findings to develop three directions.</p>
          </>}
        </div>

      </section>:
      selected?<section className={s.result}>{picture(active)}
        <div><h1>Your direction is set.</h1>
          <p>You chose <strong>“{item.title}”</strong>.</p><p>{item.idea}</p>
          {view.canReopen&&<button type="button" disabled={blocked} onClick={()=>setSheet("change")}>Change direction <Arrow/></button>}
          {next==="requested"&&<><h3>Up next, naming</h3><p>We’ll explore names that fit the people and the idea you chose.</p></>}
          {next==="optional"&&<><h3>Up next, your name</h3><p>Keep your name or explore alternatives with this direction in mind.</p></>}
          {next==="closed"&&<><h3>Up next, your identity</h3><p>We’ll keep your choices and use this direction to guide the design.</p></>}
        </div>
      </section>:
      <section className={s.option} key={active} role="tabpanel" id="direction-story" aria-labelledby={"direction-"+active}>
        <div>{picture(active)}<h1>{item.title}</h1><p>{view.sources.length?item.example:item.idea}</p><p className={s.fit}>{item.difference}</p><TestingFeedback token={token} stage="strategy" item={item.title} version={interview+"."+view.revision+"."+active}/></div>
        <div className={s.meaning}>
          <div className={s.dnaTitle}><h2>Brand DNA</h2><button type="button" onClick={()=>setSheet("notes")}>What it’s based on <Arrow/></button></div>
          {dna}
        </div>
      </section>}
    </div>
    {!work&&!intro&&<div className={s.actions} data-phase={stage}>
      {asking?<><button type="button" disabled={blocked} onClick={()=>step?changeStep(step-1):endQuestions()}><Arrow back/>Back</button>
          {clarifying&&<button type="button" disabled={blocked||!view.canResearch} onClick={()=>advance(true)}>Leave open</button>}
          <button type="button" className={s.primary} disabled={blocked||!responseNotes[q.field]||invalid||untouched||(last&&!validAnswers)||(clarifying&&!view.canResearch)}
            onClick={()=>advance()}>{last?"See directions":"Next question"} <Arrow/></button></>:
        stage==="ready"||stage==="failed"||clarifying?<><button type="button" disabled={blocked} onClick={leave}>Review my answers</button>
          {(research||view.canUseAnswers)&&<button type="button" className={s.primary} disabled={blocked||(research&&!scope)}
          onClick={()=>research?submit({action:"research",category,market:searchRegion,scope,consent:true}):prompts.length?setStartNotes(true):submit({action:"answers",answers:responseNotes})}>
          {research?(retry?"Try research again":"Start research"):prompts.length?"Answer with Ava":"Use my answers"} <Arrow/></button>}</>:
        selected?<><button type="button" onClick={()=>setSheet("dna")}>View Brand DNA</button>
          <div className={s.onward}>{children}</div></>:
        <><button type="button" disabled={blocked} onClick={()=>setSheet("none")}>None feel right</button>
          <button className={s.primary} type="button" disabled={blocked} onClick={()=>submit({action:"choose",index})}>Choose 0{index+1} <Arrow/></button></>}
    </div>}
    {sheet&&<dialog className={s.sheet} ref={details} aria-labelledby="direction-notes-title" onCancel={event=>{event.preventDefault();setSheet(null);}}>
      <h2 id="direction-notes-title">{sheet==="change"?"Compare your directions again?":sheet==="none"?"None feel right?":sheet==="notes"?(asking?"Your answers and sources":"Behind this direction"):item.title}</h2>
      {sheet==="change"?<><p>Your research and answers will stay saved. Choose again before continuing to the next step.</p>
        <button type="button" disabled={blocked} onClick={()=>{setSheet(null);setIndex(active);setPlayed(true);submit({action:"reopen"})}}>Compare again <Arrow/></button></>:
      sheet==="none"?<><p>Review what you told Ava or take another look at the three directions.</p>
        <button type="button" onClick={leave}>Review my answers <Arrow/></button></>:
        <>{sheet==="dna"?dna:notesList}
          {view.scope?<><h3>What we looked up</h3><p>{view.scope}</p></>:item?<><h3>From your interview</h3><p>{item.example}</p></>:null}
          {view.sources.map(a=><a key={a.url} href={a.url} target="_blank" rel="noreferrer noopener">{a.title} ↗</a>)}
        </>}
      <button type="button" className={s.primary} onClick={()=>setSheet(null)}>{sheet==="change"?"Keep my choice":sheet==="dna"||asking?"Close":"Back to the story"}</button>
    </dialog>}
  </dialog>;
}

