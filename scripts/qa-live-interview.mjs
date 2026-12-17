// E319: actual HTTP lifecycle; run only on isolated VPS QA, not production.
import {readFileSync} from 'node:fs';
import {setTimeout as pause} from 'node:timers/promises';
const base='http://127.0.0.1:3003/api/';
const mode=process.argv[3];
const expectedRelease=process.argv[4];
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const log=x=>console.log(JSON.stringify(x));
// Read host-verified Docker metadata through stdin; no Docker socket in runner.
const metadata=JSON.parse(readFileSync(0,'utf8'));
const inspect=n=>metadata.find(x=>x.Name==='/'+n);
const env=x=>Object.fromEntries(x.Config.Env.map(s=>[s.slice(0,s.indexOf('=')),s.slice(s.indexOf('=')+1)]));
const qa=inspect('imprint-qa-app'), live=inspect('imprint-test-app');
check(qa&&live,'Missing host inspection metadata');
const e=env(qa), l=env(live);
check(process.argv[2]==='--live-synthetic'&&['write','voice'].includes(mode),'Use --live-synthetic write or voice');
check(qa.State.Running&&/^[a-f0-9]{40}$/.test(expectedRelease||'')&&qa.Config.Image==='imprint-staging:'+expectedRelease,'QA release mismatch');
check(new URL(e.DATABASE_URL).hostname==='imprint-qa-db'&&new URL(e.DATABASE_URL).pathname==='/imprint_qa','Not synthetic database');
check(!!qa.NetworkSettings.Networks['imprint-qa']&&!qa.NetworkSettings.Networks['imprint-test'],'QA network mismatch');
check(['IMPRINT_ENABLE_CLIENT_AI','IMPRINT_REALTIME_SEMANTIC','IMPRINT_SEMANTIC_PROVIDER_CLEARED'].every(k=>e[k]==='1'&&l[k]==='0')&&e.IMPRINT_REALTIME_LOCAL==='0','AI isolation mismatch');
check(e.IMPRINT_ADMIN_KEY!==l.IMPRINT_ADMIN_KEY&&e.IMPRINT_ADMIN_KEY.length>=24,'Admin isolation mismatch');
const key=readFileSync('/etc/imprint/openrouter.key','utf8').trim();
check(key===e.IMPRINT_OPENROUTER_API_KEY,'QA provider mismatch');
async function budget(){const r=await fetch('https://openrouter.ai/api/v1/key',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(15000)});check(r.ok,'Budget check failed');const {data}=await r.json();check(typeof data.limit==='number'&&data.limit>0&&data.limit<=5&&data.limit_remaining>=0.25,'Budget guard stopped run');return {limit:data.limit,usage:data.usage,remaining:data.limit_remaining}}
let cookie='',token='';
async function req(path,method='GET',body,expected=200,admin=false){
 const start=performance.now();
 const headers={'sec-fetch-site':'same-origin','content-type':'application/json'};
 if(admin&&cookie)headers.cookie=cookie;
 if(!admin&&token)headers.authorization='Bearer '+token;
 const r=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(135000)});
 const seconds=(performance.now()-start)/1000;
 check(r.status===expected,method+' '+path.replace(/admin\/sessions\/[^/]+/,'admin/sessions/[id]')+' HTTP '+r.status);
 if(path==='admin/login')cookie=(r.headers.get('set-cookie')||'').split(';')[0];
 return {data:await r.json(),seconds};
}
const home=["We are planning a home fragrance business selling candles. We have not opened yet.","We plan to sell soy candles and reed diffusers with reusable glass vessels.","I worked in retail and learned how customers choose gifts.","I wanted affordable ways for people to make their homes feel welcoming.","We will start in Lagos and eventually sell across Nigeria.","Everyone","They need scents that are not overpowering and clear information about how long candles last.","Quality","Not sure yet","Mid-range prices; website and Instagram.","Honest descriptions, safe products, and avoiding waste matter most.","Warm, calm, thoughtful and quietly playful.","Comfortable and ready to relax after work.","We already operate three shops and have been selling for two years.","We need a new business name.","No ideas yet.","I like names that sound familiar, easy to say and memorable.","No personal or cultural reference is required.","Short everyday words, not made-up words.","Avoid difficult spellings and words that sound like a perfume ingredient."];
const service=["We are planning a bookkeeping service for small businesses. We have not launched yet.","Monthly bookkeeping, invoice tracking and cash-flow reports.","I worked in accounts for local retailers.","Small shop owners struggled to keep track of their money.","We will start in Abuja and eventually work remotely across Nigeria.","Everyone","They want clear records without spending hours on spreadsheets.","Quality","Not sure yet","Mid-range monthly subscriptions; customers sign up on our website.","Accuracy, confidentiality and clear explanations.","Approachable, organised and dependable.","Relieved and confident about their money.","We already have three offices and have served clients for two years.","We need a new business name.","No ideas yet.","I like familiar names that are easy to pronounce.","No personal or cultural reference is required.","Short clear everyday words.","Avoid complicated financial jargon."];
const replies=mode==='write'?{6:'People aged 25 to 40 who buy affordable candles for their own homes, especially after work.',8:'We test burn times and print them on each label, and customers can bring empty jars back.',14:'Sorry, I meant owning three shops is my five-year goal. We have not launched or sold anything yet.',17:'I like the name Muji because it is short and easy to remember.'}:{6:'Owners of small retail shops with one to five employees who cannot afford a full-time accountant.',8:'We reconcile bank records weekly and explain discrepancies in plain English.',14:'Sorry, those three offices are my five-year goal. We have not launched or served clients yet.',17:'I like the name Wise because it is short and easy to remember.'};
async function main(){
 log({budgetBefore:await budget(),mode});
 await req('admin/login','POST',{key:e.IMPRINT_ADMIN_KEY},200,true);
 check(cookie.startsWith('imprint_admin='),'No admin cookie');
 const conf=(await req('admin/config','GET',undefined,200,true)).data;
 check(conf.llm&&conf.adminConfigured,'QA AI unavailable');
 // Assessment-only recovery deliberately targets an existing synthetic interview,
 // selected by exact ID and verified by the admin detail response below.
 const existing=process.argv[5];
 if(existing){
  check(/^[a-zA-Z0-9_-]{8,100}$/.test(existing),'Invalid synthetic session identifier');
  const detail=(await req('admin/sessions/'+existing,'GET',undefined,200,true)).data;
  const candidate=detail.record??detail.session??detail;
  const profile=candidate.profile??candidate;
  check(profile.name==='Synthetic QA '+mode&&profile.email==='qa-'+mode+'@example.com','Not a verified synthetic session; refusing assessment');
  const full=await req('admin/sessions/'+existing+'/followup-assessment','POST',{consentConfirmed:true},200,true);
  const a=full.data.assessment;
  log({assessmentOnly:{seconds:full.seconds,provider:a?.provider,fieldCount:a?.gaps?.length??0,gaps:a?.gaps??null,approved:a?.approved}});
  log({budgetAfter:await budget()});
  check(a?.gaps?.length===22&&a.approved===false,'Assessment recovery criteria not met');return;
 }
 const link=(await req('admin/links','POST',{label:'E319 synthetic '+mode+' '+new Date().toISOString()},200,true)).data.link;
 const created=(await req('sessions','POST',{name:'Synthetic QA '+mode,email:'qa-'+mode+'@example.com',mode,linkCode:link.code})).data;
 token=created.token;let v=created.view;
 check(token&&v?.semanticAvailable&&v.semanticConsent===false,'Initial consent state incorrect');
 const id=v.id;
 await req('sessions','POST',{name:'Synthetic duplicate',email:'duplicate@example.com',mode,linkCode:link.code},409);
 v=(await req('sessions/current/semantic-consent','POST',{consent:true})).data.view;
 check(v.semanticConsent,'Consent not saved');
 v=(await req('sessions/current/status','POST',{status:{startingFromScratch:true},continue:true})).data.view;
 const rows=[], mainSeen=new Set(), expected=[6,8,14], followSeen=new Set();
 for(let i=0;i<32&&v.phase!=='review';i++){
  const p=v.prompt;check(p&&p.ask,'Missing prompt');
  const q=p.questionId, source=mode==='voice'?'voice + edited':'typed';
  let body={questionId:q,subKey:p.subKey,source};
  if(p.phase==='freedom'){check(p.choices?.length,'Missing freedom choices');body={choice:p.choices[1]||p.choices[0]};}
  else if(p.phase==='followup'){
   if(v.interviewRevision!==null)body.revision=v.interviewRevision;
   followSeen.add(q);
   const earlierConflict=q===1&&mainSeen.has(14)&&/shops|offices|launch|selling|served|operat/i.test(p.ask);
   body.text=(earlierConflict?replies[14]:replies[q])||'Not sure yet';
   if(earlierConflict)followSeen.add(14);
  }else{
   check(q>=1&&q<=20,'Unexpected main question');
   mainSeen.add(q);
   if(p.input==='split10'){body.price='Mid-range';body.channel='Website and Instagram';}
   else if(q===10&&p.subKey==='price')body.text=mode==='write'?'Mid-range candles and diffusers':'Mid-range monthly subscriptions';
   else if(q===10&&p.subKey==='channel')body.text=mode==='write'?'Customers will order on our website and Instagram':'Customers sign up on our website';
   else body.text=(mode==='write'?home:service)[q-1];
  }
  // Main questions can also carry a revision-bound semantic confirmation.
  if(v.interviewRevision!=null)body.revision=v.interviewRevision;
  if(mode==='voice'&&body.text)body.rawTranscript=body.text;
  const answer=await req('sessions/current/answers','POST',body);
  const next=answer.data.view;check(next,'Missing response view');
  const row={phase:p.phase,question:q,subKey:p.subKey,ask:p.ask,answer:body.text??body.choice??[body.price,body.channel].join('; '),seconds:answer.seconds,nextPhase:next.phase,nextQuestion:next.prompt?.questionId??null,nextAsk:next.prompt?.ask??null};
  rows.push(row);log(row);
  v=next;
  await pause(1500);
 }
 check(v.phase==='review','Interview did not reach review');
 const resumed=(await req('sessions/current')).data.view;
 check(resumed.phase==='review'&&resumed.id===id,'Resume mismatch');
 const review=(await req('sessions/current/review')).data.review;
 check(review,'Review unavailable');
 const exported=(await req('sessions/current/export')).data;
 check(exported.record&&exported.text,'Export unavailable');
 const full=await req('admin/sessions/'+id+'/followup-assessment','POST',{consentConfirmed:true},200,true);
 const a=full.data.assessment;
 log({fullAssessment:{seconds:full.seconds,provider:a?.provider,fieldCount:a?.gaps?.length??0,gaps:a?.gaps??null,approved:a?.approved}});
 log({summary:{mode,mainQuestions:[...mainSeen],followupQuestions:[...followSeen],expectedFollowupsPresent:expected.every(q=>followSeen.has(q)),mainCount:mainSeen.size,completed:true,resume:true,review:true,export:true,meanAnswerSeconds:rows.reduce((s,x)=>s+x.seconds,0)/rows.length,maxAnswerSeconds:Math.max(...rows.map(x=>x.seconds)),fullFields:a?.gaps?.length??0}});
 log({budgetAfter:await budget()});
 check(mainSeen.size===20&&expected.every(q=>followSeen.has(q))&&a?.gaps?.length===22,'Acceptance criteria not met; inspect results');
}
main().catch(err=>{console.error('QA stopped: '+(err instanceof Error?err.message:'unknown error'));process.exitCode=1});
