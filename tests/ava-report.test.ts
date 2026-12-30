import test from "node:test";
import assert from "node:assert/strict";
import { activity, discoveryReach, avaSummary, briefReadiness, studioSummary, reportText, supportedQuote, type AvaReport, type AvaReceipt } from "../src/lib/ava-report";

import { closingMemory, savePendingSpellings } from "../src/lib/ava-closing-review";
import { refinedBrief } from "../src/lib/ava-refinement";
import { confirmSpellings, spellingReview, initialMemory } from "../src/lib/ava-supervisor";

const report: AvaReport = {
  memory: {
    done:true, dna:{approved:false,proposals:[],assumptions:[],plans:[],facts:[],unresolved:[],research:[]},
    turns:[{id:1,mode:"voice",answer:"Keep our logo.",question:"What should stay?",focus:"brand",assessment:[]},
      {id:2,mode:"write",answer:"Only the lettering.",question:"Which part?",focus:"brand",assessment:[]}],
    usage:[], question:"",focus:"",
    coverage:[
      {area:1,field:"brand",status:"confirmed",evidence:[{turn:1,quote:"Keep our logo."}]},
      {area:1,field:"offer",status:"partial",evidence:[]},
      {area:2,field:"price",status:"declined",evidence:[]},
      {area:3,field:"naming",status:"not_applicable",evidence:[]},
      {area:4,field:"launch",status:"planned",evidence:[]},
    ],
  },
  spoken:{1:"Which part?"},audit:[],attempts:2,voice_attempts:1,approval:"Unapproved",updated_at:"",receipts:[],
};

test("Ava summary counts unique applicable areas and keeps completion separate from coverage",()=>{
  assert.deepEqual(avaSummary(report.memory),{supported:2,applicable:3,areas:4,turns:2,voices:1,done:true,channel:"Voice and text"});
  assert.equal(avaSummary({...report.memory,done:false,turns:[]}).channel,"Preparation");
});

test("Quotes require the right answer and verbatim text",()=>{
  assert.ok(supportedQuote(report.memory,2,"the lettering"));
  assert.ok(!supportedQuote(report.memory,1,"the lettering"));
  assert.ok(!supportedQuote(report.memory,1,""));
  assert.ok(!supportedQuote(report.memory,2,"THE LETTERING"));
  assert.ok(!supportedQuote(report.memory,2,"Which part?"));
});

test("Text export follows the saved evidence and never inserts an unsupported quote",()=>{
  const copy=structuredClone(report);
  copy.memory.coverage[0].evidence.push({turn:9,quote:"invented"});
  const text=reportText(copy);
  for(const snippet of ["Draft for consultant review","Which part?","Only the lettering.","Source needs review","Cost unavailable","Declined"])assert.ok(text.includes(snippet));
  assert.doesNotMatch(text,/invented|NaN|undefined/);
});

test("Usage counts each reading once and never turns missing costs into zero cost",()=>{
  const r:AvaReceipt={mode:"voice",revision:1,started_at:"",ended_at:null,outcome:"complete",
    usage:[{model:"supervisor",inputTokens:3,outputTokens:2,costUSD:.002},
      {transport:"realtime-alpha",transcriptionCostUsd:.001,estimatedUsd:.003,inputTokens:8,outputTokens:10}]};
  const a=activity([r]);
  assert.equal(a.subtotal,.005);
  assert.equal(a.input,11);
  assert.equal(a.output,12);
  assert.equal(a.estimates,1);
  assert.equal(a.unpriced,0);
  const partial=activity([r,{...r,outcome:"audio_interrupted",usage:[]}]);
  assert.ok(partial.unpriced>0 && partial.incompleteTokens);
  assert.equal(partial.subtotal,.005);
  assert.equal(activity([]).priced,0);
});

test("Readiness uses verified essentials, one identity slot, current status and no answer-count bonus",()=>{
  const m=structuredClone(report.memory);
  assert.equal(briefReadiness({...m,turns:[]}).score,null);
  assert.equal(briefReadiness(m).score,11);
  const value=m.coverage[0];
  m.coverage.push({...value},{...value,field:"feeling"},{...value,field:"values"},
    {...value,field:"need",status:"corrected"},{...value,field:"channels",status:"planned"},
    {...value,field:"audience",evidence:[{turn:2,quote:"Keep our logo."}]});
  const result=briefReadiness(m);
  assert.equal(result.confirmed,3);
  assert.equal(result.plans.length,1);
  assert.equal(result.score,39);
  assert.equal(result.gaps.length,5);
  const listed=studioSummary({done:m.done,turns:m.turns.map(({mode})=>({mode})),
    coverage:m.coverage.map(({field,status,area,evidence})=>({field,status,area,
      verified:evidence.some(e=>supportedQuote(m,e.turn,e.quote))}))});
  assert.equal(listed.score,result.score);
  assert.ok(!JSON.stringify(listed).includes("Keep our logo."));
  m.coverage.push({...value,status:"contradiction"});
  assert.equal(briefReadiness(m).score,28);
  assert.equal(briefReadiness(m).conflict,true);
});

test("Only grounded answers across all nine essentials yield 100",()=>{
  const m=structuredClone(report.memory);
  const grounded=Object.entries({
    brand:"We roast coffee.",offer:"Fresh beans.",audience:"Independent cafés.",need:"Fresh supplies.",
    difference:"Delivered on roasting day.",launch:"We’re launching in Accra.",price:"Mid-range.",
    channels:"Local shops.",values:"We pay growers fairly.",
  });
  m.turns=grounded.map(([focus,answer],i)=>({...m.turns[0],id:i+1,focus,answer}));
  m.coverage=grounded.map(([field,quote],i)=>({...m.coverage[0],field,evidence:[{turn:i+1,quote}]}));
  assert.equal(briefReadiness(m).score,100);
  for(const status of ["partial","assumption","declined","unknown","research","contradiction","missing","founder_note"] as const) {
    m.coverage[1].status=status;
    assert.equal(briefReadiness(m).score,89);
  }
});

test("Closing spellings stay separate, attributed, optional and one-use",()=>{
  const m=structuredClone(report.memory);
  m.turns[0].answer="Maro Skin is a pre-launch skincare brand in Lagos. I might call it Glow.";
  m.turns[1].answer="I live in Lagos.";
  const spellings=spellingReview(m);
  assert.deepEqual(spellings,[{kind:"brand",turn:1,heard:"Maro Skin"},{kind:"candidate",turn:1,heard:"Glow"}]);
  assert.equal(confirmSpellings(m,["Morrow Skin",""]),undefined);
  const pending={...m,spellings};
  for(const invalid of [[],["A"],["A","B","C"],["A",null],["two\nlines",""],["https://example.org",""],["1".repeat(61),""]])
    assert.equal(confirmSpellings(pending,invalid),undefined);
  const saved={...m,spellings:confirmSpellings(pending,["Morrow Skin",""])!};
  assert.equal(saved.spellings[1].value,"");
  assert.equal(confirmSpellings(saved,["Another",""]),undefined);
  assert.deepEqual(briefReadiness(saved),briefReadiness(m));
  const copy=reportText({...report,memory:saved});
  assert.ok(copy.includes(m.turns[0].answer) && copy.includes("Morrow Skin") && copy.includes("Unconfirmed"));
});

test("Spelling check ignores refusals, ordinary replies, duplicates and unsupported guesses",()=>{
  const m=structuredClone(report.memory);
  assert.deepEqual(spellingReview(m),[]);
  m.turns[0].answer="Our brand is Sky. I'd rather not share its name.";
  assert.deepEqual(spellingReview(m),[]);
  m.turns[0].answer="We start in Lagos. Ilorin is only a possibility. We start in Lagos. We expand to Ibadan. We expand to Kano. We expand to Ede. Our brand is Èkó.";
  assert.deepEqual(spellingReview(m).map(s=>s.heard),["Èkó","Lagos","Ilorin","Ibadan","Kano"]);
  m.turns[0].reviewRequired=true;
  assert.deepEqual(spellingReview(m),[]);
});

test("Studio distinguishes an unanswered invitation from a skipped, volunteered or untouched topic without adding readiness",()=>{
  const m=structuredClone(report.memory);
  m.turns[0].focus="need";
  m.coverage.push({field:"need",area:7,status:"missing",evidence:[]},
    {field:"values",area:11,status:"missing",evidence:[]},
    {field:"personality",area:12,status:"unknown",evidence:[]});
  const before=briefReadiness(m);
  const reach=discoveryReach(m);
  assert.equal(reach.total,6);
  assert.equal(reach.explored,5);
  assert.deepEqual(reach.untouched,["values"]);
  assert.ok(reach.invited.has("need"));
  const txt=reportText({...report,memory:m});
  assert.match(txt,/5 of 6 topics explored/);
  assert.match(txt,/Asked, no recorded detail/);
  assert.match(txt,/Not explored · What the brand stands for/);
  assert.deepEqual(briefReadiness(m),before);
});

test("supplementary answers appear separately in Studio exports and never change the original score",()=>{
  const memory=structuredClone(report.memory);
  memory.topUp=[{field:"values",question:"What matters most?",answer:"Repairing what we sell."}];
  const txt=reportText({...report,memory});
  assert.match(txt,/AFTER THE INTERVIEW · FOUNDER NOTES/);
  assert.match(txt,/What matters most[?]/);
  assert.equal(txt.split("Repairing what we sell.").length,2);
  assert.deepEqual(briefReadiness(memory),briefReadiness(report.memory));
  assert.deepEqual(memory.turns,report.memory.turns);
});

test("a missing naming decision is a gap, while its five follow-ups depend on the brief",()=>{
  const m=structuredClone(report.memory);
  const naming=m.coverage.find(r=>r.field==="naming")!;
  naming.status="missing";
  naming.area=15;
  const fields=["ideas","admired","roots","style","limits"];
  fields.forEach((field,i)=>m.coverage.push({field,area:i+16,status:"missing",evidence:[]}));
  const reach=discoveryReach(m);
  assert.deepEqual(reach.untouched,["naming"]);
  assert.deepEqual([...reach.conditional],fields);
  assert.equal(reach.total,4);
  const scratch={...m,startingFromScratch:true};
  const withName=discoveryReach(scratch);
  assert.equal(withName.total,9);
  assert.equal(withName.explored,4);
  assert.equal(withName.invited.has("naming"),false);
  assert.deepEqual(withName.untouched,fields);
  assert.deepEqual(briefReadiness(scratch),briefReadiness(m));
  assert.match(reportText({...report,memory:scratch}),/New name requested at intake/);
  assert.match(reportText({...report,memory:m}),/Only if a new name is needed/);
  naming.status="confirmed";
  m.turns[1].answer="We need a new name.";
  naming.evidence=[{turn:2,quote:m.turns[1].answer}];
  assert.deepEqual(discoveryReach(m).untouched,fields);
  assert.equal(discoveryReach(m).total,9);
});

function spokenNaming(answer="I want, um, it to be in your back.") {
  const m=initialMemory(undefined,undefined,true);
  m.done=true;
  m.turns=[
    {id:1,mode:"voice",focus:"style",question:"What kind of name would you like?",answer,assessment:[]},
    {id:2,mode:"voice",focus:"launch",question:"Where would you start?",answer:"We start in Lagos.",assessment:[]},
  ];
  return m;
}

test("The spelling check asks what language was meant and never substitutes one",()=>{
  const m=spokenNaming("I like that sound, and I want, um, it to be in your back.");
  const spelling=spellingReview(m);
  assert.deepEqual(spelling,[{kind:"language",turn:1,heard:"your back"},{kind:"place",turn:2,heard:"Lagos"}]);
  assert.doesNotMatch(JSON.stringify(spelling),/yor[uù]b[aá]/i);
  const review={...m,spellings:spelling};
  assert.deepEqual(closingMemory(review),review);
  const saved={...m,spellings:savePendingSpellings(review,["Yorùbá".normalize("NFD"),"Lagos"])!};
  assert.equal(saved.spellings[0].value,"Yorùbá");
  assert.equal(saved.turns[0].answer,"I like that sound, and I want, um, it to be in your back.");
  assert.equal(savePendingSpellings(saved,["Igbo","Lagos"]),undefined);
  assert.deepEqual(refinedBrief(saved),refinedBrief(m));
  assert.deepEqual(briefReadiness(saved),briefReadiness(m));
  assert.match(reportText({...report,memory:saved}),/language.*“your back”.*“Yorùbá”/);
});

test("Language spelling preserves voice spelling, case, diacritics and alternatives",()=>{
  for (const [answer,heard] of [
    ["Yorùbá.","Yorùbá"],["Yorùbá".normalize("NFD"),"Yorùbá".normalize("NFD")],
    ["I want it in yoruba.","yoruba"],["I’d like a Yoruba name.","Yoruba"],
    ["We want a Yoruba name from Nigeria that means hope.","Yoruba"],
    ["In Igbo please.","Igbo"],["An Efik name.","Efik"],["Hausa.","Hausa"],
  ]) {
    const m=spokenNaming(answer);
    m.turns[0].focus="roots";
    assert.deepEqual(spellingReview(m)[0],{kind:"language",turn:1,heard});
  }
  const review=closingMemory(spokenNaming());
  assert.equal(savePendingSpellings(review,["Igbo"])?.[0].value,"Igbo");
});

test("Language spelling respects the naming scope and leaves personal and market statements alone",()=>{
  const check=(m:ReturnType<typeof spokenNaming>)=>assert.equal(spellingReview(m).some(s=>s.kind==="language"),false);
  for (const answer of ["I am Yoruba.","We launch in Lagos.","Our customers speak Yoruba.","I sell in Yoruba.",
    "I don't want it in Yoruba.","Not Yoruba.","I prefer not to say.","I like the colour in your back garden.",
    "I want it in your back pocket.","The pain in your back.","I want no cultural link.","Answer in Yoruba.",
    "I speak Yoruba.","I want a Yoruba name. Keep it private.","I don’t understand the question."]) check(spokenNaming(answer));
  const m=spokenNaming();
  check({...m,startingFromScratch:false});
  for(const focus of ["audience","need","launch","price","limits","admired"]) {
    check({...m,turns:[{...m.turns[0],focus}]});
  }
  check({...m,turns:[{...m.turns[0],mode:"write"}]});
  check({...m,turns:[{...m.turns[0],reviewRequired:true}]});
  check({...m,turns:[...m.turns,{...m.turns[0],id:3,mode:"write",answer:"I meant English."}]});
  check({...m,turns:[...m.turns,{...m.turns[0],id:3,answer:"No preference."}]});
  check({...m,voiceChecks:[{turn:1,status:"declined",kinds:["name"],question:"What did you mean?"}]});
  for(const field of ["naming","style","roots"]) {
    const copy=structuredClone(m);
    copy.coverage.find(r=>r.field===field)!.status="declined";
    check(copy);
  }
});

test("A saved or skipped place stays locked when a missing language question is offered on resume",()=>{
  for (const value of ["Lagos",""]) {
    const m=spokenNaming();
    m.spellings=[{kind:"place",turn:2,heard:"Lagos",value}];
    const original=structuredClone(m);
    const view=closingMemory(m);
    assert.deepEqual(view.spellings,[...m.spellings,{kind:"language",turn:1,heard:"your back"}]);
    assert.deepEqual(m,original);
    assert.deepEqual(closingMemory(view),view);
    assert.equal(savePendingSpellings(m,["New place","Yorùbá"]),undefined);
    for (const entry of ["Yorùbá",""]) {
      const saved={...m,spellings:savePendingSpellings(m,[entry])!};
      assert.deepEqual(saved.spellings[0],m.spellings[0]);
      assert.deepEqual(saved.spellings[1],{kind:"language",turn:1,heard:"your back",value:entry});
      assert.equal(savePendingSpellings(saved,["anything"]),undefined);
      assert.deepEqual(closingMemory(saved),saved);
      assert.deepEqual(m,original);
    }
  }
});

test("Additional language review cannot exceed five slots or change an old pending field order",()=>{
  const m=spokenNaming();
  assert.equal(closingMemory({...m,done:false}).spellings,undefined);
  m.spellings=[{kind:"place",turn:2,heard:"Lagos"}];
  assert.equal(savePendingSpellings(m,["Yoruba"]),undefined);
  for(const value of [null,"https://x.org","a".repeat(61),"123456789","name\nline"]) {
    assert.equal(savePendingSpellings(m,["Lagos",value]),undefined);
  }
  const saved=savePendingSpellings(m,["Lagos","Yoruba"])!;
  assert.deepEqual(saved.map(s=>[s.kind,s.value]),[["place","Lagos"],["language","Yoruba"]]);
  m.turns[1].answer="We start in Lagos. We expand to Kano. We expand to Ilorin. We expand to Enugu. We expand to Jos.";
  m.spellings=spellingReview({...m,turns:[m.turns[1]]});
  assert.equal(m.spellings.length,5);
  assert.equal(closingMemory(m),m);
  const fresh=spellingReview(m);
  assert.equal(fresh.length,5);
  assert.equal(fresh[0].kind,"language");
});

test("explicit voice naming choices preserve native scripts and multi-word names",()=>{
  for(const value of ["Māori","Te Reo Māori","日本語","Gàidhlig","العربية","Diné Bizaad","हिन्दी","한국어","Quechua"]){
    const memory=spokenNaming("I want a name in "+value+".");
    assert.deepEqual(spellingReview(memory)[0],{kind:"language",turn:1,heard:value});
  }
  for(const answer of ["Our customers speak Welsh.","I work in Japan.","We sell in India.","No cultural preference."])
    assert.ok(!spellingReview(spokenNaming(answer)).some(r=>r.kind==="language"));
});
