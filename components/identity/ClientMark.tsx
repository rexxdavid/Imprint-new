"use client";

import {useEffect,useMemo,useState} from "react";
import {ImprintResearchStage} from "../naming/ImprintResearchMotion";
import {caseZip} from "../../src/lib/identity-engine/logo-case-store";
import {downloadFile,filePart,markFiles,sameChoice,type CaseRecord,type Change,type Choice,type MarkVersion} from "../../src/lib/identity-engine/logo-case";
import type {LogoCrop} from "../../src/lib/identity-engine/logo-crop";
import {detectCrop,readWordmark} from "../../src/lib/identity-engine/logo-proof";
import {suggestMarkFocus,trimNeighbour} from "../../src/lib/identity-engine/mark-focus";
import SymbolWorkbench from "./SymbolWorkbench";
import LogoComponent from "./LogoComponent";
import {traceParts} from "../../src/lib/identity-engine/mark-trace";
import {markSvg,markPdf,markPng} from "../../src/lib/identity-engine/mark-art";
import {logoInitials,type LogoProject} from "../../src/lib/identity-engine/logo-contract";
import {Frame} from "./SketchProof";
import s from "./client-mark.module.css";

type Props={record:CaseRecord;choice:Choice;change:Change;saving:boolean;failure:string;onContinue:()=>void};
type Source=Awaited<ReturnType<typeof readWordmark>>&ReturnType<typeof suggestMarkFocus>&{url:string};
const graphic=(svg:string)=>"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);

function Exports({mark,name,rules}:{mark:MarkVersion;name:string;rules?:string}){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  async function save(format:string){
    setBusy(true);setError(false);
    try{
      if(format==="SVG")downloadFile(name+".svg",markSvg(mark.art,mark.ink),"image/svg+xml");
      if(format==="PNG")downloadFile(name+".png",await markPng(mark.art,mark.ink));
      if(format==="PDF")downloadFile(name+".pdf",markPdf(mark.art,mark.ink),"application/pdf");
      if(format==="All files")downloadFile(name+".zip",caseZip(await markFiles(mark,"mark",rules,true)));
    }catch{setError(true);}
    finally{setBusy(false);}
  }
  return <div className={s.exports}>
    {["SVG","PNG","PDF","All files"].map(f=><button key={f} type="button" disabled={busy}
      onClick={()=>void save(f)}>{f} ↓</button>)}
    {error&&<span role="alert">The export failed. Your drawing is unchanged.</span>}
  </div>;
}

export default function ClientMark(props:Props & {project:Omit<LogoProject,"sessionId">;token:string;onBusyChange:(busy:boolean)=>void}){
  const {record,choice,project}=props;
  const {index,version}=choice;
  const {secondary}=record.brief;
  const strategy=record.study?.directions[index]?.strategy;
  const linked=record.core&&sameChoice(record.core,choice)?record.marks[index]?.[record.core.mark]:undefined;
  const monogram=secondary==="monogram";
  const alternative=monogram||secondary==="symbol"||secondary==="surprise";
  const graphicOnly=strategy?.presentation==="symbol"&&["abstract","pictorial","mascot","emblem"].includes(strategy.form);
  const [reuse,setReuse]=useState(()=>linked?!!linked.component:!alternative||
    (monogram?graphicOnly:graphicOnly||strategy?.presentation==="lockup"||strategy?.form==="combination"));
  const [busy,setBusy]=useState(false);
  function activity(value:boolean){setBusy(value);props.onBusyChange(value);}
  return <>
    {alternative&&!(monogram&&graphicOnly)&&<div className={s.modes} role="group" aria-label="Icon source">
      <button type="button" data-testid="use-logo-icon" aria-pressed={reuse} disabled={busy||props.saving}
        onClick={()=>setReuse(true)}>From my logo</button>
      <button type="button" data-testid="research-new-icon" aria-pressed={!reuse} disabled={busy||props.saving}
        onClick={()=>setReuse(false)}>{monogram?"Trace initials":"New symbol"}</button>
    </div>}
    {reuse?<LogoComponent key={record.id+"-"+index+"-"+version} {...props}
      stale={record.source?.sourceRevision!==project.sourceRevision} onBusyChange={activity} Exports={Exports}/>:
      monogram?<Monogram {...props}/>:<SymbolWorkbench {...props} Exports={Exports} onBusyChange={activity}/>}
  </>;
}

function Monogram({record,choice,change,saving,failure,onContinue}:Props){
  const {index,version}=choice;
  const {brief,core}=record,concept=record.study!.directions[index],sketch=record.book[index][version];
  const versions=record.marks[index]??[];
  const linked=core&&sameChoice(core,choice)?versions[core.mark]:undefined;
  const [source,setSource]=useState<Source|null>();
  const [framing,setFraming]=useState(false);
  const [override,setOverride]=useState<LogoCrop>();
  const [edit,setEdit]=useState(!linked||!!linked.component);
  const [custom,setCustom]=useState<LogoCrop[]>();
  const [rules,setRules]=useState(core?.rules??"Use the mark on its own or beside the logo. Keep its proportions and clear space.");
  const [checked,setChecked]=useState(false);
  const [focus,setFocus]=useState(0);
  const initials=brief.initials||logoInitials(brief.name);
  const kind="monogram";
  const title=concept.title+" · v"+(version+1);
  const prefix=filePart(brief.name)+"-logo-"+(index+1)+"-v"+(version+1)+"-mark";
  useEffect(()=>{
    let live=true;
    async function prepare(){
      const crop=override??sketch.crop??await detectCrop(sketch.image);
      if(!crop)return null;
      const wordmark=await readWordmark(sketch.image,crop);
      const image=wordmark.ctx.getImageData(0,0,crop.width,crop.height);
      const proposed=suggestMarkFocus(image.data,crop.width,crop.height,brief,concept);
      return {...wordmark,...proposed,url:wordmark.canvas.toDataURL("image/png")};
    }
    void prepare().then(data=>{if(live)setSource(data);}).catch(()=>{if(live)setSource(null);});
    return ()=>{live=false;};
  },[sketch,override,brief,concept]);
  const boxes=custom??source?.boxes;
  const draft=useMemo(()=>{
    if(!source||!boxes?.length)return;
    if((boxes.length!==(initials.match(/\p{L}/gu)??[]).length ||
      !(initials.match(/\p{L}\p{M}*/gu)??[]).every(c=>brief.name.normalize("NFC").toUpperCase().includes(c.toUpperCase()))))return;
    const slices=boxes.map(b=>{
      const image=source.ctx.getImageData(b.x,b.y,b.width,b.height);
      return !custom?trimNeighbour(image):image;
    });
    const art=traceParts(slices);
    if(!art)return;
    const mark:MarkVersion={kind,art,ink:"#151612",at:"",initials,
      story:"The initials come directly from the highlighted lettering in “"+concept.title+"”.",
      construction:"Trace the selected initials from logo v"+(version+1)+
        (boxes.length>1?". Align the shapes on a shared baseline.":". Preserve the original proportions."),
      reason:custom?"Adjusted the source detail.":"Derived from the chosen logo.",
      trace:{logo:choice,crop:source.crop,boxes,mode:"outline",adjusted:!!custom||!!override}};
    return {mark};
  },[source,boxes,initials,kind,choice,brief.name,concept,version,override,custom]);
  const mark=edit?draft?.mark:linked;
  const box=boxes?.[focus];
  const changed=()=>setChecked(false);
  function reset(){setCustom(undefined);setFocus(0);changed();}
  async function approve(){
    if(!draft||!checked||failure||saving||!rules.trim())return;
    const at=new Date().toISOString();
    const ok=await change({marks:{...record.marks,[index]:[...versions,{...draft.mark,at}]},
      core:{...choice,mark:versions.length,at,rules:rules.trim()}},
      "Mark selected for Core elements",title+" · "+draft.mark.construction+" "+rules.trim());
    if(ok){setEdit(false);window.scrollTo(0,0);}
  }
  if(source===undefined&&edit)return <ImprintResearchStage context="mark" caption="Identity System / Secondary mark"
    title={"Tracing "+brief.name} detail={"Looking for the defining detail in "+concept.title+"."}/>;
  return <section className={s.stage} data-testid="client-mark">
    <span className={s.label}>Identity System / {title}</span>
    <h1>{brief.name} in a {kind}</h1>
    {failure&&<p role="alert">{failure}</p>}
    {edit&&(!source||framing)?<div className={s.frame}>
      <h2>Frame the logo</h2>
      <p>Leave out the notes and pencil studies. We’ll use the letters inside your frame.</p>
      <Frame sketch={{...sketch,crop:source?.crop}} disabled={saving} apply={crop=>{
        if(crop){setSource(undefined);setOverride({...crop});reset();setFraming(false);}
        else setFraming(false);
      }}/>
    </div>:<div className={s.grid}>
      <div className={s.source}>
        <h2>{edit?"From the logo":"Selected logo"}</h2>
        {source&&<div className={s.word}>
          <img src={source.url} alt={brief.name+" · "+concept.title}/>
          {edit&&boxes?.map((b,i)=><span key={i} data-active={focus===i} style={{
            left:100*b.x/source.crop.width+"%",top:100*b.y/source.crop.height+"%",
            width:100*b.width/source.crop.width+"%",height:100*b.height/source.crop.height+"%"}}/>)}
        </div>}
        <p>{concept.idea}</p>
        {edit&&source&&box&&boxes&&<>
          <p className={s.note}>{custom?"You’ve adjusted the source. Check the new outline below.":source.detail}</p>
          <details open={!draft||!source.confident||undefined}>
            <summary>Adjust the detail</summary>
            {boxes.length>1&&<div className={s.toggle}>{boxes.map((_,i)=><button type="button" key={i}
              aria-pressed={focus===i} onClick={()=>setFocus(i)}>Part {i+1}</button>)}</div>}
            <div className={s.sliders}>
              {(["Left","Right","Top","Bottom"] as const).map(edge=>{
                const horizontal=edge==="Left"||edge==="Right";
                const minEdge=edge==="Left"||edge==="Top";
                const start=horizontal?box.x:box.y;
                const end=start+(horizontal?box.width:box.height);
                return <label key={edge}>{edge}<input type="range" min={minEdge?0:start+12}
                  max={minEdge?Math.max(0,end-12):horizontal?source.crop.width:source.crop.height}
                  value={minEdge?start:end} onChange={e=>{
                    const value=Number(e.target.value);
                    const a=minEdge?value:start,z=minEdge?end:value;
                    const updated=horizontal?{...box,x:a,width:z-a}:{...box,y:a,height:z-a};
                    setCustom(boxes.map((b,i)=>i===focus?updated:b));changed();
                  }}/></label>;
              })}
            </div>
            <div className={s.exports}><button type="button" onClick={reset}>Reset detail</button>
              <button type="button" onClick={()=>setFraming(true)}>Adjust full crop</button></div>
          </details>
        </>}
      </div>
      <div>
        {mark?<>
          <div className={s.sample}>
            <span className={s.label}>{edit?"Draft":"Selected"} / {initials}</span>
            <img className={s.icon} alt={"Separate "+kind+" for "+brief.name} src={graphic(markSvg(mark.art,mark.ink))}/>
            {source&&<div className={s.lockup}><img alt="" src={graphic(markSvg(mark.art,mark.ink))}/>
              <img alt={brief.name} src={source.url}/></div>}
          </div>
          <Exports name={prefix+(edit?"-draft":"-"+((core?.mark??0)+1))} mark={mark} rules={edit?undefined:core?.rules}/>
          <p>{mark.story}</p>
          {edit?<><details><summary>Core elements usage</summary>
            <textarea aria-label="Mark usage rules" maxLength={500} value={rules} onChange={e=>setRules(e.target.value)}/>
          </details>
          <label className={s.check}><input type="checkbox" data-testid="mark-check" checked={checked} onChange={e=>setChecked(e.target.checked)}/>
            {"I can read "+initials+" in this monogram."}</label>
          <button type="button" className={s.cta} data-testid="select-mark" disabled={!checked||saving||!!failure||!rules.trim()}
            onClick={()=>void approve()}>{saving?"Saving…":linked?"Replace selected mark":"Use this "+kind}</button></>:
          <><p data-testid="mark-saved" role="status">Saved for Core elements in this study.</p>
            <button type="button" className={s.link} onClick={()=>{reset();setEdit(true);}}>Refine from logo</button></>}
        </>:<p role="status">We couldn’t isolate {initials} in this area. Adjust the frame or keep the logo on its own.</p>}
      </div>
    </div>}
    <div className={s.footer}>
      {edit&&linked&&!linked.component&&<button type="button" className={s.link} onClick={()=>{setEdit(false);setFraming(false);}}>Keep selected mark</button>}
      <button type="button" data-testid="mark-to-type" className={edit?s.link:s.cta} disabled={saving||!!failure}
        onClick={onContinue}>{edit&&!linked?"Continue without a mark":edit?"Continue with saved mark":"Continue to typography"} →</button>
    </div>
  </section>;
}
