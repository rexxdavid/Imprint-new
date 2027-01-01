"use client";

import {TestingFeedback} from "../TestingFeedback";

import {useEffect,useMemo,useRef,useState,type ComponentType} from "react";
import type {LogoProject,SymbolInput,SymbolStudy} from "../../src/lib/identity-engine/logo-contract";
import {filePart,sameChoice,type CaseRecord,type Change,type Choice,type MarkVersion} from "../../src/lib/identity-engine/logo-case";
import {markSvg} from "../../src/lib/identity-engine/mark-art";
import {ImprintResearchStage} from "../naming/ImprintResearchMotion";
import {wordmarkOptics} from "../../src/lib/identity-engine/logo-proof";
import {logoFormLabel} from "../../src/lib/identity-engine/logo-strategy";
import {SelectedSketch} from "./IdentitySpecimen";
import {NextArrow} from "./LogoIntroduction";
import ui from "./identity-specimen.module.css";
import s from "./symbol-workbench.module.css";

type Props={
  project:Omit<LogoProject,"sessionId">;token:string;record:CaseRecord;choice:Choice;
  change:Change;saving:boolean;failure:string;onContinue:()=>void;onBusyChange:(busy:boolean)=>void;
  Exports:ComponentType<{mark:MarkVersion;name:string;rules?:string}>;
};
type Preview={providerLabel?:string;providerScope?:string;input:SymbolInput;preview:string;ready:boolean};
const src=(art:MarkVersion["art"],ink="#20241d")=>"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(markSvg(art,ink));
async function post<T>(token:string,body:object,signal?:AbortSignal):Promise<T>{
  const reply=await fetch("/api/identity/logo/client",{method:"POST",credentials:"same-origin",
    headers:{"content-type":"application/json",...(token?{authorization:"Bearer "+token}:{})},
    cache:"no-store",redirect:"error",signal,body:JSON.stringify(body)});
  const result=await reply.json();
  if(!reply.ok||result.error)throw Error(result.message||"We couldn’t open your symbol study.");
  return result;
}
function Evidence({input}:{input:SymbolInput}){
  return <details className={s.details}>
    <summary>Brand DNA and story</summary>
    <ul>{input.facts.map(line=><li key={line}>{line}</li>)}</ul>
    {input.brief.meaning&&<p><b>Name story</b> · {input.brief.meaning}</p>}
    {input.brief.research&&<p><b>Creative research</b> · {input.brief.research}</p>}
    {input.brief.avoid&&<p><b>Avoid</b> · {input.brief.avoid}</p>}
    <p><b>Chosen direction</b> · {input.wordmark.idea} {input.wordmark.construction} {input.wordmark.feedback}</p>
    {input.wordmark.primary&&<p><b>{logoFormLabel(input.wordmark.primary.form)}</b> · {input.wordmark.primary.feature}</p>}
    {input.wordmark.optics&&<p>Selected artwork · {input.wordmark.optics.aspect}× as wide as tall · {Math.round(input.wordmark.optics.ink*100)}% ink · {Math.round(input.wordmark.optics.edgeVariation*100)}% edge variation</p>}
  </details>;
}
export default function SymbolWorkbench({record,project,token,choice,change,saving,failure,onContinue,onBusyChange,Exports}:Props){
  const {brief,core}=record;
  const {index,version}=choice,sketch=record.book[index][version],concept=record.study!.directions[index];
  const versions=record.marks[index]??[];
  const linked=core&&sameChoice(core,choice)?versions[core.mark]:undefined;
  const history=record.symbolStudies??[];
  const rounds=history.map((row,i)=>({row,i})).filter(({row})=>sameChoice(row.logo,choice));
  const [view,setView]=useState<"saved"|"research"|"compare">(linked&&!linked.component?"saved":rounds.length?"compare":"research");
  const [round,setRound]=useState(rounds.at(-1)?.i??0);
  const [direction,setDirection]=useState(0);
  const [checked,setChecked]=useState(false);
  const [reverse,setReverse]=useState(false);
  const [rules,setRules]=useState(core?.rules??"Keep the proportions and clear space. Use alone or beside the logo.");
  const [focus,setFocus]=useState("");
  const [preview,setPreview]=useState<Preview>();
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const board=useRef<HTMLDivElement>(null);
  const stale=record.source?.sourceRevision!==project.sourceRevision;
  const disabled=!!failure||saving||busy||stale;
  const request=useMemo(()=>({brief,publicTopic:record.publicTopic,sourceRevision:record.source?.sourceRevision,
    wordmark:{index,version,title:concept.title,idea:concept.idea,construction:concept.construction,feedback:sketch.feedback??""}}),
    [brief,record.publicTopic,record.source?.sourceRevision,index,version,concept,sketch.feedback]);
  const saved=view==="saved";
  const study=history[saved?linked?.origin?.study??-1:round];
  const idea=study?.directions[saved?linked?.origin?.direction??0:direction];
  const mark:MarkVersion|undefined=saved?linked:idea&&study?{
    kind:"symbol",art:idea.art,story:idea.story,construction:idea.construction,ink:"#20241d",
    origin:{logo:choice,study:round,direction},at:study.at,reason:idea.distinction,
  }:undefined;
  function show(next:typeof view){
    setView(next);setChecked(false);setError("");window.scrollTo(0,0);
  }
  useEffect(()=>{
    if(view!=="research"||stale)return;
    const controller=new AbortController();
    setPreview(undefined);
    async function prepare(){
      const strategy=concept.strategy;
      const crop=strategy ? await wordmarkOptics(sketch.image,sketch.crop).catch(()=>undefined) : undefined;
      if(controller.signal.aborted)return;
      const wordmark={...request.wordmark,
        ...(strategy?{primary:{form:strategy.form,technique:strategy.technique,feature:strategy.feature}}:{}),
        ...(crop?{optics:{aspect:crop.aspect,ink:crop.ink,edgeVariation:crop.roundness}}:{})};
      return post<Preview>(token,{action:"symbolBrief",...request,wordmark},controller.signal);
    }
    void prepare().then(data=>{
      if(!controller.signal.aborted)setPreview(data);
    }).catch(e=>{if(!controller.signal.aborted)setError(e.message||"Couldn’t load the symbol brief.");});
    return ()=>controller.abort();
  },[view,stale,request,token,sketch.image,sketch.crop,concept.strategy]);
  async function research(){
    if(!preview?.ready||lock.current||disabled)return;
    lock.current=true;onBusyChange(true);setBusy(true);setError("");window.scrollTo(0,0);
    try{
      if(!await change({},"Symbol research requested",concept.title+" · "+focus))return;
      const {study:result}=await post<{study:SymbolStudy}>(token,{...request,wordmark:preview.input.wordmark,action:"symbol",providerScope:preview.providerScope,
        requestId:crypto.randomUUID(),confirmed:true,preview:preview.preview,focus:focus.trim()});
      if(!result?.directions?.length)throw Error("No usable symbol came back. No automatic retry was made.");
      const study={...result,at:new Date().toISOString(),input:preview.input,focus:focus.trim(),logo:choice};
      await change({symbolStudies:[...history,study]},"Symbol research received",result.directions.map(d=>d.title).join(" · "));
      setFocus("");setRound(history.length);setDirection(0);show("compare");
    }catch(e){
      const message=e instanceof Error && !(e instanceof TypeError)?e.message:"Connection interrupted. This study may have been billed. No automatic retry was made.";
      setError(message);await change({},"Symbol research interrupted",message);
    }finally{lock.current=false;onBusyChange(false);setBusy(false);}
  }
  async function select(){
    if(disabled||!mark||!checked||!rules.trim()||lock.current)return;
    lock.current=true;
    try{
      const at=new Date().toISOString();
      if(await change({marks:{...record.marks,[index]:[...versions,{...mark,at}]},
        core:{...choice,mark:versions.length,at,rules:rules.trim()}},
        "Symbol selected for Core elements",idea?.title+" · "+rules.trim()))show("saved");
    }finally{lock.current=false;}
  }
  if(busy||view==="research"&&!preview&&!error&&!stale&&!failure)return <ImprintResearchStage context="mark"
    caption="Identity System / Symbol" title={busy?"Designing for "+brief.name:"Gathering your story"}
    detail={busy?"Exploring what makes your brand distinctive and drawing possible symbols.":"Bringing your Brand DNA and chosen logo together."}/>;
  const word=<SelectedSketch sketch={sketch} label={brief.name+" · "+concept.title}/>;
  const prefix=filePart(brief.name)+"-symbol-"+(saved?"v"+((core?.mark??0)+1):"study-"+(round+1)+"-"+(direction+1));
  return <section className={ui.stage} data-testid="client-mark">
    <div className={ui.split}>
      <div className={ui.proof}>
        {view==="research"?<>
          <div className={s.lettering}>{word}</div>
          <div className={s.caption}><span>Selected logo</span><b>{concept.title} · v{version+1}</b></div>
        </>:mark&&<>
          <div ref={board} className={s.board} data-reverse={reverse} tabIndex={-1}>
            <div className={s.caption}><span>{brief.name}</span>
              <button type="button" aria-pressed={reverse} onClick={()=>setReverse(!reverse)}>◐ Reverse</button></div>
            <img className={s.icon} alt={"Separate symbol for "+brief.name} src={src(mark.art,reverse?"#fffcf6":mark.ink)}/>
            <div className={s.sizes}>{[24,48,80].map(px=><span key={px}>
              <img width={px} height={px} alt="" src={src(mark.art,reverse?"#fffcf6":mark.ink)}/>{px}px</span>)}</div>
          </div>
          <div className={s.lockup}><img alt="" src={src(mark.art)}/>{word}</div>
          <div className={s.downloads}><Exports name={prefix} mark={mark} rules={saved?core?.rules:undefined}/></div>
        </>}
      </div>
      <div className={ui.controls}>
        {stale&&<p role="alert">Your brief has changed. Reopen the current project to continue.</p>}
        {(failure||error)&&<p role="alert">{failure||error}</p>}
        {view==="research"?<>
          <h1>A symbol for {brief.name}</h1>
          <p className={ui.description}>What should people recognise when the name is gone? We’ll use your story, your customers and the way you work to explore that question.</p>
          {preview&&<>
            <Evidence input={preview.input}/>
            <label className={s.focus}>What should we explore or avoid? <span>Optional</span>
              <textarea value={focus} maxLength={300} rows={3} onChange={e=>setFocus(e.target.value)}
                placeholder="A ritual, a detail customers notice, or something to change…"/></label>
            <p className={s.note}>Firecrawl searches the public terms “{preview.input.topic}”. {preview.providerLabel??"The selected provider"} receives your brief, Brand DNA, logo notes{preview.input.wordmark.optics?", local artwork measurements":""} and feedback. The original drawing stays on this device.</p>
            {!preview.ready&&<p role="status">New research is unavailable. Your current choices are safe.</p>}
            <button type="button" className={ui.next} data-testid="research-symbol" disabled={disabled||!preview.ready}
              onClick={()=>void research()}>Research my symbol <NextArrow/></button>
          </>}
        </>:mark&&<>
          <h1>{saved?idea?.title??"Your symbol":"Choose a symbol"}</h1>
          {!saved&&study&&<>
            <p className={ui.description}>See how each idea works on its own and with {brief.name}.</p>
            {study.directions.length<3&&<p role="status">Only {study.directions.length} usable {study.directions.length===1?"idea was":"ideas were"} returned. No retry was made.</p>}
            {rounds.length>1&&<label>Research round <select value={round} onChange={e=>{setRound(Number(e.target.value));setDirection(0);setChecked(false);}}>
              {rounds.map(({row,i},n)=><option key={i} value={i}>Study {n+1} · {row.directions[0].title}</option>)}</select></label>}
            <div className={ui.choices}>{study.directions.map((d,i)=><button type="button" className={ui.choice} key={i}
              data-testid="symbol-option" aria-pressed={direction===i} disabled={disabled} onClick={()=>{setDirection(i);setChecked(false);}}>
              <img alt="" width="38" height="38" src={src(d.art)}/><span>{d.title}</span><span aria-hidden="true" className={ui.pick}/></button>)}</div>
          </>}
          {!saved&&<button type="button" className={s.jump} onClick={()=>{
            board.current?.focus({preventScroll:true});board.current?.scrollIntoView({block:"start"});
          }}>View at small sizes ↑</button>}
          <p className={ui.description} aria-live="polite">{mark.story}</p>
          {idea&&study&&<>
            <details className={s.details}><summary>Why it fits {brief.name}</summary>
              <ul>{idea.anchors.map(a=><li key={a}>{a}</li>)}</ul>
              <p>{idea.construction}</p><p>{idea.distinction}</p>
              {study.focus&&<p>Client feedback · {study.focus}</p>}
              <p>Research reference · {idea.source}</p>
              {study.findings.map(f=><p key={f}>{f}</p>)}
              <ol>{study.sources.map(row=><li key={row.url}>{/^https?:\/\//i.test(row.url)?
                <a href={row.url} rel="noopener noreferrer" target="_blank">{row.title}</a>:row.title}</li>)}</ol>
            </details>
            <Evidence input={study.input}/>
            <TestingFeedback token={token} stage="identity" item={"Symbol · "+idea.title}
              version={[record.id,"symbol",mark.origin?.study??round,mark.origin?.direction??direction].join("-")}/>
          </>}
          {saved?<p className={ui.status} data-testid="mark-saved" role="status">Saved for Core elements in this study.</p>:<>
            <details className={s.details}><summary>Core elements usage</summary>
              <textarea aria-label="Mark usage rules" rows={3} value={rules} maxLength={500} onChange={e=>{setRules(e.target.value);setChecked(false);}}/></details>
            <label className={s.check}><input type="checkbox" data-testid="mark-check" checked={checked} onChange={e=>setChecked(e.target.checked)}/>
              This symbol fits my brand and works at small sizes.</label>
            {record.review&&<p>Changing the symbol will reopen your identity review.</p>}
            <button type="button" className={ui.next} data-testid="select-mark" disabled={!checked||disabled||!rules.trim()} onClick={()=>void select()}>
              {linked?"Replace saved mark":"Use this symbol"} <NextArrow/></button>
          </>}
        </>}
        <div className={s.actions}>
          <button type="button" className={saved?ui.next:s.text} data-testid="mark-to-type" disabled={disabled}
            onClick={onContinue}>{saved?"Continue to typography":linked?"Continue with saved mark":"Continue without a mark"} →</button>
          {linked&&!linked.component&&!saved&&<button type="button" className={s.text} disabled={saving} onClick={()=>show("saved")}>View saved mark</button>}
          {!!rounds.length&&view!=="compare"&&<button type="button" className={s.text} disabled={saving} onClick={()=>show("compare")}>Compare symbols</button>}
          {view!=="research"&&<button type="button" className={s.text} disabled={disabled} onClick={()=>show("research")}>Explore another idea</button>}
        </div>
      </div>
    </div>
  </section>;
}
