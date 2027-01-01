"use client";

import { useEffect, useState } from "react";
import "./specimen-fonts";
import AdminDeliveryReview from "./AdminDeliveryReview";
import AdminStudioAllowance from "./AdminStudioAllowance";
import type { ReviewSelection, ReviewReceipt } from "../../src/lib/identity-engine/review-submission";
import type { ProductionReview } from "../../src/lib/identity-engine/production-recovery";
import type { AdminInspectionView } from "../../src/lib/identity-engine/identity-view";
import s from "./admin-identity.module.css";

async function adminGet(sessionId: string): Promise<AdminInspectionView | null> {
  const response = await fetch("/api/identity/admin/" + encodeURIComponent(sessionId), { credentials: "include", cache: "no-store" });
  if (!response.ok) return null;
  return await response.json() as AdminInspectionView;
}

async function adminPost(sessionId: string, action: "exception" | "track-c" | "submission", body: unknown): Promise<AdminInspectionView> {
  const response = await fetch("/api/identity/admin/" + encodeURIComponent(sessionId) + "/" + action, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Request failed.");
  return data as AdminInspectionView;
}

function SubmittedIdentity({sessionId,revision,onRegistered}:{
  sessionId:string;revision:number;onRegistered:(next:AdminInspectionView)=>void
}){
  const [reviewRevision,setReviewRevision]=useState(0);
  const [receipt,setReceipt]=useState<ReviewReceipt>();
  const [registered,setRegistered]=useState(false);
  const [recovery,setRecovery]=useState<ProductionReview>();
  const [repairAccepted,setRepairAccepted]=useState(false);
  const [pending,setPending]=useState(false);
  const [problem,setProblem]=useState("");
  async function requestChanges(form:HTMLFormElement){
    if(!draft||pending)return;
    const fields=new FormData(form);
    setPending(true);setProblem("");
    try{
      await adminPost(sessionId,"submission",{action:"changes",revision,reviewRevision,proof:draft.proof,
        actor:fields.get("actor"),feedback:fields.get("feedback")});
      setAttempt(a=>a+1);
    }catch(error){
      setProblem(error instanceof Error&&error.message==="invalid_feedback"?
        "Use a short instruction without private details or links.":"Check for a newer version before requesting changes again.");
    }finally{setPending(false);}
  }
  async function register(form:HTMLFormElement){
    if(!draft||pending||fonts!=="ready"||recovery?.status==="blocked"||
      (recovery?.status==="adjusted"&&!repairAccepted))return;
    const fields=new FormData(form);
    setPending(true);setProblem("");
    try{
      const next=await adminPost(sessionId,"submission",{action:"register",revision,reviewRevision,proof:draft.proof,
        actor:fields.get("actor"),lettering:fields.get("lettering"),notes:fields.get("notes"),research:fields.get("research"),
        inspected:fields.has("inspected"),fontsChecked:fields.has("fontsChecked"),
        ...(recovery?.status==="adjusted"?{repairDigest:recovery.receipt.digest,repairInspected:fields.has("repairInspected")}:{})});
      setRegistered(true);
      onRegistered(next);
    }catch(error){
      const cause=error instanceof Error?error.message:"";
      setProblem(({
        repair_review_required:"Check for changes and compare the updated proof before registering it.",
        review_changed:"The selection changed. Check for changes and inspect the new version.",
        stale_revision:"The identity changed. Reload this page before reviewing again.",
        brief_changed:"The project brief changed. Ask for a fresh submission.",
        check_logo_spelling:"Check every letter, including capitals and accents, against the approved name.",
        artwork_path_node_hygiene:"This artwork needs simpler paths before production. The limit depends on the approved lettering. Standalone marks allow 400 path commands.",
        logo_palette_mismatch:"The logo and paper must be a readable pair from the submitted palette.",
        unsupported_font_weight:"Check the requested weights against the font catalogue.",
        gate_4_font_licence_recorded:"Record a licence for each commercial family before registering this identity."
      } as Record<string,string>)[cause]??"Registration paused. Check "+cause.replace(/_/g," ")+".");
    }finally{setPending(false);}
  }
  const [draft,setDraft]=useState<ReviewSelection>();
  const [fonts,setFonts]=useState<"loading"|"failed"|"ready">("loading");
  useEffect(()=>{
    if(!draft)return;
    let current=true;
    setFonts("loading");
    async function check(family:string,weight:number,sample:string){
      const faces=await document.fonts.load(weight+' 24px "'+family+'"',sample);
      return faces.length>0&&faces.every(face=>face.status==="loaded"&&face.weight===String(weight));
    }
    void Promise.all([check(draft.display,draft.weight,draft.name),check(draft.body,draft.bodyWeight,draft.name)])
      .then(results=>{if(current)setFonts(results.every(Boolean)?"ready":"failed");})
      .catch(()=>{if(current)setFonts("failed");});
    return ()=>{current=false;};
  },[draft]);
  const [issue,setIssue]=useState("");
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const ctl=new AbortController();
    setDraft(undefined);setRecovery(undefined);setRepairAccepted(false);setIssue("");setProblem("");
    void fetch("/api/identity/admin/"+encodeURIComponent(sessionId)+"/submission",{
      credentials:"same-origin",cache:"no-store",redirect:"error",signal:ctl.signal
    }).then(async response=>{
      if(!response.ok)throw Error(String(response.status));
      const result=await response.json();
      if(!ctl.signal.aborted){
        setDraft(result.draft);setReceipt(result.receipt);setRecovery(result.recovery);setRegistered(!!result.registered);setReviewRevision(result.revision);
      }
    }).catch(error=>{
      if(!ctl.signal.aborted)setIssue(error.message==="409"?"The brief has changed since submission.":"Couldn’t open the client’s submission.");
    });
    return ()=>ctl.abort();
  },[sessionId,attempt]);
  if(issue)return <p role="status">{issue} <button onClick={()=>setAttempt(a=>a+1)}>Check again</button></p>;
  if(registered)return <p role="status">Study {reviewRevision} registered. Customer approvals are recorded separately.</p>;
  if(!draft)return null;
  return <div className={s.section} data-testid="admin-client-study">
    <h3>{draft.name} · Client selection for review</h3>
    <p className={s.note}>Track C · Version {reviewRevision}{receipt?.submittedAt&&" · Submitted "+new Date(receipt.submittedAt).toLocaleString()}</p>
    {receipt?.followUpAt&&<p>Update requested {new Date(receipt.followUpAt).toLocaleString()}</p>}
    {receipt?.status==="changes_requested"&&<p role="status">Waiting for a revised proof. Feedback sent to the founder · {receipt.feedback}</p>}
    <div style={{display:"flex",gap:20,padding:24,justifyContent:"center",backgroundColor:draft.paper}}>
      {[draft.logo,draft.mark].map((svg,i)=>svg&&<img key={i} alt={i?"Selected mark":"Selected logo"}
        style={{height:145,maxWidth:i?"24%":"68%",objectFit:"contain"}} src={"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg)}/>)}
    </div>
    {draft.markUse&&<p>Mark usage · {draft.markUse}</p>}
    {recovery?.status==="adjusted"&&<section data-testid="review-repair">
      <h4>Proposed production adjustment</h4>
      <p>Compare the submitted proof above with the adjusted artwork below. The lettering and colours are unchanged.</p>
      {recovery.receipt.changes.map(change=>{
        const svg=recovery.artwork[change.asset]!;
        const src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);
        return <div key={change.asset}>
          <p>{change.asset==="logo"?"Logo":"Mark"} · {change.addedVerticalMargin!==undefined?
            <>Added {change.addedMargin} units of clear space on the left and right and {change.addedVerticalMargin} above and below. </>:
            change.addedMargin>0&&<>Added {change.addedMargin} units of clear space on each side. </>}
            {change.removedClosures>0&&<>Removed {change.removedClosures} empty closing segments. </>}The artwork passed the required size and outline checks.</p>
          <div style={{display:"flex",gap:12,alignItems:"center",flexWrap:"wrap",padding:16,backgroundColor:draft.paper}}>
            <img src={src} alt={"Adjusted "+change.asset} style={{maxWidth:"100%",height:130,objectFit:"contain"}}/>
            {[16,32].map(size=><img key={size} src={src} width={size} height={size} style={{objectFit:"contain"}}
              alt={"Adjusted "+change.asset+" at "+size+" pixels"}/>)}
          </div>
        </div>;
      })}
    </section>}
    {recovery?.status==="blocked"&&<section role="alert" data-testid="review-repair-blocked">
      <h4>Another proof is needed</h4>
      {recovery.blockers.map(issue=><p key={issue.asset}>{issue.asset==="logo"?"Logo":"Mark"} · {issue.protected?
        "The original is locked. Ask for a verified production file and review the preservation requirements.":
        issue.code==="artwork_path_node_hygiene"?"The outline exceeds the path limit. Request a simpler outline or ask the customer to choose another version.":
        issue.reasons.some(r=>r.endsWith(":low_contrast"))?"Ask the customer to select a higher contrast ink and paper pairing.":
        "Ask for a new proof with readable details and clear space, or ask the customer to choose another version."}</p>)}
      <p>The client’s choice is still saved. A new version requires a separate review.</p>
    </section>}
    <p>Display · {draft.display} {draft.weight}　 Body · {draft.body} {draft.bodyWeight}</p>
    <p style={{fontFamily:draft.display,fontWeight:draft.weight,fontSize:32}}>{draft.name}</p>
    <p style={{fontFamily:draft.body,fontWeight:draft.bodyWeight}}>{draft.name} · Aa Bb Cc 0123456789</p>
    {fonts==="failed"&&<p role="alert">The selected font files could not be verified. Check the type pairing and reload this review.</p>}
    <div style={{display:"flex",height:32}}>{draft.colours.map(c=><div key={c.role} style={{flex:c.proportion,backgroundColor:c.hex}}/>)}</div>
    <p>{draft.colours.map(c=>c.name+" "+c.hex+" ("+c.proportion+"%)").join(" · ")}</p>
    <button type="button" disabled={pending} onClick={()=>setAttempt(a=>a+1)}>Check for changes</button>
    {receipt?.status!=="changes_requested"&&<form className={s.form} onSubmit={event=>{event.preventDefault();void requestChanges(event.currentTarget);}}>
      <h4>Request changes to version {reviewRevision}</h4>
      <label>Reviewer name<input name="actor" maxLength={100} required/></label>
      <label>What should the founder change?<input name="feedback" maxLength={400} required/></label>
      <button type="submit" disabled={pending}>Send feedback and require a new proof</button>
    </form>}
    {receipt?.status!=="changes_requested"&&recovery?.status!=="blocked"&&<form key={reviewRevision} className={s.form} onSubmit={event=>{event.preventDefault();void register(event.currentTarget);}}>
      <h4>Production review · Submission {reviewRevision}</h4>
      <label>Reviewer name<input name="actor" maxLength={100} required/></label>
      <label>Transcribe the logo exactly, including capitals and accents<input name="lettering" autoCapitalize="off" spellCheck={false} maxLength={200} required/></label>
      <label>How did the research into this name inform the direction?<textarea name="research" maxLength={400} required/></label>
      <label>How does the artwork reflect the name and fit the brief?<textarea name="notes" maxLength={500} required/></label>
      <label><input type="checkbox" name="fontsChecked" required/> I verified both rendered typefaces and their weights against the selected proof.</label>
      {recovery?.status==="adjusted"&&<label><input type="checkbox" name="repairInspected" required checked={repairAccepted}
        onChange={e=>setRepairAccepted(e.currentTarget.checked)}/> I compared both proofs and accept this exact adjustment for customer review.</label>}
      <label><input type="checkbox" name="inspected" required/> I inspected the logo{draft.mark?" and standalone mark":""}, spelling, small sizes and colours. The design is ready for customer review.</label>
      <p className={s.note}>Registration fixes this study as the production master. The customer must still approve the logo and then the identity.</p>
      <button type="submit" data-testid="admin-register-study" disabled={pending||fonts!=="ready"||(recovery?.status==="adjusted"&&!repairAccepted)}>{pending?"Checking production files…":"Sign off Track C for this version"}</button>
    </form>}
    {problem&&<p role="alert" className={s.error}>{problem}</p>}
  </div>;
}

export default function AdminIdentityInspection({ sessionId }: { sessionId: string }) {
  const [view, setView] = useState<AdminInspectionView | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [actor, setActor] = useState("admin");
  const [reason, setReason] = useState("");
  const [family, setFamily] = useState("");

  useEffect(() => {
    let cancelled = false;
    adminGet(sessionId).then((data) => { if (!cancelled) setView(data); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [sessionId]);

  if (!view) return null;

  async function submitException(kind: "raster_only_keep_logo" | "commercial_font_licence" | "track_c_human_inspection") {
    setError("");
    try {
      const next = await adminPost(sessionId, "exception", {
        revision: view!.revision,
        kind,
        actor,
        reason,
        family: family || undefined,
      });
      setView(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Exception could not be recorded.");
    }
  }

  async function submitTrackC(approved: boolean) {
    setError("");
    try {
      const next = await adminPost(sessionId, "track-c", {
        revision: view!.revision,
        actor,
        reason,
        notes: reason,
        approved,
      });
      setView(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Track C inspection could not be recorded.");
    }
  }

  return <section className={s.panel} data-testid="admin-identity-inspection">
    <p className={s.kicker}>Identity inspection</p>
    <h2>Supervisor, costs, registry and exceptions</h2>
    <p className={s.note}>Technical verdicts and creative verdicts are listed separately. A technical pass is not a design-quality result.</p>
    <button type="button" className={s.open} data-testid="admin-identity-open" onClick={() => setOpen((value) => !value)}>
      {open ? "Hide identity inspection" : "View identity inspection →"}
    </button>
    {open && <>
      <AdminStudioAllowance key={sessionId+":"+view.revision} sessionId={sessionId}/>
      <SubmittedIdentity key={sessionId} sessionId={sessionId} revision={view.revision} onRegistered={setView}/>
      <AdminDeliveryReview key={"delivery-"+sessionId} sessionId={sessionId}/>
      <div className={s.section} data-testid="admin-identity-gates">
        <h3>Supervisor Gates 1–4</h3>
        {view.gates.map((gate) => (
          <article key={gate.gate}>
            <p><strong>Gate {gate.gate}</strong> · {gate.present ? "recorded" : "not yet recorded"}</p>
            <p>Technical verdict · {gate.technical.status}</p>
            <p>Creative verdict · {gate.creative.verdict}</p>
            <p>Supervisor decision · {gate.supervisor.decision}</p>
            {!!gate.creative.notes && <p>{gate.creative.notes}</p>}
          </article>
        ))}
      </div>
      <div className={s.section} data-testid="admin-identity-defects">
        <h3>Defects · blocking vs warning</h3>
        {view.defects.length === 0 ? <p>No structured defects recorded.</p> : view.defects.map((defect, index) => (
          <p key={defect.gate + defect.check + index}><span className={s.badge}>{defect.severity}</span> Gate {defect.gate} · {defect.element} · {defect.detail}</p>
        ))}
      </div>
      <div className={s.section} data-testid="admin-identity-costs">
        <h3>$5 cost and refinement ledger</h3>
        <p>Reserved ${view.cost.reserved_usd.toFixed(2)} · Spent ${view.cost.spent_usd.toFixed(2)} · Remaining ${view.cost.remaining_usd.toFixed(2)} · Cap ${view.cost.cap_usd.toFixed(2)}</p>
        <p>Refinements {view.cost.refinement_used} / {view.cost.refinement_max}</p>
        {view.cost.entries.map((entry, index) => (
          <p key={entry.stage + index}>{entry.stage} · {entry.status} · reserved ${entry.reserved_usd.toFixed(2)} · spent ${entry.spent_usd.toFixed(2)}</p>
        ))}
      </div>
      <div className={s.section} data-testid="admin-identity-registry">
        <h3>Versioned asset registry</h3>
        {view.registry.assets.map((asset) => (
          <p key={asset.asset_id}>
            <span className={s.badge}>{asset.status}</span>
            {asset.asset_id} · {asset.kind} · v{asset.version}
            {asset.needs_review ? " · needs_review" : ""}
            {asset.disposition ? " · " + asset.disposition : ""}
          </p>
        ))}
        {!!view.registry.rejected.length && <p>Rejected directions · {view.registry.rejected.join(", ")}</p>}
        {!!view.registry.unselected_alternatives.length && <p>Unselected alternatives · {view.registry.unselected_alternatives.join(", ")}</p>}
      </div>
      <div className={s.section} data-testid="admin-identity-exceptions">
        <h3>Track C inspection and admin exceptions</h3>
        <p>Keep logo · {view.keep_logo.disposition ?? "none"} · integrity {view.keep_logo.integrity ?? "unknown"}{view.keep_logo.raster_only ? " · raster-only Keep logo" : ""}</p>
        <p>Track C required · {view.track_c.required ? "yes" : "no"} · status {view.track_c.status ?? "none"}</p>
        <p>SVG hygiene · {view.track_c.svg_hygiene.status}</p>
        {view.track_c.svg_hygiene.checks.map((check) => (
          <p key={check.id} className={s.note}>{check.id} · {check.passed ? "recorded pass" : "recorded fail"} · {check.detail}</p>
        ))}
        {view.commercial_fonts.map((font) => (
          <p key={font.family}>Commercial font {font.family} · {font.clearance_recorded ? "clearance recorded" : "clearance outstanding"}</p>
        ))}
        {view.exceptions.map((item) => (
          <p key={item.id}>{item.kind} · {item.actor} · {item.reason} · {item.at}</p>
        ))}
        <div className={s.form}>
          <label>Actor<input value={actor} onChange={(event) => setActor(event.target.value)} /></label>
          <label>Reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} /></label>
          <label>Font family (licence clearance)<input value={family} onChange={(event) => setFamily(event.target.value)} /></label>
          <button type="button" data-testid="admin-exception-raster" disabled={!reason.trim()} onClick={() => void submitException("raster_only_keep_logo")}>Record raster-only Keep exception</button>
          <button type="button" data-testid="admin-exception-font" disabled={!reason.trim() || !family.trim()} onClick={() => void submitException("commercial_font_licence")}>Record commercial font clearance</button>
          <button type="button" data-testid="admin-track-c-approve" disabled={!reason.trim() || !view.track_c.required} onClick={() => void submitTrackC(true)}>Sign off Track C inspection</button>
        </div>
        {error && <p className={s.error} role="alert">{error}</p>}
      </div>
    </>}
  </section>;
}
