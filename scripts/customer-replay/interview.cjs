const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
// Execute from the repository root with node --import tsx scripts/customer-replay/interview.cjs.
// This runner never calls a provider. Profiles and returned assessments are
// scripted. Ava picks questions, scores the evidence and builds a fresh brief.
const p=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'imprint-qa-'));
fs.mkdirSync(path.join(p,'ava'));
console.log('Synthetic interview results',p);
const profiles=require('./profiles.json'),details=Object.fromEntries(fs.readFileSync(__dirname+'/details.txt','utf8').split('\n').filter(Boolean).map(t=>{let [k,...ar]=t.split('|');return [+k,ar.map(u=>u.trim())]}));
process.env={IMPRINT_AVA_QA:'1',IMPRINT_ENABLE_CLIENT_AI:'1',IMPRINT_SEMANTIC_PROVIDER_CLEARED:'1',IMPRINT_REALTIME_SEMANTIC:'1',IMPRINT_OPENROUTER_RETENTION:'approved_safety_retention',IMPRINT_OPENROUTER_API_KEY:'fictional-offline-only'}
const lib=name=>require(path.resolve('src/lib/'+name+'.ts')),av=lib('ava-supervisor'),{parseMaterials}=lib('ava-materials'),examples=lib('ava-examples'),report=lib('ava-report'),refine=lib('ava-refinement'),n=lib('naming-state'),na=lib('naming-access'),strategy=lib('strategy'),sq=lib('strategy-questions');
process.env.IMPRINT_OPENROUTER_MODELS=av.AVA_MODEL;
let responseData,calls=0;
global.fetch=async(url,init)=>{
 a.equal(url,"https://openrouter.ai/api/v1/chat/completions");a.ok(responseData);calls++;
 return Response.json({model:av.AVA_MODEL,provider:'OpenAI',usage:{prompt_tokens:130,completion_tokens:68,cost:0},choices:[{finish_reason:'stop',message:{content:JSON.stringify(responseData)}}]})
}
const words=x=>x.split(/\s+/).filter(Boolean).length
const badge=x=>/^(?:I (?:am )?(?:don't know|do not know|am not sure)|not sure|no idea|undecided)/i.test(x)?'unknown':/rather not|prefer not to/.test(x)?'declined':/\b(?:maybe|might)\b/i.test(x)?'assumption':/\b(?:will|plan to|hope to|would like to|want to)\b/i.test(x)?'planned':'confirmed';
function readProfile(c){
 const k=+c.id.slice(1),[offer,other,origin,competitors,feeling,reach,values,vision,ideas,style,limits]=details[k]||[];
 const x={brand:c.brand,offer,audience:c.audience,need:c.need,difference:c.difference,origin,founder:origin,competitors,feeling,reach,values,vision,ideas,admired:ideas,style,limits,personality:c.tone,channels:c.channel,price:c.price,launch:c.market,naming:c.route==='kept'?'We are keeping the name '+c.name+'.':'I need a name for the whole business.',roots:c.route==='cultural'?(k===10?'A Yorùbá name from Nigeria meaning thread.':'A Yorùbá name from Nigeria meaning drum.'):(k<12?'No preference.':'No particular region. It should fit how people speak here.')};
 if(k>=9)Object.assign(x,{launch:k===19?'Our first stockists are in Port Harcourt.':k===17?'The first deliveries are to hotel shops in Lagos.':'Our first market is '+c.market+'.',price:'We charge '+c.price+'.',channels:k===19?'People find us at campus stockists and order refills from our web store.':k===20?'People reserve on our website and pick up at the depot.':'Customers use '+c.channel[0].toLowerCase()+c.channel.slice(1)+'.',personality:'Our voice should be '+c.tone.toLowerCase()+'.'})
 return x
}
function response(c,m,x){
 const k=+c.id.slice(1),turn=m.turns.length+1,f=m.focus,same=m.turns.filter(t=>t.focus===f).length;
 const plain=answer=>({answer,updates:[]});
 const updates=[],parts=[];
 function part(key,value,status){
  if(!value||updates.some(r=>r.field===key))return;
  parts.push(value);
  const quote=value.length<=180?value:value.slice(0,180).replace(/\s+\S*$/,'');
  updates.push({field:key,quote,status:status||badge(value)})
 }
 if(k===1){if(turn===1)return plain('Hi Ava!');if(turn===2)part('brand',x.brand,'assumption');else if(turn===3)return plain("I'm not sure yet.");else if(turn===4)return plain("Everyone.");else return plain('Finish here.')}
 else if(k===2){if(turn===1)part('brand',x.brand,'planned');else if(turn===2)return plain('I would rather not share that.');else if(turn===3)return plain('Skip this.');else return plain('End the interview.')}
 else if(k===3){if(turn===1)part('brand',x.brand);else if(turn===2)part('offer','Clothes for now.','partial');else if(turn===3)part('audience',x.audience,'partial');else if(turn===4)return plain('I prefer not to share that.');else if(turn===5)part('naming','I do not want a new name.','declined');else return plain('Stop here.')}
 else if(k===4&&turn===1)return plain('I have an idea.');
 else if(k===4&&turn===2)return plain('I don’t understand. Can you rephrase that?');
 else if(k===4&&turn===3){part('brand',x.brand);part('offer',x.offer)}
 else if(k===9&&f==='need'&&!same)return plain("Can you rephrase that?");
 else if(k===11&&['origin','founder'].includes(f))return plain("I would rather not share the family story.");
 else if(k===4&&f==='price'){part('price',x.price);part('channels',x.channels)}
 else if(k===8&&f==='price'){part('price','I have not decided on a price yet.','unknown');part('channels',x.channels)}
 else if(k===20&&f==='audience'){part('audience','Actually, I meant part-time bakers and market vendors, not restaurant chains.','corrected')}
 else if(k===13&&f==='price'){part('price','Sorry, it is ₦6,500 per box, not ₦5,000.','corrected');part('channels',x.channels)}
 else if(k===13&&f==='brand'){part('brand',x.brand);part('price','I think it is ₦5,000 a box.','partial')}
 else if(k===20&&f==='brand'){part('brand',x.brand);part('audience','I suppose restaurant chains could be our buyers.','partial')}
 else if(f==='roots'&&c.route==='cultural'){part(f,x.roots)}
 else if(f==='style'&&c.route==='cultural'){part(f,x.style);part('roots',x.roots)}
 else if(f==='naming'&&c.route==='kept'){part('naming',x.naming)}
 else {
   const pair=examples.paired[f];
   if(c.route==='kept'&&!m.turns.length)part('brand',x.brand);
   if(same&&m.turns.some(t=>t.focus===f&&t.answer===x[f]))return plain("I don't know.");
   if(f==='need'&&k===4)part(f,x.need);
   else if(f==='brand'&&k===5)part(f,x.brand);
   else if(x[f])part(f,x[f]);
   if(pair&&x[pair]!==x[f]&&examples.invitedFields([{id:turn,focus:f,question:m.question}]).has(pair)){
     if(![5,6,8].includes(k)||['price','personality'].includes(f))part(pair,x[pair]);
   }
   if(f==='brand'&&k>=15&&k!==20)part('offer',x.offer);
   if(f==='audience'&&k>=17&&k!==20)part('need',x.need);
   if(f==='difference'&&k>=17)part('values',x.values);
 }
 if(!parts.length)return plain("I don't know.");
 let answer=parts.join(" ");
 for(let i=0;i<parts.length-1;i++)if(!/[.!?]$/.test(parts[i]))answer=answer.replace(parts[i]+' ',parts[i]+'. ');
 return {answer,updates}
}
function getStudy(c,m,revision,inputs,refined){
 if(!inputs.evidence.length||inputs.conflicts.length)return {status:"unavailable"};
 const source={interview:revision,epoch:1},base={...source,status:'ready',scope:'',revision:0},act=(study,data,opts)=>strategy.submitted({...data,revision:study.revision,interview:revision},study,opts)
 if(!c.consent)return {study:act(base,{action:'skip'}),status:'skipped',why:"Customer does not continue"};
 const answers=strategy.answerDirections(refined?.directions||[],inputs.refs);
 const questions=answers?undefined:sq.interviewQuestions(m,inputs.evidence);
 const options=answers||(!questions?.length&&questions?sq.compareFromNotes(inputs.evidence):undefined);
 if(!options)return {status:'skipped',study:act(base,{action:'skip'}),questions,why:"Optional exercise requires further information"};
 const review=act(base,{action:'answers'},options)
 const chose=act(review,{action:'choose',index:(+c.id.slice(1))%3})
 return {status:chose.status,study:chose,choice:strategy.chosen(chose)}
}
// Standard comparison clock. Model the preceding question in its actual mode,
// including a voice-to-text switch. Do not accept answers after the deadline.
const count=s=>(s.match(/[\p{L}\p{N}_]+(?:[’'.,-][\p{L}\p{N}_]+)*/gu)||[]).length;
function turnMs(memory,answer,mode){
 const prior=memory.turns.at(-1)?.mode||mode;
 return 1000*(count(memory.question)*60/(prior==='voice'?150:200)+count(answer)*60/(mode==='voice'?130:35)
  +2+(mode==='voice'?2:0)+(prior!==mode?4:0));
}
async function run(c){
 let elapsed=0;
 const k=+c.id.slice(1),x=readProfile(c);
 const kept=c.route==='kept',materials=kept?parseMaterials({stage:'established',business:c.brand,keep:'Keep our business name.',change:k===15?'A restrained wordmark without decorative motifs.':'We need new lettering, typography and colours.',references:[],assets:[{kind:'name',disposition:'keep',note:c.name}]}):undefined;
 let m=av.initialMemory(materials,undefined,!kept),revision=0,c0=calls,events=[],history=[]
 while(!m.done){
   let {answer,updates}=response(c,m,x);
   const mode=c.mode==='mixed'?(revision<((k===19)?3:4)?'voice':'write'):c.mode;
   const questions=[];
   if(k===13&&m.focus==='brand')questions.push({field:"price",question:"How much should a customer pay for one box now?"});
   if(k===20&&m.focus==='brand')questions.push({field:"audience",question:"Who would take an oven home for just one weekend?"});
   responseData={updates,questions,strategy:[]};
   a.ok(updates.every(q=>answer.includes(q.quote)));const old=calls,prev=m;
   elapsed+=turnMs(m,answer,mode);
   const at=Math.round(elapsed);
   a.ok(at<420000,c.id+' answer would arrive at or after seven minutes');
   try{
     m=await av.supervise(m,answer,mode,false,undefined,at>=180000,at>=300000,false,true);
     m=av.paceInterview(m,420000-at);
   }catch(e){console.log(c.id,'ERROR',m.focus,e.code,e.validation,answer);throw e}
   revision++;
   if(revision===3&&!m.done){m=JSON.parse(JSON.stringify(m));a.equal(m.turns.at(-1).answer,answer);events.push('Serialized and restored interview state after three replies')}
   history.push({id:revision,mode,focus:prev.focus,assessmentCalls:calls-old,assessed:m.turns.at(-1).assessment.map(v=>[v.field,v.status]),next:m.focus,words:words(answer)})
   if(revision>18)throw Error('unexpected cap')
 }
 const review=av.spellingReview(m);if(review.length){m.spellings=review;const vals=review.map(x=>x.heard);const values=av.confirmSpellings(m,vals);if(values){m.spellings=values;revision++;events.push("Spelling review saved")}}
 const refined=refine.refinedBrief(m),readiness=report.briefReadiness(m),reach=report.discoveryReach(m),entry=na.namingEntry(m),inputs=n.namingInputs(m),study=getStudy(c,m,revision,inputs,refined),topup=av.topUpQuestions(m)
 const published=JSON.stringify(inputs.evidence);
 if(c.id==="C20"){a.match(published,/part-time bakers and market vendors/);a.doesNotMatch(published,/restaurant chains/i)}
 if(c.id==="C13"){a.match(published,/₦6,500 per box/);a.doesNotMatch(published,/5,000/)}
 if(c.id==="C08")a.ok(!inputs.fields.includes('price'));
 if(c.id==="C11")a.doesNotMatch(published,/family story/i);
 // Check publication separately from the saved interview. A private answer
 // remains in the source transcript, never in the public-facing brief.
 if (c.consent) {
   const {context}=lib('identity-engine/context').buildSharedIdentityContext({session_id:c.id,memory:m});
   if(c.id==="C11")a.doesNotMatch(JSON.stringify(context),/family story/i);
   if(c.id==="C20"){
     a.match(context.audience.value,/part-time bakers and market vendors/i);
     a.doesNotMatch(JSON.stringify(context),/restaurant chains/i);
   }
 }
 const result={id:c.id,profile:c,revision,memory:m,history,events,entry,refined,readiness,reach:{...reach,invited:[...reach.invited],conditional:[...reach.conditional]},strategy:study.study,study,topup,namingInputs:inputs,semanticResponses:calls-c0,providerSpend:0}
 const metrics={id:c.id,seconds:Math.round(elapsed/100)/10,turns:m.turns.length,words:history.reduce((sum,t)=>sum+t.words,0),voice:history.filter(t=>t.mode==='voice').length,ready:readiness.score,refined:refined?.score,explored:reach.explored,total:reach.total,entry,meaningful:av.hasMeaningfulAnswer(m),strategy:study.status,missing:readiness.gaps,conflicts:inputs.conflicts,closure:m.pacing?"timed review":/^(end|stop|finish)/i.test(m.turns.at(-1)?.answer)?'customer':m.turns.length===18?'turn cap':'engine'}
 fs.writeFileSync(p+'/ava/'+c.id+'.json',JSON.stringify({...result,metrics},null,2));console.log(Object.values(metrics).map(x=>typeof x==='object'?JSON.stringify(x):x).join(' '));return metrics
}
(async()=>{let data=[];for(let c of profiles)try{data.push(await run(c))}catch(e){console.log(c.id,e.stack?.split('\n').slice(0,3))}fs.writeFileSync(p+'/ava/index.json',JSON.stringify(data,null,2));if(data.length!==20)process.exitCode=1})()

