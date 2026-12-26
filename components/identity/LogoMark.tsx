import { useState, useRef, type PointerEvent } from "react";
import { markSvg,markPng,markPdf,parseMarkArt,type MarkArt } from "../../src/lib/identity-engine/mark-art";
import { type CaseRecord,type Change,type MarkVersion, sameChoice,markFiles, filePart,
  corePackage,tileSvg,downloadFile } from "../../src/lib/identity-engine/logo-case";
import {caseZip} from "../../src/lib/identity-engine/logo-case-store";
import s from "./paid-logo.module.css";

function thumb(svg:string) {return "data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);}
function paper(colour:string){
  const [r,g,b]=[1,3,5].map(i=>parseInt(colour.slice(i,i+2),16));
  return r*.299+g*.587+b*.114>164?"#24312b":"#ffffff";
}
type Handle={x:number;y:number;xi?:number;yi?:number;path:number};
function points(art:MarkArt) {
  const result:Handle[]=[];
  art.paths.forEach((path,p)=>{
    let x=0,y=0,k=0;
    for(const part of path.split(/(?=[MLHVQCZ])/)){
      const op=part[0];
      if(op==="Z")continue;
      const v=part.slice(1).split(" ").map(Number);
      if(op==="H")result.push({x:x=v[0],y,xi:k++,path:p});
      else if(op==="V")result.push({x,y:y=v[0],yi:k++,path:p});
      else for(let i=0;i<v.length;i+=2)result.push({x:x=v[i],y:y=v[i+1],xi:k++,yi:k++,path:p});
    }
  });
  return result;
}

function MarkEditor({base,save}:{base?:MarkVersion;save:(art:MarkArt,ink:string,reason:string)=>Promise<boolean>}){
  const [paths,setPaths]=useState(base?.art.paths.join("\n")??"");
  const [ink,setInk]=useState(base?.ink??"#111111");
  const [reason,setReason]=useState("");
  const [busy,setBusy]=useState(false);
  const dragging=useRef<Handle|null>(null);
  let art:MarkArt|undefined;
  try{art=parseMarkArt({paths:paths.trim().split("\n")});}catch{/* keep the draft editable */}
  function move(e:PointerEvent<SVGSVGElement>){
    const h=dragging.current;
    if(!h || !art)return;
    const rect=e.currentTarget.getBoundingClientRect();
    const coord=(v:number)=>String(Math.max(0,Math.min(100,Math.round(1000*v)/10)));
    const next=[...art.paths];
    let i=0;
    next[h.path]=next[h.path].replace(/[0-9.]+/g,n=>{
      const k=i++;
      if(k===h.xi)return coord((e.clientX-rect.left)/rect.width);
      if(k===h.yi)return coord((e.clientY-rect.top)/rect.height);
      return n;
    });
    try{setPaths(parseMarkArt({paths:next}).paths.join("\n"));}catch{/* don't collapse the shape */}
  }
  return <form className={s.edit} onSubmit={async e=>{
    e.preventDefault();
    if(!art||busy||!reason.trim())return;
    setBusy(true);
    try{await save(art,ink,reason.trim());}finally{setBusy(false);}
  }}>
    {art && <><svg viewBox="0 0 100 100" aria-label="Editable standalone mark" className={s.editArt}
      style={{background:paper(ink)}} onPointerMove={move}
      onPointerDown={e=>{const id=e.target instanceof SVGCircleElement?Number(e.target.dataset.handle):-1;
        dragging.current=points(art!)[id]??null;
        if(dragging.current)e.currentTarget.setPointerCapture(e.pointerId);}}
      onLostPointerCapture={()=>{dragging.current=null;}}>
      {art.paths.map((d,i)=><path key={i} d={d} fillRule="evenodd" fill={ink}/>)}
      {points(art).map((h,i)=><circle key={i} data-handle={i} cx={h.x} cy={h.y} r="1.55" fill="#d6f36a" stroke="#194937" strokeWidth=".45"/>)}
    </svg><p className={s.note}>Drag a point to adjust the outline. Straight horizontal and vertical edges stay aligned.</p></>}
    <label className={s.inline}>Mark colour<input type="color" value={ink} onChange={e=>setInk(e.target.value)}/>{ink}</label>
    <details open={!base || undefined}><summary>Editable paths</summary>
      <label className={s.field}>One filled shape per line
        <textarea rows={5} maxLength={2210} value={paths} onChange={e=>setPaths(e.target.value)}/>
      </label>
      <p className={s.note}>Use closed absolute M L H V Q C Z paths in a 100 × 100 square. Include holes in the same path. Up to eight shapes.</p>
    </details>
    {!art && <p role="alert">Enter a valid closed outline to preview it.</p>}
    <label className={s.field}>What changed and why?
      <textarea value={reason} onChange={e=>setReason(e.target.value)} required maxLength={500} rows={2}/>
    </label>
    <button className={s.primary} disabled={!art||busy||!reason.trim()}>Save mark version</button>
  </form>;
}

export function LogoMark({record,change,index,version,disabled,view,setView}:{
  view:number|null;setView:(next:number|null)=>void;
  record:CaseRecord;change:Change;index:number;version:number;disabled:boolean;
}) {
  const history=record.marks[index]??[];
  const [edit,setEdit]=useState(false);
  const [rules,setRules]=useState("");
  const [error,setError]=useState("");
  const [working,setWorking]=useState(false);
  const revision=view??history.length-1;
  const mark=history[revision];
  const selected=sameChoice(record.choice,{index,version});
  const approved=record.core?.index===index && record.core.mark===revision;
  const prefix=filePart(record.brief.name)+"-logo-"+(index+1)+"-mark-v"+(revision+1);
  async function save(art:MarkArt,ink:string,reason:string){
    const next:MarkVersion={...(mark??{
      kind:record.brief.secondary==="monogram"?"monogram" as const:"symbol" as const,
      initials:record.brief.initials,story:record.study!.directions[index].idea,construction:reason,
    }),art,ink,reason,at:new Date().toISOString()};
    const ok=await change({marks:{...record.marks,[index]:[...history,next]}},
      "Mark version saved","Logo "+(index+1)+" · v"+(history.length+1)+" · "+reason);
    if(ok){setView(null);setEdit(false);setRules("");}
    return ok;
  }
  async function download(format:"svg"|"pdf"|"png"|"zip"){
    setWorking(true);setError("");
    try{
      const {art,ink}=mark;
      if(format==="svg")downloadFile(prefix+".svg",markSvg(art,ink),"image/svg+xml");
      if(format==="pdf")downloadFile(prefix+".pdf",markPdf(art,ink),"application/pdf");
      if(format==="png")downloadFile(prefix+".png",await markPng(art,ink));
      if(format==="zip")downloadFile(prefix+".zip",caseZip(await markFiles(mark,"mark",approved?record.core?.rules:undefined,record.clientStudy)));
    }catch{setError("The mark could not be exported. Your saved drawing is unchanged.");}
    finally{setWorking(false);}
  }
  return <section className={s.companion} data-testid="paid-mark">
    <div className={s.row}><span className={s.label}>{(mark?.kind??record.brief.secondary)==="monogram"?"Monogram · "+(mark?.initials??record.brief.initials):mark?.kind==="symbol"||record.brief.secondary==="symbol"?"Standalone symbol":"Secondary mark"}</span>
      {mark && <span className={s.note}>{approved?"Approved for test":"Draft"} · v{revision+1}</span>}</div>
    {mark ? <>
      <div className={s.specimen} style={{background:paper(mark.ink)}}>
        <img src={thumb(markSvg(mark.art,mark.ink))} alt={"Separate mark for "+record.study!.directions[index].title}/>
      </div>
      {history.length>1 && <div className={s.inline}>{history.map((m,i)=>
        <button key={i} className={s.version} aria-pressed={i===revision} onClick={()=>{setView(i);setEdit(false);}}>
          Mark v{i+1}{record.core?.index===index && record.core.mark===i?" ✓":""}</button>)}</div>}
      <p>{mark.story}</p>
      <details><summary>Construction and use</summary><p>{mark.construction}</p>
        <p>{mark.reason}</p><p>{approved?record.core?.rules:"Review the separate artwork against the sketch before approving it."}</p>
      </details>
      <div className={s.formats}>{(["svg","png","pdf","zip"] as const).map(f=>
        <button key={f} disabled={working} className={s.link} data-testid={"paid-mark-"+f}
          onClick={()=>void download(f)}>{f==="zip"?"All files ↓":f.toUpperCase()+" ↓"}</button>)}</div>
      <p className={s.note}>The ZIP includes editable paths, colour, black and white versions, transparent PNGs, vector PDFs and usage notes.</p>
    </>:<p role="status">This sketch has no usable vector for its secondary mark. Supply an outline to create a separate asset.</p>}
    {error && <p role="alert">{error}</p>}
    <button className={s.secondary} disabled={disabled} onClick={()=>setEdit(!edit)}>{edit?"Cancel edits":mark?"Refine mark":"Add editable paths"}</button>
    {edit && <MarkEditor base={mark} save={save}/>}
    {mark && selected && !approved && !edit && <>
      <label className={s.field}>Where and how can this mark be used?
        <textarea rows={2} value={rules} maxLength={500} placeholder="Alone on a spine. Keep both openings clear." data-testid="paid-rules" onChange={e=>setRules(e.target.value)}/>
      </label>
      <button className={s.primary} data-testid="paid-pin" disabled={disabled||!rules.trim()}
        onClick={()=>void change({core:{index,version,mark:revision,rules:rules.trim(),at:new Date().toISOString()}},
          "Mark approved for Core elements","Mark v"+(revision+1)+" · "+rules.trim())}>
        {record.core?"Replace selected mark":"Approve mark for Core elements"}</button>
      <p className={s.note}>Confirm the shape, letters, colour and fit with the chosen logo. This choice applies to this study only.</p>
    </>}
  </section>;
}

export function CoreMark({record,change,disabled}:{record:CaseRecord;change:Change;disabled:boolean}){
  const link=record.core;
  if(!link)return null;
  const mark=record.marks[link.index][link.mark];
  const tile=tileSvg(mark);
  const file=filePart(record.brief.name)+"-core-mark-v"+(link.mark+1);
  return <section className={s.core} data-testid="paid-core">
    <div className={s.specimen} style={{background:paper(mark.ink)}}>
      <img src={thumb(markSvg(mark.art,mark.ink))} alt="Protected standalone mark"/>
    </div>
    <div className={s.stack}>
      <span className={s.label}>Core elements / Proof</span>
      <h3>{record.study!.directions[link.index].title} · Mark v{link.mark+1}</h3>
      <p>{link.rules}</p>
      <p className={s.note}>The original is protected. A repeat has its own approval and file. Switching the selected logo or version releases this link.</p>
      <div className={s.inline}>
        <button className={s.link} onClick={async()=>downloadFile(file+".json",JSON.stringify(await corePackage(record),null,2),"application/json")}>Download Core element ↓</button>
        <button className={s.link} disabled={disabled} onClick={()=>void change({core:undefined},"Mark released","Keep primary logo only")}>Use logo only</button>
      </div>
      <div className={s.repeat} style={{backgroundColor:paper(mark.ink),backgroundImage:'url("'+thumb(tile)+'")'}} role="img" aria-label="Proposed repeating mark pattern"/>
      {link.repeat?<div className={s.inline}>
        <button className={s.link} data-testid="paid-tile" onClick={()=>downloadFile(file+"-repeat.svg",tile,"image/svg+xml")}>Download repeat SVG ↓</button>
        <button className={s.link} disabled={disabled} onClick={()=>void change({core:{...link,repeat:false}},"Repeat removed")}>Remove repeat</button>
      </div>:<button className={s.secondary} data-testid="paid-repeat" disabled={disabled}
        onClick={()=>void change({core:{...link,repeat:true}},"Repeat approved for test","Staggered rows of the unchanged mark")}>Approve repeat for test</button>}
    </div>
  </section>;
}
