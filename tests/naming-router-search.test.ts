import test from "node:test";
import assert from "node:assert/strict";
import {createResearch} from "../src/lib/naming-engine/research";
import {routerSearch,type RouterSearchOptions} from "../src/lib/naming-engine/router-search";

const key="test-only-naming-search-key";
const query="packaged snacks Lagos competing brands";
const signal=new AbortController().signal;
const citation={type:"url_citation",url_citation:{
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
  for(const cfg of [{approvedExa:false},{key:" "},{reserve:async()=>false}]){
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

test("Missing searches, missing snippets and URLs asserted only in the text cannot count as evidence",async()=>{
  const noSnippet={...citation,url_citation:{title:"Example",url:"https://example.org"}};
  for(const data of [
    reply([]),reply([noSnippet]),reply([{...citation,uncited:true}]),
    reply([{...citation,url_citation:{...citation.url_citation,url:"http://127.0.0.1"}}]),
    reply([{...citation,url_citation:{...citation.url_citation,content:key}}]),
    {...reply(),usage:{...usage,server_tool_use_details:{...counters,web_search_requests:0}}},
    {...reply(),usage:{...usage,server_tool_use_details:{...counters,tool_calls_executed:0}}},
    {...reply(),usage:{...usage,server_tool_use_details:{...counters,tool_calls_requested:2}}},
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
  assert.equal(sent.length,8);
  assert.ok(sent.some(x=>JSON.parse(JSON.parse(String(x.init.body)).messages[1].content).query.startsWith('"Ọ̀nà" ')));
});
