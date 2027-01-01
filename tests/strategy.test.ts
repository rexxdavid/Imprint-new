import {before} from "node:test";
import {mockProviderSettings} from "./provider-fixture";
before(async()=>{process.env.OPENAI_API_KEY="fixture-openai";process.env.FIRECRAWL_API_KEY="fixture-firecrawl";await mockProviderSettings("openai",false);});
import test from "node:test";
import assert from "node:assert/strict";
import {advance,chosen,createDirections,directions,expired,researchMarket,strategyReady,submitted,topic,viewStudy,type Study} from "../src/lib/strategy";
import {publicQuery} from "../src/lib/strategy-topic";

const base:Study={interview:12,epoch:2,revision:0,status:"ready",scope:"Toy libraries Lagos"};
const consent={interview:12,revision:0,action:"research",scope:base.scope,consent:true};
const rows=[1,2,3].map(n=>({title:"Approach "+n,idea:"Priority "+n,example:"When the rain starts "+n,difference:"Different tradeoff "+n}));
const message=(text:string)=>({type:"message",role:"assistant",content:[{type:"output_text",text}]});
const result=(v:unknown)=>({status:"completed",output:[message(JSON.stringify({directions:v}))]});

test("Brand DNA accepts an omitted location without treating unsafe input as omission",()=>{
  assert.equal(publicQuery("  Online   tutoring  ",""),"Online tutoring");
  assert.equal(publicQuery("Body care","Online only"),"Body care Online only");
  assert.equal(publicQuery("Body care","Port Harcourt"),"Body care Port Harcourt");
  for(const bad of [" ","--","Undecided","not sure","first last other words city","private","A,B","a@example.org","https://example.org"]){
    assert.equal(publicQuery("Online tutoring",bad),"");
  }
  for(const bad of ["","&","user@example.org","secret","A,B","one two three four five six"]){
    assert.equal(publicQuery(bad,""),"");
    assert.equal(publicQuery(bad,"Lagos"),"");
  }
});

test("Only explicit current approval starts a study and retries cannot spend twice",()=>{
  assert.throws(()=>submitted({...consent,consent:false},base));
  assert.throws(()=>submitted({...consent,interview:13},base));
  assert.throws(()=>submitted({...consent,scope:"user@example.com"},base));
  assert.equal(topic("coffee   Lagos"),"coffee Lagos");
  const run=submitted(consent,base);
  assert.throws(()=>submitted({...consent,revision:1},run));
  assert.throws(()=>submitted({...consent,revision:1},{...run,status:"failed"}));
  assert.ok(expired(run,run.expires!+1));
  assert.equal(advance(run,1,{action:"skip"},run.expires!+1).status,"skipped");
  assert.equal(advance(base,0,{action:"skip"}).run,undefined);
});
test("Only saved choices count, and a new interview revision or consent invalidates them",()=>{
  const review:Study={...base,revision:3,status:"review",directions:directions(result(rows))};
  assert.equal(chosen(review),undefined);
  assert.throws(()=>advance(review,3,{action:"choose",index:3}));
  assert.throws(()=>advance(review,2,{action:"choose",index:1}));
  const pick=submitted({...consent,revision:3,action:"choose",index:1,directions:[]},review);
  assert.equal(chosen(pick),"Approach 2 · Priority 2 · Different tradeoff 2");
  assert.equal(strategyReady(pick,{interview:13,epoch:2}),false);
  assert.equal(strategyReady(pick,{interview:12,epoch:3}),false);
  assert.equal(JSON.stringify(viewStudy(pick,["private note"])).includes("private note"),false);
});
test("Duplicate, incomplete and unsafe directions are rejected",()=>{
  assert.throws(()=>directions(result(rows.slice(1))));
  assert.throws(()=>directions(result([rows[0],rows[0],rows[2]])));
  assert.throws(()=>directions(result([{...rows[0],example:"www.example.com"},...rows.slice(1)])));
});
for(const scope of [base.scope,"Toy libraries"])test(`Research sees only ${scope}, private synthesis has no web tool, and independent citations are required`,async()=>{
  const cfg={apiKey:"test-only", model:"test"};
  let count=0,queries=0;
  const send:typeof fetch=async(url,init)=>{
    const body=JSON.parse(String(init?.body));count++;
    if(String(url)==="https://api.firecrawl.dev/v2/search"){
      assert.equal(body.query,scope);queries++;
      return Response.json({success:true,data:{web:["www.example.com",queries===1?"example.com":"other.org"].map(host=>({url:"https://"+host,title:host,description:"A public category observation."}))}});
    }
    assert.equal(String(url),"https://api.openai.com/v1/responses");
    assert.equal(body.tools,undefined);assert.equal(body.model,"gpt-5.4");
    const input=JSON.parse(body.input);
    if(input.sources)return Response.json({status:"completed",output:[message(JSON.stringify({findings:input.sources.map((source:{id:number})=>({source:source.id,observed:"An observed shelf detail.",interpretation:"A possible design inference.",decision:"Test the contrast.",avoid:"Do not copy lettering."}))}))]});
    assert.deepEqual(input.reviewedNotes,["private note"]);
    return Response.json(result(rows));
  };
  await assert.rejects(()=>researchMarket(cfg,scope,send));
  const findings=await researchMarket(cfg,scope,send);
  assert.deepEqual(await createDirections(cfg,{...base,scope,status:"creating",findings},["private note"],send),rows);
  assert.equal(count,4);
});

import {answerDirections,blocked} from "../src/lib/strategy";
import {refinedBrief} from "../src/lib/ava-refinement";
import {namingInputs} from "../src/lib/naming-state";
import {fromReport} from "../src/lib/naming-engine/brief";
import {fixture,founders} from "./naming-fixtures";

test("Interview-only choices use approved notes without authorizing market search or accepting browser copy", t=>{
  const network=t.mock.method(globalThis,"fetch",()=>{throw Error("Unexpected network call");});
  for(const founder of founders){
    const {memory,choices}=fixture(founder);
    const proposals=refinedBrief(memory)!.directions;
    const {refs}=namingInputs(memory);
    const answers=answerDirections(proposals,refs);
    assert.equal(answers?.length,3);
    assert.equal(answerDirections(proposals.slice(1),refs),undefined);
    assert.equal(answerDirections(proposals,[]),undefined);
    assert.equal(answerDirections(proposals.map(p=>({...p,title:"Duplicate"})),refs),undefined);
    assert.equal(answerDirections(proposals.map(p=>({...p,idea:"Contact me@example.com"})),refs),undefined);
    const input={action:"answers",revision:0,interview:12,directions:rows};
    assert.throws(()=>submitted(input,base));
    const study=submitted(input,base,answers);
    assert.equal(study.status,"review");
    assert.equal(study.run,undefined);
    assert.equal(study.scope,"");
    assert.equal(study.consentAt,undefined);
    assert.deepEqual(study.directions,answers);
    assert.ok(blocked(study));
    assert.throws(()=>submitted({...consent,revision:1},study));
    assert.throws(()=>submitted({...input,revision:1},study,answers));
    for(let i=0;i<3;i++){
      const selected=submitted({...input,revision:1,action:"choose",index:i},study);
      const direction=chosen(selected)!;
      assert.equal(blocked(selected),false);
      assert.ok(direction.startsWith(proposals[i].title+" · "+proposals[i].idea));
      const brief=fromReport({memory},{...choices,direction},base.interview);
      assert.equal(brief.direction,direction);
      assert.equal(JSON.stringify(brief.publicScope).includes(direction),false);
    }
  }
  assert.equal(network.mock.callCount(),0);
});

import {selectedPurpose,selectedStrategy,supportedPromises} from "../src/lib/strategy";

const brandRows=rows.map((r,i)=>({...r,
  vision:["Every child can discover new ways to play close to home.","Every family has room for play, even in a small flat.","Children can meet new friends through shared games."][i],
  mission:["We lend toys that children can try at their own pace.","We help parents rotate playthings without filling their homes.","We lend families games they can play together."][i]}));
test("Researched vision and mission follow the founder’s selection, stay out of production inputs and require valid evidence",async()=>{
  let calls=0;
  const send:typeof fetch=async(_url,init)=>{
    const body=JSON.parse(String(init?.body));calls++;
    assert.equal(body.tools,undefined);
    const shape=body.text.format.schema.properties.directions.items;
    assert.ok(shape.required.includes("vision")&&shape.required.includes("mission"));
    assert.ok(JSON.parse(body.input).reviewedNotes.includes("Offer · Direct · A toy library"));
    return Response.json(result(brandRows));
  };
  const options=await createDirections({apiKey:"local",model:"fixture",includePurpose:true},
    {...base,status:"creating",findings:{summary:"Toy lending",sources:[]}},["Offer · Direct · A toy library"],send);
  assert.deepEqual(options,brandRows);assert.equal(calls,1);
  const study:Study={...base,status:"review",directions:options};
  const first=advance(study,0,{action:"choose",index:2});
  assert.deepEqual(selectedPurpose(first),{vision:brandRows[2].vision,mission:brandRows[2].mission});
  assert.deepEqual(selectedStrategy(first),rows[2]);
  const reopened=advance(first,1,{action:"reopen"});
  assert.equal(selectedPurpose(reopened),undefined);
  assert.equal(selectedPurpose(advance(reopened,2,{action:"choose",index:1}))?.vision,brandRows[1].vision);
  assert.equal(selectedPurpose({...first,directions:rows}),undefined);
  for(const change of [{vision:""},{mission:brandRows[0].vision},{mission:brandRows[1].mission},{mission:"Visit https://foo.com now please"}])
    assert.throws(()=>directions(result([{...brandRows[0],...change},...brandRows.slice(1)]),true));
  assert.equal(supportedPromises({...brandRows[0],mission:"We guarantee delivery in 4 hours."},["Offer · Direct · A toy library"]),false);
});
test("Only an explicit new request retries a failed public test search",()=>{
  const old={...submitted(consent,base),status:"failed" as const,findings:{summary:"stale",sources:[]}};
  const request={...consent,revision:old.revision};
  assert.throws(()=>submitted({...request,consent:false},old,undefined,true));
  const next=submitted(request,old,undefined,true);
  assert.notEqual(next.run,old.run);assert.equal(next.findings,undefined);assert.equal(next.status,"research");
  assert.throws(()=>submitted(request,next,undefined,true));
  assert.throws(()=>submitted({...request,revision:next.revision},next,undefined,true));
});
