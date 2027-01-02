import assert from "node:assert/strict";
import test from "node:test";
import {saveDirection,saveFoundation,saveName,selectedBrief,sharedInputs} from "../src/lib/shared-brief";
import {
  advanceIdentity,advanceStudio,BriefChanged,briefKey,briefPointer,commitBrief,readSharedBrief,studioBrief,
  type BriefSql,type SharedBrief,
} from "../src/lib/shared-brief-store";
import {blank,fresh} from "../src/lib/naming-state";
import type {NamingRound} from "../src/lib/naming-types";
import {freshIdentityState} from "../src/lib/identity-engine/store";
import type {LogoProject} from "../src/lib/identity-engine/logo-contract";
import {reviewSelection} from "../src/lib/identity-engine/review-submission";
import {prepareRegistration} from "../src/lib/identity-engine/register-submission";
import {proofSvg} from "../src/lib/identity-engine/production-formats";
import {fixture,founders,add} from "./naming-fixtures";
import {ArtworkRepairHold,assertVisibleArtworkText} from "../src/lib/artwork-guards";

const id="shared-journey",epoch=2,interview=3;
// Model JSONB round trips and both optimistic write conditions. Count attempted
// writes too, so even a no-op UPDATE during a read fails the read-only test.
function database(){
  const rows=new Map<string,SharedBrief>();
  const db={rows,writes:0,grant:epoch as number|undefined};
  const sql:BriefSql=async<T>(q:string,args:unknown[]=[]):Promise<T[]>=>{
    const session=String(args[0]);
    if(q.startsWith("select semantic_consent_revision")){
      assert.match(q,/semantic_consent is true/);
      return db.grant===undefined?[]:[{epoch:db.grant}] as T[];
    }
    assert.equal(args[1],briefKey);
    const row=rows.get(session);
    if(q.startsWith("select payload")){
      assert.match(q,/imprint_brief_versions.*order by revision desc/);
      return row?[{payload:structuredClone(row)}] as T[]:[];
    }
    db.writes++;
    assert.match(q,/^insert into imprint_brief_versions/);
    assert.match(q,/on conflict.*do nothing returning 1/);
    if((row?.revision??0)!==args[3]||db.grant!==args[4])return [];
    rows.set(session,JSON.parse(String(args[2])));
    return [{}] as T[];
  };
  return {sql,db};
}
function selection(evidence:string[]){
  const s=fresh();
  const round:NamingRound={mode:"cultural",language:"Wolof",evidence,run:"one",sources:[],
    scope:{...blank(),market:"Ilorin",subcategory:"Coffee",job:"Stay awake",price:"Budget"},
    ideas:[{name:"iVe",say:"",meaning:"",story:"",why:"",line:"",quote:"",risk:""}],saved:[0],ratings:{},
    plan:{hero:{subject:"",title:"",emphasis:"",scenario:"",art:"",palette:"ink"},groups:[],insight:"",crossover:""}};
  s.rounds.cultural=round;
  s.finalist={mode:"cultural",index:0};
  return s;
}
async function setup(){
  const {sql,db}=database(),{memory}=fixture();
  const base=await saveFoundation(sql,id,memory,epoch,interview);
  const names=selection(base.foundation.evidence);
  return {sql,db,memory,base,names};
}

test("brief inserts and updates compare revisions and reject invalid or misrouted rows",async()=>{
  const {sql,db,base}=await setup();
  assert.equal(base.revision,1);
  await assert.rejects(commitBrief(sql,{...base,revision:0}),BriefChanged);
  const writers=await Promise.allSettled([commitBrief(sql,base),commitBrief(sql,base)]);
  assert.equal(writers.filter(w=>w.status==="fulfilled").length,1);
  assert.ok(writers.some(w=>w.status==="rejected"&&w.reason instanceof BriefChanged));
  assert.equal((await readSharedBrief(sql,id))?.revision,2);
  assert.equal(await readSharedBrief(sql,"other"),undefined);
  for(const bad of [{...base,sessionId:"other"},{...base,revision:0}]){
    db.rows.set(id,bad);
    await assert.rejects(readSharedBrief(sql,id),BriefChanged);
  }
});

test("Ava keeps eligible evidence only and refuses to reuse a different interview or consent",async()=>{
  const {sql,db,base,memory}=await setup();
  assert.doesNotMatch(JSON.stringify(base),/founder@example|recording|What can you tell me/);
  assert.equal(base.naming,undefined);
  assert.equal(await studioBrief(sql,id,freshIdentityState()),undefined);
  assert.equal((await saveFoundation(sql,id,memory,epoch,interview)).revision,1);
  assert.throws(()=>sharedInputs(base,memory,epoch+1,interview),BriefChanged);
  assert.throws(()=>sharedInputs(base,memory,epoch,interview-1),BriefChanged);
  await assert.rejects(saveFoundation(sql,id,fixture(founders[0]).memory,epoch,interview),BriefChanged);
  await assert.rejects(saveFoundation(sql,id,{...memory,done:false},epoch,interview+1),BriefChanged);
  await assert.rejects(saveFoundation(sql,id,memory,epoch-1,interview),BriefChanged);
  assert.equal(db.writes,1);
});

test("Direction and Naming cannot turn invented or duplicate evidence into customer quotes",async()=>{
  const {sql,db,base,memory,names}=await setup();
  const study={epoch,interview,revision:2,status:"selected" as const,scope:"coffee",index:0,
    directions:[{title:"Dawn",idea:"First light",difference:"Night shift",example:"Cup"}]};
  const directed=await saveDirection(sql,id,study);
  assert.match(directed!.direction!.choice!,/First light/);
  assert.deepEqual(directed!.foundation.evidence,base.foundation.evidence);
  await assert.rejects(saveDirection(sql,id,{...study,revision:1}),BriefChanged);
  await assert.rejects(saveDirection(sql,id,{...study,epoch:epoch+1}),BriefChanged);
  for(const evidence of [["First light"],[base.foundation.evidence[0],base.foundation.evidence[0]]]){
    await assert.rejects(saveName(sql,id,memory,epoch,interview,selection(evidence)),BriefChanged);
  }
  const b=await saveName(sql,id,memory,epoch,interview,names);
  const picked=selectedBrief(b,id,memory,epoch,interview,names);
  assert.equal(picked.culture,"Wolof");
  assert.match(picked.review.launch!.value,/Ilorin/);
  assert.equal(picked.review.buying?.price?.value,founders[4].pricing);
  assert.equal(picked.review.buying?.channels?.value,founders[4].channels);
  assert.throws(()=>selectedBrief(b,"other",memory,epoch,interview,names),BriefChanged);
  names.rounds.cultural!.scope.priceUnset=true;
  assert.throws(()=>selectedBrief(b,id,memory,epoch,interview,names),BriefChanged);
  const revised=await saveName(sql,id,memory,epoch,interview,names);
  assert.equal(revised.naming?.review.buying?.price,undefined);
  assert.equal(revised.naming?.search?.price,null);
  assert.notDeepEqual(briefPointer(b),briefPointer(revised));
  assert.equal(db.writes,4);
});

test("Studio inherits only the selected Naming exclusions and honours older signed scopes",async()=>{
  const {sql,db,memory,names}=await setup();
  const round=names.rounds.cultural!;
  names.rounds.open={...round,mode:"open",language:"",scope:{...round.scope,avoid:"Discarded"}};
  round.scope.avoid="Glow, E\u0301clat";
  const approved=await saveName(sql,id,memory,epoch,interview,names);
  assert.deepEqual(approved.naming?.excludedWords,["Glow","Éclat"]);
  assert.doesNotMatch(JSON.stringify(approved.naming?.search),/Glow|Discarded/);
  const state=register(approved);
  await advanceIdentity(sql,id,state,freshIdentityState());
  assert.deepEqual((await studioBrief(sql,id,state))?.naming?.excludedWords,["Glow","Éclat"]);
  const legacy=structuredClone(approved);
  delete legacy.naming!.excludedWords;
  db.rows.set(id,legacy);
  const before=db.writes;
  assert.equal(selectedBrief(legacy,id,memory,epoch,interview,names).excludedWords,undefined);
  assert.deepEqual(briefPointer(await saveName(sql,id,memory,epoch,interview,names)),briefPointer(legacy));
  assert.equal(db.writes,before);
  round.scope.avoid="Shimmer";
  assert.throws(()=>selectedBrief(legacy,id,memory,epoch,interview,names),BriefChanged);
  assert.deepEqual((await saveName(sql,id,memory,epoch,interview,names)).naming?.excludedWords,["Shimmer"]);
});

test("Withheld evidence, private Naming instructions and contact details cannot become copy constraints",async()=>{
  const {sql,memory,names}=await setup();
  const round=names.rounds.cultural!;
  for(const value of ["Keep this private, Willow","founder@example.com","Call 08032169999"]){
    round.scope.avoid=value;
    assert.equal((await saveName(sql,id,memory,epoch,interview,names)).naming?.excludedWords,undefined);
  }
  round.scope.avoid="Willow";
  round.preferences={styles:[],freedom:"close",target:"business",notes:"Do not mention Willow"};
  assert.equal((await saveName(sql,id,memory,epoch,interview,names)).naming?.excludedWords,undefined);
  delete round.preferences;
  round.evidence=round.evidence.slice(1);
  assert.equal((await saveName(sql,id,memory,epoch,interview,names)).naming?.excludedWords,undefined);
});

function retainedNameFixture(value="Words to avoid: Glow, E\u0301clat"){
  const {sql,db}=database(),{memory}=fixture();
  memory.startingFromScratch=false;
  add(memory,"naming","confirmed","We are keeping our existing name.");
  const source=add(memory,"limits","confirmed",value);
  const names=fresh();names.keptName={name:"Ìlérí",approval:true,epoch,interview};
  return {sql,db,memory,names,source};
}

test("A kept name carries its current explicit public word exclusions into Studio",async()=>{
  const {sql,memory,names}=retainedNameFixture();
  const approved=await saveName(sql,id,memory,epoch,interview,names);
  assert.equal(approved.naming?.route,"kept");
  assert.deepEqual(approved.naming?.excludedWords,["Glow","Éclat"]);
  assert.equal(approved.naming?.search,undefined,"A kept name does not acquire public research from the word list");
  const state=register(approved);
  await advanceIdentity(sql,id,state,freshIdentityState());
  const delivered=await studioBrief(sql,id,state);
  assert.deepEqual(delivered?.naming?.excludedWords,["Glow","Éclat"]);
  assert.throws(()=>assertVisibleArtworkText("Glow",delivered?.naming?.excludedWords),
    error=>error instanceof ArtworkRepairHold&&error.code==="studio_avoid_word_detected");
});

test("Retained-name exclusions never infer decorative bans or carry private, uncertain or unreviewed material",async()=>{
  for(const value of ["No circles or abstract figures.","Glow is a possible visual reference.",
    "Words to avoid: Glow. Keep this private.","Words to avoid: founder@example.invalid",
    "Words to avoid: Glow, 08032169999"]){
    const {sql,memory,names}=retainedNameFixture(value);
    assert.equal((await saveName(sql,id,memory,epoch,interview,names)).naming?.excludedWords,undefined,value);
  }
  for(const status of ["partial","planned","assumption","declined","contradiction","not_applicable"] as const){
    const {sql,memory,names}=retainedNameFixture();memory.coverage.find(row=>row.field==="limits")!.status=status;
    assert.equal((await saveName(sql,id,memory,epoch,interview,names)).naming?.excludedWords,undefined,status);
  }
  for(const change of [
    (memory:ReturnType<typeof fixture>["memory"])=>{memory.turns.at(-1)!.reviewRequired=true;},
    (memory:ReturnType<typeof fixture>["memory"])=>{memory.turns.at(-1)!.answer+=" Keep this private.";},
    (memory:ReturnType<typeof fixture>["memory"])=>{memory.coverage.find(row=>row.field==="limits")!.evidence[0].quote="Words to avoid: Invented";},
    (memory:ReturnType<typeof fixture>["memory"])=>{memory.topUp=[{field:"limits",question:"Any words to leave out?",answer:"Words to avoid: New"}];},
    (memory:ReturnType<typeof fixture>["memory"])=>{memory.turns.push({id:memory.turns.length+1,focus:"limits",mode:"write",question:"Keep these limits?",answer:"I have withdrawn that list.",assessment:[]});},
  ]){
    const {sql,memory,names}=retainedNameFixture();change(memory);
    assert.equal((await saveName(sql,id,memory,epoch,interview,names)).naming?.excludedWords,undefined);
  }
});

test("A reviewed or corrected retained-name word list supersedes the prior list without editing old approvals",async()=>{
  const {sql,db,memory,names}=retainedNameFixture();
  memory.topUp=[{field:"limits",question:"Any words to leave out?",answer:"Words to avoid: Shimmer, Radiance",reviewed:true}];
  const approved=await saveName(sql,id,memory,epoch,interview,names);
  assert.deepEqual(approved.naming?.excludedWords,["Shimmer","Radiance"]);
  const legacy=structuredClone(approved);delete legacy.naming!.excludedWords;db.rows.set(id,legacy);
  const writes=db.writes;
  assert.equal(selectedBrief(legacy,id,memory,epoch,interview,names).excludedWords,undefined);
  assert.deepEqual(briefPointer(await saveName(sql,id,memory,epoch,interview,names)),briefPointer(legacy));
  assert.equal(db.writes,writes);

  const corrected=retainedNameFixture();
  add(corrected.memory,"limits","corrected","Avoid the words: Glow and Shimmer");
  assert.deepEqual((await saveName(corrected.sql,id,corrected.memory,epoch,interview,corrected.names)).naming?.excludedWords,["Glow","Shimmer"]);
});

// Use the production registration path so receipt and context are independent
// consumers of the locked name, culture and reviewed evidence.
function register(b:SharedBrief){
  const name=b.naming!.name;
  const project:LogoProject={sessionId:id,sourceRevision:"c".repeat(64),nameSource:"naming",sources:[],
    sharedSource:briefPointer(b),namingCulture:b.naming!.culture!,...b.naming!.review,
    publicTopic:"coffee",brief:{name,business:"Coffee",positioning:"Night shifts",audience:"Workers",personality:"warm",
      meaning:"Coffee",research:"",avoid:"",use:"Labels",format:"open",preference:"open"},
    styleEvidence:{typeSignals:[],colourSignals:[],typeLock:"open",colourLock:"open",research:[]}};
  const body={revision:0,proof:"b".repeat(64),sourceRevision:project.sourceRevision,
    logo:proofSvg({width:14,height:14,paths:["M2 2L12 2L7 12Z"]},"#001122"),
    display:"Lora",body:"Figtree",weight:700,bodyWeight:400,paper:"#FFFFFF",
    colours:[{role:"canvas",name:"White",hex:"#FFFFFF",proportion:65},{role:"ink",name:"Navy",hex:"#001122",proportion:35}]};
  const decision={action:"register",revision:0,reviewRevision:1,proof:body.proof,actor:"Reviewer",lettering:name,
    inspected:true,fontsChecked:true,research:"A cup bends around the V",notes:"Cup width follows the V in the lettering"};
  const draft=reviewSelection(project,body);
  const {next}=prepareRegistration(project,freshIdentityState(),{revision:1,draft},decision,{IMPRINT_ENABLE_IDENTITY_SYSTEM:"1"});
  return {...next,revision:1};
}

test("Identity and Studio pin the same source, check consent on each read and invalidate stale editions",async()=>{
  const {sql,db,memory,names}=await setup();
  const named=await saveName(sql,id,memory,epoch,interview,names);
  const state=register(named),empty=freshIdentityState(),pointer=briefPointer(named);
  await assert.rejects(advanceIdentity(sql,"missing",state,empty),BriefChanged);
  await assert.rejects(studioBrief(sql,id,state),BriefChanged);
  await advanceIdentity(sql,id,state,empty);
  const before=db.writes;
  const reads=await Promise.all(Array.from({length:5},()=>studioBrief(sql,id,state)));
  for(const b of reads){
    assert.deepEqual(briefPointer(b!),pointer);
    assert.equal(b?.identity?.stage,"review");
    assert.equal(b?.naming?.culture,"Wolof");
  }
  for(const grant of [undefined,epoch+1]){
    db.grant=grant;
    await assert.rejects(studioBrief(sql,id,state),BriefChanged);
  }
  db.grant=epoch;
  await assert.rejects(studioBrief(sql,"missing",state),BriefChanged);
  await assert.rejects(studioBrief(sql,id,{...state,revision:2}),BriefChanged);
  for(const change of [{namingCulture:"Arabic"},{launch:undefined},{buying:undefined}]){
    await assert.rejects(studioBrief(sql,id,{...state,context:{...state.context!,...change}}),BriefChanged);
  }
  assert.equal(db.writes,before);
  const studio={revision:1,edition:"one",stage:"review"};
  await assert.rejects(advanceStudio(sql,id,pointer,2,studio),BriefChanged);
  await assert.rejects(advanceStudio(sql,id,{...pointer,epoch:1},1,studio),BriefChanged);
  await advanceStudio(sql,id,pointer,1,studio);
  await assert.rejects(advanceStudio(sql,id,pointer,1,studio),BriefChanged);
  assert.deepEqual((await studioBrief(sql,id,state))?.studio,studio);
  const next={...state,revision:2};
  await advanceIdentity(sql,id,next,state);
  assert.equal((await studioBrief(sql,id,next))?.studio,undefined);
  await assert.rejects(advanceIdentity(sql,id,next,state),BriefChanged);
  await assert.rejects(saveFoundation(sql,id,memory,epoch+1,interview+1),BriefChanged);
  db.grant=epoch+1;
  const reset=await saveFoundation(sql,id,memory,epoch+1,interview+1);
  assert.equal(reset.identity,undefined);
  assert.equal(reset.naming,undefined);
  await assert.rejects(studioBrief(sql,id,next),BriefChanged);
});
