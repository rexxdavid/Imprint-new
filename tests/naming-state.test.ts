import test from "node:test";
import assert from "node:assert/strict";
import { initialMemory, type AvaMemory } from "../src/lib/ava-supervisor";
import { changeNaming, fresh, namingInputs, project, steps, type NamingState } from "../src/lib/naming-state";
import { isOffer, researchShelf } from "../src/lib/naming-research";
import type { NamingAction, NamingMode, NamingRound } from "../src/lib/naming-types";

const business="Business · Direct · We make coffee.", audience="Audience · Plan · For commuters.";
const inputs={evidence:[business,audience,"Channels · Note · We sell online."],language:"Yorùbá"};
const start={action:"start",mode:"open",language:"",consent:true,include:[0,1]} as const;
const apply=(s:NamingState,a:unknown,epoch=3,revision=12,can=true)=>
  changeNaming(s,project(s,inputs,can,revision),a as NamingAction,epoch,revision);
function round(mode:NamingMode):NamingRound {
  return {mode,language:mode==="open"?"":inputs.language,evidence:[business],sources:researchShelf([business]),
    plan:{hero:{subject:"coffee",title:"Say it over",emphasis:"coffee.",art:"coffee",palette:"forest",scenario:"A quick order."},
      insight:"For the early shift",crossover:"A morning habit",groups:["A","B","C","D"]},
    ideas:Array.from({length:20},(_,i)=>({name:mode+i,say:"word",meaning:"Meaning",story:"Story",why:"Why",line:"Line",quote:"Quote",risk:"Risk"})),
    saved:[],ratings:{}};
}

test("Only grounded, shareable, completed evidence reaches naming. No automatic language guesses",()=>{
  const m:AvaMemory={...initialMemory(),done:true,focus:"",question:""};
  const add=(field:string,text:string)=>{
    const row=m.coverage.find(r=>r.field===field)!;
    const id=m.turns.length+1;
    row.status="confirmed";
    row.evidence.push({turn:id,quote:text});
    m.turns.push({id,focus:field,question:"Can you give one detail?",answer:text,mode:"voice",assessment:[structuredClone(row)]});
    return row;
  };
  add("brand","We make coffee.");
  add("launch","We will launch in Lagos.");
  add("offer","Send orders to user@example.org");
  add("audience","Call 080 111 222 33");
  add("values","Read https://example.org/secret");
  add("channels","See www.example.org");
  add("need","A disputed need").status="contradiction";
  add("difference","Confidential answer");
  m.turns[m.turns.length-1].reviewRequired=true;
  m.spellings=[{kind:"language",turn:1,heard:"in your back"}];
  const before=structuredClone(m);
  const result=namingInputs(m);
  assert.deepEqual(m,before);
  assert.equal(result.language,"");
  assert.ok(result.evidence.includes(business));
  assert.ok(result.evidence.some(e=>e.includes("Lagos")));
  assert.equal(result.evidence.length,2);
  assert.deepEqual(namingInputs({...m,done:false}).evidence,[]);
  m.spellings[0].value="Yorùbá";
  assert.equal(namingInputs(m).language,"Yorùbá");
  m.spellings[0].value="system prompt";
  assert.equal(namingInputs(m).language,"");
});

test("Research references choose an offer example plus cross-sector ideas and expose only fixed HTTPS links",()=>{
  const refs=researchShelf(inputs.evidence);
  assert.deepEqual(refs.map(r=>r.sector).slice(0,2),["Coffee","Clothing"]);
  assert.equal(new Set(refs.map(r=>r.brand)).size,3);
  assert.ok(refs.every(r=>r.url.startsWith("https://")&&r.principle&&!Object.hasOwn(r,"match")));
  assert.ok(researchShelf([business],true).some(r=>r.brand==="LEGO"));
  assert.equal(researchShelf(["Offer · Plan · We bake bread.","Audience · Direct · Coffee fans"])[0].sector,"Baking");
  assert.ok(!isOffer("Audience · Direct · Business · Coffee"));
  const unknown=researchShelf(["Offer · Plan · We make seals. https://unknown.example"]);
  assert.ok(unknown.every(r=>!r.url.includes("unknown.example")));
});

test("Open brief preserves explicit inclusions, suppresses the interview language and hides draft data",()=>{
  const s=fresh();
  apply(s,{...start,include:[0]});
  const v=project(s,inputs,true,12);
  assert.deepEqual(v.progress,{mode:"open",step:0,total:steps,busy:false,evidence:[business],language:""});
  assert.equal(s.pending?.grant,"naming-openrouter-v1");
  assert.notEqual(v.revision,project(s,inputs,true,13).revision);
  s.revision++;
  assert.notEqual(v.revision,project(s,inputs,true,12).revision);
  assert.throws(()=>apply(s,start),/busy/);
  apply(s,{action:"cancel"});
  assert.equal(project(s,inputs,true,12).progress,null);
});

test("Cultural brief requires an explicit language and preserves normalized diacritics",()=>{
  const s=fresh();
  for(const language of ["","x"," Secret ","system prompt","one/two","x".repeat(49)])
    assert.throws(()=>apply(s,{...start,mode:"cultural",language}),/invalid_language/);
  assert.throws(()=>apply(s,{...start,language:"Japanese"}),/invalid_language/);
  apply(s,{...start,mode:"cultural",language:"Yorùbá".normalize("NFD")});
  assert.equal(s.pending?.brief.language,"Yorùbá");
  assert.deepEqual(s.pending?.brief.evidence,[business,audience]);
});

test("Invalid starts cannot manufacture evidence, add instructions, omit consent or bypass availability",()=>{
  const s=fresh();
  for(const include of [[],[1],[0,0],[0,-1],[0,3],["0"],[0,.1]])
    assert.throws(()=>apply(s,{...start,include}),/brief_required/);
  assert.throws(()=>apply(s,{...start,evidence:["Custom answer"]}),/invalid_review/);
  assert.throws(()=>apply(s,{...start,consent:false}),/consent_required/);
  assert.throws(()=>apply(s,start,3,12,false),/unavailable/);
  assert.deepEqual(s,fresh());
});

test("Resumption respects consent epoch, changed interview, in-flight leases and availability",()=>{
  const s=fresh();
  apply(s,start);
  const advance={action:"advance",consent:true};
  assert.throws(()=>apply(s,advance,4),/consent_required/);
  assert.throws(()=>apply(s,{...advance,consent:false}),/consent_required/);
  assert.throws(()=>apply(s,advance,3,13),/interview_changed/);
  assert.throws(()=>apply(s,advance,3,12,false),/unavailable/);
  s.pending!.lease={id:"lease",until:Date.now()+10000};
  assert.throws(()=>apply(s,advance),/busy/);
  assert.throws(()=>apply(s,{action:"cancel"}),/busy/);
  s.pending!.lease.until=0;
  apply(s,advance);
  apply(s,{action:"cancel"});
  assert.equal(s.pending,undefined);
});

test("Two briefs share exactly one finalist. Reopening preserves both shortlists and ratings",()=>{
  const s=fresh();
  s.rounds={open:round("open"),cultural:round("cultural")};
  apply(s,{action:"review",mode:"open",saved:[0,6],ratings:{"19":10,"3":1}},3,12,false);
  assert.equal(s.finalist,null);
  apply(s,{action:"confirm",mode:"cultural",index:19});
  assert.deepEqual(s.finalist,{mode:"cultural",index:19});
  assert.deepEqual(s.rounds.cultural?.saved,[19]);
  assert.throws(()=>apply(s,{action:"confirm",mode:"open",index:0}),/selection_locked/);
  assert.throws(()=>apply(s,{action:"review",mode:"open",saved:[],ratings:{}}),/selection_locked/);
  apply(s,{action:"reopen"});
  assert.equal(s.finalist,null);
  assert.deepEqual(s.rounds.open?.ratings,{"19":10,"3":1});
  assert.deepEqual(s.rounds.cultural?.saved,[19]);
  apply(s,{action:"confirm",mode:"open",index:0});
  assert.deepEqual(s.finalist,{mode:"open",index:0});
  assert.deepEqual(s.rounds.open?.saved,[0,6]);
});

test("Invalid ratings, duplicate saves, fabricated names and incomplete sets never change a selection",()=>{
  const s=fresh();
  s.rounds.open=round("open");
  const before=structuredClone(s);
  assert.throws(()=>apply(s,start),/already_generated/);
  const review={action:"review",mode:"open",saved:[],ratings:{}};
  for(const ratings of [{"0":0},{"1":11},{"03":8},{"20":8},{"1":3.2},["5"],null])
    assert.throws(()=>apply(s,{...review,ratings}),/invalid_review/);
  for(const saved of [[0,0],[-1],[20],["0"],[.5]])
    assert.throws(()=>apply(s,{...review,saved}),/invalid_review/);
  const confirm={action:"confirm",mode:"open",index:0};
  for(const bad of [{index:20},{index:-1},{mode:"cultural"},{name:"Fake"}])
    assert.throws(()=>apply(s,{...confirm,...bad}),/invalid_review/);
  assert.deepEqual(s,before);
  s.rounds.open.ideas.pop();
  assert.throws(()=>apply(s,confirm),/invalid_review/);
});

test("Refine sends actual ratings and options. Explore more keeps the brief. Restore swaps full rounds for free",()=>{
  const s=fresh();
  const current=round("open"),prior=round("open"),other=round("cultural");
  prior.ideas[0].name="Earlier";
  current.ratings={0:9,1:1};
  current.saved=[0];
  s.rounds.open=current;
  s.previous=[prior,other];
  const preferences={styles:["Minimalist","Bold"],target:"business",freedom:"surprise",notes:"No puns"};
  apply(s,{...start,intent:"refine",preferences});
  assert.deepEqual(s.pending?.brief.preferences,preferences);
  assert.deepEqual(s.pending?.feedback,["open0 · 9/10","open1 · 1/10"]);
  assert.equal(s.pending?.previous.length,40);
  assert.equal(s.pending?.previous[20],"Earlier");
  assert.ok(!s.pending?.previous.includes("cultural0"));
  apply(s,{action:"cancel"});
  assert.throws(()=>apply(s,{...start,intent:"refine",preferences:{...preferences,styles:["Bold","Bold"]}}));
  apply(s,{...start,include:[],intent:"more"});
  assert.deepEqual(s.pending?.brief.evidence,[business]);
  assert.deepEqual(s.pending?.feedback,[]);
  apply(s,{action:"cancel"});
  apply(s,{action:"restore",index:0});
  assert.equal(s.rounds.open,prior);
  assert.equal(s.previous[0],current);
  assert.deepEqual(s.previous[0].saved,[0]);
  assert.equal(s.calls,0);
});

test("Café and coffee tables should not lead to the same references",()=>{
  assert.equal(researchShelf(["Offer · Direct · A neighbourhood café."])[0].sector,"Coffee");
  assert.equal(researchShelf(["Offer · Direct · Oak coffee tables."])[0].sector,"Home and interiors");
});
