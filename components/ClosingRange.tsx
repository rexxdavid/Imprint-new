"use client";

import {useState} from "react";
import {rangeMatchesOffers,validProductRange,type ProductProposal,type ProductRange} from "../src/lib/product-range";
import styles from "./ava.module.css";

const questions:[keyof ProductProposal,string][]=[
  ["name","What would you call this concept?"],
  ["reason","Why add it to the range?"],
  ["category","How does it fit the category?"],
  ["priceLevel","How would it fit the price level? Leave any unconfirmed price open."],
  ["materials","What materials or service format would fit?"],
  ["story","How does it connect to your story?"],
];
const initial=():ProductRange=>({heroes:[""],proposals:[]});

export function ClosingRange({offers,saved,ready,waiting,save}:{
  offers:string[]; saved?:ProductRange; ready:boolean; waiting:boolean; save:(range:ProductRange|null)=>void;
}){
  if(!offers.length)return null;
  // Reset the editor only for a newly acknowledged version or a change to
  // the underlying offer. An unsuccessful request preserves the entire form.
  return <details id="ava-lead-offers" className={styles.savedDraft} data-testid="ava-range" open={!ready}>
    <summary>{ready&&saved?"Confirmed lead offers · "+saved.heroes.join(" · "):"Choose your lead products or services · Required for new work"}</summary>
    <Editor key={JSON.stringify([offers,saved])} offers={offers} saved={saved} waiting={waiting} save={save}/>
  </details>;
}

function Editor({offers,saved,waiting,save}:{
  offers:string[]; saved?:ProductRange; waiting:boolean; save:(range:ProductRange|null)=>void;
}){
  const [draft,setDraft]=useState<ProductRange>(saved??initial);
  const [attempted,setAttempted]=useState(false);
  const {heroes,proposals}=draft;
  const matches=rangeMatchesOffers(draft,offers);
  const unchanged=JSON.stringify(draft)===JSON.stringify(saved);
  const change=(value:ProductRange)=>{setAttempted(false);setDraft(value);};
  const add=()=>change({heroes,proposals:[...proposals,{name:"",reason:"",category:"",priceLevel:"",materials:"",story:""}]});
  const send=(range:ProductRange|null)=>{setAttempted(true);if(!waiting && (!range || matches))save(range);};
  return <form className={styles.nameCheck} onSubmit={event=>{event.preventDefault();if(!unchanged)send(draft);}}>
    <p>Choose at least one lead offer. Use one product family or service per line, in order of importance. Copy each name from your answer below.</p>
    {offers.map((offer,i)=><p key={i}>“{offer}”</p>)}
    <div className={styles.materials}>
      {heroes.map((name,i)=><div key={i} className={styles.extraField}>
        <label>Lead offer {i+1}
          <input value={name} required disabled={waiting} maxLength={90}
            onChange={e=>change({heroes:heroes.map((old,j)=>i===j?e.target.value:old),proposals})}/>
        </label>
        {heroes.length>1 && <button type="button" disabled={waiting||heroes.length<=proposals.length}
          onClick={()=>change({heroes:heroes.filter((_,j)=>j!==i),proposals})}>Remove offer {i+1}</button>}
      </div>)}
      <button type="button" disabled={waiting||heroes.some(s=>!s.trim())}
        onClick={()=>change({heroes:[...heroes,""],proposals})}>Add another lead offer</button>
      <p>Optional · You can suggest up to {heroes.length} {heroes.length===1?"concept":"concepts"}. These are ideas for review. Your lead offers always come first.</p>
      {proposals.map((item,i)=><fieldset key={i} disabled={waiting}>
        <legend>Proposed concept {i+1}</legend>
        {questions.map(([field,label])=><label key={field} className={styles.extraField}>{label}
          <input required value={item[field]} maxLength={field==="name"?90:200}
            onChange={e=>change({heroes,proposals:proposals.map((old,j)=>i===j?{...old,[field]:e.target.value}:old)})}/>
        </label>)}
        <button type="button" onClick={()=>change({heroes,proposals:proposals.filter((_,j)=>j!==i)})}>Remove concept {i+1}</button>
      </fieldset>)}
      {proposals.length<heroes.length&&<button type="button" disabled={waiting||!rangeMatchesOffers({heroes,proposals:[]},offers)}
        onClick={add}>Suggest a concept</button>}
    </div>
    <small>Use distinct names. Leave out personal details and claims about prices, ingredients, benefits or availability. Changing the confirmed offer resets this selection.</small>
    {attempted && !waiting && <p role="alert">{!validProductRange(draft)
      ?"Check for repeated names or unsupported claims. Explain why each concept fits."
      :!matches?"Use product or service names from your confirmed offer above."
      :"I couldn’t confirm this save. Check the current details and try again."}</p>}
    {saved&&unchanged&&<p role="status">Saved · {saved.heroes.join(" · ")}{saved.proposals.length>0?" · Proposed only · "+saved.proposals.map(p=>p.name).join(" · "):""}</p>}
    <div className={styles.tools}>
      <button type="submit" className={styles.primary} disabled={waiting||unchanged}>{proposals.length?"Confirm lead offers and concepts":"Confirm lead offers"}</button>
      {saved&&<button type="button" disabled={waiting} onClick={()=>send(null)}>Clear this selection</button>}
    </div>
  </form>;
}
