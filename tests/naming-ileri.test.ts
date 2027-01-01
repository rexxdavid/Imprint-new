import test from "node:test";
import assert from "node:assert/strict";
import {checkNamingResearchBudget} from "../src/lib/naming-api";
import {runNameTarget} from "../src/lib/naming-engine/editor";
import {namingBudgetCents} from "../src/lib/naming-engine/budget";

test("Ìlérí can start ten-name Firecrawl research without increasing the approved cap", t=>{
  const before=process.env.FIRECRAWL_API_KEY;
  process.env.FIRECRAWL_API_KEY="local-preflight-no-network";
  t.after(()=>{if(before===undefined) delete process.env.FIRECRAWL_API_KEY;else process.env.FIRECRAWL_API_KEY=before;});
  t.diagnostic(`${runNameTarget} names × 4 checks × 3¢ = ${runNameTarget*4*3}¢ against ${namingBudgetCents}¢`);
  assert.doesNotThrow(()=>checkNamingResearchBudget());
  assert.equal(runNameTarget,10);
  assert.equal(namingBudgetCents,216);
});

import {namingEstimate} from "../src/lib/naming-engine/plan";
import {defaultAISettings} from "../src/lib/ai-settings";
import {namingProviders} from "../src/lib/naming-engine/providers";
import {checkNamingProviders} from "../src/lib/naming-api";
import {readDraft,keepDraft} from "../components/naming/draft";
import {previewView} from "../src/lib/naming-preview-fixtures";

test("The same estimate covers either side of the limit and exact equality",()=>{
  assert.deepEqual(namingEstimate(),{names:10,checks:4,requiredCents:120,cap:216,fits:true});
  assert.equal(namingEstimate(10,119).fits,false);
  assert.equal(namingEstimate(10,120).fits,true);
  assert.equal(namingEstimate(10,121).fits,true);
  assert.equal(namingEstimate(18).fits,true);
  assert.equal(namingEstimate(19).fits,false);
  assert.equal(namingEstimate(20).requiredCents,240);
  for(const n of [0,-1,1.1,Infinity,NaN])assert.equal(namingEstimate(n).fits,false);
});

test("Changing the server provider or role model requires fresh permission; keys never choose a fallback",()=>{
  const settings=defaultAISettings();
  const direct=namingProviders(settings);
  assert.equal(direct.provider,"openai");assert.equal(direct.search,"Firecrawl");
  assert.match(direct.model,/gpt-4.1/);assert.match(direct.model,/gpt-5.4/);
  assert.throws(()=>checkNamingProviders(undefined,settings),/providers_changed/);
  assert.doesNotThrow(()=>checkNamingProviders(direct.grant,settings));
  settings.activeProvider="openrouter";settings.revision++;
  const routed=namingProviders(settings);
  assert.equal(routed.provider,"openrouter");assert.equal(routed.search,"Firecrawl");
  assert.throws(()=>checkNamingProviders(direct.grant,settings),/providers_changed/);
  settings.models.openrouter.critic="openai/example";settings.revision++;
  assert.throws(()=>checkNamingProviders(routed.grant,settings),/providers_changed/);
  assert.doesNotMatch(JSON.stringify([direct,routed]),/secret|backup|Exa/);
});

test("A failed start can reload the exact tab draft without reusing approval, consent or a different project",()=>{
  const map=new Map<string,string>();
  const storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>map.set(k,v),removeItem:(k:string)=>map.delete(k)};
  const view={...previewView("yoruba","brief"),draftScope:"owner1"};
  const draft={mode:"cultural" as const,include:[0,1],language:"Yorùbá",protectedTerms:["Ìlérí"],
    scope:{...view.suggested,subcategory:"Skincare",market:"Lagos",price:"",priceUnset:true,avoid:"glow, luxury"},
    prefs:{styles:["Bold"],freedom:"close" as const,target:"business" as const,notes:"Please preserve tone marks"}};
  const form={...draft,approval:true,consent:true,grant:"should-not-be-stored"};
  assert.ok(keepDraft(view,form,storage));
  assert.deepEqual(readDraft({...view,issue:"research_budget_unverified",revision:12},storage),draft);
  assert.doesNotMatch([...map.values()][0],/approval|consent|grant|Direct ·/);
  assert.equal(readDraft({...view,draftScope:"owner2"},storage),undefined);
  assert.equal(keepDraft(view,draft,{...storage,setItem(){throw Error("quota")}}),false);
  assert.ok(keepDraft(view,undefined,storage));
  assert.equal(readDraft(view,storage),undefined);
});

test("Icon-only Export review keeps a 44px touch target in embedded and standalone Naming", async ()=>{
  const {readFile}=await import("node:fs/promises");
  const css=await readFile("components/naming/naming-studio.module.css","utf8");
  // The visible label disappears at 760px. A standalone-only minimum does
  // not protect the button inside the founder's Ava consultation.
  const rule=css.match(/\.studio \.nav button\.export\s*\{([^}]*)\}/)?.[1]??"";
  assert.match(rule,/min-width:\s*44px/);
  assert.match(rule,/min-height:\s*44px/);
});

test("The Naming form goes directly to review with only a category and the approved essentials",()=>{
  const host=globalThis as typeof globalThis & {React?:typeof import("react")};
  const previousReact=host.React,css=require.extensions[".css"];
  host.React=require("react");
  require.extensions[".css"]=module=>{module.exports={}};
  try{
    const NamingStudio=require("../components/naming/NamingStudio").default;
    const {createElement}=require("react");
    const {renderToStaticMarkup}=require("react-dom/server");
    const view=previewView("coffee","brief");
    view.evidence=["Offer · Direct · Coffee","Customers · Direct · Early commuters","Difference · Direct · Roasted to order"];
    view.fields=["offer","audience","difference"];
    view.suggested.market="";
    const render=()=>renderToStaticMarkup(createElement(NamingStudio,{endpoint:"/test",startingView:view,onClose:()=>{}}));
    assert.match(render(),/Review naming brief/);
    Object.assign(view.suggested,{market:"Undecided",job:"Not applicable",businessModel:"N\/A",price:"TBD"});
    const open=render();
    assert.match(open,/Review naming brief/);
    assert.doesNotMatch(open,/Undecided|Not applicable|N\/A|TBD/);
    view.suggested.job="private@example.org";
    assert.match(render(),/Complete brief/);
    view.suggested.job="";
    view.suggested.subcategory="";
    assert.match(render(),/Complete brief/);
  } finally {
    if(previousReact)host.React=previousReact;else Reflect.deleteProperty(host,"React");
    if(css)require.extensions[".css"]=css;else Reflect.deleteProperty(require.extensions,".css");
  }
});
