"use client";
import { useState } from "react";
import type { AssetKey } from "../src/lib/status";
const FONTS=["Inter","Arial","Helvetica","Helvetica Neue","Roboto","Montserrat","Poppins","Manrope","DM Sans","Space Grotesk","Futura","Avenir","Gotham","Georgia","Times New Roman","Playfair Display","Baskerville","Garamond","Bodoni","Neue Haas Grotesk","Satoshi","General Sans","Clash Display","Lato","Open Sans","Nunito","Work Sans","Source Sans 3","IBM Plex Sans","Plus Jakarta Sans","Outfit","Raleway","Oswald","Merriweather","Libre Baskerville","Cormorant Garamond","Instrument Serif","Fraunces","Bricolage Grotesque","Not sure"];
const HEX=/^#[0-9a-f]{6}$/i;
export function ColourFields({value,onChange,disabled}:{value:string;onChange:(v:string)=>void;disabled:boolean}){
 const [hex,setHex]=useState("#D6F36A");
 const colours=value.split(/[,;\s]+/).filter(x=>HEX.test(x));
 const legacy=value&&colours.length===0?value:"";
 function add(){const v=hex.trim().toUpperCase();if(HEX.test(v)&&!colours.includes(v)&&colours.length<8){onChange([...colours,v].join(", "));setHex("#D6F36A")}}
 return <div className="asset-inputs"><label>Existing brand colours <span className="asset-help">Add up to 8 colours; these are your existing colours, not a proposed palette.</span></label><div className="asset-colour-controls"><input type="color" aria-label="Choose brand colour" value={HEX.test(hex)?hex:"#D6F36A"} onChange={e=>setHex(e.target.value.toUpperCase())} disabled={disabled}/><input type="text" aria-label="Colour HEX code" placeholder="#123456" value={hex} onChange={e=>setHex(e.target.value)} maxLength={7} disabled={disabled}/><button type="button" className="small" disabled={disabled||!HEX.test(hex.trim())||colours.length>=8||colours.includes(hex.trim().toUpperCase())} onClick={add}>Add colour</button></div>{legacy&&<p className="asset-help">Previously recorded: {legacy}</p>}<div className="asset-swatches">{colours.map(c=><div className="asset-swatch" key={c}><span style={{background:c}}/><code>{c}</code><button type="button" disabled={disabled} aria-label={"Remove "+c} onClick={()=>onChange(colours.filter(x=>x!==c).join(", "))}>×</button></div>)}</div></div>
}
export function FontFields({value,onChange,disabled}:{value:string;onChange:(v:string)=>void;disabled:boolean}){
 const [font,setFont]=useState(""),[role,setRole]=useState("Primary");
 const name=font.trim();
 const entries=value.split("\n").filter(Boolean);
 const entry=role+": "+name;
 const next=[...entries,entry].join("\n");
 const canAdd=!disabled&&!!name&&!entries.includes(entry)&&next.length<=500;
 function add(){if(canAdd){onChange(next);setFont("")}}
 return <div className="asset-inputs"><label>Existing typography <span className="asset-help">Type any font family or choose a suggestion. IMPRINT can research unfamiliar typefaces during the asset audit.</span></label><div className="asset-font-controls"><input type="text" list="imprint-font-suggestions" aria-label="Font family" placeholder="Type or choose a font" value={font} onChange={e=>setFont(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();add()}}} maxLength={120} disabled={disabled}/><datalist id="imprint-font-suggestions">{FONTS.map(f=><option key={f} value={f}/>)}</datalist><select aria-label="Font role" value={role} onChange={e=>setRole(e.target.value)} disabled={disabled}>{["Primary","Secondary","Headings","Body","Other"].map(r=><option key={r}>{r}</option>)}</select></div><div className="asset-font-preview" style={{fontFamily:name&&name!=="Not sure"?'"'+name.replace(/["\\]/g,"")+'", sans-serif':"inherit"}}>Aa <small>Local preview only; exact font and licensing verified during research.</small></div><button type="button" className="small" disabled={!canAdd} onClick={add}>Add font</button><div className="asset-font-list">{entries.map((entry,i)=><div key={i}><span>{entry}</span><button type="button" disabled={disabled} aria-label={"Remove "+entry} onClick={()=>onChange(entries.filter((_,j)=>j!==i).join("\n"))}>×</button></div>)}</div></div>
}
export function UploadFields({assetKey,files,onUpload,disabled}:{assetKey:AssetKey;files:{id:string;assetKey:string;filename:string}[];onUpload:(file:File)=>void;disabled:boolean}){
 const saved=files.filter(f=>f.assetKey===assetKey);
 return <div className="asset-inputs"><label className="asset-upload">Upload {assetKey==="logo"?"your logo":assetKey==="guidelines"?"brand guidelines":"a product photograph"}<span className="asset-help">PNG, JPG, WebP or PDF · max 1.2 MB per file · 4 files per interview</span><input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" aria-label={"Upload "+assetKey} disabled={disabled||files.length>=4} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)onUpload(file)}}/></label>{saved.length>0&&<div className="asset-font-list">{saved.map(f=><div key={f.id}><span>✓ {f.filename}</span><small>Saved</small></div>)}</div>}</div>
}
