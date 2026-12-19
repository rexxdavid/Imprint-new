// E377: bounded synthetic HTTP acceptance; NEVER point this runner at a client host.
import assert from 'node:assert/strict';
import {writeFileSync, mkdirSync} from 'node:fs';
const base = 'http://127.0.0.1:3000/api/';
assert.equal(process.env.GITHUB_ACTIONS,'true','Disposable GitHub runner required');
assert.equal(process.env.IMPRINT_ACCEPTANCE_SYNTHETIC,'1','Synthetic run not enabled');
const facts = {1:'We are preparing to launch a home fragrance business. We have not started selling.',
 2:'We plan to sell soy candles and reed diffusers in refillable glass jars.',
 3:'I worked in retail and helped people choose gifts.',4:'I wanted people to enjoy welcoming spaces at home.',
 5:'We will begin in Lagos and deliver within Nigeria.',6:'Everyone',
 7:'They want clear burn-time information and scents that are not overpowering.',8:'Quality',
 9:'Not sure yet',11:'Honesty, careful product testing and less packaging waste matter to us.',
 12:'Warm, calm and thoughtful.',13:'Relaxed, welcome and confident in their choice.',
 14:'Grow',15:'We need a new name for the business.',16:'No ideas yet.',
 17:'Short familiar everyday words that are easy to say.',18:'No cultural or personal reference is required.',
 19:'I prefer simple names with clear spelling.',20:'Avoid perfume ingredient names and confusing spelling.'};
const follow = {6:'Adults aged 25 to 40 buying affordable candles for their own homes.',
 8:'Customers can compare tested burn times printed on the label and return empty jars.',
 14:'We want repeat customers in Lagos before expanding delivery to other Nigerian cities.'};
assert.match(process.env.SOURCE_SHA||'',/^[a-f0-9]{40}$/,'Exact candidate SHA required');
const report={scope:'disposable exact-image HTTP interview; not live client acceptance',
 sourceSha:process.env.SOURCE_SHA, paidProviderCalls:0,checks:[],journey:[],passed:false};
let cookie='',token='';
function ok(name){report.checks.push(name);}
async function req(path,method='GET',body,auth='client',expected=200){
 const headers={'sec-fetch-site':'same-origin','x-real-ip':'127.0.0.1','content-type':'application/json'};
 if(auth==='admin'&&cookie)headers.cookie=cookie;
 if(auth==='client'&&token)headers.authorization='Bearer '+token;
 const r=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});
 assert.equal(r.status,expected,`${method} ${path.replace(/admin\/sessions\/[^/]+/,'admin/sessions/[synthetic]')} status`);
 if(path==='admin/login') cookie=r.headers.get('set-cookie')?.split(';')[0]||'';
 assert.match(r.headers.get('cache-control')||'',/no-store/,'Private response must not be cached');
 return r.json();
}
try{
 await req('admin/sessions','GET',undefined,'none',401);ok('Unauthenticated admin rejected');
 await req('sessions/current','GET',undefined,'none',401);ok('Unauthenticated resume rejected');
 await req('admin/login','POST',{key:process.env.IMPRINT_ADMIN_KEY},'admin');
 assert.match(cookie,/^imprint_admin=/);
 const baseline=(await req('admin/sessions','GET',undefined,'admin')).sessions.length;
 const {link}=await req('admin/links','POST',{label:'E377 SYNTHETIC WRITTEN ACCEPTANCE ONLY'},'admin');
 assert.equal((await req('admin/sessions','GET',undefined,'admin')).sessions.length,baseline);
 assert.match(link.path,/^\/i\/[a-z0-9]+$/);ok('Fresh invitation does not create a session');
 const landing=await fetch('http://127.0.0.1:3000'+link.path,{signal:AbortSignal.timeout(15000)});
 assert.equal(landing.status,200);assert.match(await landing.text(),/imprint/i);ok('Invitation landing page loads');
 let created=await req('sessions','POST',{name:'E377 Synthetic Home Brand',email:'e377@example.invalid',mode:'write',linkCode:link.code},'none');
 token=created.token;let view=created.view;const id=view.id;
 assert.ok(token&&id);assert.equal(view.semanticConsent,false);
 assert.equal(view.semanticAvailable,false);ok('No inherited AI consent; external AI disabled for this fixture');
 await req('sessions','POST',{name:'E377 duplicate',mode:'write',linkCode:link.code},'none',409);ok('Consumed invitation cannot start a second session');
 await req('sessions/current/semantic-consent','POST',{consent:true},'client',409);ok('Cannot enable unapproved external AI');
 view=(await req('sessions/current/status','POST',{status:{startingFromScratch:true},continue:true})).view;
 const mainSeen=new Set(),followSeen=new Set(),q10=new Set();let answers=0;
 for(let i=0;i<64&&view.phase!=='review';i++){
  const p=view.prompt;assert.ok(p&&p.ask,'Missing current question');
  const b={questionId:p.questionId,subKey:p.subKey,source:'typed'};
  if(view.interviewRevision!=null)b.revision=view.interviewRevision;
  if(p.phase==='freedom'||p.input==='choice'){
   assert.ok(p.choices?.length);b.choice=p.choices[1]||p.choices[0];
  }else if(p.phase==='followup'){
   followSeen.add(p.questionId);b.text=follow[p.questionId]||'Not sure yet';
  }else{
   assert.ok(p.questionId>=1&&p.questionId<=20);mainSeen.add(p.questionId);
   if(p.input==='split10') {b.price='Mid-range';b.channel='Website and Instagram';q10.add('price');q10.add('channel');}
   else if(p.questionId===10){q10.add(p.subKey);b.text=p.subKey==='price'?'Mid-range':'Website and Instagram';}
   else b.text=facts[p.questionId];
   assert.ok(b.text||b.price,'Fixture answer missing');
  }
  const before=JSON.stringify(p);
  view=(await req('sessions/current/answers','POST',b)).view;answers++;
  assert.ok(view);assert.notEqual(JSON.stringify(view.prompt),before,'Question must advance');
  const resumed=(await req('sessions/current')).view;
  assert.equal(resumed.id,id);assert.deepEqual(resumed.prompt,view.prompt);
  assert.equal(resumed.phase,view.phase);
  report.journey.push({phase:p.phase,questionId:p.questionId,subKey:p.subKey,nextPhase:view.phase,nextQuestion:view.prompt?.questionId??null});
 }
 assert.equal(view.phase,'review');assert.equal(mainSeen.size,20,'All 20 main questions must be represented');
 assert.deepEqual([...q10].sort(),['channel','price']);
 for(const q of [6,8,14]) assert.ok(followSeen.has(q),'Missing local clarification for question '+q);
 ok('All 20 questions and both pricing/channel parts completed');
 ok('Audience, differentiation and growth trigger relevant deterministic clarifications');
 ok('Fresh HTTP resume preserves the current question after every answer');
 const review=(await req('sessions/current/review')).review;
 assert.ok(review?.items?.length>=20);
 const draft=review.items.map(x=>({...x,status:x.reviewed.trim()?'confirmed':'pending'}));
 const chosen=draft.find(x=>x.questionId===4);assert.ok(chosen);
 const original=chosen.original;chosen.reviewed='I wanted people to enjoy welcoming spaces in their homes.';
 const saved=(await req('sessions/current/review','POST',{evidenceHash:review.evidenceHash,items:draft})).review;
 assert.equal(saved.items.find(x=>x.key===chosen.key).reviewed,chosen.reviewed);
 const fresh=(await req('sessions/current/review')).review;
 assert.deepEqual(fresh.items.map(x=>({key:x.key,reviewed:x.reviewed,status:x.status})),saved.items.map(x=>({key:x.key,reviewed:x.reviewed,status:x.status})));
 assert.equal(fresh.items.find(x=>x.key===chosen.key).original,original);ok('Reviewed edit survives reload while original answer stays unchanged');
 await req('sessions/current/review','POST',{evidenceHash:'stale-evidence',items:draft},'client',409);ok('Stale review save rejected');
 const exported=await req('sessions/current/export');
 assert.ok(exported.record?.answers?.length>=20);assert.ok(exported.text?.length>100);
 assert.equal(exported.record.consolidated_review_status,'unapproved evidence; consultant review required');
 const originalAnswers=JSON.stringify(exported.record.answers);
 ok('Readable JSON/text export; source retained and consultant approval not fabricated');
 const listing=(await req('admin/sessions','GET',undefined,'admin')).sessions.find(x=>x.id===id);
 assert.equal(listing?.phase,'review');assert.ok(listing.completedAt);ok('Administrator sees completed interview');
 const repeat=(await req('admin/sessions/'+id+'/repeat','POST',{label:'E377 SYNTHETIC REPEAT ONLY'},'admin')).link;
 assert.ok(repeat?.code&&repeat.code!==link.code);ok('Separate repeat invitation issued');
 const firstToken=token;
 const repeated=await req('sessions','POST',{name:'E377 Synthetic Repeat',mode:'write',linkCode:repeat.code},'none');
 token=repeated.token;
 assert.notEqual(repeated.view.id,id);assert.equal(repeated.view.semanticConsent,false);
 assert.equal(repeated.view.phase,'status');
 const repeatRecord=(await req('sessions/current/export')).record;
 assert.equal(repeatRecord.raw_answers.length,0);assert.equal(repeatRecord.raw_followups.length,0);
 assert.ok(repeatRecord.answers.every(x=>x.answer===''&&x.source==='unanswered'&&x.follow_ups.length===0));
 ok('Repeat starts separately with no inherited answers or consent');
 token=firstToken;
 assert.equal(JSON.stringify((await req('sessions/current/export')).record.answers),originalAnswers);
 ok('Original interview unchanged after repeat is started');
 report.passed=true;report.summary={mainQuestions:mainSeen.size,localFollowupQuestions:[...followSeen].sort((a,b)=>a-b),answerSubmissions:answers};
}catch(e){report.error=String(e?.message||e);process.exitCode=1;}
finally{mkdirSync('evidence',{recursive:true});writeFileSync('evidence/written-http.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));}
