'use strict';
// CI-only upstream protocol simulators. Use the production Next bundle unmodified.
const { appendFileSync } = require('node:fs');
const env = process.env;
if (env.GITHUB_ACTIONS !== 'true' || env.IMPRINT_ACCEPTANCE_SYNTHETIC !== '1' ||
    env.IMPRINT_OPENROUTER_API_KEY !== 'e441-fixture-only' ||
    env.DATABASE_URL !== 'postgresql://ava:synthetic@127.0.0.1:5432/ava_qa') throw Error('Not the acceptance job');
require('./socket.cjs');
const realFetch = globalThis.fetch;
const questions = {
  audience:'Who would you most love to reach first?',
  need:'What happens on a difficult day that sends them looking for help?',
  offer:'Which part of the range would you introduce first?',
  difference:'What would make them choose you when they already have alternatives?',
  price:'What feels like a fair exchange for that benefit?',
  channels:'Where will customers find you first?',
  launch:'Where are you starting out?',
  founder:'Is there a personal motivation you are comfortable including?',
  reach:'Is there anywhere else you might want to reach later?',
  competitors:'What would those customers do today without you?',
  vision:'What would a good next chapter look like?',
  values:'What would you protect as the business grows?',
  naming:'Does the current name feel settled?',
  personality:'What would a conversation with this brand feel like?',
  feeling:'How should the customer feel afterwards?',
  origin:'What happened when you first noticed this problem?',
  ideas:'Are any early ideas worth exploring?',
  admired:'What naming choices elsewhere feel right to you?',
  roots:'What should the language reflect?',
  style:'Which styles would suit your customers?',
  limits:'Are there any boundaries we should respect?',
};
globalThis.fetch = async (resource, init) => {
  const url = new URL(resource.url || String(resource));
  if (['127.0.0.1','localhost','[::1]'].includes(url.hostname)) return realFetch(resource,init);
  if (url.href === 'https://openrouter.ai/api/v1/audio/transcriptions') {
    appendFileSync('/tmp/e441-provider-calls.log','transcription\n');
    const request = JSON.parse(init?.body || await resource.text());
    const wav = Buffer.from(request.input_audio.data, 'base64');
    const policy = request.provider;
    if (request.model !== 'openai/gpt-transcribe' || request.input_audio.format !== 'wav' ||
        policy.data_collection !== 'deny' || policy.only.length !== 1 || policy.only[0] !== 'OpenAI' ||
        wav.length < 4844 || wav.length > 1200044 || wav.toString('ascii', 0, 4) !== 'RIFF' ||
        wav.readUInt32LE(24) !== 24000 || wav.readUInt32LE(40) !== wav.length - 44) {
      throw Error('Unexpected acceptance transcription request');
    }
    await new Promise(r => setTimeout(r, 300));
    const seconds = (wav.length - 44) / 48000;
    return Response.json({text:'Morrow Skin is a pre-launch skincare brand in Lagos.',
      usage:{seconds,cost:seconds * 0.000075}});
  }
  if (url.href !== 'https://openrouter.ai/api/v1/chat/completions') throw Error('external fetch blocked');
  appendFileSync('/tmp/e441-provider-calls.log','router\n');
  const request = JSON.parse(init?.body || await resource.text());
  const { turns, coverage, focus, finish, hasNewAnswer } = JSON.parse(request.messages[1].content);
  const answer = turns.at(-1)?.answer || '';
  await new Promise(r=>setTimeout(r,350));
  if (answer==='Fixture simulate outage.') return new Response('',{status:503});
  const status = /rather not share/i.test(answer) ? 'declined' : /not sure yet/i.test(answer) ? 'unknown'
    : /we (assume|might)/i.test(answer) ? 'assumption' : 'confirmed';
  const updates = hasNewAnswer ? [{field:focus,status,quote:answer.slice(0,180)}] : [];
  if (hasNewAnswer && focus==='brand' && /cleanser|collections/i.test(answer)) {
    updates.push({field:'offer',status:'confirmed',quote:answer.slice(0,180)});
  }
  if (hasNewAnswer && focus==='brand' && /in Ibadan/.test(answer)) updates.push({field:'launch',status:'confirmed',quote:'in Ibadan'});
  const fields = new Set(coverage.filter(x=>x.status!=='missing').map(x=>x.field));
  for (const u of updates) fields.add(u.field);
  const options = Object.entries(questions).filter(([key])=>!fields.has(key)).map(([field,question])=>({field,question}));
  const b2b = turns.some(t=>/Parcel Relay/.test(t.answer));
  if (/We already run three shops/.test(answer) && hasNewAnswer) {
    updates.splice(0,updates.length,{field:'brand',status:'contradiction',quote:answer});
    options.unshift({field:'brand',question:'You mentioned pre-launch. Are the shops open now, or is that a future goal?'});
  } else if (/I misspoke/.test(answer) && hasNewAnswer) {
    updates.splice(0,updates.length,{field:'brand',status:'corrected',quote:'We have never sold anything and have no shops.'},
      {field:'vision',status:'planned',quote:'Three shops is my five-year goal.'});
  } else if (/^Anyone who wants|^Something goes wrong|^It just feels like better|^We give them a better/.test(answer) && hasNewAnswer) {
    updates[0].status='partial';
    options.unshift({field:focus,question:b2b ? (focus==='need'?'What has gone wrong during a bookshop parcel handoff?':'How will a bookshop notice the difference?') :
      (focus==='audience'?'Who would first reach for that cleanser on a busy morning?':'What would a customer notice when using your cleanser?')});
  }
  if (options[0]?.field==='audience' && focus==='brand') options[0].question = b2b ?
    'For those bookshop returns, who chooses a collection service?' :
    'For your skincare launch, who would you most love to reach first?';
  const available = field => coverage.some(r => r.field===field && ['confirmed','corrected','planned'].includes(r.status));
  const strategy = b2b ? [
    {title:'Positioning',proposal:'Test traceable returns for independent bookshops.',fields:['offer','values']},
    {title:'Proof',proposal:'Show the numbered receipt that the shop keeps after pickup.',fields:['difference']},
  ] : available('difference') ? [
    {title:'Positioning',proposal:'Explore a short skincare routine for shift workers with sensitive skin.',fields:['audience','offer']},
    {title:'Customer promise',proposal:'Test whether numbered steps on the bottles make the order clear at a glance.',fields:['difference','need']},
  ] : [{title:'Positioning',proposal:'Explore a simpler skincare routine as the starting point.',fields:available('audience')?['brand','audience']:['brand']}];
  const content = JSON.stringify({updates,questions:finish?[]:options.slice(0,3),strategy:finish?strategy:[]});
  return Response.json({model:answer==='Fixture simulate fallback.'?'local/rules':request.model,provider:'OpenAI',
    usage:{prompt_tokens:21,completion_tokens:22,cost:0.001},
    choices:[{finish_reason:'stop',message:{content}}]});
};
