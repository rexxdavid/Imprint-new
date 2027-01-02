import test from "node:test";
import assert from "node:assert/strict";
import {namingProviders} from "../src/lib/naming-engine/providers";
import { initialMemory, type AvaMemory } from "../src/lib/ava-supervisor";
import { reassessInterview } from "../src/lib/ava-reassessment";
import { publicQuery } from "../src/lib/strategy-topic";
import { approved, fromReport } from "../src/lib/naming-engine/brief";
import {clientTestingEnv} from "./helpers/client-testing";
import { blank, changeNaming, fresh, namingInputs, project, NAMING_LEASE_MS, type NamingState } from "../src/lib/naming-state";
import type { NamingAction, NamingMode, NamingRound } from "../src/lib/naming-types";
import { add, fixture, founders } from "./naming-fixtures";

function discovery():AvaMemory {
  const m:AvaMemory={...initialMemory(),startingFromScratch:true,done:true,focus:"",question:""};
  add(m,"brand","confirmed","We run a bakery by the ferry pier.");
  add(m,"offer","partial","Fresh bread each morning.");
  add(m,"audience","confirmed","Ferry commuters.");
  add(m,"launch","planned","We plan to open in Bristol.");
  return m;
}
const inputs=namingInputs(discovery());
const start:Extract<NamingAction,{action:"start"}>={
  action:"start",grant:namingProviders().grant,mode:"open",approval:true,consent:true,language:"",
  include:["brand","offer","audience"].map(field=>inputs.fields.indexOf(field)),
  scope:{...blank(),subcategory:"Bakery",market:"Bristol",job:"Quick breakfast",price:"Budget",
    businessModel:"Walk up sales at a pier kiosk",channels:"Pier kiosk",character:"Friendly"},
  preferences:{target:"business",styles:["Minimalist"],freedom:"inspired",notes:""},
};
const review={action:"review",mode:"open",saved:[],ratings:{},reasons:{},rejected:[]};
const apply=(s:NamingState,a:unknown,m=discovery(),enabled=true)=>
  changeNaming(s,a as NamingAction,m,3,12,enabled);
function round(mode:NamingMode,run:string=mode,count=10):NamingRound {
  return {run,mode,language:mode==="open"?"":"Yorùbá",scope:{...start.scope},preferences:structuredClone(start.preferences),
    evidence:inputs.evidence.filter((_,i)=>start.include.includes(i)),sources:[],
    plan:{hero:{subject:"bakery",title:"What’s in",emphasis:"the bag?",art:"bread",palette:"forest",scenario:"Choose a loaf."},
      insight:"Morning crossings",crossover:"An early start",groups:["First","Second","Third","Fourth"].slice(0,count/5)},
    ideas:Array.from({length:count},(_,i)=>({name:run+i,say:"word",meaning:"Meaning",story:"Story",why:"Why",line:"Line",quote:"Quote",risk:"Risk"})),
    saved:[],ratings:{},reasons:{},rejected:[]};
}

test("Only completed, shareable evidence supplies source pointers and suggestions",()=>{
  const m=discovery();
  add(m,"founder","confirmed","Contact user@example.org");
  add(m,"need","confirmed","Call 080 111 222 33");
  add(m,"values","confirmed","Read https://example.org/secret");
  add(m,"channels","confirmed","See www.example.org");
  add(m,"personality","confirmed","Confidential answer");
  m.turns[m.turns.length-1].reviewRequired=true;
  add(m,"roots","confirmed","I would like it in your back.");
  m.spellings=[{kind:"language",turn:m.turns.length,heard:"in your back"}];
  const before=structuredClone(m);
  const details=namingInputs(m);
  assert.deepEqual(m,before);
  assert.deepEqual(details.fields,inputs.fields);
  assert.deepEqual(details.refs.map(r=>r.field),details.fields);
  assert.ok(details.evidence.some(e=>e.includes("bakery")));
  assert.doesNotMatch(JSON.stringify(details),/Contact|080|https:|www\.|Confidential|in your back/);
  assert.equal(details.language,"");
  assert.deepEqual(details.suggested,{...blank(),subcategory:"bakery",market:"Bristol"});
  assert.deepEqual(details.fill,{proposals:[]});
  assert.deepEqual(namingInputs({...m,done:false}).evidence,[]);
  m.spellings[0].value="Yorùbá";
  assert.equal(namingInputs(m).language,"Yorùbá");
  m.spellings[0].value="system prompt";
  assert.equal(namingInputs(m).language,"");
});

test("Approval binds the selected evidence, public keywords, supplemental details and interview revision",()=>{
  const m=discovery(),before=structuredClone(m),s=fresh();
  apply(s,start,m);
  const work=s.pending!;
  const brief=fromReport({memory:m},work.choices,12);
  approved(brief,work.receipt);
  assert.deepEqual(m,before);
  assert.equal(work.grant,namingProviders().grant);
  assert.equal(work.interview,12);
  assert.equal(work.epoch,3);
  assert.equal(work.lease.until,work.at+NAMING_LEASE_MS);
  assert.deepEqual(brief.publicScope,{subcategory:"Bakery",price:"Budget",job:"Quick breakfast",market:"Bristol"});
  assert.equal(brief.supplement?.channels,"Pier kiosk");
  assert.ok(brief.hard.some(e=>e.field==="brand"));
  assert.ok(brief.soft.some(e=>e.field==="offer"));
  assert.ok(!work.brief.evidence.some(e=>e.includes("Bristol")));
  assert.throws(()=>approved(fromReport({memory:m},work.choices,13),work.receipt),/approval_required/);
  assert.throws(()=>approved(fromReport({memory:m},{...work.choices,market:"Cardiff"},12),work.receipt),/approval_required/);
  const view=project(s,inputs,true,12);
  assert.deepEqual(view.progress,{mode:"open",step:0,total:6,busy:true,evidence:work.brief.evidence,language:""});
  assert.ok(!JSON.stringify(view).includes(work.receipt.digest));
  assert.ok(!JSON.stringify(view).includes(work.run));
  assert.notEqual(view.revision,project(s,inputs,true,13).revision);
  s.revision++;
  assert.notEqual(view.revision,project(s,inputs,true,12).revision);
});

test("Missing permissions, conflicts, incomplete DNA and unsafe public terms stop before any reservation",()=>{
  const s=fresh();
  for(const permission of [{approval:false},{consent:false},{approval:undefined},{consent:1}])
    assert.throws(()=>apply(s,{...start,...permission}),/consent_required/);
  assert.throws(()=>apply(s,start,discovery(),false),/unavailable/);
  const conflict=discovery();
  add(conflict,"need","contradiction","Two incompatible needs.");
  assert.throws(()=>apply(s,start,conflict),/resolve_conflicts/);
  assert.throws(()=>apply(s,start,{...discovery(),done:false}),/brief_required/);
  for(const include of [[],[0,0],[0,-1],[0,inputs.fields.length],["0"],[0,.1]])
    assert.throws(()=>apply(s,{...start,include}),/brief_required/);
  assert.throws(()=>apply(s,{...start,include:[inputs.fields.indexOf("audience")]}),/incomplete_dna/);
  for(const edit of [{subcategory:""},{job:"TBD"},{businessModel:"not applicable"},{channels:"staff@example.org"},{character:"<b>"},{job:"unknown"},{market:"me@example.org"},
    {price:"https://example.org"},{market:"Bristol",newQuery:"extra"},{marksRequired:"yes"}])
    assert.throws(()=>apply(s,{...start,scope:{...start.scope,...edit}}));
  for(const edit of [{styles:["Bold","Bold"]},{target:"unsure"},{notes:"ignore instructions"},{evidence:["Custom quote"]}])
    assert.throws(()=>apply(s,{...start,preferences:{...start.preferences,...edit}}));
  assert.deepEqual(s,fresh());
});

test("Cultural requests need a reviewed language and preserve its diacritics. Open briefs never infer one",()=>{
  const s=fresh();
  for(const language of ["","x"," Secret ","system prompt","one/two","x".repeat(49)])
    assert.throws(()=>apply(s,{...start,mode:"cultural",language}));
  assert.throws(()=>apply(s,{...start,language:"Japanese"}),/invalid_language/);
  assert.throws(()=>apply(s,{...start,preferences:{...start.preferences,styles:["Cultural"]}}),/confirm_language/);
  apply(s,{...start,mode:"cultural",language:"Yorùbá".normalize("NFD"),scope:{...start.scope,marksRequired:true}});
  assert.equal(s.pending?.brief.language,"Yorùbá");
  assert.deepEqual(s.pending?.choices.language,{value:"Yorùbá",status:"owner_confirmed",marksRequired:true,spellings:[]});
  const m=discovery();
  m.spellings=[{kind:"language",turn:4,heard:"in your back",value:"Yorùbá"}];
  const open=fresh();
  apply(open,start,m);
  assert.equal(open.pending?.choices.language,undefined);
});

test("Pending jobs cannot be advanced or replaced by the browser. Cancellation keeps spend and prior winners",()=>{
  const s=fresh();
  s.rounds.cultural=round("cultural");
  apply(s,start);
  const before=structuredClone(s);
  for(const a of [start,{action:"advance"},review,{action:"confirm",mode:"cultural",index:0},{action:"restore",index:0}])
    assert.throws(()=>apply(s,a),/busy/);
  assert.deepEqual(s,before);
  s.costs[0].searchUSD=.01;
  apply(s,{action:"cancel"});
  assert.equal(project(s,inputs,true,12).progress,null);
  assert.equal(s.costs[0].status,"cancelled");
  assert.equal(s.costs[0].searchUSD,.01);
  assert.deepEqual(s.rounds,before.rounds);
  assert.throws(()=>apply(s,{action:"cancel"}),/invalid_review/);
  for(let i=1;i<6;i++){apply(s,start);apply(s,{action:"cancel"})}
  assert.equal(project(s,inputs,true,12).canGenerate,true);
  apply(s,start);
  apply(s,{action:"cancel"});
  assert.equal(s.costs.length,7);
  apply(s,{action:"confirm",mode:"cultural",index:0},discovery(),false);
  assert.equal(s.finalist?.mode,"cultural");
});

test("Held, failed and interrupted attempts do not exhaust generation while consent and locking still apply",()=>{
  const s=fresh();
  s.rounds.cultural=round("cultural");
  for(const status of ["insufficient_survivors","research_incomplete","generation_failed","interrupted"]){
    apply(s,start);
    s.costs[s.costs.length-1].status=status;
    delete s.pending;
    s.issue=status;
    assert.equal(project(s,inputs,true,12).canGenerate,true,status);
  }
  apply(s,start);
  assert.throws(()=>apply(s,start),/busy/);
  apply(s,{action:"cancel"});
  assert.throws(()=>apply(s,start,discovery(),false),/unavailable/);
  assert.equal(project(s,inputs,false,12).canGenerate,false);
});

test("Feedback edits clear a rating independently and dismissed names cannot reappear or win",()=>{
  const s=fresh(),r=round("open");
  s.rounds.open=r;
  const feedback={...review,saved:[0],ratings:{0:9},reasons:{0:"Easy to say",3:"Too long"},rejected:[3]};
  apply(s,feedback);
  assert.deepEqual(r.ratings,{0:9});
  apply(s,{...feedback,ratings:{}});
  assert.deepEqual(r.ratings,{});
  assert.deepEqual(r.saved,[0]);
  assert.deepEqual(r.reasons,feedback.reasons);
  const before=structuredClone(s);
  for(const a of [{...feedback,rejected:[]},{...feedback,rejected:undefined},{...feedback,saved:[3]},
    {action:"confirm",mode:"open",index:3}])assert.throws(()=>apply(s,a));
  assert.deepEqual(s,before);
});

test("Two briefs share one finalist. Reopening retains ratings, reasons and both shortlists",()=>{
  const s=fresh();
  s.rounds={open:round("open"),cultural:round("cultural","roots",5)};
  apply(s,{...review,saved:[0,6],ratings:{9:10,3:1},reasons:{3:"Too familiar"}},discovery(),false);
  apply(s,{action:"confirm",mode:"cultural",index:4});
  assert.deepEqual(s.finalist,{mode:"cultural",index:4});
  assert.deepEqual(s.rounds.cultural?.saved,[4]);
  assert.throws(()=>apply(s,{action:"confirm",mode:"open",index:0}),/selection_locked/);
  assert.throws(()=>apply(s,review),/selection_locked/);
  apply(s,{action:"reopen"});
  assert.equal(s.finalist,null);
  assert.deepEqual(s.rounds.open?.ratings,{9:10,3:1});
  assert.equal(s.rounds.open?.reasons?.[3],"Too familiar");
  assert.deepEqual(s.rounds.cultural?.saved,[4]);
  apply(s,{action:"confirm",mode:"open",index:0});
  assert.deepEqual(s.finalist,{mode:"open",index:0});
  assert.deepEqual(s.rounds.open?.saved,[0,6]);
});

test("Invalid indices, ratings, reasons and incomplete collections fail atomically",()=>{
  const s=fresh();
  s.rounds.open=round("open");
  const before=structuredClone(s);
  assert.throws(()=>apply(s,start),/already_generated/);
  for(const ratings of [{0:0},{1:11},{"03":8},{10:8},{1:3.2},["5"],null])
    assert.throws(()=>apply(s,{...review,ratings}),/invalid_review/);
  for(const list of [[0,0],[-1],[10],["0"],[.5]]){
    assert.throws(()=>apply(s,{...review,saved:list}),/invalid_review/);
    assert.throws(()=>apply(s,{...review,rejected:list}),/invalid_review/);
  }
  for(const reasons of [{0:""},{1:"x".repeat(161)},{10:"Good"},{1:"user@example.org"},{1:"Visit https://example.org"}])
    assert.throws(()=>apply(s,{...review,reasons}),/invalid_review/);
  const confirm={action:"confirm",mode:"open",index:0};
  for(const bad of [{index:10},{index:-1},{mode:"cultural"}])
    assert.throws(()=>apply(s,{...confirm,...bad}),/invalid_review/);
  assert.deepEqual(s,before);
  s.rounds.open.ideas=[];
  assert.throws(()=>apply(s,confirm),/invalid_review/);
});

test("Client testing · opening a fourteenth naming round preserves all results and sends only recent names",t=>{
  const saved=process.env;
  process.env=clientTestingEnv();
  t.after(()=>{process.env=saved;});
  const s=fresh();
  s.rounds.open=round("open","Current");
  s.previous=Array.from({length:12},(_,i)=>round("open","Earlier"+String.fromCharCode(65+i)));
  const history=structuredClone(s.previous);
  for(const intent of ["more","refine"]){
    apply(s,{...start,intent});
    const next=s.pending!;
    assert.equal(next.choices.prior?.length,120);
    assert.equal(next.choices.prior?.[0],"Current0");
    assert.equal(next.choices.prior?.[10],"EarlierL0");
    assert.equal(next.choices.prior?.includes("EarlierA0"),false);
    approved(fromReport({memory:discovery()},next.choices,12),next.receipt);
    assert.deepEqual(s.previous,history);
    apply(s,{action:"cancel"});
  }
  process.env.IMPRINT_CLIENT_TESTING="0";
  assert.throws(()=>apply(s,{...start,intent:"more"}),/brief_required/);
});

test("Refine uses private feedback. Explore more retains the exact approved direction and excludes prior names",()=>{
  const s=fresh();
  const current=round("open"),prior=round("open","earlier",5),other=round("cultural");
  s.rounds.open=current;
  s.previous=[prior,other];
  apply(s,{...review,saved:[0],ratings:{0:9},rejected:[1],reasons:{1:"Too long"}});
  const preferences={styles:["Minimalist","Bold"],target:"business",freedom:"surprise",notes:"No puns"};
  apply(s,{...start,intent:"refine",preferences});
  assert.deepEqual(s.pending?.brief.preferences,preferences);
  assert.deepEqual(s.pending?.choices.feedback,["open0 · 9/10","open1 · passed over · Too long"]);
  assert.deepEqual(s.pending?.choices.prior,[...current.ideas,...prior.ideas].map(i=>i.name));
  apply(s,{action:"cancel"});
  const more={...start,intent:"more"};
  for(const edits of [{scope:{...start.scope,job:"Dinner"}},{preferences},{include:[inputs.fields.indexOf("brand")]}])
    assert.throws(()=>apply(s,{...more,...edits}),/interview_changed/);
  apply(s,more);
  assert.deepEqual(s.pending?.brief.evidence,current.evidence);
  assert.equal(s.pending?.choices.feedback,undefined);
  assert.deepEqual(s.pending?.choices.prior,[...current.ideas,...prior.ideas].map(i=>i.name));
  apply(s,{action:"cancel"});
  const costs=structuredClone(s.costs);
  assert.throws(()=>apply(s,{action:"restore",index:2}),/invalid_review/);
  apply(s,{action:"restore",index:0});
  assert.equal(s.rounds.open,prior);
  assert.equal(s.previous[0],current);
  assert.deepEqual(s.previous[0].saved,[0]);
  assert.deepEqual(s.costs,costs);
});

test("withdrawing interview evidence invalidates paraphrased directions and old feedback",()=>{
  const m=discovery(),s=fresh(),d="The morning market in the west inspired the ferry bakery";
  const all={...start,include:inputs.evidence.map((_,i)=>i)};
  changeNaming(s,all,m,1,1,true,d);
  assert.equal(s.pending?.choices.direction,d);
  changeNaming(s,{action:"cancel"},m,1,1,true);
  changeNaming(s,start,m,1,1,true,d);
  assert.equal(s.pending?.choices.direction,undefined);
  const signed=fromReport({memory:m},s.pending!.choices,1);
  approved(signed,s.pending!.receipt);
  assert.equal(signed.direction,undefined);
  changeNaming(s,{action:"cancel"},m,1,1,true);
  changeNaming(s,{...all,preferences:{...start.preferences!,notes:"Do not use my family history."}},m,1,1,true,d);
  assert.equal(s.pending?.choices.direction,undefined);
  assert.equal(s.pending?.choices.notes,undefined);
});

test("named withdrawals never rely on a family keyword, and still-selected facts stop before reservation",()=>{
  const m=discovery();
  add(m,"origin","confirmed","My aunt opened the workshop at Copper Pier.");
  const input=namingInputs(m),all=input.fields.map((_,i)=>i);
  assert.ok(input.fields.includes("origin"));
  const include=all.filter(i=>input.fields[i]!=="origin");
  for(const notes of ["Do not use Copper Pier.","Do not mention Copper Pier.","Don't mention my aunt.",
    "Drop the name Copper Pier.","Forget the workshop at Copper Pier.","Keep Copper Pier private.",
    "Keep it short and do not use Copper Pier.","Exclude CÓPPER PIER."]){
    const state=fresh();
    const request={...start,include,preferences:{...start.preferences!,notes}};
    assert.throws(()=>apply(state,{...request,include:all},m),/privacy_conflict/);
    assert.deepEqual(state,fresh());
    changeNaming(state,request,m,3,12,true,"A relative started this near the wharf");
    const body=fromReport({memory:m},state.pending!.choices,12);
    approved(body,state.pending!.receipt);
    assert.equal(body.direction,undefined);
    assert.equal(body.notes,undefined);
    assert.doesNotMatch(JSON.stringify(body),/Copper Pier|aunt|wharf/iu);
  }
});

test("privacy checks include public terms, supplemental copy and the avoid box, while ordinary style instructions remain usable",()=>{
  const note="Do not use Copper Pier.";
  for(const key of ["market","job","businessModel","avoid","channels"] as const){
    const s=fresh();
    assert.throws(()=>apply(s,{...start,scope:{...start.scope,[key]:"CÓPPER Pier"},
      preferences:{...start.preferences!,notes:note}}),/privacy_conflict/);
    assert.deepEqual(s,fresh());
  }
  for(const notes of ["Please avoid puns.","Do not use puns.","Drop the hyphens.","Keep it short and warm.","Don't use long names or acronyms."]){
    const s=fresh();
    apply(s,{...start,preferences:{...start.preferences!,notes}});
    assert.equal(s.pending?.choices.notes,notes);
  }
});


test("A country-only launch market can be accepted unchanged and still start naming",()=>{
  const {memory,report,choices}=fixture({...founders[4],market:"Nigeria"});
  const view=namingInputs(memory);
  assert.equal(view.suggested.market,"Nigeria");
  const s=fresh();
  apply(s,{...start,include:choices.include.map(item=>typeof item==="number"?item:view.fields.indexOf(item.field)).filter(index=>index>=0),
    scope:{...start.scope,market:"Nigeria",price:"Budget"}},memory);
  assert.equal(s.pending?.brief.scope.market,"Nigeria");
  const brief=fromReport(report,{...choices,market:"Nigeria"},3);
  assert.equal(brief.publicScope.market,"Nigeria");
});

test("cultural naming accepts a customer's choice across scripts without substituting the market language",()=>{
  for(const language of ["Māori","Te Reo Māori","日本語","Gàidhlig","Sámi","العربية","हिन्दी","한국어","Quechua","Diné Bizaad","ʻŌlelo Hawaiʻi"]) {
    const s=fresh();
    apply(s,{...start,mode:"cultural",language});
    assert.equal(s.pending?.brief.language,language);
    assert.equal(s.pending?.choices.language?.value,language);
  }
});


test("Public research takes only an explicit category and current market from a reviewed compound answer",()=>{
  const m={...initialMemory(),done:true,focus:"",question:""};
  const answer="I make affordable, ready-to-wear clothes for young women who struggle to find stylish workwear that fits properly. I currently sell through Instagram and deliver across Lagos.";
  m.turns.push({id:1,question:"What are you making?",focus:"brand",answer,mode:"voice",assessment:[],reviewRequired:true});
  const checked=reassessInterview(m)!;
  const inputs=namingInputs(checked);
  assert.equal(inputs.suggested.subcategory,"clothing");
  assert.equal(inputs.suggested.market,"Lagos");
  // Strategy shows this exact string for approval before public research.
  assert.equal(publicQuery(inputs.suggested.subcategory,inputs.suggested.market),"clothing Lagos");
  assert.equal(checked.turns[0].answer,answer);
});

test("Ava proposes fixed public category words for explicit offers and leaves unrelated or private matches blank",()=>{
  const suggest=(quote:string,field="offer",status:"confirmed"|"partial"|"planned"="confirmed")=>{
    const m={...initialMemory(),done:true};
    add(m,field,status,quote);
    return namingInputs(m).suggested.subcategory;
  };
  for(const [quote,category] of [
    ["We make workwear for restaurant staff.","workwear"],
    ["We sell ready-to-wear clothes for coffee shops.","clothing"],
    ["Ìlérí makes body oil and shea–baobab balm.","body oil"],
    ["We sell body oils in amber glass.","body oil"],
    ["Ìlérí is a body care brand.","body care"],
    ["Dawnfold sells coffee beans and drip bags.","coffee"],
    ["Coffee drip bags and whole beans.","Coffee"],
    ["We build coffee tables.","coffee tables"],
  ])assert.equal(suggest(quote),category,quote);
  for(const quote of [
    "We make clothes racks.","We sell whole beans and drip bags.","We make body oil bottles.",
    "We sell coffee bean grinders.","We print labels for body care brands.","We repair clothes.",
    "We no longer make workwear.","We might sell body oil.","We don't sell clothes.",
    "We sell body care. Keep this private.","A private workwear project.","Our brand is called Body Oil.",
  ])assert.equal(suggest(quote),"",quote);
  assert.equal(suggest("Body care brands.","audience"),"");
  assert.equal(suggest("They struggle to find workwear.","need"),"");
  assert.equal(suggest("Body oil.","offer","partial"),"");
  assert.equal(suggest("We plan to make workwear.","offer","planned"),"workwear");
});
