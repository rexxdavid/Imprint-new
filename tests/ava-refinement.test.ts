import test from "node:test";
import assert from "node:assert/strict";
import { refinedBrief } from "../src/lib/ava-refinement";
import { briefReadiness } from "../src/lib/ava-report";
import { initialMemory, type AvaCoverage, type AvaMemory } from "../src/lib/ava-supervisor";
import { sampleText, withExample } from "../src/lib/ava-examples";
import { FIELD_LABELS } from "../src/lib/questions";

// Fictional saved interviews. These tests never invoke the supervisor or a provider.
function interview():AvaMemory {
  return {...initialMemory(),done:true,focus:"",question:"",dna:{
    approved:false,proposals:[],facts:[],plans:[],assumptions:[],research:[],unresolved:[],
  }};
}
function answer(m:AvaMemory,field:string,status:AvaCoverage["status"],text:string,question="Can you give one detail?") {
  const row=m.coverage.find(r=>r.field===field)!;
  const id=m.turns.length+1;
  row.status=status;
  const evidence={turn:id,quote:text};
  row.evidence.push(evidence);
  m.turns.push({id,focus:field,question,answer:text,mode:"voice",assessment:[structuredClone(row)]});
  return evidence;
}
function note(m:AvaMemory,field:string,text:string,question="What would you add?") {
  (m.topUp??=[]).push({field,question,answer:text});
}
function draft(m:AvaMemory) {
  const before=structuredClone(m);
  const result=refinedBrief(m);
  assert.ok(result);
  assert.deepEqual(m,before);
  assert.deepEqual(refinedBrief(m),result);
  assert.equal(result.rows.length,9);
  assert.ok(result.score>=0 && result.score<=100);
  if (result.directions.length) assert.ok(result.recommendation && result.directions.includes(result.recommendation));
  else assert.equal(result.recommendation,undefined);
  for (const idea of result.directions) {
    assert.ok(idea.title && idea.idea && idea.test && idea.sources.length);
    for (const source of idea.sources) {
      if (source.kind==="Note") {
        const saved=m.topUp![source.note!-1];
        assert.equal(saved.field,source.field);
        assert.equal(saved.answer,source.quote);
      } else {
        assert.ok(m.turns.some(t=>t.id===source.turn && t.answer.includes(source.quote)));
      }
    }
  }
  return result;
}

test("R29: soap brief stays at 56 interview readiness while the working draft independently reaches 78",()=>{
  const m=interview();
  answer(m,"brand","confirmed","We run a soap workshop.");
  answer(m,"audience","confirmed","Families with young children.");
  answer(m,"values","confirmed","We list every ingredient.");
  answer(m,"difference","planned","We plan to cut each bar to order.");
  answer(m,"launch","planned","We will start in Hillford.");
  answer(m,"price","planned","Our starter pack will be affordable.");
  answer(m,"channels","planned","We will take orders online.");
  answer(m,"offer","partial","Some kind of soap bars.");
  const original=briefReadiness(m);
  assert.equal(original.score,56);
  assert.equal(original.confirmed,3);
  assert.equal(original.plans.length,4);
  assert.equal(draft(m).score,72);
  note(m,"need","poor quality soaps");
  const result=draft(m);
  assert.deepEqual(briefReadiness(m),original);
  assert.equal(result.score,78);
  assert.deepEqual(result.rows.map(r=>r.value),[1,.5,1,.5,.75,.75,.75,.75,1]);
  assert.deepEqual(result.rows.map(r=>r.sources[0].kind),["Direct","Clue","Direct","Note","Plan","Plan","Plan","Plan","Direct"]);
  assert.equal(result.notesUsed,1);
  assert.equal(result.notesTotal,1);
  assert.ok(result.unresolved.includes(FIELD_LABELS.need) && result.unresolved.includes(FIELD_LABELS.offer));
  assert.ok(result.directions.length>=2 && result.directions.length<=3);
  assert.ok(result.directions.some(d=>d.sources.some(s=>s.note===1 && s.field==="need" && s.quote==="poor quality soaps")));
  assert.equal(m.dna?.approved,false);
  assert.equal(m.dna?.proposals.length,0);
});

test("R29: a sparse early idea can support 44, with four unanswered decisions still visible",()=>{
  const m=interview();
  answer(m,"brand","confirmed","I run a bicycle repair shop.");
  answer(m,"audience","confirmed","Local delivery riders.");
  answer(m,"offer","partial","Repairs for commuter bicycles.");
  answer(m,"difference","planned","We will collect bikes at home.");
  answer(m,"launch","planned","We will begin in Pinebank.");
  const result=draft(m);
  assert.equal(result.score,44);
  assert.equal(result.rows.filter(r=>r.value===0).length,4);
  assert.equal(result.rows.filter(r=>r.value===.75).length,2);
  assert.equal(briefReadiness(m).score,33);
  assert.equal(result.notesTotal,0);
});

test("R29: no score floor, no interview projection for a draft in progress, and legacy records remain readable",()=>{
  const m=interview();
  assert.equal(refinedBrief(m),null);
  answer(m,"offer","unknown","I don't know.");
  assert.equal(refinedBrief({...m,done:false}),null);
  const empty=draft(m);
  assert.equal(empty.score,0);
  assert.deepEqual(empty.directions,[]);
  assert.deepEqual(empty.sections,[]);
  answer(m,"brand","confirmed","I sell pottery.");
  m.coverage=m.coverage.filter(r=>r.field==="brand");
  m.dna=null;
  const legacy=draft(m);
  assert.equal(legacy.score,11);
  assert.equal(legacy.notesUsed,0);
  assert.equal(legacy.notesTotal,0);
  assert.equal(legacy.rows.filter(r=>r.value>0).length,1);
});

test("R29: one character category and one maximum per field, regardless of repeats or volume",()=>{
  const m=interview();
  for (const field of ["personality","feeling","values"]) answer(m,field,"confirmed","Calm and welcoming.");
  const row=m.coverage.find(r=>r.field==="values")!;
  row.evidence.push({...row.evidence[0]});
  note(m,"feeling","Proud of their purchase.");
  const result=draft(m);
  assert.equal(result.score,11);
  assert.equal(result.rows[8].value,1);
  assert.equal(result.rows[8].sources.filter(s=>s.field==="values").length,1);
  for(const field of ["brand","offer","audience","need","difference","launch","price","channels"])
    answer(m,field,"confirmed","A specific decision about "+field+".");
  assert.equal(draft(m).score,100);
});

test("R29: unsupported, withheld, disputed and unreviewed details cannot create credit or directions",()=>{
  const m=interview();
  answer(m,"brand","confirmed","A ceramics shop.").quote="A fabric shop.";
  answer(m,"offer","planned","Small pots.").turn=999;
  answer(m,"audience","partial","New teachers.");
  m.turns.at(-1)!.reviewRequired=true;
  answer(m,"need","confirmed","Poor quality clay.");
  m.voiceChecks=[{turn:4,kinds:["name"],question:"Which name?",status:"unresolved",replyTurn:5}];
  answer(m,"difference","confirmed","Locally sourced clay.");
  answer(m,"price","assumption","Might be premium.");
  answer(m,"channels","research","Check the local market.");
  answer(m,"launch","declined","I prefer not to say.");
  note(m,"launch","We will start in Pinebank.");
  answer(m,"values","contradiction","Two incompatible promises.");
  note(m,"values","Right first time.");
  const result=draft(m);
  assert.equal(result.score,0);
  assert.equal(result.notesUsed,0);
  assert.deepEqual(result.conflicts,[FIELD_LABELS.values]);
  assert.deepEqual(result.directions,[]);
  assert.deepEqual(result.sections,[]);
});

test("R29: a correction in a note calls for review, never silent replacement of cited interview evidence",()=>{
  const m=interview();
  const old=answer(m,"price","confirmed","Our prices are premium.");
  m.dna!.proposals.push({title:"Service",proposal:"Test premium packaging.",fields:["price"],evidence:[old]});
  note(m,"price","Actually not premium. We are low cost.");
  const result=draft(m);
  assert.equal(result.score,0);
  assert.equal(result.notesUsed,0);
  assert.deepEqual(result.conflicts,[FIELD_LABELS.price]);
  assert.deepEqual(result.directions,[]);
  assert.equal(briefReadiness(m).score,11);
});

test("R29: only the last corrected source can support a direction, even if older text remains in the transcript",()=>{
  const m=interview();
  const old=answer(m,"brand","confirmed","A pottery studio.");
  const revised=answer(m,"brand","corrected","A painting workshop.");
  m.dna!.proposals.push(
    {title:"Old",proposal:"Show pottery.",fields:["brand"],evidence:[old]},
    {title:"Wrong field",proposal:"Sell paint.",fields:["offer"],evidence:[revised]},
    {title:"New",proposal:"Show how the painting workshop works.",fields:["brand"],evidence:[revised]},
  );
  const result=draft(m);
  assert.equal(result.score,11);
  assert.equal(result.rows[0].sources.length,1);
  assert.equal(result.rows[0].sources[0].turn,2);
  assert.deepEqual(result.directions.map(d=>d.title),["New"]);
  assert.doesNotMatch(JSON.stringify(result),/pottery|Sell paint/);
});

test("R29: echoed modern and earlier examples never turn into customer evidence or usable notes",()=>{
  for (const q of [
    withExample("audience","Who would buy first?"),
    "For example, “Nurses on night shifts.” Who would buy first?",
  ]) {
    const m=interview();
    const echo=sampleText(q);
    assert.ok(echo);
    answer(m,"audience","confirmed",echo,q);
    note(m,"audience",echo,q);
    const result=draft(m);
    assert.equal(result.score,0);
    assert.equal(result.notesUsed,0);
    assert.deepEqual(result.sections,[]);
  }
});

test("R29: duplicate notes and copied transcript wording never inflate another grouping",()=>{
  const m=interview();
  answer(m,"audience","confirmed","Local shop owners.");
  note(m,"need","Poor quality soaps.");
  note(m,"difference","POOR quality soaps!");
  note(m,"channels","Local SHOP owners");
  note(m,"need","poor quality soaps");
  const result=draft(m);
  assert.equal(result.score,17);
  assert.equal(result.notesTotal,4);
  assert.equal(result.notesUsed,1);
  assert.equal(result.rows[3].sources.length,1);
  assert.equal(result.rows[4].value,0);
  assert.equal(result.rows[7].value,0);
});

test("R29: vague or unrelated answers, private contact details and unsupported notes receive zero",()=>{
  const m=interview();
  answer(m,"brand","partial","Something nice.");
  answer(m,"audience","partial","Not sure yet.");
  answer(m,"price","partial","Maybe.");
  answer(m,"channels","planned","https://example.invalid");
  answer(m,"feeling","partial","Okay.");
  note(m,"offer","The match finished.");
  note(m,"need","I need help.");
  note(m,"audience","cloudy skies");
  note(m,"price","you decide");
  note(m,"channels","user@example.invalid");
  const result=draft(m);
  assert.equal(result.score,0);
  assert.equal(result.notesUsed,0);
  assert.deepEqual(result.sections,[]);
  assert.deepEqual(result.directions,[]);
});

test("R29: three directions at most, reserving room for what the founder added after the interview",()=>{
  const m=interview();
  const evidence=answer(m,"brand","confirmed","We run a soap workshop.");
  for(const [title,proposal] of [
    ["Packaging","Show buyers how we pack the soap."],
    ["Process","Try a short film from the workshop."],
    ["First visit","Invite buyers to watch us making soap."],
  ]) m.dna!.proposals.push({title,proposal,fields:["brand"],evidence:[evidence]});
  const before=draft(m);
  assert.ok(before.directions.length>=2 && before.directions.length<=3);
  note(m,"need","poor quality soaps");
  const after=draft(m);
  assert.equal(after.directions.length,3);
  assert.ok(after.directions.some(d=>d.sources.some(s=>s.field==="need" && s.kind==="Note" && s.note===1)));
  assert.equal(new Set(after.directions.map(d=>d.idea)).size,after.directions.length);
  assert.equal(m.dna!.proposals.length,3);
});

test("R29: no half point for a vague buyer or unrelated character note",()=>{
  for(const text of ["Everyone.","Everybody.","Anyone."]) {
    const m=interview();
    answer(m,"audience","partial",text);
    note(m,"values","The bus arrived.");
    note(m,"personality","Just something.");
    note(m,"feeling","I need help.");
    const result=draft(m);
    assert.equal(result.rows[2].value,0,text);
    assert.equal(result.rows[8].value,0);
    assert.equal(result.notesUsed,0);
    assert.equal(result.score,0);
  }
});

test("R29: concrete character notes help a draft once even with several related clues",()=>{
  const m=interview();
  answer(m,"brand","confirmed","We make children's books.");
  note(m,"personality","Warm and friendly.");
  note(m,"feeling","Calm and happy.");
  const result=draft(m);
  assert.equal(result.rows[8].value,.5);
  assert.equal(result.score,17);
  assert.ok(result.notesUsed>=1);
  assert.equal(briefReadiness(m).score,11);
});

test("R29: shared words cannot turn an unanswered question into a product claim",()=>{
  const m=interview();
  answer(m,"brand","confirmed","Our workshop makes candles.");
  note(m,"offer","Which candles?");
  const result=draft(m);
  assert.equal(result.rows[1].value,0);
  assert.equal(result.notesUsed,0);
  assert.equal(result.score,11);
});
