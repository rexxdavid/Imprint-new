'use strict';
// CI-only upstream protocol simulators. Use the production Next bundle unmodified.
const { appendFileSync } = require('node:fs');
const { isDeepStrictEqual } = require('node:util');
const { createHash } = require('node:crypto');
const env = process.env;
if (env.GITHUB_ACTIONS !== 'true' || env.IMPRINT_ACCEPTANCE_SYNTHETIC !== '1' ||
    env.IMPRINT_OPENROUTER_API_KEY !== 'e441-fixture-only' ||
    env.DATABASE_URL !== 'postgresql://ava:synthetic@127.0.0.1:5432/ava_qa') throw Error('Not the acceptance job');
require('./socket.cjs');
const realFetch = globalThis.fetch;
const visual = {
  observations:['Two indigo rings sit side by side on a pale background.'],
  question:'What should the paired rings help regular customers recognise?',
};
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
  if (url.href === 'https://openrouter.ai/api/v1/models/microsoft/mai-transcribe-2.5/endpoints') {
    if ((init?.method || resource.method) !== 'GET') throw Error('Unexpected catalogue mutation');
    return Response.json({data:{id:'microsoft/mai-transcribe-2.5',endpoints:[{provider_name:'Azure',tag:'azure'}]}});
  }
  if (url.href === 'https://openrouter.ai/api/v1/audio/transcriptions') {
    appendFileSync('/tmp/e441-provider-calls.log','transcription\n');
    const request = JSON.parse(init?.body || await resource.text());
    const wav = Buffer.from(request.input_audio.data, 'base64');
    const policy = request.provider;
    if (request.model !== 'microsoft/mai-transcribe-2.5' || request.input_audio.format !== 'wav' ||
        (request.keyterms !== undefined && !isDeepStrictEqual(request.keyterms,['Morrow Skin','Ilorin'])) ||
        !isDeepStrictEqual(policy,{data_collection:'deny'}) ||
        wav.length < 4844 || wav.length > 1200044 || wav.toString('ascii', 0, 4) !== 'RIFF' ||
        wav.readUInt32LE(24) !== 24000 || wav.readUInt32LE(40) !== wav.length - 44) {
      throw Error('Unexpected acceptance transcription request');
    }
    await new Promise(r => setTimeout(r, 300));
    const seconds = (wav.length - 44) / 48000;
    // Deliberately omit provider metadata. The requested route is known but
    // the receipt must leave the observed transcription provider empty.
    const interruption=request.keyterms && require('./barge-in.cjs').isInterruptedSample(wav);
    return Response.json({text:interruption ? 'Can you rephrase the question?' : 'Morrow Skin is a pre-launch skincare brand in Lagos.',
      usage:{seconds,cost:seconds * (0.10/3600)}});
  }
  if (url.href !== 'https://openrouter.ai/api/v1/chat/completions') {
    if (url.hostname === 'layouts.example.invalid') appendFileSync('/tmp/e441-provider-calls.log','reference-fetch\n');
    throw Error('external fetch blocked');
  }
  const request = JSON.parse(init?.body || await resource.text());
  if (!isDeepStrictEqual(request.provider?.only,['OpenAI']) || request.provider.allow_fallbacks !== false) {
    throw Error('Text and file review must stay on the OpenAI route');
  }
  const parts = request.messages[1].content;
  if (Array.isArray(parts)) {
    const image = parts[1]?.image_url;
    // Only the two explicitly selected categories may be reviewed. The
    // photography fixture is deliberately unreadable. Packaging stays local.
    const unreadable = parts[0]?.text === 'Fictional reference category: photography';
    if (request.model !== 'openai/gpt-6.2-sol' || request.messages.length !== 2 || parts.length !== 2 ||
        parts[0]?.type !== 'text' || (!unreadable && parts[0].text !== 'Fictional reference category: logo') ||
        parts[1]?.type !== 'image_url' || image?.detail !== 'high' ||
        !/^data:image\/png;base64,[\w+/]+=*$/.test(image.url) ||
        /Tidewheel|layouts\.example\.invalid|carton labels|brass bell/i.test(JSON.stringify(request))) {
      throw Error('Unexpected visual review input');
    }
    const digest = createHash('sha256').update(Buffer.from(image.url.split(',')[1],'base64')).digest('hex');
    appendFileSync('/tmp/e441-provider-calls.log','review-' + digest + '\n');
    return Response.json({model:request.model,provider:'OpenAI',
      usage:{prompt_tokens:80,completion_tokens:31,cost:0.001},
      choices:[{finish_reason:'stop',message:{content:JSON.stringify(unreadable ? {observations:[],question:''} : visual)}}]});
  }
  const naming = JSON.parse(parts);
  if(naming.task==='imprint-naming-v1') {
    if (request.model!=='openai/gpt-6.2-sol'||!naming.evidence.some(e=>e.includes('bakery'))||
        /@example|e441-fixture-only|football match|https?:/.test(parts)) throw Error('Unexpected naming input');
    const response=require('./naming-fixture.cjs')(naming);
    appendFileSync('/tmp/e441-provider-calls.log','naming-'+naming.step+'\n');
    await new Promise(r=>setTimeout(r,115));
    return Response.json({model:request.model,provider:'OpenAI',
      usage:{prompt_tokens:240,completion_tokens:400,cost:0.003},
      choices:[{finish_reason:'stop',message:{content:JSON.stringify(response)}}]});
  }
  const { turns, coverage, focus, finish, hasNewAnswer, materials } = JSON.parse(request.messages[1].content);
  const answer = turns.at(-1)?.answer || '';
  if (hasNewAnswer && !finish && ['The football match starts at six.','Our first customers are ferry commuters in Bristol.'].includes(answer)) {
    const detour=answer.startsWith('The football');
    appendFileSync('/tmp/e441-provider-calls.log',detour ? 'detour\n' : 'returned\n');
    const content=JSON.stringify({
      updates:detour ? [] : [{field:'audience',status:'confirmed',quote:'ferry commuters in Bristol'}],
      questions:detour ? [] : [{field:'need',question:'What would make a crossing easier for those commuters?'},
        {field:'difference',question:'Why would commuters choose you over other options?'}],
      strategy:[],
    });
    return Response.json({model:request.model,provider:'OpenAI',usage:{prompt_tokens:46,completion_tokens:31,cost:0.001},
      choices:[{finish_reason:'stop',message:{content}}]});
  }
  // One coherent answer addresses every relevant area, including the choice
  // to keep the existing name. The extra question tests the stopping rule.
  if (answer.startsWith('Harbour Oats is our breakfast stall')) {
    appendFileSync('/tmp/e441-provider-calls.log','rich-answer\n');
    if (turns.length !== 1 || !hasNewAnswer || finish) throw Error('Unexpected rich interview request');
    const fields = {
      brand:'Harbour Oats is our breakfast stall',launch:'in Bristol',offer:'We make oat bowls',
      audience:'ferry commuters',need:'miss breakfast before early sailings',
      difference:'A separate fruit pot keeps the oats warm.',price:'Each bowl costs four pounds.',
      channels:'Customers order at the pier kiosk.',
      personality:'Our voice is warm and uncomplicated, like breakfast at home.',
      founder:'I worked in a port cafe.',origin:'I started after seeing drivers leave hungry.',
      competitors:'The alternative is a vending machine.',reach:'We serve only this quay.',
      values:'Fresh food matters more than speed.',feeling:'Customers should feel cared for.',
      vision:'Our long-term goal is a stall at every local pier.',
      naming:'We are keeping the name Harbour Oats.',
    };
    const content = JSON.stringify({
      updates:Object.entries(fields).map(([field,quote])=>({field,status:'confirmed',quote})),
      questions:[{field:'values',question:'What about your values?'}],
      strategy:[{title:'Positioning',proposal:'Explore warm oat bowls for ferry commuters before early sailings.',
        fields:['audience','offer','need','difference']},
        {title:'Voice',proposal:'Use warm, uncomplicated language on the pier kiosk menu.',fields:['personality','channels']}],
    });
    return Response.json({model:request.model,provider:'OpenAI',usage:{prompt_tokens:88,completion_tokens:40,cost:0.001},
      choices:[{finish_reason:'stop',message:{content}}]});
  }
  const established = answer === 'Our paired rings let bicycle commuters recognise our replacement parts before work.';
  if (established) {
    // Compare what actually crossed the provider boundary, including the
    // upload description but excluding the attachment and reference location.
    const expected = {
      stage:'established', business:'Tidewheel Cycles repairs bicycles and sells replacement parts in Lagos.',
      keep:'The brass bell above the door is familiar.', change:'The green cartons are hard to read.',
      references:[{admire:'The spacing makes parts easy to compare.',avoid:'Avoid long blocks of grey copy.'}],
      assets:[
        {kind:'logo',disposition:'keep',note:'Preserve the twin wheel symbol.',review:visual},
        {kind:'packaging',disposition:'refine',note:'Give the carton labels more space.'},
        {kind:'photography',disposition:'replace',note:'Replace our old shop photos with workshop portraits.',reviewFailed:true},
      ],
    };
    const assets = materials?.assets?.slice().sort((a,b) => a.kind.localeCompare(b.kind));
    const blocked = /layouts\.example\.invalid|tidewheel-private|image\/png|iVBORw0KGgo|137,80,78,71,13,10,26,10/i;
    if (blocked.test(JSON.stringify(request)) || !isDeepStrictEqual({...materials,assets},expected)) {
      throw Error('Unexpected provider material disclosure or missing founder notes');
    }
  }
  appendFileSync('/tmp/e441-provider-calls.log', established ? (finish ? 'notes-finish\n' : 'notes-answer\n') : 'router\n');
  await new Promise(r=>setTimeout(r,350));
  if (answer==='Fixture simulate outage.') return new Response('',{status:503});
  const status = /rather not share/i.test(answer) ? 'declined' : /not sure yet/i.test(answer) ? 'unknown'
    : /we (assume|might)/i.test(answer) ? 'assumption' : 'confirmed';
  const updates = hasNewAnswer ? [{field:focus,status,quote:answer.slice(0,180)}] : [];
  // Real customers often volunteer other topics in response to one prompt.
  // The simulated assessor may cite only spans actually present this turn.
  const add = (field,quote,status='confirmed')=>{
    if (!hasNewAnswer || !answer.includes(quote)) return;
    const previous=updates.find(u=>u.field===field);
    if (previous) Object.assign(previous,{quote,status});
    else updates.push({field,quote,status});
  };
  if (established && hasNewAnswer) updates.push({field:'audience',status:'confirmed',quote:'bicycle commuters'});
  add('brand',"Morrow Skin is a pre-launch skincare brand. We haven't sold anything yet.");
  add('offer','Our whole range is a fragrance-free cleanser and a moisturiser.');
  add('founder','I used to work on a skincare counter.');
  add('brand','We run a bakery by the ferry pier.');
  add('offer','We sell fresh bread each morning.');
  add('origin','I saw half-used bottles on bathroom shelves because a long routine was too much to keep up with.');
  add('launch',"We're starting in Lagos.");
  add('reach','I might try Abuja later, but that is only an idea.','assumption');
  add('price',"We're aiming for mid-range prices. No exact price is set yet.",'planned');
  add('channels',"We'll take orders only through our website at launch.",'planned');
  add('personality','Quiet, warm and practical.');
  add('values',"Plain instructions matter to us. We won't make medical claims or promise results we can't show.");
  add('feeling',"I'd like them to feel relieved that they can keep up with the routine.");
  add('brand','Parcel Relay is our working name.');
  add('offer','We handle weekly parcel collections and returns for independent bookshops in Ibadan.');
  add('launch','in Ibadan');
  add('founder','I ran a bookshop counter.');
  add('origin','One shop had to send a cashier across town every time a reader sent a book back.');
  add('reach','We might expand to Ilorin later if demand is there.','assumption');
  add('price','We charge each shop 45,000 Nigerian naira per month for the weekly route.');
  add('channels','Owners book a visit by phone and sign a service contract directly with us.');
  add('personality','Dependable, brisk and friendly.');
  add('values','Each parcel should be traceable without a shopkeeper having to chase a driver.');
  add('feeling','I want the owner to feel confident handing the next parcel to our driver.');
  add('naming','We need a new business name to replace Parcel Relay.');
  add('ideas','I have pencilled in Routeleaf as an idea. We have not chosen it.');
  add('admired','I like the made-up name Shelfpost because I can spell it after hearing it once.');
  add('style','Short and easy to say over a noisy shop phone, ideally two syllables.');
  add('limits','Avoid speed promises such as instant or express, and avoid numbers.');
  const fields = new Set(coverage.filter(x=>x.status!=='missing').map(x=>x.field));
  for (const u of updates) fields.add(u.field);
  if (fields.has('values')) { fields.add('personality'); fields.add('feeling'); }
  const options = Object.entries(questions).filter(([key])=>!fields.has(key)).map(([field,question])=>({field,question}));
  if (!fields.has('values') && ['brand','offer','audience','need','difference','price','channels','launch'].every(key=>fields.has(key))) {
    options.sort((a,b) => Number(b.field === 'values') - Number(a.field === 'values'));
  }
  const b2b = turns.some(t=>/Parcel Relay/.test(t.answer));
  // A correction can interrupt the channel answer. Clarify it without
  // repeating the same wording once the founder has resolved the conflict.
  if (turns.some(t=>t.answer.startsWith('I misspoke.'))) {
    for (const question of options) if (question.field==='channels')
      question.question='Where will someone buy the cleanser before any shops open?';
  }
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
  if (established && !finish) {
    options.splice(0,options.length,
      {field:'need',question:'What still slows these commuters down when choosing parts before work?'},
      {field:'offer',question:'Which bicycle parts are most important to commuters?'});
  }
  const strategy = established ? [
    {title:'Positioning',proposal:'Test clearer carton labels for bicycle commuters before work.',fields:['audience','difference']},
  ] : turns.some(t=>t.answer.includes('We run a bakery by the ferry pier.')) ? [
    {title:'Positioning',proposal:'Explore a bakery stop on the morning crossing.',fields:['brand','offer']},
  ] : b2b ? [
    {title:'Positioning',proposal:'Test traceable returns for independent bookshops.',fields:['offer','values']},
    {title:'Proof',proposal:'Show the numbered receipt that the shop keeps after pickup.',fields:['difference']},
  ] : available('difference') ? [
    {title:'Positioning',proposal:'Explore a short skincare routine for shift workers with sensitive skin.',fields:['audience','offer']},
    {title:'Customer promise',proposal:'Test whether numbered steps on the bottles make the order clear at a glance.',fields:['difference','need']},
  ] : [{title:'Positioning',proposal:'Explore a simpler skincare routine as the starting point.',fields:available('audience')?['brand','audience']:['brand']}];
  // Deliberately offer a draft before the full set of applicable topics has
  // been touched. The supervisor must keep going through the remaining gaps.
  const wrap = finish || ['brand','offer','audience','need','difference','price','channels','launch','values']
    .every(key=>fields.has(key));
  const content = JSON.stringify({updates,questions:wrap?[]:options.slice(0,3),strategy:wrap?strategy:[]});
  return Response.json({model:answer==='Fixture simulate fallback.'?'local/rules':request.model,provider:'OpenAI',
    usage:{prompt_tokens:21,completion_tokens:22,cost:0.001},
    choices:[{finish_reason:'stop',message:{content}}]});
};
