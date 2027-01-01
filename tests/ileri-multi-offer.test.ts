import assert from "node:assert/strict";
import test from "node:test";
import {initialMemory,type AvaMemory} from "../src/lib/ava-supervisor";
import {blank,changeNaming,fresh,namingInputs} from "../src/lib/naming-state";
import {fromReport} from "../src/lib/naming-engine/brief";
import {currentOffers,rangeMatchesOffers} from "../src/lib/product-range";
import {add} from "./naming-fixtures";

function interview():AvaMemory{
  const m={...initialMemory(),done:true,focus:"",question:"",startingFromScratch:true};
  add(m,"offer","confirmed","We sell body oils.");
  add(m,"offer","confirmed","We also offer shea-baobab balms.");
  add(m,"audience","confirmed","Women with dry skin");
  add(m,"difference","confirmed","We wrap amber apothecary glass in raw linen.");
  return {...m,range:{heroes:["Body oils","shea-baobab balms"],proposals:[]}};
}

test("Ìlérí • separate hero answers reach the same Naming brief with independent source pointers",()=>{
  const m=interview();
  add(m,"offer","confirmed","We sell body oils.");
  add(m,"offer","confirmed","Keep our serum private.");
  add(m,"offer","confirmed","Ask owner@example.invalid for stock.");
  const inputs=namingInputs(m);
  const offers=inputs.evidence.filter((_,i)=>inputs.fields[i]==="offer");
  assert.ok(rangeMatchesOffers(m.range,currentOffers(m)));
  assert.deepEqual(offers,["Offer · Direct · We sell body oils.","Offer · Direct · We also offer shea-baobab balms."]);
  assert.ok(rangeMatchesOffers(m.range,offers));
  assert.equal(rangeMatchesOffers(m.range,offers.slice(0,1)),false);
  const state=fresh();
  changeNaming(state,{action:"start",approval:true,consent:true,mode:"open",language:"",
    scope:{...blank(),subcategory:"Skincare",market:"Lagos",businessModel:"Direct sales",
      price:"Premium",job:"Daily body care",channels:"Boutiques",character:"Warm"},
    preferences:{target:"business",styles:["Minimalist"],freedom:"inspired",notes:""},
    include:inputs.fields.map((_,i)=>i)},m,1,6,true);
  assert.ok(state.pending);
  const brief=fromReport({memory:m},state.pending.choices,6);
  assert.deepEqual(brief.hard.filter(source=>source.field==="offer").map(source=>[source.turn,source.quote]),
    [[1,"We sell body oils."],[2,"We also offer shea-baobab balms."]]);
  assert.doesNotMatch(JSON.stringify(state.pending),/private|serum|owner@/);
  const corrected={...m,topUp:[{field:"offer",question:"What do you offer?",answer:"We now sell body oils only.",reviewed:true as const}]};
  assert.deepEqual(namingInputs(corrected).evidence.filter(x=>x.startsWith("Offer")),["Offer · Direct · We now sell body oils only."]);
});

test("Ìlérí • entire offer excerpts through the 300-character source limit survive without exposing unsafe text or truncating a qualifier",()=>{
  const m=interview();
  const offer="Our seasonal body oils include "+("jojoba and ".repeat(26)).slice(0,269);
  assert.equal(offer.length,300);
  add(m,"offer","confirmed",offer);
  add(m,"offer","confirmed",offer+"X");
  add(m,"offer","confirmed",offer.slice(0,256)+" password");
  add(m,"offer","confirmed",offer.slice(0,256)+"\u0001");
  const {evidence}=namingInputs(m);
  assert.equal(evidence.filter(x=>x==="Offer · Direct · "+offer).length,1);
  assert.ok(!evidence.some(x=>x.includes("password")||x.includes("\u0001")||x.endsWith("X")));
});
