"use client";

import {useRef,useState,type FormEvent} from "react";
import {fingerprint,type CaseRecord,type Change,type Evidence} from "../../src/lib/identity-engine/logo-case";
import s from "./paid-logo.module.css";

const topics={
  feedback:["Feedback","What would you keep or change?"],
  decision:["Design decision","What was accepted, rejected or changed, and why?"],
  artwork:["Approved primary artwork","Who approved this artwork, when and why?"],
  application:["Brand application","Where was the logo used and how did it inform the design?"],
} as const;
type Topic=keyof typeof topics;
const limit=8*1024*1024;

// Never mount attachments in the document. Keep the original bytes and a
// fixed export extension, independent of the supplied MIME type or filename.
async function attachment(input:File) {
  if(!input.size || input.size>limit)throw Error("Choose a non-empty file up to 8 MB.");
  const suffix=input.name.split(".").pop()?.toLowerCase();
  const data=new Uint8Array(await input.arrayBuffer());
  const starts=(...values:number[])=>values.every((v,i)=>data[i]===v);
  let extension="";
  if(suffix==="png" && starts(137,80,78,71,13,10,26,10))extension="png";
  if((suffix==="jpg"||suffix==="jpeg") && starts(255,216,255))extension="jpg";
  if(suffix==="pdf" && starts(37,80,68,70,45))extension="pdf";
  if(suffix==="svg"){
    const source=new TextDecoder("utf-8",{fatal:true}).decode(data);
    if(/<!DOCTYPE|<!ENTITY|<\?(?!xml\s)|url\s*\(|javascript:|@import/i.test(source))
      throw Error("Choose a self-contained SVG with plain vector shapes.");
    const doc=new DOMParser().parseFromString(source,"image/svg+xml");
    if(doc.documentElement.tagName==="svg" && Array.from(doc.querySelectorAll("*")).every(el=>
      /^(?:svg|g|path|rect|polygon|polyline|circle|ellipse|line|title|desc|defs|clipPath)$/.test(el.tagName) &&
      Array.from(el.attributes).every(a=>!/^on|href|^style$|^src$/i.test(a.localName)&&!/url\s*\(|javascript:/i.test(a.value))
    ))extension="svg";
  }
  if(!extension)throw Error("Choose a plain SVG, PDF, PNG or JPEG with a matching extension.");
  const file=await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(Error("Could not read this file. Choose the original again."));
    reader.onload=()=>resolve(String(reader.result));
    reader.readAsDataURL(new Blob([data],{type:"application/octet-stream"}));
  });
  return {file,extension,sha256:await fingerprint(data)};
}

export function CaseJournal({record,change,disabled}:{record:CaseRecord;change:Change;disabled:boolean}){
  const [kind,setKind]=useState<Topic>("feedback");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const latest=useRef(record);
  latest.current=record;
  const artwork=kind==="artwork";
  const evidence=artwork || kind==="application";
  const selected=record.choice;
  const blocked=disabled||busy||(evidence&&!selected);
  async function append(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(blocked)return;
    const form=e.currentTarget,fields=new FormData(form);
    const note=String(fields.get("note")??"").trim();
    const construction=String(fields.get("construction")??"").trim();
    const original=fields.get("original");
    setError("");setBusy(true);
    try {
      if(!note || (artwork&&!construction))throw Error("Add the details of this decision.");
      if(artwork && (!fields.has("confirmed") || !(original instanceof File) || !original.name))
        throw Error("Attach the approved master and confirm its approval.");
      const details=artwork ? note+"\nConstruction — "+construction : note;
      const action=topics[kind][0];
      let saved=false;
      if(kind==="artwork" || kind==="application"){
        if(!selected)throw Error("Choose a logo to link this evidence.");
        const hasFile=original instanceof File && !!original.name;
        const item:Evidence={kind,details,choice:selected,core:record.core,at:new Date().toISOString(),
          name:hasFile?original.name:action,...(hasFile?await attachment(original):{})};
        if(latest.current!==record)throw Error("The study changed. Check the selected logo before adding this entry.");
        saved=await change({evidence:[...record.evidence,item]},action,item.name+" · "+details);
      } else saved=await change({},action,details);
      if(saved)form.reset();
    }catch(err){setError(err instanceof Error?err.message:"Could not add this entry.");}
    finally{setBusy(false);}
  }
  return <section className={s.journal} data-testid="case-journal">
    <div className={s.stack}>
      <span className={s.label}>Case study / Private</span>
      <h2>Creative journal</h2>
      <p className={s.note}>{selected
        ? "Linked to logo "+(selected.index+1)+" · v"+(selected.version+1)+(record.core?" · Core mark v"+(record.core.mark+1):"")
        : "Add study feedback now. Choose a logo to link artwork and applications."}</p>
      <label className={s.field}>Entry type
        <select data-testid="journal-kind" disabled={busy||disabled} value={kind}
          onChange={e=>{setKind(e.target.value as Topic);setError("");}}>
          {Object.entries(topics).map(([value,[label]])=><option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <form key={kind} onSubmit={append} className={s.stack}>
        <label className={s.field}>{topics[kind][1]}
          <textarea name="note" data-testid="journal-note" rows={3} required maxLength={1600} disabled={blocked}/>
        </label>
        {artwork && <label className={s.field}>How was the final mark constructed?
          <textarea name="construction" data-testid="journal-construction" rows={3} required maxLength={1600} disabled={blocked}/>
        </label>}
        {evidence && <>
          <label className={s.field}>{artwork?"Original approved master":"Application proof · optional"}
            <input type="file" name="original" data-testid="journal-file" required={artwork} disabled={blocked} accept=".svg,.pdf,.png,.jpg,.jpeg"/>
          </label>
          <p className={s.note}>Plain SVG, PDF, PNG or JPEG up to 8 MB. {record.clientStudy?"Files save to your project":"Files stay in this browser"} and are included in the private case download.</p>
        </>}
        {artwork && <label className={s.inline}>
          <input type="checkbox" name="confirmed" data-testid="journal-confirm" required disabled={blocked}/>
          I confirm this exact file was approved separately. This entry records that decision only.
        </label>}
        {error && <p role="alert" className={s.warn}>{error}</p>}
        <button data-testid="journal-submit" type="submit" className={s.secondary} disabled={blocked}>Add to journal</button>
      </form>
    </div>
    <details>
      <summary>Process history · {record.events.length} entries</summary>
      <ol className={s.stack}>
        {record.events.map((event,i)=><li key={i}>
          <strong>{record.clientStudy&&event.action==="Visual review requested rework"?"Ink drawing received":
            record.clientStudy&&event.action==="Both pencil studies need rework"?"Pencil studies saved without ink":event.action}</strong>
          <p className={s.note}>{new Date(event.at).toLocaleString()}
            {event.choice && " · Logo "+(event.choice.index+1)+" v"+(event.choice.version+1)}
            {event.core && " · Core mark v"+(event.core.mark+1)}</p>
          {event.detail && <p>{event.detail}</p>}
        </li>)}
      </ol>
    </details>
  </section>;
}
