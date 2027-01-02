"use client";

import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {colourCode,emptyMaterial,fields,keys,referenceLink,type IntakeDraft,type Key,type Material} from "./client-intake";
import type { PublicIntakeDraft } from "./intake-cache";
import "./client-intake.css";

const icons = {
  name:<path d="M3 19 9 5l6 14M5 15h8m3-4c6-3 6 7 2 7-4 0-3-6 3-4v5"/>,
  logo:<path d="M12 2 21 8v9l-9 5-9-5V8zM3 8l9 5 9-5m-9 5v9M8 5l9 5v4"/>,
  colours:<><rect x="3" y="3" width="6.5" height="18" rx="1.6"/><path d="M10 10l5-5 4.3 4.4L9 20M14 15h7v6H7"/><circle cx="6.3" cy="17.6" r=".4"/></>,
  typography:<path d="M3 9V5h13v4M9.5 5v14M6 19h7m1-7h8m-4 0v7m-2 0h4"/>,
  other:<><path d="M3 18V5a1 1 0 0 1 1-1h5l2.5 3H20a1 1 0 0 1 1 1v10q0 2-2 2H5q-2 0-2-2Z"/><path d="M4 10h16"/></>,
  next:<path d="M4 12h16m-6-6 6 6-6 6"/>,back:<path d="M20 12H4m6-6-6 6 6 6"/>,
  add:<path d="M5 12h14M12 5v14"/>, close:<path d="M6 6l12 12M6 18 18 6"/>,
  edit:<path d="m4 16 12-12q1-1 2 0l2 2q1 1 0 2L8 20l-5 1ZM14 6l4 4"/>,
  upload:<path d="M12 16V3m-5 5 5-5 5 5M4 14v5q0 2 2 2h12q2 0 2-2v-5"/>,
  lock:<><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/></>,
  help:<><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 2.9q-1 .4-1 1.8M12 17v.2"/></>,
};
function Icon({name,size=20}:{name:keyof typeof icons;size?:number}){
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>;
}
function Thumb({file}:{file:File}){
  const [url,setUrl]=useState("");
  useEffect(()=>{
    const local=URL.createObjectURL(file);
    setUrl(local);
    return ()=>URL.revokeObjectURL(local);
  },[file]);
  return url?<img src={url} alt=""/>:null;
}
function Folder({items}:{items:IntakeDraft}){
  const logo=items.logo?.uploads.find(file=>file.type.startsWith("image/"));
  return <div className="scene" aria-hidden="true"><div className="object">
    <div className="shadow"/><div className="folder-back"/>
    <div className="specimen"><span>Aa</span><small>Regular&nbsp;&nbsp; / &nbsp;&nbsp;Italic</small></div>
    <div className="chips">{(items.colours?.value||"#ff774f #ffb8c6 #613026").split(" ").map(hex=><i key={hex} style={{background:hex}}/>)}</div>
    <div className="sheet">{logo?<Thumb file={logo}/>:items.name?<span>{items.name.value}</span>:<span className="genericmark">i.</span>}</div>
    <div className="clip"/><div className="folder-face"><b>i.</b><div className="ridges"/></div>
  </div></div>;
}
const options={keep:"Keep it",refine:"Refine it",replace:"Replace it",undecided:"Help me decide",inspiration:"Inspiration only"};
function intent(kind:Key,option:keyof typeof options){
  return ["colours","typography"].includes(kind)?options[option].replace(" it"," them"):options[option];
}

type Props = {
  items:IntakeDraft;
  review:boolean;
  setReview:(value:boolean)=>void;
  pending?:PublicIntakeDraft["pending"];
  edit?:(value:PublicIntakeDraft["pending"])=>void;
  change:(value:IntakeDraft)=>void;
  next:(useDraft:boolean)=>void;
  resume?:()=>void;
  notice:string;
};
export default function ClientIntake({items,change,next,resume,notice,pending,edit,review,setReview}:Props){
  const [sheet,setSheet]=useState<Key|"help"|"skip"|undefined>(pending?.kind);
  const pane=useRef<HTMLElement>(null);
  const saved=keys.filter(k=>items[k]);
  const has=saved.length>0;
  useLayoutEffect(()=>{if(pane.current){pane.current.scrollTop=0;pane.current.focus({preventScroll:true});}},[review]);
  function row(kind:Key){
    const [label,hint]=fields[kind];
    const item=items[kind];
    const pic=item?.uploads.find(file=>file.type.startsWith("image/"));
    return <button className={"asset"+(item?" filled":"")} key={kind} aria-label={(item?"Edit ":"Add ")+label}
      onClick={()=>setSheet(kind)}>
      <span className="symbol">{pic?<Thumb file={pic}/>:kind==="colours"&&item?
        <span className="dots">{item.value.split(" ").slice(0,3).map(hex=><i key={hex} style={{background:hex}}/>)}</span>:
        <Icon name={kind} size={26}/>}</span>
      <span className="rowcopy"><strong>{label}</strong><small>{item?(item.value||item.uploads.map(file=>file.name).join(", ")||item.reference):hint}</small></span>
      {item&&<span className="saved">{intent(kind,item.inspiration?"inspiration":item.disposition)}</span>}
      <span className="rowicon"><Icon name={item?"edit":"add"} size={item?17:20}/></span>
    </button>;
  }
  const actions=<div className="startactions">
    {has?<button className="text" onClick={()=>setSheet("skip")}>Start from scratch</button>:
      <button className="text" onClick={()=>setSheet("help")}><Icon name="help" size={17}/>How it works</button>}
    <button className="primary" onClick={()=>has?setReview(true):next(false)}>{has?"Review details":"Start from scratch"}<Icon name="next"/></button>
  </div>;
  return <div id="imt" data-testid="ava-intake">
    <div id="top" role="banner"><span className="brand"><b>i.</b>imprint.</span>
      <div className="trail"><span className="current" aria-current="step">Your brand</span><i/><span>Meet Ava</span><i/><span>Directions</span></div>
      <button className="brandHelp" onClick={resume??(()=>setSheet("help"))}>{resume?"Resume interview":"Help"}</button>
    </div>
    <main id="pane" ref={pane} tabIndex={-1} aria-label="Your brand">
      <div key={String(review)} className="enter">
        <section className={"spread "+(review?"review":"home")}>
          <div className="storycol">
            <div className="intro">
              {review?<><h1>Let’s check<br/> the details.</h1><p>Ava will start with what you’ve shared. You can still change any of it.</p></>:
                <><h1>What do you<br/> already have?</h1><p>Add anything you’d like to use. If all you have is an idea, start with that.</p></>}
              {notice&&<p className="draftMessage" role="status">{notice}</p>}
            </div>
            {review?<Folder items={items}/>:<div className="art openExample"><Folder items={items}/>
              <span className="caption">{has?"Your materials":"Your brand folder"}</span></div>}
          </div>
          {review?<div className="summary">
            {saved.map(k=><div className="item" key={k}>{row(k)}</div>)}
            <button className="text" onClick={()=>setReview(false)}><Icon name="add" size={17}/>Add something else</button>
            <p className="safe"><Icon name="lock" size={16}/><span>These drafts stay in this tab until you save them with Ava. You’ll choose which files she can review.</span></p>
          </div>:<div className="materials"><div className="rows">{keys.map(row)}</div>{actions}</div>}
        </section>
      </div>
    </main>
    <div id="dock">{review?<div className="actions">
      <button className="text" onClick={()=>setReview(false)}><Icon name="back" size={18}/>Back</button>
      <button className="primary" onClick={()=>next(true)}>Meet Ava<Icon name="next"/></button>
    </div>:<div className="mobileHome">{actions}</div>}</div>
    {sheet&&<Sheet kind={sheet} items={items} initial={pending?.kind===sheet ? pending.material : undefined}
      edit={edit} close={()=>{edit?.(undefined);setSheet(undefined);}}
      skip={()=>{change({});next(false);}}
      save={item=>{
        if(sheet==="help"||sheet==="skip")return;
        const updated={...items};
        if(item)updated[sheet]=item;
        else delete updated[sheet];
        if(!Object.keys(updated).length)setReview(false);
        change(updated);
      }}/>}
  </div>;
}

function Sheet({kind,items,close,save,skip,initial,edit}:{
  initial?:Material; edit?:Props["edit"];
  kind:Key|"help"|"skip"; items:IntakeDraft; close:()=>void; save:(item?:Material)=>void; skip:()=>void;
}){
  const dialog=useRef<HTMLDialogElement>(null),picker=useRef<HTMLInputElement>(null);
  const asset=kind!=="help"&&kind!=="skip";
  const [draft,setDraft]=useState(()=>asset?initial??items[kind]??emptyMaterial(kind):emptyMaterial("other"));
  const [hex,setHex]=useState("#DEF67E");
  const [dirty,setDirty]=useState(false);
  const [error,setError]=useState("");
  const notice=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    el.querySelector<HTMLInputElement>("[data-first]")?.focus();
    return ()=>el.close();
  },[]);
  useEffect(()=>{if(error)notice.current?.scrollIntoView({block:"nearest"});},[error]);
  function patch(partial:Partial<Material>){
    const material={...draft,...partial};
    setError("");
    setDraft(material);
    if(asset)edit?.({kind,material});
  }
  function add(files:FileList|null){
    if(!files?.length)return;
    const other=keys.reduce((sum,k)=>k!==kind?sum+(items[k]?.uploads.length??0):sum,0);
    const uploads=[...draft.uploads,...Array.from(files)];
    if(other+uploads.length>3)return setError("Choose up to three files across the whole folder.");
    if(uploads.some(file=>!["image/png","image/webp","image/jpeg","application/pdf"].includes(file.type)||!file.size||file.size>1_000_000))
      return setError("Choose PNG, JPEG, WebP or PDF files up to 1 MB each.");
    patch({uploads});
  }
  function withColour(){
    const code=colourCode(hex);
    if(!code){setError("Use six digits or letters, like #DEF67E.");return;}
    const value=Array.from(new Set([...draft.value.split(" ").filter(Boolean),code])).join(" ");
    if(value.length>119){setError("Choose up to 15 colours.");return;}
    setDirty(false);
    patch({value});
    return value;
  }
  function submit(){
    if(!asset)return;
    const value=kind==="colours"&&dirty?withColour():draft.value.trim();
    if(value===undefined)return;
    const reference=draft.reference.trim();
    if(reference&&!referenceLink(reference))return setError("Use a public HTTPS link without credentials, tracking or fragments.");
    if(draft.uploads.length&&!value)return setError("Describe the file so Ava knows what matters. Your file is still here.");
    if(reference&&!value)return setError("Add a note about the reference. Ava can read your notes but cannot visit the link.");
    if(!value&&!draft.uploads.length&&!reference)return setError(kind==="colours"?"Choose a colour and tap Add colour.":"Add something first, or choose Cancel.");
    save({...draft,value,reference});
    close();
  }
  const choice=draft.inspiration?"inspiration":draft.disposition;
  return <dialog aria-labelledby="intake-title" ref={dialog} onCancel={event=>{event.preventDefault();close();}}>
    <div className="dialoghead">
      <h2 id="intake-title">{asset?fields[kind][0]:kind==="skip"?"Start from scratch?":"How it works"}</h2>
      <button className="circle" aria-label="Close" onClick={close}><Icon name="close"/></button>
    </div>
    {asset?<><div className="body">
      {(kind==="name"||kind==="typography")&&<label className="field">
        {kind==="name"?"Write it exactly as it should appear":"Font names"}
        <input data-first autoComplete="off" maxLength={kind==="name"?48:90} value={draft.value}
          placeholder={kind==="name"?"Your brand name":"e.g. Instrument Sans"}
          onChange={e=>patch({value:e.target.value})}/>
      </label>}
      {kind==="name"&&draft.value.trim()&&<p className="sub">Display name <strong style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{draft.value.trim()}</strong></p>}
      {kind==="name"&&<p className="sub">Ava will give you a chance to share the story behind it.</p>}
      {kind==="colours"&&<>
        <div className="field">Pick a colour or type its code</div>
        <div className="colouradd">
          <input type="color" aria-label="Choose colour" value={colourCode(hex)??"#def67e"}
            onChange={e=>{setDirty(true);setHex(e.target.value.toUpperCase());}}/>
          <input id="hex" aria-label="Colour code" maxLength={7} value={hex}
            onChange={e=>{setDirty(true);setHex(e.target.value);}}/>
          <button className="minor" onClick={withColour}>Add colour</button>
        </div>
        <div className="coloursList">{draft.value.split(" ").filter(Boolean).map(code=>
          <button key={code} className="swatch" aria-label={"Remove "+code} onClick={()=>patch({value:draft.value.split(" ").filter(h=>h!==code).join(" ")})}>
            <i style={{background:code}}/>{code}<Icon name="close" size={16}/>
          </button>)}</div>
      </>}
      {(kind==="logo"||kind==="other")&&<>
        <div className="dropwrap">
          {draft.uploads.map((file,index)=><div key={index} className="upload">
            {file.type.startsWith("image/")?<Thumb file={file}/>:<Icon name="other" size={24}/>}
            <span>{file.name}</span>
            <button className="circle" aria-label={"Remove "+file.name} onClick={()=>patch({uploads:draft.uploads.filter((_,i)=>i!==index)})}><Icon name="close"/></button>
          </div>)}
          <input hidden multiple type="file" ref={picker} accept="image/png,image/jpeg,image/webp,application/pdf"
            onChange={event=>{add(event.target.files);event.target.value="";}}/>
          <button className="drop" onClick={()=>picker.current?.click()} onDragOver={event=>event.preventDefault()}
            onDrop={event=>{event.preventDefault();add(event.dataTransfer.files);}}>
            <Icon name="upload" size={25}/><span>{draft.uploads.length?"Add another file":"Choose a file"}</span>
            <small>PNG, JPEG, WebP or PDF up to 1 MB</small>
          </button>
        </div>
        {kind==="other"&&<label className="field">Or paste a link
          <input type="url" autoComplete="off" value={draft.reference} maxLength={300} placeholder="https://" onChange={e=>patch({reference:e.target.value})}/>
        </label>}
        <label className="field">{kind==="logo"?"Describe your logo":"What should Ava notice?"}
          <input value={draft.value} maxLength={145} onChange={e=>patch({value:e.target.value})} placeholder={kind==="logo"?"e.g. A green bird beside the name":"e.g. The colours on the wrapper"}/>
        </label>
      </>}
      <fieldset><legend>{fields[kind][2]}</legend>
        <div className="choices">{(Object.keys(options) as (keyof typeof options)[]).filter(option=>
          !(kind==="name"&&option==="refine")&&(kind==="other"||option!=="inspiration")).map(option=>
          <button className="choice" key={option} aria-pressed={choice===option} onClick={()=>patch({
            disposition:option==="inspiration"?"undecided":option,inspiration:option==="inspiration"
          })}>{intent(kind,option)}</button>)}</div>
      </fieldset>
      {choice==="refine"&&<label className="field">What should stay? <small>Optional</small>
        <input value={draft.preserve} maxLength={140} onChange={e=>patch({preserve:e.target.value})}/></label>}
      <div ref={notice} id="error" role="alert">{error}</div>
    </div>
    <div className="dialogfoot">
      {items[kind]?<button className="text danger" onClick={()=>{save();close();}}>Remove</button>:<button className="text" onClick={close}>Cancel</button>}
      <button className="primary" onClick={submit}>{fields[kind][3]}</button>
    </div></>:<>
      <div className="body">{kind==="skip"?<p>This removes your unsaved materials from the folder.</p>:
        <dl><dt>Bring what you have</dt><dd>Add a name, colours, fonts, a logo or references. Choose what to keep, refine or replace.</dd>
          <dt>Meet Ava</dt><dd>Review your notes and choose your permissions before anything is shared. You can also start with just an idea.</dd>
          <dt>Compare directions</dt><dd>Choose the direction that feels right for your brand.</dd></dl>}</div>
      <div className="dialogfoot"><button className="text" onClick={close}>{kind==="skip"?"Keep my materials":"Close window"}</button>
        {kind==="skip"&&<button className="primary" onClick={skip}>Start from scratch</button>}</div>
    </>}
  </dialog>;
}
