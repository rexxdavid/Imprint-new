import assert from "node:assert/strict";
import test from "node:test";
import type {LogoBrief, LogoStrategy} from "../src/lib/identity-engine/logo-contract";
import {readLogoIntent,requestedSlots,logoFeeling,matchesRequestedSlots,selectableKinds,type LogoIntent} from "../src/lib/identity-engine/logo-intent";

const brief:LogoBrief={name:"River Press",business:"Binding",audience:"Readers",personality:"Calm",
  meaning:"",positioning:"",research:"",avoid:"",use:"Book spines",preference:"open",format:"open"};
const empty={kinds:[],feelings:[],essential:false};
const choice=(form:LogoStrategy["form"],technique:LogoStrategy["technique"]="direct")=>({
  strategy:{form,technique,feature:"A curved tail",why:"A visible signature"}
});

test("automatic and partial logo choices reserve only what the client selected",()=>{
  assert.equal(readLogoIntent(undefined,brief),undefined);
  assert.equal(readLogoIntent(empty,brief),undefined);
  assert.equal(selectableKinds(brief).length,9);
  const kinds=["badge","wordmark","mascot"];
  const concepts=[choice("emblem"),choice("wordmark"),choice("mascot")];
  for(const count of [1,2,3]){
    const intent=readLogoIntent({...empty,kinds:kinds.slice(0,count)},brief)!;
    assert.equal(requestedSlots(intent).length,count);
    assert.equal(matchesRequestedSlots(intent,concepts),true);
    assert.equal(matchesRequestedSlots(intent,[choice("combination"),...concepts.slice(1)]),false);
    assert.equal(matchesRequestedSlots(intent,concepts.slice(1)),false);
  }
  const selected=readLogoIntent({...empty,kinds:["picture","illustration"]},brief)!;
  assert.deepEqual(requestedSlots(selected).map(s=>s.technique),["direct","illustrated"]);
  assert.ok(matchesRequestedSlots(selected,[choice("pictorial"),choice("pictorial","illustrated"),choice("abstract")]));
  assert.ok(!matchesRequestedSlots(selected,[choice("pictorial"),choice("pictorial"),choice("abstract")]));
});

test("feelings are independent from construction choices and keep their strength",()=>{
  const value:LogoIntent={kinds:[],feelings:["Bold","Playful","Curious"],essential:true};
  const result=readLogoIntent({...value,admin:true},brief);
  assert.deepEqual(result,value);
  assert.match(logoFeeling({...brief,logoIntent:result}),/^Required.*Bold, Playful, Curious/);
  assert.match(logoFeeling({...brief,logoIntent:{...value,essential:false}}),/^Preferred/);
  assert.equal(logoFeeling(brief),"");
});

test("unavailable, duplicate, excessive or unrecognized preferences fail closed",()=>{
  for(const patch of [
    {kinds:["badge","combo","picture","letter"]},{kinds:["badge","badge"]},{kinds:["__proto__"]},
    {feelings:["Warm","Bold","Friendly","Calm"]},{feelings:["Bold","Bold"]},{feelings:["owned"]},
    {essential:true},{essential:"no"},{kinds:"wordmark"},
  ])assert.throws(()=>readLogoIntent({...empty,...patch},brief),/invalid_logo_intent/);
  assert.throws(()=>readLogoIntent({...empty,kinds:["initials"]},{...brief,name:"River"}),/invalid_logo_intent/);
});
