"use client";
import {useEffect,useState,type FormEvent} from "react";
import type {PriceRule,UsageEvent,UsageTotal} from "../src/lib/ai-usage";
type Event=UsageEvent&{estimate:{usd:number|null;knownUsd:number;missing:string[]}};
type Report={sessions:UsageTotal[];runs:UsageTotal[];engines:UsageTotal[];days:UsageTotal[];months:UsageTotal[];steps:UsageTotal[];prices:PriceRule[];events?:Event[];recording:string};
const usd=(v:number)=>v.toLocaleString("en-US",{style:"currency",currency:"USD",minimumFractionDigits:4,maximumFractionDigits:6});
const duration=(ms:number)=>ms<1000?ms+" ms":(ms/1000).toFixed(1)+" s";
const initial:PriceRule={provider:"openai",model:"gpt-4.1",unit:"inputTokens",variant:"",per:1000000,usd:2};
async function request(path:string,body?:unknown){const r=await fetch(path,{credentials:"same-origin",cache:"no-store",...(body?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{})});const data=await r.json();if(!r.ok)throw Error(data.error||"Request failed.");return data;}
function Cost({row}:{row:UsageTotal}){return row.noUsage?<>No recorded usage</>:<>{usd(row.estimatedUsd)}{row.unpricedCalls>0&&<small> + {row.unpricedCalls} unpriced call{row.unpricedCalls===1?"":"s"}</small>}</>;}
export function AdminCosts(){
  const [report,setReport]=useState<Report>(),[detail,setDetail]=useState<Report>(),[session,setSession]=useState("");
  const [filters,setFilters]=useState({from:"",to:"",brand:"",engine:""}),[query,setQuery]=useState("");
  const [error,setError]=useState(""),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
  const [sort,setSort]=useState<"date"|"brandName"|"estimatedUsd"|"status"|"elapsedMs"|"engines">("date"),[desc,setDesc]=useState(true),[view,setView]=useState<"sessions"|"runs">("sessions");
  const [rule,setRule]=useState<PriceRule>(initial);
  async function load(q=query){setBusy(true);setError("");try{setReport(await request("/api/admin/costs"+q));}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  useEffect(()=>{void load("");},[]); // Admin auth is rechecked on every request.
  async function open(id:string){setSession(id);setBusy(true);setError("");try{setDetail(await request("/api/admin/costs?session="+encodeURIComponent(id)));}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  function apply(e:FormEvent){e.preventDefault();const p=new URLSearchParams();Object.entries(filters).forEach(([k,v])=>{if(v)p.set(k,v);});const q=p.size?"?"+p:"";setQuery(q);setDetail(undefined);setSession("");void load(q);}
  async function save(e:FormEvent){e.preventDefault();setBusy(true);setError("");try{await request("/api/admin/costs",rule);setNotice("Price saved. Estimates now use the updated table.");await load();if(session)await open(session);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  function order(field:typeof sort){setDesc(sort===field?!desc:true);setSort(field);}
  const rows=[...(report?.[view]??[])].sort((a,b)=>{const av=a[sort],bv=b[sort];const d=typeof av==="number"&&typeof bv==="number"?av-bv:String(av).localeCompare(String(bv));return desc?-d:d;});
  const totals=(title:string,items:UsageTotal[])=> <section className="studio-card"><div className="studio-card-head"><h2>{title}</h2></div><div className="studio-table-wrap"><table className="studio-table"><thead><tr><th>Group</th><th>Calls</th><th>Failures / retries</th><th>Estimated USD</th></tr></thead><tbody>{items.map(r=><tr key={r.key}><th>{r.key}</th><td>{r.calls}</td><td>{r.failures} / {r.retries}</td><td><Cost row={r}/></td></tr>)}</tbody></table></div></section>;
  return <section className="studio-enter admin-costs" aria-busy={busy}>
    <div className="studio-heading"><div><h1>Usage & cost estimates</h1><p>Private operational metadata. All amounts are estimates from recorded usage and your price table.</p></div><button className="studio-action" disabled={busy} onClick={()=>void load()}>Refresh</button></div>
    {error&&<p className="studio-banner error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    <form className="studio-toolbar" onSubmit={apply}>
      <label>From (UTC)<input type="date" value={filters.from} onChange={e=>setFilters({...filters,from:e.target.value})}/></label>
      <label>Through (UTC)<input type="date" value={filters.to} onChange={e=>setFilters({...filters,to:e.target.value})}/></label>
      <label>Brand<input type="search" value={filters.brand} onChange={e=>setFilters({...filters,brand:e.target.value})}/></label>
      <label>Engine<select value={filters.engine} onChange={e=>setFilters({...filters,engine:e.target.value})}><option value="">All engines</option>{["ava","naming","logo","core","studio","foundation"].map(e=><option key={e}>{e}</option>)}</select></label>
      <button className="studio-action" disabled={busy}>Apply</button>
      <a className="studio-action" href={"/api/admin/costs"+query+(query?"&":"?")+"format=csv"}>Export CSV</a>
      <a className="studio-action" href={"/api/admin/costs"+query+(query?"&":"?")+"format=csv&view=steps"}>Export steps CSV</a>
    </form>
    {report&&<>
      <p className="studio-note">{report.recording} Failed requests and retries remain in the totals. Usage status describes recorded calls; delivery approval and job access are checked separately. Duration is elapsed run time; individual steps show active request time.</p>
      <div className="studio-toolbar"><label>List<select value={view} onChange={e=>setView(e.target.value as typeof view)}><option value="sessions">Founder sessions</option><option value="runs">Engine runs</option></select></label></div>
      <div className="studio-card"><div className="studio-table-wrap"><table className="studio-table"><thead><tr>
        <th><button onClick={()=>order("brandName")}>Brand / {view==="runs"?"run":"session"}</button></th><th><button onClick={()=>order("date")}>Date</button></th><th><button onClick={()=>order("status")}>Usage status</button></th><th><button onClick={()=>order("engines")}>Engine</button></th><th>Provider</th><th>Calls</th><th><button onClick={()=>order("elapsedMs")}>Duration</button></th><th><button onClick={()=>order("estimatedUsd")}>Estimated USD</button></th>
      </tr></thead><tbody>{rows.map(r=><tr key={r.key}><th>{view==="sessions"&&r.key!=="unassigned"?<button className="studio-action" onClick={()=>void open(r.key)}>{r.brandName||"Unnamed brand"}<small>{r.key}</small></button>:<>{r.brandName||"Unnamed brand"}<small>{r.key}</small></>}</th><td>{new Date(r.date).toLocaleString()}</td><td>{r.status}</td><td>{r.engines.join(", ")}</td><td>{r.providers.join(", ")}</td><td>{r.calls}</td><td>{duration(r.elapsedMs)}</td><td><Cost row={r}/></td></tr>)}</tbody></table>{!rows.length&&<p>No recorded calls match these filters.</p>}</div></div>
      {detail&&<section className="studio-card"><div className="studio-card-head"><h2>Session detail · {detail.sessions[0]?.brandName||session}</h2><button className="studio-action" onClick={()=>{setDetail(undefined);setSession("");}}>Close</button></div>
        {detail.engines.map(engine=><section key={engine.key}><h3>{engine.key} · <Cost row={engine}/></h3><p>{engine.calls} calls · {engine.failures} failures · {engine.retries} retries · {engine.holds} repair holds</p><div className="studio-table-wrap"><table className="studio-table"><thead><tr><th>Step / time</th><th>Provider / model</th><th>Usage</th><th>Status / attempt</th><th>Time</th><th>Estimated USD</th></tr></thead><tbody>{detail.events?.filter(e=>e.engine===engine.key).map(e=><tr key={e.id}><th>{e.step}<small>{new Date(e.startedAt).toLocaleString()} · {e.runId}</small></th><td>{e.provider}<small>{e.model}{e.imageSize?" · "+e.imageSize:""}</small></td><td>{Object.entries(e.units).map(([k,v])=><small key={k}>{k}: {v}</small>)}{!e.usageKnown&&"Usage unavailable"}</td><td>{e.status} · attempt {e.attempt}{e.errorCode&&<small>{e.errorCode}</small>}</td><td>{duration(e.durationMs)}</td><td>{e.estimate.usd===null?"Incomplete estimate":usd(e.estimate.usd)}</td></tr>)}</tbody></table></div></section>)}
      </section>}
      {totals("All sessions by engine",report.engines)}{totals("By step",report.steps??[])}{totals("By day (UTC)",report.days)}{totals("By month (UTC)",report.months)}
      <details className="studio-card"><summary>Edit price table</summary><p>USD rates per unit. Set Firecrawl to your account’s price per credit. Set image rates for each size/quality used. Missing rates stay unpriced. Changes are audited and recalculate estimates; they do not alter usage.</p>
        {!report.prices.some(p=>p.provider==="firecrawl"&&p.model==="search"&&p.unit==="searchCredits")&&<p className="studio-note">Firecrawl credit price is unset. Enter the account USD rate per credit; missing rates stay unpriced.</p>}
        <div className="studio-table-wrap"><table className="studio-table"><thead><tr><th>Provider</th><th>Model</th><th>Unit / size</th><th>USD per units</th><th/></tr></thead><tbody>{report.prices.map(p=><tr key={[p.provider,p.model,p.unit,p.variant].join(":")}><td>{p.provider}</td><td>{p.model}</td><td>{p.unit}{p.variant?" / "+p.variant:""}</td><td>{usd(p.usd)} / {p.per.toLocaleString()}</td><td><button className="studio-action" onClick={()=>setRule(p)}>Edit</button></td></tr>)}</tbody></table></div>
        <form className="studio-toolbar" onSubmit={save}>
          <label>Provider<input required value={rule.provider} onChange={e=>setRule({...rule,provider:e.target.value})}/></label>
          <label>Model<input required value={rule.model} onChange={e=>setRule({...rule,model:e.target.value})}/></label>
          <label>Unit<select value={rule.unit} onChange={e=>setRule({...rule,unit:e.target.value as PriceRule["unit"]})}>{["inputTokens","outputTokens","cachedInputTokens","inputAudioTokens","outputAudioTokens","inputImageTokens","outputImageTokens","cachedAudioTokens","cachedImageTokens","images","searchCredits","audioSeconds"].map(k=><option key={k}>{k}</option>)}</select></label>
          <label>Image size / quality<input value={rule.variant} onChange={e=>setRule({...rule,variant:e.target.value})} placeholder="e.g. 1536x1024:high"/></label>
          <label>Per units<input type="number" required min="0.000001" step="any" value={rule.per} onChange={e=>setRule({...rule,per:Number(e.target.value)})}/></label>
          <label>USD<input type="number" required min="0" step="any" value={rule.usd} onChange={e=>setRule({...rule,usd:Number(e.target.value)})}/></label>
          <button className="studio-action" disabled={busy}>Save price</button>
        </form>
      </details>
    </>}
  </section>;
}
