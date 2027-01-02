"use client";

import {useEffect,useState} from "react";
import type {CreativeInspection,Inspection,InspectionAsset} from "../../src/lib/studio-live/delivery-policy";
import {deliveryDecision} from "./deliveryDecision";
import s from "./admin-identity.module.css";

type Delivery=Inspection&{status:"pending"|"approved"|"blocked";testing?:boolean};
const preview=(endpoint:string,version:string,asset:string)=>
  endpoint+(endpoint.includes("?")?"&":"?")+new URLSearchParams({version,asset});

function Artifact({asset,proof,endpoint,index}:{asset:InspectionAsset;proof:Inspection;endpoint:string;index:number}){
  const [loaded,setLoaded]=useState(false);
  const [failed,setFailed]=useState(false);
  const [shown,setShown]=useState<string[]>([]);
  const [lead,setLead]=useState("");
  const {heroes,proposals}=proof.range;
  const url=preview(endpoint,proof.version,asset.id);
  function toggle(name:string,checked:boolean){
    setShown(previous=>checked?[...previous,name]:previous.filter(item=>item!==name));
    if(!checked&&lead===name)setLead("");
  }
  return <fieldset>
    <legend>{asset.role} · {asset.path}</legend>
    {asset.kind==="image"?<>
      <a href={url} target="_blank" rel="noopener noreferrer">
        <img loading="lazy" src={url} alt={"Inspect "+asset.path+" at full size"} style={{maxWidth:"100%",height:"auto"}}
          onLoad={()=>setLoaded(true)} onError={()=>{setLoaded(false);setFailed(true);}}/>
      </a>
      {failed&&<p role="alert">Preview unavailable. Reload the inspection to try again.</p>}
      {asset.photo&&<p>
        {asset.photo.original?"This uses the original approved artwork. ":""}
        Compare with {asset.photo.application}. Check the packaging, label, lighting and edges.
        {asset.photo.editorial
          ?<> Confirm that {asset.photo.lead} leads. This {asset.photo.editorial.slot} should show only {asset.photo.editorial.shown.join(", ")}.</>
          :<> Confirm that {asset.photo.lead} leads and the same products appear in both.</>}
      </p>}
      <p>Select every offer visible here. Leave the list empty if none appear.</p>
      {[...heroes,...proposals.map(item=>item.name)].map(name=><div key={name}>
        <label><input type="checkbox" name={"shown-"+index} value={name} checked={shown.includes(name)}
          onChange={e=>toggle(name,e.currentTarget.checked)}/>{name}{heroes.includes(name)?"":" · concept"}</label>
      </div>)}
      <label>Which offer leads?
        <select name={"lead-"+index} value={lead} onChange={e=>setLead(e.currentTarget.value)}>
          <option value="">No lead</option>
          {heroes.filter(name=>shown.includes(name)).map(name=><option key={name} value={name}>{name}</option>)}
        </select>
      </label>
    </>:<p><a href={url} target="_blank" rel="noopener noreferrer" onClick={()=>setLoaded(true)}>
      {asset.kind==="kit"?"Download and inspect the ZIP":"Open the saved PDF"}
    </a></p>}
    <label><input type="checkbox" name={"checked-"+index} disabled={!loaded} required/>I inspected this {asset.kind==="image"?"image and recorded all visible offers":"file and its contents"}.</label>
  </fieldset>;
}

function EditorialReview({book,endpoint,version,verdict,onVerdict}:{
  book:CreativeInspection;endpoint:string;version:string;verdict:string;onVerdict:(v:string)=>void;
}){
  const [social,setSocial]=useState("");
  const [postCount,setPostCount]=useState("");
  const native=book.publication===3;
  const pageChoice=(name:string,required=true)=><select name={name} required={required} defaultValue="">
    <option value="">{required?"Choose a page":"No profile shown"}</option>
    {book.pages.map((id,i)=><option key={id} value={id}>Page {i+1}</option>)}
  </select>;
  return <fieldset style={{minWidth:0}}>
    <legend>Editorial review</legend>
    <div className={s.form}>
      {book.moodboard&&<>
        <p>Selected direction · {book.moodboard.title}</p>
        <img src={preview(endpoint,version,book.moodboard.id)} alt={book.moodboard.story} style={{width:"100%",height:"auto"}}/>
        <label>Which choices in the board carry from the opening through the applications to the close?
          <textarea required name="continuity" rows={3} maxLength={320}/>
        </label>
      </>}
      {book.changedPages?.length?<p>Check the corrected pages and their neighbours · {book.changedPages.join(", ")}</p>:null}
      <p>Read the whole case study in order. Open any page for a closer look. These notes stay private.</p>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(84px,1fr))",gap:6}}>
        {book.pages.map((id,i)=>{
          const url=preview(endpoint,version,id);
          return <a key={id} href={url} target="_blank" rel="noopener noreferrer">
            <img loading="lazy" src={url} alt="" style={{display:"block",width:"100%"}}/>Page {i+1}
          </a>;
        })}
      </div>
      <p>Central idea · {book.core}</p>
      <label>Cover the name and logo. Which details still identify this brand across the applications?
        <textarea required name="recognition" rows={3} maxLength={320}/>
      </label>
      <label><input type="checkbox" name="craft" required/>The artwork and writing express this brand’s idea in an original way across the book.</label>
      <label><input type="checkbox" name="pacing" required/>I checked the sequence, changes of scale, moments of pause and ending. Every spread earns its place.</label>
      <label><input type="checkbox" name="colour" required/>The printed and digital colours match the approved palette · {book.colours.join(" · ")}</label>
      <p>Check that each complete design is legible, matches the approved artwork and serves a distinct purpose in context.</p>
      {book.applications.map((app,i)=><label key={app.id}>
        <input type="checkbox" name={"application-"+i} required/>Page {book.pages.indexOf(app.id)+1} · {app.title}
      </label>)}
      <label>Social applications
        <select required name="social" value={social} onChange={e=>setSocial(e.target.value)}>
          <option value="">Choose the scope</option>
          <option value="included">This edition includes social work</option>
          {!book.applications.some(a=>a.social)&&<option value="omitted">Outside this edition’s scope</option>}
        </select>
      </label>
      {social==="omitted"&&<label>Why is social work outside this edition’s scope?
        <input name="social-reason" required maxLength={320}/>
      </label>}
      {social==="included"&&<>
        {native&&<label>How many independent social pieces are shown?
          <select name="social-count" required value={postCount} onChange={event=>setPostCount(event.target.value)}>
            <option value="">Count the pieces in this edition</option>
            {Array.from({length:24},(_,i)=><option key={i} value={i+1}>{i+1}</option>)}
          </select>
        </label>}
        <label>{native?"Flat profile, if one appears":"Flat profile"}{pageChoice("social-profile",!native)}</label>
        {Array.from({length:native?Number(postCount):3},(_,i)=><div key={i}>
          <label>Post {i+1}{pageChoice("social-page-"+i)}</label>
          <label>What does this post do?<input required name={"social-job-"+i} maxLength={320}/></label>
        </div>)}
        <label><input type="checkbox" name="social-flat" required/>{native?
          "I checked every listed social piece and any profile shown. Each piece works independently, serves a distinct purpose and is free of devices and mockup frames.":
          "I see exactly one flat profile and three individually designed flat posts, free of devices and mockup frames."}</label>
      </>}
      <label>Editorial verdict
        <select required name="verdict" value={verdict} onChange={e=>onVerdict(e.target.value)}>
          <option value="">Choose a verdict</option>
          <option value="hold">Keep on hold for revisions</option>
          <option value="approve">Approve the creative work</option>
        </select>
      </label>
      {verdict==="hold"&&<p role="status">This edition remains on hold. No approval will be sent.</p>}
    </div>
  </fieldset>;
}

function DecisionForm({proof,endpoint,reload}:{proof:Delivery;endpoint:string;reload:()=>void}){
  const fields=proof.testing?undefined:proof.creative?.copyFields;
  const [current,select]=useState("");
  const selected=fields?.find(f=>f.key===current);
  async function revise(form:HTMLFormElement){
    if(!selected||approved||pending)return;
    setPending(true);
    try{
      const after=String(new FormData(form).get("after")??"").trim();
      const body={action:"correct_copy",version:proof.version,key:selected.key,before:selected.text,after};
      const response=await fetch(endpoint,{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",
        headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const result=await response.json();
      if(response.ok&&result.status==="corrected")reload();
      else setIssues(result.issues??["Reload the current proof before making a change."]);
    }catch{setIssues(["Check the current proof before submitting again."]);}
    finally{setPending(false);}
  }
  const [pending,setPending]=useState(false);
  const [verdict,setVerdict]=useState("");
  const [issues,setIssues]=useState(proof.issues);
  const [approved,setApproved]=useState(proof.status==="approved");
  async function sign(form:HTMLFormElement){
    if(approved||pending||proof.status==="blocked")return;
    setPending(true);
    try{
      const body=deliveryDecision(proof,new FormData(form));
      const response=await fetch(endpoint,{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",
        headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const data=await response.json();
      if(response.status===409&&Array.isArray(data.issues)){setIssues(data.issues);return;}
      if(!response.ok||data.status!=="approved")throw Error();
      setApproved(true);setIssues([]);
    }catch(error){
      setIssues([error instanceof Error&&error.message&&!(error instanceof TypeError||error instanceof SyntaxError)?
        error.message:"Couldn’t verify this decision. Reload the current version before trying again."]);
    }finally{setPending(false);}
  }
  const {heroes,proposals}=proof.range;
  return <>
    <p>Version · <code style={{overflowWrap:"anywhere"}}>{proof.version}</code></p>
    {proof.testing&&!approved&&<p role="status">Released for client testing after automated checks. This version has no reviewer sign-off.</p>}
    {approved?<p role="status">This version has passed delivery inspection.</p>:<>
      {fields?.length?<details>
        <summary>Correct one line of case study copy</summary>
        <form className={s.form} onSubmit={event=>{event.preventDefault();void revise(event.currentTarget);}}>
          <label>Current wording<select required value={current} onChange={e=>select(e.target.value)}>
            <option value="">Choose the text</option>
            {fields.map(f=><option key={f.key} value={f.key}>{f.text}</option>)}
          </select></label>
          {selected&&<label>Replacement<textarea key={current} required name="after" defaultValue={selected.text} maxLength={350}/></label>}
          <p>This reprints the page locally. The full revised book needs a fresh review. Existing form entries will be cleared.</p>
          <button type="submit" disabled={!selected||pending}>Reprint for review</button>
        </form>
      </details>:null}
      <h4>Confirmed offers in founder order</h4>
      <ol>{heroes.map(name=><li key={name}>{name}</li>)}</ol>
      <p>Each must lead at least one final scene. The cover, first reveal and every scene featuring a concept must give a confirmed offer the lead.</p>
      {proposals.map(item=><article key={item.name}>
        <h4>Proposed concept · {item.name}</h4>
        <p>{item.reason}</p>
        <p>Category · {item.category}<br/>Price level · {item.priceLevel}<br/>Materials · {item.materials}<br/>Story · {item.story}</p>
      </article>)}
      <p>Approved type · {proof.fonts.join(" · ")}</p>
      <ul>{proof.facts.map((fact,index)=><li key={index}>{fact}</li>)}</ul>
      <form className={s.form} onSubmit={event=>{event.preventDefault();void sign(event.currentTarget);}}>
        <label>Promised ZIP paths from the delivery agreement, one per line
          <textarea name="promised" required rows={6} autoComplete="off" spellCheck={false}/>
        </label>
        <details><summary>Actual ZIP paths</summary><ul>{proof.paths.map(path=><li key={path}>{path}</li>)}</ul></details>
        {proof.assets.map((asset,index)=><Artifact key={asset.id} asset={asset} proof={proof} endpoint={endpoint} index={index}/>)}
        <label>Reviewer name<input name="reviewer" required maxLength={100}/></label>
        <label><input type="checkbox" name="facts" required/>Every confirmed offer is represented, all facts match the brief and the ZIP contains exactly the promised files.</label>
        <label><input type="checkbox" name="clean" required/>I found no private details, devices, prompts or internal instructions.</label>
        <label><input type="checkbox" name="master" required/>Every logo matches the approved master, including accents, fine details and spacing.</label>
        <label><input type="checkbox" name="typography" required/>The type and weights match the approved specimens.</label>
        <label><input type="checkbox" name="concepts" required/>Any extensions are clearly labelled proposals. Their category, price level, materials and story fit, with no invented claims or availability.</label>
        {proof.creative&&<EditorialReview book={proof.creative} endpoint={endpoint} version={proof.version}
          verdict={verdict} onVerdict={setVerdict}/>}
        <button type="submit" disabled={pending||proof.status==="blocked"||!proof.assets.length||!!proof.creative&&verdict!=="approve"}>
          {pending?"Checking this version…":"Approve this delivery"}
        </button>
      </form>
    </>}
    {issues.length>0&&<ul role="alert" className={s.error}>{issues.map((issue,index)=><li key={index}>{issue}</li>)}</ul>}
  </>;
}

export default function AdminDeliveryReview({sessionId}:{sessionId:string}){
  const [campaign,setCampaign]=useState("");
  const endpoint="/api/identity/admin/"+encodeURIComponent(sessionId)+"/delivery"+(campaign?"?campaign="+encodeURIComponent(campaign):"");
  const [attempt,setAttempt]=useState(0);
  const [proof,setProof]=useState<Delivery|{status:"blocked";issues:string[]}|{status:"empty"|"error"}>();
  useEffect(()=>{
    const ctl=new AbortController();
    setProof(undefined);
    void fetch(endpoint,{credentials:"same-origin",cache:"no-store",redirect:"error",signal:ctl.signal})
      .then(async response=>{
        const data=await response.json();
        if(!response.ok&&!(response.status===409&&data.status==="blocked"&&Array.isArray(data.issues)))throw Error();
        if(!ctl.signal.aborted)setProof(data);
      }).catch(()=>{if(!ctl.signal.aborted)setProof({status:"error"});});
    return ()=>ctl.abort();
  },[endpoint,attempt]);
  return <section className={s.section} data-testid="admin-delivery-review">
    <h3>Delivery inspection</h3>
    <form className={s.form} onSubmit={event=>{
      event.preventDefault();
      const id=String(new FormData(event.currentTarget).get("campaign")??"").trim();
      if(id!==campaign){setProof(undefined);setCampaign(id);}
    }}>
      <label>Campaign ID · Leave blank for the main edition
        <input name="campaign" pattern="[a-z0-9][a-z0-9\-]{0,47}" maxLength={48} autoCapitalize="none"/>
      </label>
      <button type="submit">Open edition</button>
    </form>
    <p>Reviewing · {campaign||"Main edition"}</p>
    {!proof?<p>Checking for a saved version…</p>:"version" in proof?
      <DecisionForm reload={()=>setAttempt(n=>n+1)} key={proof.version} endpoint={endpoint} proof={proof}/>:
      proof.status==="blocked"?<ul role="alert" className={s.error}>{proof.issues.map((issue,i)=><li key={i}>{issue}</li>)}</ul>:
      <p>{proof.status==="empty"?"No saved delivery to inspect.":"Couldn’t open this delivery."}</p>}
    <button type="button" className={s.open} disabled={!proof} onClick={()=>setAttempt(n=>n+1)}>Reload delivery</button>
  </section>;
}
