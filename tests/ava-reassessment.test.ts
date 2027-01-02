import assert from "node:assert/strict";
import test from "node:test";
import {initialMemory, type AvaMemory} from "../src/lib/ava-supervisor";
import {answerReviewQuestion, nextReviewQuestion, reassessInterview} from "../src/lib/ava-reassessment";
import {marketQuestions} from "../src/lib/strategy-questions";
import {closingReadiness, saveClosingAnswers} from "../src/lib/ava-closing-review";
import {refinedBrief} from "../src/lib/ava-refinement";
import {add} from "./naming-fixtures";
import {handleAva} from "../src/lib/ava-api";
import {ensureState,setGrant} from "../src/lib/ava-store";
import {runtimeAvaConsentScopes} from "../src/lib/ava-provider-consent";
import {resetLocalDbForTests,sql} from "../src/lib/db";
import {sha256} from "../src/lib/http";
import {createLink,createSession} from "../src/lib/sessions";
import {readSharedBrief} from "../src/lib/shared-brief-store";

const closed=():AvaMemory=>({...initialMemory(),done:true,question:"",focus:""});
const unknown=(m:AvaMemory,focus:string,answer:string)=>{
  m.turns.push({id:m.turns.length+1,question:"What can you tell me about that?",mode:"voice",focus,answer,assessment:[],reviewRequired:true});
};
const values=(m:AvaMemory)=>refinedBrief(m)!.sections.flatMap(s=>s.sources).map(x=>x.quote);
const status=(m:AvaMemory,field:string)=>m.coverage.find(c=>c.field===field)!.status;

test("Start research • all 13 answers are reconsidered, including unverified turns, with no invented advantage",()=>{
  const m=closed();
  unknown(m,"brand","I make affordable, ready-to-wear clothes for young women who struggle to find stylish workwear that fits properly. I currently sell through Instagram and deliver across Lagos.");
  unknown(m,"origin","I started by sewing for my neighbours.");
  unknown(m,"vision","I want to open a workshop in five years.");
  unknown(m,"limits","Keep this private. A story about a family dispute.");
  for(const [field,answer] of Object.entries({personality:"Quiet and warm",feeling:"Comfortable",values:"Care with every detail",
    naming:"We need a new name.",reach:"Local at first.",ideas:"One idea is Sleeve.",roots:"Yorùbá",style:"Short and memorable."}))
    add(m,field,"confirmed",answer);
  unknown(m,"founder","I would rather not answer.");
  const r=reassessInterview(m)!;
  assert.deepEqual(r.turns.map(t=>t.answer),m.turns.map(t=>t.answer));
  assert.equal(r.turns.length,13);
  for(const field of ["offer","need","audience","channels","launch","price","origin","personality","values"])
    assert.equal(status(r,field),"confirmed",field);
  assert.equal(status(r,"vision"),"planned");
  assert.equal(status(r,"difference"),"missing");
  assert.equal(status(r,"founder"),"declined");
  assert.doesNotMatch(values(r).join(" "),/family dispute/);
  assert.equal(nextReviewQuestion(r)?.field,"difference");
  const answered=answerReviewQuestion(r,"difference","We tailor each pair to the customer’s measurements.")!;
  assert.ok(answered);
  assert.equal(nextReviewQuestion(answered),undefined);
  assert.deepEqual(closingReadiness(answered).missing.filter(x=>x!=="naming"),[]);
  assert.equal(answerReviewQuestion(answered,"audience","Invented answer"),undefined);
  assert.equal(m.review,undefined);
});

test("Review • founder notes can help, uninspected files and provisional observations never prove a claim",()=>{
  const m=closed();
  m.materials={stage:"new",business:"I sell coffee beans.",keep:"",change:"",references:[],assets:[],
    uploads:[{kind:"logo",note:"Test mark",type:"image/png",bytes:100,disposition:"keep"}]};
  unknown(m,"origin","I started roasting coffee at home.");
  unknown(m,"audience","I don’t know yet.");
  unknown(m,"difference","I would rather not answer.");
  const r=reassessInterview(m)!;
  assert.equal(status(r,"offer"),"missing");
  assert.equal(nextReviewQuestion(r)?.hint,"I sell coffee beans.");
  assert.equal(r.dna?.assetDecisions?.[0].reviewStatus,"not_reviewed");
  assert.ok(!values(r).includes(m.materials.business));
  const updated=answerReviewQuestion(r,"offer",m.materials.business)!;
  assert.equal(nextReviewQuestion(updated)?.field,"need");
  const pass=answerReviewQuestion(updated,"need",null)!;
  assert.equal(nextReviewQuestion(pass),undefined);
  assert.deepEqual(marketQuestions("Customers need a different offer to solve the unmet challenge.",pass,[]),[]);
  const fresh=closed();
  add(fresh,"brand","confirmed","A coffee business.");
  let round=reassessInterview(fresh)!;
  const fields:string[]=[];
  for(let i=0;i<5;i++){
    const q=nextReviewQuestion(round);
    if(!q)break;
    fields.push(q.field);
    round=answerReviewQuestion(round,q.field,null)!;
  }
  assert.deepEqual(fields,["offer","audience","need","difference"]);
  assert.equal(nextReviewQuestion(round),undefined);
  assert.deepEqual(marketQuestions("Shops, channels, locations and emotional reassurance.",round,[]),[]);
});

test("Replay • revision history never donates facts and boundaries cannot be silently undone",()=>{
  const m=closed();
  add(m,"offer","confirmed","We sell body oil and balm.");
  add(m,"audience","confirmed","Women with dry skin.");
  add(m,"difference","confirmed","We wrap each order in raw linen.");
  add(m,"launch","confirmed","Port Harcourt");
  unknown(m,"origin","Don't publish our launch market.");
  m.range={heroes:["body oil","balm"],proposals:[]};
  const r=reassessInterview(m)!;
  assert.equal(status(r,"launch"),"declined");
  assert.deepEqual(r.range,m.range);
  const corrected=reassessInterview(r,{turn:1,answer:"We sell bath oil."})!;
  assert.equal(corrected.range,undefined);
  assert.equal(corrected.review?.checked,false);
  const again=reassessInterview(corrected,{turn:1,answer:"We sell hand cream."})!;
  const checked=reassessInterview(again)!;
  assert.equal(checked.review?.previous.length,2);
  assert.deepEqual(checked.review?.previous.map(x=>x.answer),["We sell body oil and balm.","We sell bath oil."]);
  assert.doesNotMatch(values(checked).join(" "),/body oil|balm|bath oil|Port Harcourt/);
  assert.match(values(checked).join(" "),/hand cream/);
  assert.deepEqual(checked.usage,m.usage);
  assert.equal(reassessInterview(r,{turn:1,answer:"we sell agent@example.invalid"}),undefined);
  assert.equal(reassessInterview(r,{turn:17,answer:"Make it up."}),undefined);
  assert.equal(nextReviewQuestion(checked)?.field,"need");
  const answered=answerReviewQuestion(checked,"need","It is hard to find a travel size.")!;
  const notes=saveClosingAnswers(answered,[{field:"need",answer:"Most bottles are too large."}],true);
  assert.equal(notes?.length,1);
  assert.equal(notes?.[0].answer,"Most bottles are too large.");
});

test("Dawnfold • real local session supports repeated edits, reloading, stale tabs, consent and a locked direction",async t=>{
  await resetLocalDbForTests();await sql("select 1");
  const env=process.env;
  t.after(async()=>{process.env=env;await resetLocalDbForTests();});
  process.env={NODE_ENV:"production",IMPRINT_AVA_QA:"1",DATABASE_URL:"postgresql://imprint-qa-db/imprint_qa",
    DATABASE_URL_UNPOOLED:"postgresql://imprint-qa-db/imprint_qa"};
  const http=t.mock.method(globalThis,"fetch",async()=>{throw Error("Offline review only");});
  const link=await createLink("E441 fictional coffee");
  const session=await createSession({name:"Fictional Coffee",email:"coffee@example.invalid",mode:"write",linkCode:link.code});
  assert.ok(session);
  const [{id}]=await sql<{id:string}>("select id from sessions where resume_token_hash=$1",[sha256(session.token)]);
  const m=closed();
  add(m,"offer","confirmed","We sell iced coffee.");
  add(m,"audience","confirmed","Office workers in Abuja.");
  unknown(m,"price","Mid-range, mostly through our website.");
  await ensureState(id,m);
  const call=async(body?:object)=>{
    const req=new Request("https://example.invalid/api/sessions/current/ava",body?{
      method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{});
    const res=await handleAva(req,session.token,{id:"fictional",trusted:true},false);
    return await res.json();
  };
  assert.equal((await call({revision:0,action:"reassess"})).error,"consent_required");
  await sql("update sessions set semantic_consent=true,semantic_consent_revision=1 where id=$1",[id]);
  await setGrant(id,1,false,true,null,true,(await runtimeAvaConsentScopes()).providerScope);
  const first=(await call()).state;
  const edit={revision:first.revision,action:"editAnswer",turn:1,answer:"We sell whole coffee beans."};
  assert.equal((await call({...edit,field:"audience"})).error,"invalid_review");
  assert.equal((await call({...edit,answer:"agent@example.invalid"})).error,"private_answer");
  const saved=(await call(edit)).state;
  assert.equal((await call(edit)).error,"stale_revision");
  const two=(await call({...edit,revision:saved.revision,answer:"We sell whole coffee beans and drip bags."})).state;
  assert.equal((await call()).state.memory.turns[0].answer,two.memory.turns[0].answer);
  const reviewed=(await call({action:"reassess",revision:two.revision})).state;
  assert.equal(reviewed.reviewQuestion.field,"need");
  assert.equal(reviewed.memory.review.previous.length,2);
  assert.equal(status(reviewed.memory,"price"),"confirmed");
  assert.equal(status(reviewed.memory,"channels"),"confirmed");
  assert.equal((await call({action:"reassess",revision:reviewed.revision})).state.revision,reviewed.revision);
  assert.equal((await call({action:"clarify",revision:reviewed.revision,field:"difference",answer:"Someone else's idea."})).error,"invalid_review");
  const clarified=(await call({action:"clarify",revision:reviewed.revision,field:"need",answer:"They struggle to make coffee at work."})).state;
  assert.equal(clarified.reviewQuestion.field,"difference");
  const complete=(await call({action:"clarify",revision:clarified.revision,field:"difference",answer:"We roast each order by hand."})).state;
  assert.equal((await call()).state.reviewQuestion,undefined);
  const brief=await readSharedBrief(sql,id);
  assert.equal(brief?.interview,complete.revision);
  assert.match(brief!.foundation.evidence.join(" "),/whole coffee beans and drip bags/);
  assert.doesNotMatch(JSON.stringify(brief),/iced coffee|agent@/);
  await sql("insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload) values($1,'strategy:v1:direction',3,'{}'::jsonb)",[id]);
  assert.equal((await call()).state.reviewLocked,true);
  assert.equal((await call({...edit,revision:complete.revision})).error,"review_locked");
  assert.equal(http.mock.callCount(),0);
});

test("A second correction never brings back superseded evidence, even after another full review",()=>{
  for(const update of ["Actually, I meant office workers.","Young women.","People working nights.","Something, maybe."]){
    const m=closed();
    add(m,"audience","confirmed","School teachers.");
    add(m,"audience","corrected","Night nurses.");
    m.topUp=[{field:"audience",question:"Who?",answer:"School teachers.",reviewed:true}];
    const revised=reassessInterview(m,{turn:2,answer:update})!;
    for(const checked of [revised,reassessInterview(revised)!]){
      const evidence=values(checked).join(" ");
      assert.doesNotMatch(evidence,/teacher|nurses/i);
      if(update.includes("maybe"))assert.equal(status(checked,"audience"),"missing");
      else assert.match(evidence,/office workers|Young women|People working nights/);
    }
  }
  for(const text of ["We sell to nurses.","We sell in Lagos.","We sell online."]){
    const m=closed();
    unknown(m,"offer",text);
    assert.equal(status(reassessInterview(m)!,"offer"),"missing");
  }
  const m=closed();
  add(m,"offer","confirmed","soap");
  m.turns[0].answer="We make soap.";
  const revision=reassessInterview(m,{turn:1,answer:"We make body oils and soap."})!;
  assert.match(values(revision).join(" "),/body oils and soap/);
});

test("An unverified answer about an object is not a buyer just because the last letters match",()=>{
  for(const value of ["Flowers.","Computers.","Printers.","Posters."]){
    const m=closed();
    unknown(m,"audience",value);
    const next=reassessInterview(m)!;
    assert.equal(status(next,"audience"),"missing");
    assert.equal(next.turns[0].reviewRequired,true);
    assert.equal(next.turns[0].answer,value);
    assert.deepEqual(values(next),[]);
  }
});
