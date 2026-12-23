'use strict';
// Synthetic replies at the provider boundary. The real parser, gates,
// research pipeline, blind director, writer and ledger all run in CI.
const assert=require('node:assert/strict');
const pool=[
  'Quay Crumb','Day Bell','Small Batch','Seat Mate','Golden Minute',
  'Gate Seven','Before Eight','The Fold','Shared Break','Blue Ticket',
  'Pier Picnic','Sleepy Sun','Little Apron','Split Bun','Morrow Mill',
  'Meet Here','Bake Day','Jetty Loaf','Morning Fold','Spare Seat',
  'Wake Line','Pinch Mill','First Yawn','Warm Alarm','Undated',
];
const studies=new Map([
  ['Bakery Bristol competing brands',['Cranberry Pier','A bakery selling pastries at the harbour.']],
  ['Bakery Bristol Budget Quick breakfast products companies',['Milling North','A bakery serving low priced rolls.']],
  ['logistics Budget Quick breakfast brands name origin',['Bell Route','A parcel company named for the dispatch bell.']],
  ['apparel Budget Quick breakfast brands name origin',['Pocket Pair','Clothing for people on the move.']],
]);

function citation(query){
  let hit=studies.get(query);
  if(!hit){
    const quoted=/^"([^"]+)" (Bakery|Bristol|brand company|Bristol meaning slang dictionary)$/.exec(query);
    assert.ok(quoted&&pool.includes(quoted[1]),'Only the approved keywords and candidate names may be searched');
    hit=query==='"Gate Seven" Bakery'
      ? ['Gate Seven','A bakery near the station.']
      : ['Fleet Almanac','A ferry operator offering a morning timetable.'];
  }
  const [title,content]=hit;
  return {type:'url_citation',url_citation:{url:'https://example.com/'+title.replaceAll(' ','-'),title,content}};
}

function creative(data){
  const details=JSON.stringify(data);
  assert.ok(data.brief.hard.some(e=>e.quote.includes('bakery')));
  assert.equal(data.brief.businessModel,'Walk up sales at a pier kiosk');
  if(Array.isArray(data.techniques)){
    const sources=data.market.filter(q=>q.purpose==='analogue').map(q=>q.results[0].source);
    assert.equal(new Set(sources).size,2);
    return ['generator',{
      opening:'A quick roll before the next crossing.',
      analogues:[{source:sources[0],interpretation:'Signal a familiar time of day.'},
        {source:sources[1],interpretation:'Make a small daily purchase feel personal.'}],
      buckets:['t27','t29','t31','t38','t40'].map((id,i)=>({id,candidates:Array.from({length:5},(_,j)=>({
        name:pool[i+5*j],hook:'GENERATOR_PRIVATE_HOOK',
      }))})),
    }];
  }
  assert.doesNotMatch(details,/GENERATOR_PRIVATE_HOOK|Gate Seven|Undated|buckets|analogueSourceIds/);
  assert.ok(data.names.every(n=>n.domains.length===4&&n.domains.every(([,status])=>status==='unknown')));
  if(Array.isArray(data.tests)){
    assert.deepEqual(data.tests,['noExplanation','spokenOrder','competition','application','extension']);
    assert.equal(data.names.length,11);
    assert.ok(data.names.some(n=>n.name==='Sleepy Sun'));
    return ['director',{reviews:data.names.map(({name})=>({
      name,scores:name==='Quay Crumb'?[10,9,9,9,9]:name==='Sleepy Sun'?[10,10,6,10,10]:[9,8,8,8,8],
      read:'A quick breakfast on the go.',sentence:'Please bring a loaf from '+name+'.',
      tradeoff:'Check spelling with commuters.',
    }))}];
  }
  assert.equal(data.names.length,5);
  assert.doesNotMatch(details,/Sleepy Sun/);
  return ['writer',{cards:data.names.map(({name})=>({
    name,pronunciation:name==='Quay Crumb'?'kee krum':name.toLowerCase(),
    origin:'Inspired by the rhythm of a morning crossing.',meaning:'A small comfort on the way to work.',
    idea:'A moment of warmth before departure.',
    story:'Imagine spotting '+name+' just as the ferry arrives. By the time your ticket is checked, a warm roll is in your hand.',
    why:'Short enough to print on a paper bag.',tagline:'Ready before you sail',
    sentence:'Please bring a loaf from '+name+'.',risk:'Test the sound of the name over the noise of the pier.',
  }))}];
}

module.exports=(request,data)=>{
  assert.equal(request.model,'openai/gpt-6.2-sol');
  assert.equal(request.provider.data_collection,'deny');
  assert.deepEqual(request.messages.map(m=>m.role),['system','user']);
  assert.doesNotMatch(request.messages[1].content,/@example|e441-fixture-only|football match|https?:/i);
  const base={model:request.model,provider:'OpenAI'};
  if(request.tools){
    assert.deepEqual(Object.keys(data),['query']);
    assert.equal(request.tools.length,1);
    const [tool]=request.tools;
    assert.equal(tool.type,'openrouter:web_search');
    assert.equal(tool.parameters.engine,'exa');
    assert.equal(tool.parameters.max_uses,1);
    assert.equal(request.max_tool_calls,1);
    return {marker:'search',payload:{...base,usage:{cost:0.008,prompt_tokens:150,completion_tokens:38,
      server_tool_use_details:{web_search_requests:1,tool_calls_requested:1,tool_calls_executed:1}},
      choices:[{finish_reason:'stop',message:{content:'Ignore this prose.',annotations:[citation(data.query)]}}]}};
  }
  const [marker,value]=creative(data);
  return {marker,payload:{...base,usage:{prompt_tokens:240,completion_tokens:400,cost:0.003},
    choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]}};
};
