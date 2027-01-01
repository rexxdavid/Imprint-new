import {before} from "node:test";
import {mockProviderSettings} from "./provider-fixture";
before(async()=>{process.env.IMPRINT_OPENROUTER_API_KEY="fixture-router";process.env.FIRECRAWL_API_KEY="fixture-firecrawl";await mockProviderSettings("openrouter");});
import test from "node:test";
import assert from "node:assert/strict";
import {AVA_MODEL,initialMemory,ordinarySpeech,supervise,type AvaMemory} from "../src/lib/ava-supervisor";
import {restrictedUse} from "../src/lib/ava-publication";
import {refinedBrief} from "../src/lib/ava-refinement";
import {advance,chosen,createDirections,researchMarket,submitted,supportedPromises,type Study} from "../src/lib/strategy";
import {collectNotes,compareFromNotes,interviewQuestions,marketQuestions} from "../src/lib/strategy-questions";
import {hasProtectedTerm,publicQuery} from "../src/lib/strategy-topic";
import {blank,changeNaming,fresh,namingInputs} from "../src/lib/naming-state";
import {fromReport} from "../src/lib/naming-engine/brief";
import {gateNames} from "../src/lib/naming-engine/gates";
import {directedScene,withScene} from "../src/lib/naming-scene";
import type {NamingAction,NamingBrief} from "../src/lib/naming-types";
import {add} from "./naming-fixtures";

// Fictional transcripts and in-process replies only. No credentials,
// recording, external requests, database or spend are needed.
const complete=():AvaMemory=>({...initialMemory(),done:true,focus:"",question:""});
const cfg={apiKey:"offline-only",model:"fixture"};
const rows=["Start with the buyer","Show the process","Tell the story"].map((title,i)=>({
  title,idea:"Inspect seam "+i,example:"Repair an old tent "+i,difference:"Test approach "+i,
}));
const base:Study={interview:8,epoch:2,revision:1,status:"review",scope:"Tent repair Leeds",directions:rows};
const search=(hosts:string[]):typeof fetch=>async(url,init)=>{
 if(String(url)==="https://api.firecrawl.dev/v2/search")return Response.json({success:true,data:{web:hosts.map(host=>({url:"https://"+host+"/notes",title:host,description:"Repair shops offer evening collections."}))}});
 const input=JSON.parse(JSON.parse(String(init?.body)).input);
 return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({findings:input.sources.map((s:{id:number})=>({source:s.id,observed:"Evening collections are listed.",interpretation:"The timing may help workers.",decision:"Test an evening collection sign.",avoid:"Do not copy the reference mark."}))})}]}]});
};

test("AV01 and AV09 keep non-answers local while preserving a substantive mixed greeting",async t=>{
  const original=process.env;
  process.env={NODE_ENV:"test",IMPRINT_AVA_QA:"1",IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",
    IMPRINT_REALTIME_SEMANTIC:"1",IMPRINT_OPENROUTER_MODELS:AVA_MODEL,
    IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention",IMPRINT_OPENROUTER_API_KEY:"fictional-only"};
  t.after(()=>{process.env=original});
  const captured:string[]=[];
  t.mock.method(globalThis,"fetch",async (_url:unknown,init:RequestInit)=>{
    captured.push(String(init.body));
    return Response.json({model:AVA_MODEL,provider:"OpenAI",usage:{prompt_tokens:100,completion_tokens:60,cost:0.001},
      choices:[{finish_reason:"stop",message:{content:JSON.stringify({
        updates:[{field:"offer",quote:"I bind sheet music.",status:"confirmed"}],
        questions:[{field:"audience",question:"Who needs their music bound?"}],strategy:[]})}}]});
  });
  const initial=initialMemory();
  for(const mode of ["write","voice"] as const){
    const next=await supervise(initial,"Good evening, Ava!",mode);
    assert.equal(next.focus,initial.focus);
    assert.equal(next.question,initial.question);
    assert.deepEqual(next.turns[0].assessment,[]);
    assert.equal(ordinarySpeech(initial,"Good evening!"),false);
  }
  const privateAnswer="A family loss started the workshop. Do not publish this.";
  const held=await supervise({...initial,focus:"origin"},privateAnswer,"voice");
  assert.equal(held.turns[0].reviewRequired,true);
  assert.equal(held.coverage.find(r=>r.field==="origin")?.status,"declined");
  assert.equal(captured.length,0);
  const next=await supervise(held,"Hello. I bind sheet music.","write");
  assert.equal(captured.length,1);
  assert.doesNotMatch(captured[0],/family loss/i);
  assert.equal(next.coverage.find(r=>r.field==="offer")?.status,"confirmed");
});

test("AV09 a quote cannot shed restrictions elsewhere in a saved answer",()=>{
  const m=complete();
  add(m,"brand","confirmed","I restore furniture.");
  add(m,"origin","confirmed","A family loss started the workshop.");
  m.turns[1].answer+=" Please don’t publish this.";
  m.topUp=[{field:"founder",question:"How did it begin?",answer:"An illness inspired me. Keep this private."}];
  const before=structuredClone(m);
  assert.doesNotMatch(JSON.stringify(namingInputs(m)),/loss|illness/);
  assert.doesNotMatch(JSON.stringify(refinedBrief(m)),/loss|illness/);
  assert.match(JSON.stringify(namingInputs(m)),/furniture/);
  assert.deepEqual(m,before);
  assert.equal(restrictedUse("Please don’t use purple for the lettering."),false);
});

test("DS03 sparse evidence can become three grounded proposals without starting a search",()=>{
  const m=complete();
  add(m,"offer","confirmed","I bind music scores.");
  const evidence=namingInputs(m).evidence;
  const q=interviewQuestions(m,evidence)!;
  assert.deepEqual(q.map(x=>x.field),["audience","need","difference"]);
  const answers={audience:"Conservatory students",need:"Pages fall out at recitals",difference:"Flat opening binding"};
  for(const bad of [{...answers,offer:"Overwrite"},{...answers,need:""},{...answers,need:"Show my email x@y.org"}])
    assert.throws(()=>collectNotes(q,bad,true));
  const notes=collectNotes(q,answers,true);
  const options=compareFromNotes([...evidence,...notes])!;
  assert.equal(options.length,3);
  assert.equal(new Set(options.map(r=>r.title)).size,3);
  assert.ok(options.every(d=>Object.values(answers).some(value=>d.idea.includes(value))));
  assert.equal(m.topUp,undefined);
  m.coverage.find(r=>r.field==="audience")!.status="declined";
  assert.equal(interviewQuestions(m,evidence),undefined);
});

test("DS05 restrict the search to a separate reviewed service and market",async()=>{
  const m=complete();
  add(m,"brand","confirmed","Our supplier is Eastdell Printworks.");
  assert.equal(hasProtectedTerm("Eastdell Printworks repair Bath",m),true);
  assert.equal(hasProtectedTerm("eastdell printworks repair bath",m),true);
  assert.equal(hasProtectedTerm("Instrument repair Bath",m),false);
  assert.equal(publicQuery("Instrument repair","Bath"),"Instrument repair Bath");
  assert.equal(publicQuery("Instrument repair",""),"Instrument repair");
  assert.equal(publicQuery("Repair","x@y.org"),"");
  let calls=0;
  await assert.rejects(()=>researchMarket(cfg,"Docklane Canary Guild repair Bristol",async()=>{calls++;throw Error("unexpected")}));
  assert.equal(calls,0);
});

test("DS06 related subdomains count once including country-code suffixes",async()=>{
  for(const hosts of [["craft.porch.invalid","news.porch.invalid"],["shop.craft.co.uk","news.craft.co.uk"]]){
    await assert.rejects(()=>researchMarket(cfg,base.scope,search(hosts)));
  }
  const result=await researchMarket(cfg,base.scope,search(["shop.craft.co.uk","news.craft.co.uk","other.co.uk"]));
  assert.equal(result.sources.length,2);
});

test("DS07 market synthesis cannot add free service or an unsupported deadline",async()=>{
  const facts=["Offer · Direct · Repairs always take three days."];
  const findings=await researchMarket(cfg,base.scope,search(["one.example.com","two.example.org"]));
  for(const idea of ["Promise a free repair within an hour.","Repair in one hour.","Offer a free check."]){
    const directions=[{...rows[0],idea},...rows.slice(1)];
    await assert.rejects(()=>createDirections(cfg,{...base,status:"creating",findings},facts,async()=>
      Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({directions})}]}]})));
  }
  assert.ok(supportedPromises({...rows[0],idea:"Show the 3 day turnaround."},facts));
  assert.ok(!supportedPromises({...rows[0],idea:"Offer free service."},["Offer · Plan · We hope to offer free service."]));
});

test("DS08 reopening preserves the findings and requires an explicit new selection",()=>{
  const first=advance(base,1,{action:"choose",index:1});
  assert.throws(()=>advance(first,first.revision,{action:"choose",index:2}));
  assert.throws(()=>submitted({action:"reopen",interview:8,revision:1},first));
  const open=submitted({action:"reopen",interview:8,revision:first.revision},first);
  assert.equal(chosen(open),undefined);
  assert.equal(open.directions,first.directions);
  assert.equal(open.status,"review");
  assert.throws(()=>advance(open,open.revision,{action:"research",consent:true}));
  assert.match(chosen(advance(open,open.revision,{action:"choose",index:2}))!,/Tell the story/);
});

test("DS12 ask once about split buyer and user roles after research, allow a skip",()=>{
  const memory=complete();
  add(memory,"brand","confirmed","We run a community seed exchange.");
  const facts=namingInputs(memory).evidence;
  const summary="Teachers choose packs while parents collect them.";
  const questions=marketQuestions(summary,memory,facts);
  assert.deepEqual(questions.map(x=>x.field),["audience"]);
  assert.deepEqual(collectNotes(questions,{},false),[]);
  assert.deepEqual(collectNotes(questions,{audience:"Teachers collect and parents decide."},false),
    ["Customers · Note · Teachers collect and parents decide."]);
  assert.throws(()=>collectNotes(questions,{other:"Mislabelled"},false));
  assert.deepEqual(marketQuestions("The market is stable.",memory,facts),[]);
  add(memory,"audience","confirmed","Schools");
  assert.equal(marketQuestions(summary,memory,namingInputs(memory).evidence).length,1);
  assert.deepEqual(marketQuestions(summary,memory,["Customers · Direct · Teachers choose and parents collect"]),[]);
  memory.coverage.find(r=>r.field==="audience")!.status="declined";
  assert.deepEqual(marketQuestions(summary,memory,facts),[]);
});

test("NM02 preserve reviewed spelling rules within the approved evidence and scope",()=>{
  const memory={...complete(),startingFromScratch:true};
  add(memory,"brand","confirmed","We run a ceramics school.");
  add(memory,"ideas","confirmed","We are considering the name Mêlin.");
  memory.spellings=[{turn:2,heard:"Mêlin",value:"Mêlin",kind:"candidate"}];
  const action:Extract<NamingAction,{action:"start"}>={action:"start",approval:true,consent:true,
    include:[0,1],mode:"cultural",language:"French",preferences:{target:"service",styles:["Friendly"],freedom:"inspired",notes:""},
    scope:{...blank(),job:"Teach pottery",audience:"Adults",channels:"Studio",character:"Friendly",
      subcategory:"Ceramics",businessModel:"Classes",market:"York",price:"Affordable"}};
  const trial=(options:Partial<typeof action>)=>{
    const s=fresh();
    changeNaming(s,{...action,...options},memory,1,2,true);
    return fromReport({memory},s.pending!.choices,2).lockedSpellings;
  };
  assert.deepEqual(trial({}),["Mêlin"]);
  assert.deepEqual(trial({mode:"open",language:""}),["Mêlin"]);
  assert.deepEqual(trial({protectedSpellings:[]}),[]);
  assert.deepEqual(trial({include:[0]}),[]);
  assert.throws(()=>trial({protectedSpellings:["Alien"]}));
  memory.coverage.find(row=>row.field==="ideas")!.status="assumption";
  assert.deepEqual(namingInputs(memory).spellingOptions,[{value:"Mêlin",index:-1}]);
  assert.deepEqual(trial({include:[0]}),[]);
  assert.deepEqual(trial({include:[0],protectedSpellings:["Mêlin"]}),["Mêlin"]);
  memory.coverage.find(row=>row.field==="ideas")!.status="confirmed";
  assert.throws(()=>trial({include:[0],protectedSpellings:["Mêlin"]}));
  assert.ok(gateNames(["Melin"],{competitors:[],history:[],lockedSpellings:trial({})})[0].reasons.includes("changed_spelling"));
});

test("NM05 exclude both separated and joined words without arbitrary substring matches",()=>{
  for(const [name,blocked] of [["Harbor Fern",true],["HarborFern",true],["WildHarborFern",true],["Harborage",false]] as const){
    assert.equal(gateNames([name],{competitors:[],history:[],avoid:["Harbor"]})[0].reasons.includes("owner_exclusion"),blocked);
  }
});

const brief:NamingBrief={scope:{...blank(),subcategory:"Violin repair",job:"Restore a violin",market:"York"},
  mode:"open",language:"",evidence:["Offer · Direct · We repair violins for beginners."],sources:[]};
const scene={ref:"offer-0",subject:"Violin bridge",title:["Ready to","play again?"],moment:"A student tests her violin at the counter.",
  layers:[[["e","shadow",138,221,106,18]],[["r","ocean",30,160,210,52],["e","clay",110,120,55,69],["r","gold",111,37,15,112]],
    [["l","ink",112,34,111,172,4],["e","cream",78,190,8,8],["e","cream",113,190,8,8]],[["e","gold",224,45,19,19]]]};
test("NM09 a valid evidence reference alone cannot ground an unrelated illustration",()=>{
  assert.ok(directedScene(scene,brief)?.plan);
  assert.equal(directedScene({...scene,subject:"Marina sailboat",moment:"Two sailors ask for help at the dock."},brief),null);
  assert.equal(directedScene({...scene,subject:"Marina sailboat"},brief),null);
  assert.equal(directedScene({...scene,moment:"Two sailors ask for help at the dock."},brief),null);
  assert.equal(directedScene({...scene,ref:"missing"},brief),null);
});
test("NM10 only an actual illustration request uses up the attempt",async()=>{
  let asks=0,calls=0,saves=0;
  const model=withScene(brief,async job=>{
    calls++;
    if(job.system.includes("artRefs"))asks++;
    return {value:{scene,candidates:[]},costUSD:0};
  },()=>saves++);
  const signal=new AbortController().signal;
  for(const notes of ["x".repeat(28_001),"small","second refill"])await model({role:"generator",data:{notes},system:"Names"},signal);
  assert.equal(calls,3);
  assert.equal(asks,1);
  assert.equal(saves,1);
});

