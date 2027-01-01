"use client";

import {useEffect,useRef,useState} from "react";
import {validMarkUse} from "../../src/lib/studio-live/publication";
import {currentLogoColour,currentProduction,sameChoice,type CaseRecord,type Choice} from "../../src/lib/identity-engine/logo-case";
import {TrackCStatus,requestReview as request} from "./TrackCStatus";
import {prepareProduction} from "./prepareProduction";
import type {ProofCheck} from "../../src/lib/identity-engine/production-recovery";
import {NextArrow} from "./LogoIntroduction";
import s from "./study-journey.module.css";
import ui from "./identity-specimen.module.css";

type Props={
  keepMark?:boolean;
  token:string;sourceRevision:string;record:CaseRecord;choice:Choice;proof:string;
  openSaved:()=>void;refresh:()=>void;
};
type Status="checking"|"ready"|"previous"|"replace"|"sending"|"sent"|"usage"|"conflict"|"changed"|"unknown";
// Reading submission status never renders or uploads the local artwork.
// A review request is separate from identity approval and from Studio access.
export default function StudySubmission({keepMark,token,sourceRevision,record,choice,proof,openSaved,refresh}:Props){
  const [testing,setTesting]=useState(false);
  const [original,setOriginal]=useState("");
  const [proofCheck,setProofCheck]=useState<ProofCheck>();
  const [status,setStatus]=useState<Status>("checking");
  const current=useRef<AbortController|null>(null);
  const revision=useRef(0);
  useEffect(()=>{
    const ctl=current.current=new AbortController();
    setStatus("checking");
    void request(token,ctl.signal).then(result=>{
      if(ctl.signal.aborted)return;
      if(!result){setStatus("conflict");return;}
      revision.current=result.revision;
      setTesting(!!result.testing);
      setProofCheck(result.proof===proof?result.proofCheck:undefined);
      setStatus(result.proof===proof?(result.testing&&result.status==="queued"?"ready":"sent"):result.revision?"previous":"ready");
    }).catch(()=>{if(!ctl.signal.aborted)setStatus("unknown");});
    return ()=>{ctl.abort();current.current=null;};
  },[token,sourceRevision,proof]);

  const posting=useRef(false);
  async function send(){
    const ctl=current.current;
    if(posting.current||!ctl||ctl.signal.aborted||(status!=="ready"&&status!=="replace"))return;
    posting.current=true;
    setStatus("sending");
    let dispatched=false;
    try{
      const type=record.typography,palette=record.palette,treatment=currentLogoColour(record);
      if(!record.clientStudy||record.source?.sourceRevision!==sourceRevision||!sameChoice(record.choice,choice)||
        !type||!palette||!treatment||currentProduction(record)?.digest!==proof||record.review?.productionDigest!==proof)
        throw Error("stale_study");
      const preview=await prepareProduction(record,choice);
      if(ctl.signal.aborted)return;
      const logo=preview.designs[0],mark=preview.designs.find(d=>d.id==="mark");
      if(preview.proof.digest!==proof||logo?.id!=="logo"||!!record.core!==!!mark)throw Error("stale_artwork");
      const markUse=keepMark?undefined:record.core?.rules?.trim();
      if(mark&&record.core&&!sameChoice(record.core,choice))throw Error("stale_artwork");
      if(markUse&&!validMarkUse(markUse)){setStatus("usage");return;}
      const body=JSON.stringify({revision:revision.current,sourceRevision,proof,productionCount:preview.fileCount,logo:logo.svg,mark:keepMark?original:mark?.svg,
        ...(markUse?{markUse}:{}),
        display:type.display,weight:type.weight,body:type.body,bodyWeight:type.bodyWeight,
        colours:palette.roles.map(({role,name,hex,proportion})=>({role,name,hex,proportion})),paper:treatment.paper});
      dispatched=true;
      const result=await request(token,ctl.signal,body);
      if(ctl.signal.aborted)return;
      if(result?.status==="test_proof"&&result.proof===proof&&result.revision>=revision.current){openSaved();return;}
      if(!result||result.proof!==proof||result.revision<=revision.current){setStatus("conflict");return;}
      setProofCheck(result.proofCheck);
      setStatus("sent");
    }catch{if(!ctl.signal.aborted)setStatus(dispatched?"unknown":"changed");}
    finally{posting.current=false;}
  }

  const busy=status==="sending";
  const canSend=status==="ready"||status==="replace";
  return <section className={s.submission} aria-label="Project review">
    <div role="status" aria-live="polite">
      {status==="checking"&&<p>Checking your project…</p>}
      {testing&&status==="previous"&&<p>A different draft is saved. You can replace it with this selection.</p>}
      {testing&&canSend&&<p>Check your selected logo, type and colours before going to Studio.</p>}
      {testing&&busy&&<p>Checking your artwork…</p>}
      {testing&&status==="sent"&&<p data-testid="submission-sent">{proofCheck?.status==="blocked"?
        "The artwork failed the file checks. Check the original or choose a different version.":"Your test proof is ready. Open your saved identity to check the artwork."}</p>}
      {!testing&&status==="previous"&&<p>A different draft is already in review. Keep it there or replace it with this selection.</p>}
      {!testing&&status==="replace"&&<p>This will replace the draft currently in review. Your saved identity will stay unchanged.</p>}
      {!testing&&canSend&&<p>Only your selected logo{record.core?(keepMark?", mark":", mark and its usage rules"):""}, type and colours will go to your project for review. There’s no charge.</p>}
      {!testing&&busy&&<p>Checking your artwork and sending it for review…</p>}
      {!testing&&status==="sent"&&<p data-testid="submission-sent">{proofCheck?.status==="blocked"?
        (proofCheck.protected?"Your original stays locked. The reviewer needs to verify the production file before you can approve it.":
        "Your proof is saved. It needs another version to pass the production checks. Review the artwork or choose a different version and send it for review."):
        proofCheck?.status==="adjusted"?"A technical adjustment is ready for review. Your original proof is saved. You’ll see the reviewed version before you approve it.":
        "Your proof is saved. You’ll approve the logo and identity separately after review."}</p>}
      {status==="conflict"&&<p data-testid="submission-conflict">The project has changed or already has a saved identity. Check the saved version before continuing.</p>}
      {status==="unknown"&&<p>We couldn’t confirm the review status. Check again before sending.</p>}
      {status==="usage"&&<p>Review your mark usage rules. Keep them under 500 characters and remove private details or image prompts before submitting.</p>}
      {status==="changed"&&<p>We couldn’t match this artwork to your preview. Check your logo files again before sending.</p>}
    </div>
    {!testing&&status==="sent"&&<TrackCStatus token={token} proof={proof}/>}
    {canSend&&keepMark&&<label>Supply the original icon as an outlined IMPRINT SVG. This file stays fixed through review and replaces any proposed icon.
      <input type="file" accept=".svg" onChange={e=>{
        setOriginal("");
        const file=e.currentTarget.files?.[0];
        if(file&&file.size<=1000000)void file.text().then(setOriginal).catch(()=>setOriginal(""));
      }}/>
    </label>}
    {canSend&&<button disabled={!!keepMark&&!original} className={ui.next} type="button" data-testid="send-for-review" onClick={()=>void send()}>
      {testing?"Check artwork":status==="replace"?"Replace and send for review":"Send for review"}<NextArrow/></button>}
    {status==="previous"&&<button className={ui.next} type="button" onClick={()=>setStatus("replace")}>Replace review draft</button>}
    <div className={s.reviewLinks}>
      {status==="replace"&&<button type="button" onClick={()=>setStatus("previous")}>Cancel</button>}
      <button type="button" data-testid="review-saved-identity" disabled={busy} onClick={openSaved}>Review saved identity</button>
      {!busy&&status!=="checking"&&status!=="replace"&&<button type="button" onClick={refresh}>Check again</button>}
    </div>
  </section>;
}
