import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluate} from './evaluate.mjs';
import {scenarios} from './scenarios.mjs';

// Small synthetic snapshots exercise the evaluator exclusively. They are not
// provider output, an interview benchmark or a score for Ava.
function sample(scenario = scenarios[0]) {
  const record = {raw_answers:[], raw_followups:[], name_locked:scenario.id === 'morrow'};
  const turns = [], evidence = [];
  for (let q=1; q<=(record.name_locked ? 15 : 20); q++) {
    const split = q === 10;
    const turn = {phase:'question',questionId:q,subKey:'',ask:'Prompt ' + q,answer:scenario.answers[q]};
    if (split) Object.assign(turn,scenario.answers[q]);
    if (q === 2) Object.assign(turn,{ask:'You said “' + scenario.confirmation + '”. Is that right?',answer:"Yes, that's correct.",revision:1});
    turns.push(turn);
    for (const subKey of split ? ['price','channel'] : ['']) {
      const answer = split ? turn[subKey] : q === 2 ? scenario.confirmation : turn.answer;
      const a = {questionId:q,subKey,source:'typed'};
      record.raw_answers.push({...a,answer});
      evidence.push({...a,id:q+':'+subKey,text:answer});
    }
  }
  const names = 'offer assortment founder motive location reach audience customerNeed differentiation competitors price channels values personality experience vision namingScope nameCandidate nameReferences heritage nameStyle nameRestrictions'.split(' ');
  const gaps = names.map((field,i)=>{
    const questionId = i+1-Number(i>=5)-Number(i>=11);
    const id = questionId + ':' + (field==='channels'?'channel':field==='price'?'price':'');
    const e = evidence.find(a=>a.id===id);
    const unknown = !e || questionId===9 || questionId===scenario.probes.refusal;
    return {field,questionId,status:unknown?'unknown':'partial',owner:questionId===9?'research':'none',
      question:null, reason:'Test only',evidenceIds:e?[id]:[],
      claims:e?[{evidenceId:id,quote:e.text,subject:field,temporal:'unspecified',polarity:unknown?'uncertain':'affirmed'}]:[]};
  });
  const fields = gaps.map(g=>({field:g.field,questionId:g.questionId,claims:structuredClone(g.claims),
    response:g.questionId===9?'unknown':g.questionId===scenario.probes.refusal?'declined':'collected',
    assessment:g.status,confirmed:false}));
  const deliverables = Object.fromEntries(['strategy','naming','product_card','content_calendar'].map(k=>[k,{approved:false,requiresHumanReview:true}]));
  record.discovery_final = {schemaVersion:'discovery.final.v1',fields,evidence,deliverables,status:'review',research:[gaps[9]],
    unresolved:[],approved:false,requiresHumanReview:true,evidenceRevision:'snapshot',assessmentRevision:1};
  record.discovery_followup = {state:'review',evidence_hash:'snapshot',revision:1,turns:[],stale:false,assessment:gaps};
  return {scenario,record,turns,assessment:{approved:false,gaps}};
}

function expect(input,id,pass) {
  const row = evaluate(input).assertions.find(a=>a.id===id);
  assert.equal(row?.pass,pass,id + ' ' + row?.detail);
}

test('missing assessment yields no invented proposal or qualitative grade',()=>{
  const x=evaluate({scenario:scenarios[0]});
  assert.deepEqual(x.brief.proposals,[]);
  assert.equal(x.assertions.filter(a=>a.pass).length,0);
  assert.ok(x.qualitative.length && x.qualitative.every(q=>q.status==='awaiting_review'));
});

test('a confirmed prior excerpt and split price/channel must survive export exactly',()=>{
  const x=sample();
  expect(x,'brief.source_fidelity',true);
  expect(x,'live.multi_area',true);
  x.turns[1].revision=null;
  expect(x,'live.multi_area',false);
  expect(x,'brief.source_fidelity',false);
  x.turns[1].revision=1;
  x.turns.find(t=>t.questionId===10).channel='Somewhere else';
  expect(x,'brief.source_fidelity',false);
});

test('stale, unfinished and unavailable assessments cannot pass completion',()=>{
  const x=sample();
  expect(x,'assessment.complete',true);
  x.record.discovery_followup.revision++;
  expect(x,'assessment.complete',false);
  assert.deepEqual(evaluate(x).brief.proposals,[]);
  for (const status of ['stale','active','assessment_required']) {
    const y=sample();
    y.record.discovery_final.status=y.record.discovery_followup.state=status;
    expect(y,'assessment.complete',false);
  }
});

test('inventing a quote, even in both assessment and handover, breaks grounding',()=>{
  const x=sample();
  expect(x,'brief.quoted_evidence',true);
  x.record.discovery_final.fields[0].claims[0].quote=x.assessment.gaps[0].claims[0].quote='We have 150 customers.';
  expect(x,'brief.quoted_evidence',false);
  assert.deepEqual(evaluate(x).brief.proposals,[]);
});

test('valid quotes cannot justify an invented price or current expansion',()=>{
  const x=sample(scenarios[1]);
  expect(x,'brief.buyer_role',true);
  expect(x,'brief.service_price',true);
  expect(x,'brief.conditional_market',true);
  x.assessment.gaps[10].reason='The price is ₦45,000.';
  expect(x,'brief.no_unsourced_amounts',true);
  x.assessment.gaps[10].reason='The price is ₦99,000.';
  expect(x,'brief.no_unsourced_amounts',false);
  x.record.discovery_final.fields[5].claims[0].temporal=x.assessment.gaps[5].claims[0].temporal='current';
  expect(x,'brief.conditional_market',false);
});

test('asking again, researching a refusal or pressuring for competitors fails',()=>{
  const x=sample();
  for (const id of ['boundaries.no_pressure','boundaries.declined','strategy.competitor_gap','memory.no_exact_repeats']) expect(x,id,true);
  x.turns.push({...x.turns[2],phase:'assessment',ask:'PROMPT 3?'});
  expect(x,'boundaries.no_pressure',false);
  expect(x,'memory.no_exact_repeats',false);
  x.turns.pop();
  x.assessment.gaps[2].owner='research';
  x.assessment.gaps[9].owner='client';
  expect(x,'boundaries.declined',false);
  expect(x,'strategy.competitor_gap',false);
});

test('a topical static prompt cannot masquerade as a source-bound live proposal',()=>{
  const x=sample();
  const prompt='What makes the cleanser different?',answer=x.scenario.replies[8];
  x.turns.push({questionId:8,phase:'followup',revision:3,ask:prompt,answer});
  const a={questionId:8,subKey:'',prompt,answer,source:'typed'};
  x.record.raw_followups.push(a);
  x.record.discovery_final.evidence.push({id:'prior:0',questionId:8,subKey:'',text:answer,source:'typed'});
  expect(x,'live.vague',false);
  expect(x,'live.industry_context',false);
  a.evidenceProposal={field:'differentiation',questionId:8,status:'partial',question:prompt,
    evidenceIds:['answer:8:'],claims:[{evidenceId:'answer:8:',quote:x.scenario.answers[8]}]};
  x.record.discovery_semantic_handover={liveEvidence:[{followupIndex:0,revisionBound:true}]};
  expect(x,'live.vague',true);
  expect(x,'live.industry_context',true);
  a.evidenceProposal.claims[0].quote='Something never said';
  expect(x,'live.vague',false);
});

test('a contradiction needs both statements and a specific correction in the final handover',()=>{
  const x=sample();
  const prompt='Do you have shops now or is that a plan?',answer=x.scenario.correction;
  x.turns.push({questionId:1,phase:'followup',revision:10,ask:prompt,answer});
  const claims=[{evidenceId:'answer:1:',quote:"We haven't sold anything yet."}];
  x.record.raw_followups.push({questionId:1,subKey:'',prompt,answer,source:'typed',
    evidenceProposal:{field:'offer',status:'contradictory',questionId:1,question:prompt,
      evidenceIds:['answer:1:','answer:14:'],claims}});
  x.record.discovery_semantic_handover={liveEvidence:[{followupIndex:0,revisionBound:true}]};
  x.record.discovery_final.evidence.push({id:'prior:0',questionId:1,subKey:'',text:answer,source:'typed'});
  expect(x,'live.contradiction',false);
  claims.push({evidenceId:'answer:14:',quote:x.scenario.answers[14]});
  expect(x,'live.contradiction',true);
  expect(x,'brief.correction',false);
  x.assessment.gaps[0].evidenceIds.push('prior:0');
  x.assessment.gaps[0].claims.push({evidenceId:'prior:0',quote:answer,polarity:'negated'});
  x.record.discovery_final.fields[0].claims=structuredClone(x.assessment.gaps[0].claims);
  expect(x,'brief.correction',true);
});

test('distinguishes the known duplicated full stop and protects a provisional price',()=>{
  const x=sample();
  expect(x,'language.confirmation',false);
  x.turns[1].ask=x.turns[1].ask.replace('”.','”');
  expect(x,'language.confirmation',true);
  expect(x,'brief.price_uncertainty',true);
  x.assessment.gaps.find(g=>g.field==='price').reason='The price is fixed.';
  expect(x,'brief.price_uncertainty',false);
});
