import test from "node:test";
import assert from "node:assert/strict";
import {matchesLaunchMarket,withoutPublicPrices} from "../src/lib/naming-terms";
import {createResearch,firecrawlSearch,type ResearchScope} from "../src/lib/naming-engine/research";
import {gateNames} from "../src/lib/naming-engine/gates";
import {resetLocalDbForTests,sql} from "../src/lib/db";
import {estimateUsage,listUsageEvents,priceRules,savePriceRule,summarizeUsage,usageCsv,usageFetch,withUsageContext,type PriceRule} from "../src/lib/ai-usage";
import {createBudget} from "../src/lib/naming-engine/budget";
import {namingModel} from "../src/lib/naming-engine/model";
import {providerFixture} from "./naming-provider-fixture";
import {GET} from "../app/api/admin/costs/route";
import {loginAdmin,signAdminSession} from "../src/lib/auth";

const prices=[
  "N18,000","N18000","₦18,000","NGN 18000","N500","N500 to N900","N14.5k","18k","18k to 25k","18k–25k",
  "18k to 25k per box","500 per pack","from 1,500 to 2,000","Meals under N500","Order a cake for 18k to 25k",
  "USD 25 to 40","$25–$40","£12.50","EUR 15","BRL 125 to 150","GHS 200","KES 1500",
];
const kept=["3M","5K Run","N7 Bikes","N26","7-Eleven","Route N7","N1 highway","Vitamin B12","500 ml bottle","24-hour delivery"];
const names=["Try 2","N2020","3M","5K Run","N7 Bikes","N26","7-Eleven","Studio 54","24 Seven","Ìlérí","O'Neil","N1"];
const scope:ResearchScope={subcategory:"packaged snacks",market:"Lagos, Nigeria",job:"quick comfort",price:"affordable"};

test("Launch markets match without a country-name list",()=>{
  for(const [market,suggested] of [["Nigeria","Nigeria"],["Ghana","Ghana"],["Canada","Canada"],["South Africa","South Africa"],["UK","United Kingdom"],["USA","United States"],["US","United States"],["London, UK","London, United Kingdom"],["Port Harcourt, Nigeria","Port Harcourt"],["Port Harcourt","Port Harcourt, Nigeria"],["port harcourt","Port Harcourt"],["Lagos State","Lagos State"],["","Nigeria"]] as const)
    assert.equal(matchesLaunchMarket(market,suggested),true,market+" / "+suggested);
  for(const [market,suggested] of [["Ghana","Nigeria"],["Calabar","Port Harcourt"],["Abuja","Lagos"],["London, Canada","London, United Kingdom"],["Port Harcourt, Ghana","Port Harcourt, Nigeria"]] as const)
    assert.equal(matchesLaunchMarket(market,suggested),false,market+" / "+suggested);
});

test("Public research queries drop every brief price and keep product terms",async()=>{
  const invalidKeywords=new Set(["₦18,000","N14.5k","18k–25k","$25–$40","£12.50"]);
  for(const price of prices){
    assert.doesNotMatch(withoutPublicPrices(price),/\d/,price);
    const free=withoutPublicPrices("packaged snacks "+price);
    assert.doesNotMatch(free,/\d/,price);
    assert.doesNotMatch(free,/\b(?:under|for|from|per pack)\b/i,price);
    const sent:string[]=[];
    const task=createResearch({search:async query=>{sent.push(query);return {status:"completed",results:[]};}})
      .market({...scope,job:price.includes(" ")?price:"quick comfort",price});
    if(invalidKeywords.has(price)){
      await assert.rejects(task,/invalid_public_keyword/,price);
      assert.deepEqual(sent,[],price);
      continue;
    }
    const study=await task;
    assert.ok(sent.length>0,price);
    assert.deepEqual(study.queries.map(q=>q.query),sent,price);
    assert.doesNotMatch(sent.join(" "),/\d|Meals|Order a cake/i,price);
  }
  for(const term of kept)assert.equal(withoutPublicPrices(term),term);
});

test("Each gated name is screened with four real queries and never falsely cleared",async()=>{
  for(const name of names){
    assert.deepEqual(gateNames([name],{competitors:[],history:[],offer:"packaged snacks"})[0].reasons,[]);
    const sent:string[]=[];
    const [same]=await createResearch({search:async query=>{
      sent.push(query);
      return {status:"completed",results:query.includes('"'+name+'"')?[{title:name,description:name+" is a packaged snacks shop.",url:"https://sample.example/same"}]:[]};
    }}).screen(scope,[name]);
    assert.equal(sent.length,4,name);
    assert.ok(sent.every(query=>query.includes('"'+name+'"')),name+" "+sent.join(" | "));
    assert.ok(sent.every(query=>!query.includes('""')),name);
    assert.equal(same.conflict,"same_category",name);
    const [other]=await createResearch({search:async()=>({status:"completed",results:[{title:"Other Brand packaged snacks",description:"A packaged snacks shop.",url:"https://sample.example/other"}]})}).screen(scope,[name]);
    assert.notEqual(other.conflict,"same_category",name);
    const [failed]=await createResearch({search:async()=>({status:"failed",results:[]})}).screen(scope,[name]);
    assert.equal(failed.conflict,"unknown",name);
    const [partial]=await createResearch({search:async query=>({status:query.includes("slang")?"failed":"completed",results:[]})}).screen(scope,[name]);
    assert.equal(partial.conflict,"unknown",name);
  }
  const leaked:string[]=[];
  await createResearch({search:async query=>{leaked.push(query);return {status:"completed",results:[]};}})
    .market({...scope,price:"N2020"});
  assert.ok(leaked.every(query=>!query.includes("N2020")));
});

test("A numeric brand can lead a title, while a list, social mention or marketplace listing stays inconclusive",async()=>{
  const check=async(title:string,url="https://sample.example/shop")=>{
    const [row]=await createResearch({search:async()=>({status:"completed",results:[{
      title,url,description:"24 Seven is a Bakery in Port Harcourt offering quick breakfast",
    }]})}).screen({...scope,market:"Port Harcourt",subcategory:"Bakery"},["24 Seven"]);
    return row.conflict;
  };
  assert.equal(await check("24 Seven"),"same_category");
  assert.equal(await check("24 Seven | Bakery"),"same_category");
  assert.equal(await check("24 Seven Bakery"),"same_category");
  assert.notEqual(await check("24 Seven good bakery brands"),"same_category");
  assert.notEqual(await check("24. Seven bakeries"),"same_category");
  assert.notEqual(await check("24 Seven","https://www.instagram.com/shop"),"same_category");
  assert.notEqual(await check("24 Seven","https://www.etsy.com/shop"),"same_category");
});

test("Search status and metering agree on HTTP 200 errors without inventing a billed credit",async()=>{
  await resetLocalDbForTests();
  try{
    for(const [i,reply] of [{success:false,error:"unavailable"},{success:true,data:{}},
      {success:true,creditsUsed:3,data:{web:[{title:"bad link",url:"http://localhost"}]}},
      {success:true,data:{web:[]}}].entries()){
      const runId="search-envelope-"+i,ok=i===3;
      const result=await withUsageContext({engine:"naming",runId},()=>
        firecrawlSearch("fixture-only",async()=>Response.json(reply))("bakery",new AbortController().signal));
      assert.equal(result.status,ok?"completed":"failed");
      const events=(await listUsageEvents({})).filter(e=>e.runId===runId);
      assert.equal(events.length,1);
      assert.equal(summarizeUsage(events,[]).runs[0].status,ok?"succeeded":"failed");
      assert.equal(events[0].units.searchCredits,i===2?3:ok?1:undefined);
      assert.equal(events[0].usageKnown,i>=2);
    }
  }finally{await resetLocalDbForTests();}
});

const matrix:PriceRule[]=[
  {provider:"openai",model:"gpt-4.1",unit:"inputTokens",variant:"",per:1_000_000,usd:2},
  {provider:"openai",model:"gpt-4.1",unit:"outputTokens",variant:"",per:1_000_000,usd:8},
  {provider:"openai",model:"gpt-4.1",unit:"cachedInputTokens",variant:"",per:1_000_000,usd:0.5},
];
function cost(units:Parameters<typeof estimateUsage>[0]["units"],model="gpt-4.1",rules=matrix){
  return estimateUsage({provider:"openai",model,units,usageKnown:true,imageSize:""},rules).usd;
}

test("Receipt costs agree across the fixture matrix",async()=>{
  assert.equal(process.env.NODE_ENV,"production");
  await resetLocalDbForTests();
  for(const rule of matrix)await savePriceRule(rule,"matrix");
  const priced=(units:Parameters<typeof estimateUsage>[0]["units"],model="gpt-4.1")=>priceRules().then(rules=>estimateUsage({provider:"openai",model,units,usageKnown:true,imageSize:""},rules).usd);
  assert.equal(await priced({inputTokens:1000,outputTokens:100}),0.0028);
  await savePriceRule({provider:"openai",model:"gpt-4.1-2025-04-14",unit:"inputTokens",variant:"",per:1_000_000,usd:4},"matrix");
  assert.equal(await priced({inputTokens:1000,outputTokens:100},"gpt-4.1-2025-04-14"),0.0048);
  await savePriceRule({provider:"openai",model:"gpt-4.1-2025-04-14",unit:"outputTokens",variant:"",per:1_000_000,usd:16},"matrix");
  assert.equal(await priced({inputTokens:1000,outputTokens:100},"gpt-4.1-2025-04-14"),0.0056);
  await sql("delete from imprint_usage_prices where model='gpt-4.1-2025-04-14'");
  assert.equal(await priced({inputTokens:2000,cachedInputTokens:1024,outputTokens:100}),0.003264);
  await savePriceRule({provider:"openai",model:"gpt-4.1-2025-04-14",unit:"inputTokens",variant:"",per:1_000_000,usd:4},"matrix");
  await savePriceRule({provider:"openai",model:"gpt-4.1-2025-04-14",unit:"outputTokens",variant:"",per:1_000_000,usd:16},"matrix");
  assert.equal(await priced({inputTokens:2000,cachedInputTokens:1024,outputTokens:100},"gpt-4.1-2025-04-14"),0.006016);
  assert.equal(await priced({inputTokens:2000,cachedInputTokens:0,outputTokens:100}),0.0048);
  assert.equal(await priced({inputTokens:2000,cachedInputTokens:2000,outputTokens:100}),0.0018);
  const noCache=matrix.filter(rule=>rule.unit!=="cachedInputTokens");
  assert.equal(cost({inputTokens:2000,cachedInputTokens:1024,outputTokens:100},"gpt-4.1",noCache),0.0048);
  assert.equal(await priced({inputTokens:1000,outputTokens:100},"unknown-model"),null);
  assert.equal(estimateUsage({provider:"openai",model:"gpt-4.1",units:{},usageKnown:false,imageSize:""},matrix).usd,null);

  const reply=(usage:Record<string,unknown>,model="gpt-4.1")=>Response.json({model,usage,choices:[{finish_reason:"stop",message:{content:'{"ok":true}'}}]});
  const budget=createBudget(async()=>reply({prompt_tokens:2000,completion_tokens:100,prompt_tokens_details:{cached_tokens:1024}},"gpt-4.1-2025-04-14"));
  assert.ok(await budget.reserve("model",10));
  await budget.modelSend("https://api.openai.com/v1/chat/completions",{method:"POST",body:"{}"});
  assert.equal(budget.usage.modelUSD,0.006016);

  process.env.IMPRINT_ADMIN_KEY="cost-matrix-local-test-key-long";
  const login=await loginAdmin(process.env.IMPRINT_ADMIN_KEY);assert.ok(login.ok);if(!login.ok)return;
  const cookie="imprint_admin="+encodeURIComponent(signAdminSession(login.token));
  await sql("insert into sessions(id,resume_token_hash) values('matrix-founder','matrix-token')");
  await withUsageContext({sessionId:"matrix-founder",runId:"matrix-run",brandName:"Folio",engine:"naming"},async()=>{
    await usageFetch({provider:"openai",model:"gpt-4.1",step:"name-generation"},async()=>reply({prompt_tokens:2000,completion_tokens:100,prompt_tokens_details:{cached_tokens:1024}},"gpt-4.1-2025-04-14"))("https://api.openai.com/v1/chat/completions");
  });
  const events=await listUsageEvents({sessionId:"matrix-founder"});
  assert.equal(estimateUsage(events[0],await priceRules()).usd,0.006016);
  const admin=await (await GET(new Request("https://imprint.studio/api/admin/costs?session=matrix-founder",{headers:{cookie,"sec-fetch-site":"same-origin"}}))).json();
  assert.equal(admin.events[0].estimate.usd,0.006016);
  Object.assign(process.env,{IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_REALTIME_SEMANTIC:"1",IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",OPENAI_API_KEY:"openai-fixture-key"});
  const job=namingModel({resolve:providerFixture("openai","gpt-4.1","openai-fixture-key"),send:async()=>reply({prompt_tokens:2000,completion_tokens:100,prompt_tokens_details:{cached_tokens:1024}},"gpt-4.1-2025-04-14")});
  const result=await job({role:"director",system:"Judge a name.",data:{name:"Test"}},new AbortController().signal);
  assert.equal(result.costUSD,0.006016);
  assert.equal(admin.sessions[0].estimatedUsd,0.006016);
  const explicit=createBudget(async()=>reply({prompt_tokens:10,completion_tokens:10,cost:0.42}));
  assert.ok(await explicit.reserve("model",10));
  await explicit.modelSend("https://api.openai.com/v1/chat/completions",{method:"POST",body:"{}"});
  assert.equal(explicit.usage.modelUSD,0.42);
});

test("Persisted Firecrawl operations keep independent failures and retries apart",async()=>{
  assert.equal(process.env.NODE_ENV,"production");
  await resetLocalDbForTests();
  await sql("insert into sessions(id,resume_token_hash) values('search-founder','search-token')");
  let calls=0;
  const search=firecrawlSearch("fixture-only",async(_url,init)=>{
    calls++;
    const query=JSON.parse(String(init?.body)).query as string;
    if(query.startsWith("first"))return new Response("no",{status:400});
    return Response.json({success:true,data:{web:[]}});
  },{sleep:async()=>{}});
  await withUsageContext({sessionId:"search-founder",runId:"search-run",brandName:"Folio",engine:"naming"},async()=>{
    await search("first snacks",new AbortController().signal);
    await search("second snacks",new AbortController().signal);
    await search("third snacks",new AbortController().signal);
  });
  const events=await listUsageEvents({sessionId:"search-founder"});
  assert.ok(events.every(event=>event.imageSize===""));
  assert.equal(new Set(events.map(event=>event.operation)).size,3);
  const groups=summarizeUsage(events,await priceRules());
  assert.notEqual(groups.runs[0].status,"succeeded");
  assert.equal(groups.sessions[0].failures,1);
  const csv=usageCsv(events,[]);
  assert.doesNotMatch(csv,/op\./);
  assert.ok(groups.engines.length&&groups.days.length&&groups.months.length);

  let rate=0;
  const retry=firecrawlSearch("fixture-only",async()=>{
    rate++;
    if(rate===1)return new Response("slow",{status:429,headers:{"retry-after":"60"}});
    return Response.json({success:true,data:{web:[]}});
  },{sleep:async()=>{}});
  await withUsageContext({sessionId:"search-founder",runId:"retry-run",brandName:"Folio",engine:"naming"},async()=>{
    await retry("retry snacks",new AbortController().signal);
  });
  const retried=(await listUsageEvents({sessionId:"search-founder"})).filter(event=>event.runId==="retry-run");
  assert.equal(new Set(retried.map(event=>event.operation)).size,1);
  assert.ok(retried.some(event=>event.status==="failed")&&retried.some(event=>event.status==="succeeded"));
  assert.equal(summarizeUsage(retried,[]).runs[0].status,"succeeded");
  assert.equal(summarizeUsage(retried,[]).sessions[0].status,"partial");
});
