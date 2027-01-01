import test from "node:test";
import assert from "node:assert/strict";
import {blank,changeNaming,fresh,namingInputs} from "../src/lib/naming-state";
import {fixture,founders} from "./naming-fixtures";
import {matchesLaunchMarket} from "../src/lib/naming-terms";

test("A market refinement of the same city does not count as a launch market change",()=>{
  assert.equal(matchesLaunchMarket("Port Harcourt, Nigeria","Port Harcourt"),true);
  assert.equal(matchesLaunchMarket("port harcourt","Port Harcourt"),true);
  assert.equal(matchesLaunchMarket("Port  Harcourt.","Port Harcourt"),true);
  assert.equal(matchesLaunchMarket("Lagos","Port Harcourt"),false);
  assert.equal(matchesLaunchMarket("Calabar, Nigeria","Port Harcourt"),false);
  assert.equal(matchesLaunchMarket("London, Canada","London, United Kingdom"),false);
  assert.equal(matchesLaunchMarket("London, United Kingdom","London"),true);
  for(const market of ["Nigeria","Ghana","Canada","South Africa"])assert.equal(matchesLaunchMarket(market,market),true,market);
  assert.equal(matchesLaunchMarket("UK","United Kingdom"),true);
  assert.equal(matchesLaunchMarket("USA","United States"),true);
  assert.equal(matchesLaunchMarket("London, UK","London, United Kingdom"),true);
  assert.equal(matchesLaunchMarket("Port Harcourt, Nigeria","Port Harcourt"),true);
  assert.equal(matchesLaunchMarket("Port Harcourt","Port Harcourt, Nigeria"),true);
  assert.equal(matchesLaunchMarket("Lagos State","Lagos State"),true);
  assert.equal(matchesLaunchMarket("","Nigeria"),true);
  assert.equal(matchesLaunchMarket("Ghana","Nigeria"),false);
  assert.equal(matchesLaunchMarket("Calabar","Port Harcourt"),false);
  assert.equal(matchesLaunchMarket("Abuja","Lagos"),false);
  assert.equal(matchesLaunchMarket("Port Harcourt, Ghana","Port Harcourt, Nigeria"),false);
});

test("Only a country qualifier can be added to a launch location",()=>{
  for(const [market,expected] of [
    ["Thimphu, Bhutan","Thimphu"],["Dili, Timor-Leste","Dili"],["London, UK","London"],
    ["Springfield, Illinois, USA","Springfield, Illinois, United States"],
    ["Springfield, Illinois","Springfield, Illinois, United States"],
  ])assert.ok(matchesLaunchMarket(market,expected),market);
  for(const [market,expected] of [
    ["Port Harcourt, Calabar","Port Harcourt"],["Port Harcourt, Calabar, Nigeria","Port Harcourt, Nigeria"],
    ["Springfield, Missouri, United States","Springfield, Illinois, United States"],
    ["Springfield, United States","Springfield, Illinois, United States"],
    ["Nigeria, Ghana","Nigeria"],["Ghana, Nigeria","Nigeria"],["Lagos, Nigeria","Nigeria"],
    ["London, UK, Canada","London, United Kingdom"],["London,,UK","London"],["London,","London"],
  ])assert.equal(matchesLaunchMarket(market,expected),false,market);
  const correction=[{field:"launch",answer:"We plan to open in Port Harcourt then Calabar later.",reviewed:true}] as const;
  assert.equal(matchesLaunchMarket("Port Harcourt, Calabar","Lagos",correction),false);
  assert.equal(matchesLaunchMarket("Port Harcourt, Nigeria","Lagos",correction),true);
});

test("The Naming approval cannot add a future city, second country or a different state",()=>{
  for(const [market,suggested,edit] of [
    ["Port Harcourt then Calabar later","Port Harcourt","Port Harcourt, Calabar"],
    ["Nigeria","Nigeria","Nigeria, Ghana"],
    ["Springfield, Illinois, United States","Springfield, Illinois, United States","Springfield, Missouri, United States"],
  ]){
    const {memory}=fixture({...founders[4],market});
    const input=namingInputs(memory),state=fresh();
    assert.equal(input.suggested.market,suggested);
    const start=(market:string)=>changeNaming(state,{
      action:"start",mode:"open",approval:true,consent:true,language:"",
      include:input.fields.map((_,i)=>i),scope:{...blank(),subcategory:"Coffee",market,price:"Budget"},
      preferences:{target:"product",styles:["Minimalist"],freedom:"inspired",notes:""},
    },memory,1,2,true);
    assert.throws(()=>start(edit),/launch_market_changed/);
    assert.deepEqual(state,fresh());
    start(suggested);
    assert.equal(state.pending?.choices.market,suggested);
  }
});
