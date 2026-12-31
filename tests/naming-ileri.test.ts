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

test("Changing the actual model, routing or research provider requires fresh permission",t=>{
  const keys=["IMPRINT_AVA_QA","IMPRINT_OPENROUTER_API_KEY","FIRECRAWL_API_KEY","OPENAI_API_KEY","IMPRINT_OPENAI_NAMING_MODEL"];
  const before=keys.map(key=>process.env[key]);
  t.after(()=>keys.forEach((key,i)=>{if(before[i]===undefined)delete process.env[key];else process.env[key]=before[i];}));
  keys.forEach(key=>{delete process.env[key];});
  process.env.IMPRINT_AVA_QA="1";process.env.IMPRINT_OPENROUTER_API_KEY="fixture-secret";
  const exa=namingProviders();
  assert.match(exa.model,/OpenAI.*OpenRouter/);
  assert.match(exa.search,/Exa/);
  assert.match(exa.domains,/RDAP/);
  assert.throws(()=>checkNamingProviders(undefined),/providers_changed/);
  assert.doesNotThrow(()=>checkNamingProviders(exa.grant));
  process.env.FIRECRAWL_API_KEY="firecrawl-secret";
  const fire=namingProviders();
  assert.equal(fire.search,"Firecrawl");
  assert.throws(()=>checkNamingProviders(exa.grant),/providers_changed/);
  process.env.OPENAI_API_KEY="backup-secret";
  const backup=namingProviders();
  assert.match(backup.model,/directly.*backup/);
  assert.throws(()=>checkNamingProviders(fire.grant),/providers_changed/);
  process.env.IMPRINT_OPENAI_NAMING_MODEL="example";
  assert.throws(()=>checkNamingProviders(backup.grant),/providers_changed/);
  delete process.env.IMPRINT_OPENROUTER_API_KEY;
  assert.match(namingProviders().model,/OpenAI directly \(example\)/);
  assert.doesNotMatch(JSON.stringify([exa,fire,backup]),/secret/);
  for(const mistaken of ["sk-example-secret","backup-secret","firecrawl-secret"]){
    process.env.IMPRINT_OPENAI_NAMING_MODEL=mistaken;
    assert.doesNotMatch(JSON.stringify(namingProviders()),/secret/);
  }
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
