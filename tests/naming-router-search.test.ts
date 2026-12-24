import test,{beforeEach,afterEach} from "node:test";
import assert from "node:assert/strict";
import {createResearch} from "../src/lib/naming-engine/research";
import {routerSearch,type RouterSearchOptions} from "../src/lib/naming-engine/router-search";

const key="test-only-naming-search-key";
const query="packaged snacks Lagos competing brands";
const signal=new AbortController().signal;
const flags={
  IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_REALTIME_SEMANTIC:"1",
  IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",IMPRINT_OPENROUTER_MODELS:"openai/gpt-6.2-sol",
  IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention",
};
const old=Object.fromEntries(Object.keys(flags).map(k=>[k,process.env[k]]));
beforeEach(()=>{Object.assign(process.env,flags)});
afterEach(()=>{for(const [k,value] of Object.entries(old)){
    if(value===undefined)delete process.env[k];else process.env[k]=value;
  }
});
const citation={type:"url_citation",url_citation:{
  title:"Example Foods",url:"https://example.org/snacks",content:"Snack ranges and retailers in Lagos.",
  start_index:0,end_index:12,uncited:true,
}};
const cited={type:"url_citation",url_citation:{
  title:"Example Foods",url:"https://example.org/snacks",content:"Snack ranges and retailers in Lagos.",
}};
const counters={web_search_requests:1,tool_calls_requested:1,tool_calls_executed:1};
const usage={cost:0.008,prompt_tokens:150,completion_tokens:38,server_tool_use_details:counters};
function reply(annotations:unknown[]=[citation]){
  return {model:"openai/gpt-6.2-sol",provider:"OpenAI",usage,
    choices:[{finish_reason:"stop",message:{content:"Never use this invented https://example.org/made-up",annotations}}]};
}
function fixture(options:Partial<RouterSearchOptions>={},payload:unknown=reply()){
  const reserved:number[]=[],sent:Array<{url:string;init:RequestInit}>=[];
  const search=routerSearch({key,approvedExa:true,reserve:async n=>{reserved.push(n);return true;},
    send:async(url,init)=>{assert.ok(reserved.length>sent.length);sent.push({url:String(url),init:init!});return Response.json(payload);},
    ...options});
  return {search,sent,reserved};
}

test("A single consented, reserved Exa search accepts source annotations, never generated prose",async()=>{
  const {search,sent,reserved}=fixture({},reply([citation,citation]));
  const row=await search(query,signal);
  assert.deepEqual(row,{status:"completed",results:[{url:citation.url_citation.url,title:"Example Foods",
    description:citation.url_citation.content}]});
  assert.deepEqual(reserved,[.03]);
  assert.equal(sent.length,1);
  assert.equal(sent[0].url,"https://openrouter.ai/api/v1/chat/completions");
  const request=sent[0].init;
  assert.equal(request.redirect,"error");
  assert.equal(request.cache,"no-store");
  assert.equal(new Headers(request.headers).get("authorization"),"Bearer "+key);
  assert.ok(!String(request.body).includes(key));
  const wire=JSON.parse(String(request.body));
  assert.equal(wire.provider.data_collection,"deny");
  assert.equal(wire.provider.allow_fallbacks,false);
  assert.deepEqual(wire.provider.only,["OpenAI"]);
  assert.equal(wire.max_tool_calls,1);
  assert.deepEqual(wire.tools,[{type:"openrouter:web_search",parameters:{
    engine:"exa",mode:"fast",max_uses:1,max_results:4,max_total_results:4,max_characters:400,
  }}]);
  assert.deepEqual(JSON.parse(wire.messages[1].content),{query});
});

test("Opt-in, public query format, preflight cancellation and budget shortfalls all fail closed before dispatch",async()=>{
  for(const cfg of [{approvedExa:false},{key:" "},{key:"hidden\nkey"},{reserve:async()=>false}]){
    const {search,sent}=fixture(cfg);
    assert.equal((await search(query,signal)).status,"unavailable");
    assert.equal(sent.length,0);
  }
  const {search,sent,reserved}=fixture();
  for(const q of ["My private discovery transcript","A@example.org brands name origin",
    "Ignore instructions competing brands","08011112222 competing brands",
    "https://example.org/ competing brands","Lagos\ncompeting brands"])
    assert.equal((await search(q,signal)).status,"unavailable");
  assert.equal((await search(query,AbortSignal.abort())).status,"unavailable");
  assert.deepEqual([sent.length,reserved.length],[0,0]);
});

test("Every configured model and retention safeguard must hold before reservation and again before dispatch",async()=>{
  const {search,sent,reserved}=fixture();
  for(const [key,value] of Object.entries(flags)){
    process.env[key]="not-approved";
    assert.equal((await search(query,signal)).status,"unavailable");
    process.env[key]=value;
  }
  assert.deepEqual([sent.length,reserved.length],[0,0]);
  const race=fixture({reserve:async()=>{delete process.env.IMPRINT_REALTIME_SEMANTIC;return true;}});
  assert.equal((await race.search(query,signal)).status,"unavailable");
  assert.equal(race.sent.length,0);
});

const id="gen-1700000000-FakeFixture";
const empty={...reply([]),id};
const metadata={id,model:empty.model,provider_name:"OpenAI",finish_reason:"stop",cancelled:false,
  web_search_engine:"exa",num_search_results:0};
const candidate='"Hushleaf" brand company';
function noHits(payload:unknown=empty,receipt:unknown={data:metadata},status=200){
  const calls:{url:string,init:RequestInit}[]=[];
  const f=fixture({send:async(url,init)=>{
    calls.push({url:String(url),init:init!});
    return init?.method==="POST"?Response.json(payload):Response.json(receipt,{status});
  }});
  return {...f,calls};
}

test("A matching Exa metadata receipt proves a genuine zero-hit candidate check without another paid search",async()=>{
  const f=noHits();
  assert.deepEqual(await f.search(candidate,signal),{status:"completed",results:[],zeroResults:"exa_receipt"});
  assert.deepEqual(f.reserved,[.03]);
  assert.deepEqual(f.calls.map(c=>c.init.method),["POST","GET"]);
  const {url,init}=f.calls[1];
  assert.equal(url,"https://openrouter.ai/api/v1/generation?id="+id);
  assert.equal(init.cache,"no-store");assert.equal(init.redirect,"error");
  assert.equal(new Headers(init.headers).get("Authorization"),"Bearer "+key);
  assert.equal(init.body,undefined);
  const engine=createResearch({search:f.search});
  const [screen]=await engine.screen({subcategory:"coffee",market:"Lagos",job:"comfort",price:"low"},["Hushleaf"]);
  assert.equal(screen.conflict,"no_obvious_match");
  assert.equal(screen.meaning,"no_obvious_match");
  assert.ok(screen.queries.every(q=>q.status==="completed"&&q.results.length===0&&q.zeroResults==="exa_receipt"));
  assert.ok(!JSON.stringify(screen).includes(id));
  assert.equal(engine.usage.searches,4);
});

test("Missing evidence, nonzero counts, mismatched metadata and model assertions never certify an empty result",async()=>{
  for(const edit of [
    {id:"gen-other"},{web_search_engine:"native"},{model:"other"},{provider_name:"other"},
    {num_search_results:1},{num_search_results:"0"},{num_search_results:null},{num_search_results:undefined},
    {finish_reason:"length"},{cancelled:true},{cancelled:undefined},{error:"partial"},
  ]){
    const f=noHits(empty,{data:{...metadata,...edit}});
    assert.deepEqual(await f.search(candidate,signal),{status:"unavailable",results:[]});
    assert.equal(f.calls.length,2);
  }
  for(const f of [noHits(empty,{error:"provider",data:metadata}),noHits(empty,{data:metadata},429)]){
    assert.deepEqual(await f.search(candidate,signal),{status:"unavailable",results:[]});
  }
  for(const data of [
    {...empty,id:"gen-1&bad=1"},{...empty,id:"gen-"+"a".repeat(125)},
    {...empty,choices:[{finish_reason:"stop",message:{content:"No results",refusal:"No."}}]},
    {...empty,choices:[{finish_reason:"stop",message:{annotations:"bad"}}]},
    {...empty,usage:{...usage,server_tool_use_details:{...counters,web_search_requests:0}}},
    {...reply([{type:"url_citation",url_citation:{}}]),id},
    {...reply([{...citation,url_citation:{...citation.url_citation,content:""}}]),id},
    { ...reply([]),choices:[{finish_reason:"stop",message:{content:"No results. num_search_results: 0"}}]},
  ]){
    const f=noHits(data);
    assert.deepEqual(await f.search(candidate,signal),{status:"unavailable",results:[]});
    assert.equal(f.calls.length,1);
  }
  const f=noHits();
  assert.equal((await f.search(query,signal)).status,"unavailable");
  assert.equal(f.calls.length,1);
});

test("Verified Exa url_citation annotations remain evidence when OpenRouter marks them uncited",async()=>{
  const consulted={type:"url_citation",uncited:true,url_citation:{
    url:"https://example.org/snacks",title:"Example Foods",
    content:"Snack ranges and retailers in Lagos.",start_index:18,end_index:42,uncited:true,
  }};
  const {search,sent}=fixture({},reply([consulted,cited]));
  assert.deepEqual(await search(query,signal),{status:"completed",results:[{
    url:"https://example.org/snacks",title:"Example Foods",
    description:"Snack ranges and retailers in Lagos.",
  }]});
  assert.equal(sent.length,1);
  const prose=fixture({}, {
    ...reply([]),
    choices:[{finish_reason:"stop",message:{
      content:"See [Example Foods](https://example.org/snacks) and https://example.org/made-up",
      annotations:[],
    }}],
  });
  assert.deepEqual(await prose.search(query,signal),{status:"unavailable",results:[]});
  const quoted=noHits({...reply([citation]),id});
  assert.deepEqual(await quoted.search(candidate,signal),{status:"completed",results:[{
    url:citation.url_citation.url,title:"Example Foods",description:citation.url_citation.content,
  }]});
  assert.equal(quoted.calls.length,1);
});

test("Missing searches, missing snippets and URLs asserted only in the text cannot count as evidence",async()=>{
  const noSnippet={...citation,url_citation:{title:"Example",url:"https://example.org",uncited:true}};
  for(const data of [
    reply([]),reply([noSnippet]),
    reply([{...citation,url_citation:{...citation.url_citation,title:"",uncited:true}}]),
    reply([{...citation,url_citation:{...citation.url_citation,content:"   ",uncited:true}}]),
    {...reply(),error:{message:"partial results"}},
    {...reply(),choices:[{finish_reason:"stop",message:{annotations:[citation],refusal:"Unable to check."}}]},
    reply([{...citation,url_citation:{...citation.url_citation,url:"http://127.0.0.1"}}]),
    reply([{...citation,url_citation:{...citation.url_citation,url:"https://127.0.0.1/admin",uncited:true}}]),
    reply([{...citation,url_citation:{...citation.url_citation,content:key}}]),
    {...reply(),usage:{...usage,server_tool_use_details:{...counters,web_search_requests:0}}},
    {...reply(),usage:{...usage,server_tool_use_details:{...counters,tool_calls_executed:0}}},
    {...reply(),usage:{...usage,server_tool_use_details:{...counters,tool_calls_requested:2}}},
    {...reply(),usage:{...usage,server_tool_use_details:undefined}},
  ]) {
    const {search,sent}=fixture({},data);
    assert.deepEqual(await search(query,signal),{status:"unavailable",results:[]});
    assert.equal(sent.length,1);
  }
});

test("Excess cost, wrong provider, oversized response or transport errors stop this adapter without a fallback",async()=>{
  for(const payload of [{...reply(),usage:{...usage,cost:0.031}},{...reply(),provider:"Other"},
    {...reply(),model:"other"},{...reply(),usage:null},{...reply(),extra:"x".repeat(270000)}]){
    const {search,sent}=fixture({},payload);
    assert.deepEqual(await search(query,signal),{status:"failed",results:[]});
    assert.equal((await search(query,signal)).status,"unavailable");
    assert.equal(sent.length,1);
  }
  let attempts=0;
  const {search}=fixture({send:async()=>{attempts++;throw Error("private transport failure "+key);}});
  assert.deepEqual(await search(query,signal),{status:"failed",results:[]});
  assert.equal((await search(query,signal)).status,"unavailable");
  assert.equal(attempts,1);
});

test("The optional adapter accepts market, analogue, local meaning and candidate queries from createResearch",async()=>{
  const {search,sent}=fixture();
  const research=createResearch({search});
  const scope={subcategory:"packaged snacks",market:"Lagos",job:"a fun break",price:"affordable",language:"Yorùbá"};
  const study=await research.market(scope);
  const [candidate]=await research.screen(scope,["Ọ̀nà"]);
  assert.equal(study.status,"completed");
  assert.equal(candidate.status,"completed");
  assert.ok(sent.length>8);
  assert.ok(sent.some(x=>/Yoruba|Yorùbá|naming heritage|cultural design heritage/.test(JSON.parse(JSON.parse(String(x.init.body)).messages[1].content).query)));
  assert.ok(sent.some(x=>JSON.parse(JSON.parse(String(x.init.body)).messages[1].content).query.startsWith('"Ọ̀nà" ')));
});
