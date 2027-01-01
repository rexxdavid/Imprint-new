"use client";

import {TestingFeedback} from "../TestingFeedback";

import {useEffect,useRef,useState} from "react";
import {originalType,originalPalette,matchesType,matchesColours} from "../../src/lib/identity-engine/protected-style";
import {currentLogoColour,currentProduction,sameChoice,type CaseRecord,type Choice,type Change} from "../../src/lib/identity-engine/logo-case";
import type {PaletteStudy} from "../../src/lib/identity-engine/palette-study";
import type {LogoProject} from "../../src/lib/identity-engine/logo-contract";
import {typeSampleText} from "../../src/lib/identity-engine/type-specimens";
import {surfaceKey} from "../../src/lib/studio-live/entry";
import {StudioEntry} from "../studio-live/StudioJourney";
import {StudioOpening} from "../motion/StudioMotion";
import {StudioIdentityHeader as LogoHeader, StudioInkOpening, useApprovedLogoMotion} from "../motion/StudioInk";
import {NextArrow} from "./LogoIntroduction";
import ClientTypography from "./ClientTypography";
import ClientLogoColour from "./ClientLogoColour";
import ClientProduction from "./ClientProduction";
import SavedIdentity from "./SavedIdentity";
import StudySubmission from "./StudySubmission";
import ClientPalette from "./ClientPalette";
import {IdentitySpread,Preference} from "./IdentitySpread";
import {ApplicationPreview} from "./IdentityApplication";
import spread from "./identity-spread.module.css";
import SectionTransition from "./SectionTransition";
import s from "./study-journey.module.css";
import ui from "./identity-specimen.module.css";

type Props={
  studioToken?:string;
  record:CaseRecord;choice:Choice;change:Change;saving:boolean;failure:string;
  project:Omit<LogoProject,"sessionId">;back:()=>void;onMark?:()=>void;
};
type Step="type"|"to-colour"|"colour"|"to-logo-colour"|"logo-colour"|"to-production"|"production"|"to-review"|"review";

export default function StudyJourney(props:Props){
  const {record,choice}=props;
  // New drawings get a fresh preview. Saving a preference for this version
  // leaves its specimen, editable copy and research exactly where they are.
  return <Journey key={[record.id,choice.index,choice.version].join("/")} {...props}/>;
}

function Journey(props:Props){
  const {record,choice,change,saving,failure,project,back,onMark}=props;
  const [step,setStep]=useState<Step>("type");
  const [ready,setReady]=useState(false);
  const [savedReview,setSavedReview]=useState(false);
  const [line,setLine]=useState(()=>{
    const {brief}=record;
    const sentence=brief.positioning.split(/\s+·\s+/).map(s=>s.trim()).find(s=>s.length<=44&&/[.!?。！？]$/.test(s));
    return sentence&&sentence!==typeSampleText(brief,record.study!.directions[choice.index])?sentence:brief.name;
  });
  const [reviewType,setReviewType]=useState(false);
  function go(next:Step){
    if(next===step)return;
    window.scrollTo(0,0);
    setReady(false);
    setReviewType(step==="review"&&next==="type");
    setStep(next);
  }
  const type=sameChoice(record.typography?.logo,choice)?record.typography:undefined;
  const palette=type&&record.palette&&record.palette.typeAt===type.at&&sameChoice(record.palette.logo,choice)?record.palette:undefined;
  const name=record.brief.name;
  const rules=record.source?.styleEvidence;
  const stale=record.source?.sourceRevision!==project.sourceRevision;
  const protectedType=[rules?.typeLock,project.styleEvidence?.typeLock].some(lock=>lock&&lock!=="open");
  const protectedColour=[rules?.colourLock,project.styleEvidence?.colourLock].some(lock=>lock&&lock!=="open");
  const keptType=originalType(rules);
  const keptPalette=originalPalette(rules);
  const typeOK=!protectedType||!!(keptType&&type&&matchesType(rules,type)&&matchesType(project.styleEvidence,type));
  const paletteOK=!protectedColour||!!(keptPalette&&palette&&matchesColours(rules,palette.roles)&&matchesColours(project.styleEvidence,palette.roles));
  const {approved,pending}=useApprovedLogoMotion(record,choice,!stale&&typeOK&&paletteOK);
  const review=step==="review"||step==="to-review";
  const onType=step==="type";
  const onLogoColour=step==="logo-colour"||step==="to-logo-colour";
  const treatment=currentLogoColour(record);
  const onProduction=step==="production"||step==="to-production";
  const proof=currentProduction(record);
  const transitioning=step==="to-production"||step==="to-colour"||step==="to-review"||step==="to-logo-colour";
  const canNavigate=!transitioning&&!stale&&!saving&&!failure;
  const canAdvance=canNavigate&&ready&&typeOK&&(onType||paletteOK);
  const returnToReview=reviewType&&onType&&canNavigate&&typeOK&&paletteOK&&proof&&treatment&&palette?()=>go("review"):undefined;
  const header=<LogoHeader disabled={saving} transitioning={transitioning} toLogos={onType&&!returnToReview} stage={onType?"type":review?"review":onProduction?"production":"colour"}
    onLogos={back} markLabel={record.brief.secondary==="monogram"?"Monogram":"Symbol"} includeMark={!!onMark && (!!record.core || (!!record.brief.secondary && record.brief.secondary!=="none"))} onMark={canNavigate?onMark:undefined}
    onType={!onType&&canNavigate?()=>go("type"):undefined}
    onColour={(canAdvance&&onType&&type)||(canNavigate&&(step==="review"||step==="production")&&type)?()=>go(onType?"to-colour":"colour"):undefined}
    onProduction={canNavigate&&step==="review"&&proof?()=>go("production"):undefined}
    onReview={step==="production"&&canAdvance&&palette&&treatment&&proof?()=>go("to-review"):returnToReview}
    destination={onType?undefined:review?"production":onProduction?"logo-colour":onLogoColour?"palette":"type"}
    back={onType?returnToReview??back:()=>go(review?"production":onProduction?"logo-colour":onLogoColour?"colour":"type")}/>;
  if(!stale&&protectedType&&onType&&keptType&&matchesType(project.styleEvidence,keptType)){
    const {display,body}=keptType;
    return <>{header}<section className={s.retain} aria-label="Confirm typography">
      <small>Typography · {rules?.typeLock==="refine"?"Keep the families and review the hierarchy":"Keep existing"}</small>
      <h1 style={{fontFamily:display}}>{name}</h1>
      <p style={{fontFamily:body}}>{line}</p><p>{display} for headings · {body} for text</p>
      <p>Confirm the original typefaces before continuing. We won’t substitute a different family.</p>
      {failure&&<p role="alert">{failure}</p>}
      <button disabled={saving||!!failure} onClick={async()=>{
        if(typeOK||await props.change({typography:{...keptType,logo:choice,at:new Date().toISOString(),rationale:"Owner confirmed the supplied typefaces."}},"Original typography confirmed"))go("to-colour");
      }}>Keep these fonts and continue <NextArrow/></button>
    </section></>;
  }
  if(!stale&&typeOK&&type&&protectedColour&&step==="colour"&&keptPalette&&matchesColours(project.styleEvidence,keptPalette.roles)){
    return <>{header}<section className={s.retain} aria-label="Confirm colours">
      <small>Colour · {rules?.colourLock==="refine"?"Review the balance":"Keep existing"}</small>
      <h1>Your original colours</h1>
      <div className={s.swatches}>{keptPalette.roles.map(c=><div key={c.role}><i style={{background:c.hex}}/>{c.name} · {c.hex}</div>)}</div>
      <p>{keptPalette.rationale}</p>
      {failure&&<p role="alert">{failure}</p>}
      <button disabled={saving||!!failure} onClick={async()=>{
        if(paletteOK||await props.change({palette:{...keptPalette,logo:choice,typeAt:type.at,at:new Date().toISOString()}},"Original colours confirmed"))go("to-logo-colour");
      }}>Confirm colours and continue <NextArrow/></button>
    </section></>;
  }
  if(stale||!typeOK||(!onType&&step!=="to-colour"&&!paletteOK)){
    const asset=!typeOK?"typography":"colour palette";
    return <>{header}<section className={ui.stage} role="status">
      <h1>{stale?"This brief has changed.":"Your "+asset+" is protected."}</h1>
      <p>{stale?"This sketch belongs to an earlier brief. Return to your logos to review the saved study.":
        "We need a reviewer to verify the original "+asset+" before continuing. Please share the exact font family or original swatches with your reviewer."}</p>
      <button onClick={back}>Return to your saved logos</button>
    </section></>;
  }
  if(onType||!type)return <>{header}<ClientTypography {...props} returnToReview={returnToReview} line={line} setLine={setLine}
    protectedColour={protectedColour&&!keptPalette} onReady={setReady} onContinue={()=>go("to-colour")}/></>;
  if(transitioning&&(onLogoColour||onProduction))return <>{header}
    <StudioInkOpening stage={onProduction?"production":"logo-colour"} brandName={name} approved={approved} pending={pending}
      onComplete={()=>go(onProduction?"production":"logo-colour")}/></>;
  if(step==="to-review")return <>{header}<div className={s.motionFrame}>
    <StudioOpening stage="review" brandName={name} colours={palette?.roles} onComplete={()=>go("review")}/></div></>;
  if(transitioning)return <>{header}
    <SectionTransition to={review?"review":onProduction?"production":onLogoColour?"logo-colour":"colour"} name={name} display={type.display} weight={type.weight}
      colours={palette?.roles.map(r=>r.hex)} onComplete={()=>go(review?"review":onProduction?"production":onLogoColour?"logo-colour":"colour")}/>
  </>;
  const choosePalette=(value:PaletteStudy)=>{
    if(saving||failure||protectedColour)return;
    void change({palette:{...value,logo:choice,typeAt:type.at,at:new Date().toISOString()}},
      "Colour palette selected",value.title);
  };
  if(step==="colour")return <>{header}<ClientPalette studioToken={props.studioToken} record={record} saving={saving} failure={failure}
    line={line} onReady={setReady} onSelect={choosePalette} onContinue={()=>go("to-logo-colour")}/></>;
  if(onLogoColour&&palette)return <>{header}<ClientLogoColour key={palette.at} studioToken={props.studioToken} onCustom={protectedColour?undefined:choosePalette} record={record} choice={choice}
    saving={saving} failure={failure} onReady={setReady} onSelect={option=>{
      if(saving||failure)return;
      void change({logoColour:{...option,logo:choice,mark:record.core?.mark,markAt:record.core?.at,
        paletteAt:palette.at,at:new Date().toISOString()}},"Logo colour selected",
        option.title+" · "+option.ink+" on "+option.paper);
    }} onContinue={()=>go("to-production")}/></>;
  if(onProduction&&treatment)return <>{header}<ClientProduction record={record} choice={choice}
    saving={saving} failure={failure} onReady={setReady} onSelect={preview=>{
      if(saving||failure)return;
      void change({production:{...preview,checkedAt:new Date().toISOString()}},"Logo production preview checked",
        preview.comparisons.map(c=>c.id).join(", ")+" · "+treatment.ink+" · delivery locked");
    }} onContinue={()=>{if(canAdvance&&proof)go("to-review");}}/></>;
  if(savedReview)return <SavedIdentity token={props.studioToken??""} fromStudy back={()=>setSavedReview(false)}/>;
  return <>{header}<StudyReview {...props} openSaved={()=>setSavedReview(true)} line={line} toType={()=>go("type")} toColour={()=>go("colour")} toLogoColour={()=>go("logo-colour")} toProduction={()=>go("production")}/></>;
}

function StudyReview({studioToken,project,openSaved,record,choice,saving,failure,change,line,back,onMark,toType,toColour,toLogoColour,toProduction}:Props & {
  openSaved:()=>void;line:string;toType:()=>void;toColour:()=>void;toLogoColour:()=>void;toProduction:()=>void;
}){
  const {brief,typography:type,palette,review,core}=record;
  const h=useRef<HTMLHeadingElement>(null);
  const [inspecting,setInspecting]=useState(false);
  const treatment=currentLogoColour(record);
  const proof=currentProduction(record);
  useEffect(()=>{h.current?.focus({preventScroll:true});},[inspecting,review?.at]);
  if(!proof||!type||!palette||!treatment||!sameChoice(type.logo,choice)||!sameChoice(palette.logo,choice)||palette.typeAt!==type.at)
    return <p className={ui.stage} role="alert">Return to colour and select a palette for this pairing.</p>;
  const confirmed=review&&review.productionDigest===proof.digest&&review.logoColourAt===treatment.at&&sameChoice(review.logo,choice)&&review.typeAt===type.at&&review.paletteAt===palette.at;
  const mark=core&&sameChoice(core,choice)?record.marks[core.index]?.[core.mark]:undefined;
  const title=record.study!.directions[choice.index].title+" · v"+(choice.version+1);
  const approved=!!confirmed&&!saving&&!failure;
  const receipt=approved&&!inspecting;
  const advance=receipt&&record.clientStudy&&(
    <StudioEntry key={proof.digest} proof={proof.digest} name={brief.name} token={studioToken} className={ui.next}
            surface={mark ? undefined : surfaceKey({master:proof.masterDigest,display:type.display,body:type.body,colours:palette.roles})}
            pending="Your selection is saved to your project."
            unavailable={refresh=><StudySubmission keepMark={project.scope?.keepMark} token={studioToken??""} sourceRevision={project.sourceRevision}
              record={record} choice={choice} proof={proof.digest} openSaved={openSaved} refresh={refresh}/>}/>
  );
  return <IdentitySpread testId="identity-review" actions={receipt?advance:<>
    <button type="button" disabled={saving||!!failure} onClick={toProduction}>Check small sizes</button>
    {confirmed?<button type="button" disabled={saving||!!failure} onClick={()=>setInspecting(false)}>Back to approval <NextArrow/></button>:
      <button type="button" data-testid="confirm-study" disabled={saving||!!failure}
        onClick={()=>void change({review:{productionDigest:proof.digest,logo:choice,typeAt:type.at,paletteAt:palette.at,logoColourAt:treatment.at,at:new Date().toISOString()}},
          "Identity direction confirmed",title+" · "+type.display+" + "+type.body+" · "+palette.title+" · "+treatment.title)}>
        Approve identity <NextArrow/></button>}
  </>}>
    <div className={spread.left}>
      <ApplicationPreview key={receipt?"approved":"preview"} record={record} choice={choice} pair={type} line={line} palette={palette} treatment={treatment} confirmed={receipt}/>
    </div>
    <div className={spread.right}>
      <div className={spread.kicker}>{receipt?<><bdi>{brief.name}</bdi> · Identity approved</>:"Review your identity"}</div>
      <h1 ref={h} tabIndex={-1}>{receipt?"Your identity is set.":<><bdi>{brief.name}</bdi>, together.</>}</h1>
      {receipt?<>
        <p>Next, we’ll look for what makes someone recognise <bdi>{brief.name}</bdi> before they even read its name.</p>
        <button type="button" onClick={()=>setInspecting(true)}>Review identity <NextArrow/></button>
        <div className={spread.note} role="status" data-testid="study-confirmed">
          <div className={s.nextStage} data-testid="next-stage">
            <span>Next stage after full identity approval</span>
            <h2>Core elements</h2>
          </div>
        </div>
      </>:<>
        <p>Check the three choices together. You can go back and change any of them.</p>
        <div className={spread.rows}>
          <Preference kind="logo" title="Logo" detail={record.study!.directions[choice.index].title+(choice.version?" · v"+(choice.version+1):"")} open={back} disabled={saving||!!failure}/>
          {onMark&&<Preference kind="logo" title={mark?.kind==="monogram"?"Monogram":"Symbol"}
            detail={mark?"Selected":"Logo only"} open={onMark} disabled={saving||!!failure}/>}
          <Preference kind="type" title="Typography" detail={type.display+" + "+type.body} open={toType} disabled={saving||!!failure}/>
          <Preference kind="colour" title="Colour" detail={palette.title+" · "+treatment.title} open={toColour} disabled={saving||!!failure}/>
        </div>
        <button type="button" onClick={toLogoColour} disabled={saving||!!failure}>Change finish <NextArrow/></button>
        <div className={spread.note} role="status" aria-atomic="true">
          {failure||(saving?"Saving…":approved?"Your identity choices are saved.":"Approval saves your choices to your project. You can then send them for review.")}
        </div>
      </>}
      {record.clientStudy&&<TestingFeedback token={studioToken??""} stage="identity"
        item="Full identity" version={proof.digest}/>}
    </div>
  </IdentitySpread>;
}
