import test from "node:test";
import assert from "node:assert/strict";
import {approval,fixture,founders,add} from "./naming-fixtures";
import { refinedBrief } from "../src/lib/ava-refinement";
import { approved, digest, fromRefinement, fromReport, version, type Approval, type Choices, type NamingBrief } from "../src/lib/naming-engine/brief";
import { lessonsFor } from "../src/lib/naming-engine/techniques";

for(const f of founders)test("Fictional approved brief preserves evidence and scope for "+f.category,()=>{
  const {report,choices,memory}=fixture(f);
  const before=structuredClone({report,choices});
  const d=refinedBrief(memory)!;
  assert.deepEqual(d.rows.map(row=>row.value),[1,.5,1,.5,.75,.75,.75,.75,1]);
  assert.equal(d.score,78);
  const b=fromReport(report,choices,7);
  assert.deepEqual(b,fromRefinement(d,choices,7));
  approved(b,approval(b));
  assert.equal(b.freedom,"surprise");
  assert.equal(b.businessModel,f.model);
  assert.equal(b.target,f.target);
  assert.equal(b.balance,f.balance);
  assert.deepEqual(b.avoid,f.avoid);
  assert.deepEqual(b.aesthetics,f.styles);
  assert.deepEqual(b.hard.map(e=>e.quote),[f.business,f.audience,f.character]);
  assert.deepEqual(b.soft.map(e=>e.kind),["Clue","Plan","Plan","Plan","Plan","Note"]);
  assert.equal(b.soft.at(-1)?.quote,f.need);
  assert.equal(b.soft.at(-1)?.note,1);
  assert.deepEqual(b.publicScope,{subcategory:f.category,market:f.market,job:f.job,price:f.price});
  assert.deepEqual(lessonsFor(b.publicScope.subcategory).map(x=>x.id),f.lab?[f.lab]:[]);
  assert.doesNotMatch(JSON.stringify(b),/@|private recording|Private Respondent|neighbour|approval|score/);
  assert.deepEqual({report,choices},before);
});

test("A successful interview, a high score and surprise mode cannot confer naming approval",()=>{
  const {report,choices}=fixture();
  const draft=fromReport(report,choices,7),receipt=approval(draft);
  for(const missing of ["approved","model","publicSearch","version","digest","revision"] as const){
    const invalid={...receipt};
    Reflect.deleteProperty(invalid,missing);
    assert.throws(()=>approved(draft,invalid),/approval_required/);
  }
  for(const next of [fromReport(report,choices,8),fromReport(report,{...choices,market:"Ife"},7),
    fromReport(report,{...choices,avoid:["Beans"]},7),fromReport(report,{...choices,aesthetics:["Bold"]},7)])
    assert.throws(()=>approved(next,receipt),/approval_required/);
  const d={...refinedBrief(report.memory)!,score:100};
  for(const drop of [["brand","offer"],["audience"],["need","difference"],["price"],["launch"],["channels"],["values"]]){
    const include=choices.include.filter(i=>!drop.includes(i.field));
    assert.throws(()=>fromRefinement(d,{...choices,include},7),/incomplete_dna/);
  }
  assert.throws(()=>fromReport({memory:{...report.memory,done:false}},choices,7),/finish_discovery/);
  assert.throws(()=>fromReport({memory:{...report.memory,turns:[]}},choices,7),/finish_discovery/);
  assert.throws(()=>fromReport(report,choices,-1),/invalid_revision/);
  assert.throws(()=>fromReport(report,{...choices,market:"TBD"},7),/public_keywords_required/);
  assert.throws(()=>fromReport(report,{...choices,price:"Call 080 000 111 22"},7),/unsafe_field/);
});

test("Only exact selected sources enter a brief. Conflicts block it even if the field is omitted",()=>{
  const {report,choices,memory}=fixture();
  const include=choices.include;
  const rejects=(extra:Choices["include"][number],pattern:RegExp)=>
    assert.throws(()=>fromReport(report,{...choices,include:[...include,extra]},7),pattern);
  rejects({field:"founder",turn:9},/unverified_detail/);
  rejects({field:"need",note:1,turn:1},/source_required/);
  rejects({field:"need",note:2},/unverified_detail/);
  rejects({field:"values",turn:1},/unverified_detail/);
  rejects(include[0],/duplicate_detail/);
  const d=refinedBrief(memory)!;
  const source=d.sections.flatMap(row=>row.sources).find(s=>s.field==="audience")!;
  source.quote="Reach the buyer through staff@example.invalid";
  assert.throws(()=>fromRefinement(d,choices,7),/unsafe_field/);
  memory.turns[0].reviewRequired=true;
  assert.throws(()=>fromReport(report,choices,7),/unverified_detail/);
  delete memory.turns[0].reviewRequired;
  memory.coverage.find(c=>c.field==="origin")!.status="contradiction";
  assert.throws(()=>fromReport(report,choices,7),/resolve_conflicts/);
});

test("Cultural direction needs an explicitly confirmed language. Corrections never replace the transcript",()=>{
  const {memory,report,choices}=fixture();
  const roots=add(memory,"roots","confirmed","A family expression from home.");
  choices.include.push(roots);
  assert.throws(()=>fromReport(report,choices,7),/confirm_language/);
  choices.include.pop();
  choices.aesthetics=["Cultural","Bold"];
  assert.throws(()=>fromReport(report,choices,7),/confirm_language/);
  choices.language={status:"owner_confirmed",value:"Yorùbá".normalize("NFD"),marksRequired:true,spellings:["Ṣíbí".normalize("NFD")]};
  const b=fromReport(report,choices,7);
  assert.equal(b.publicScope.language,"Yorùbá");
  assert.deepEqual(b.lockedSpellings,["Ṣíbí"]);
  assert.equal(b.marksRequired,true);
  assert.throws(()=>fromReport(report,{...choices,language:{...choices.language!,value:"any language"}},7),/public_keywords_required/);
  assert.throws(()=>fromReport(report,{...choices,language:{...choices.language!,status:"inferred"} as unknown as Choices["language"]},7),/confirm_language/);
  const phrase=add(memory,"style","confirmed","I would like it in your back.");
  Object.assign(memory,{spellings:[{kind:"language",heard:"your back",turn:phrase.turn,value:"Yorùbá"}]});
  choices.include.push(phrase);
  assert.throws(()=>fromReport(report,choices,7),/confirm_spelling/);
  choices.include.pop();
  assert.equal(digest(fromReport(report,choices,7)),digest(b));
  assert.equal(memory.turns.at(-1)?.answer,"I would like it in your back.");
});
