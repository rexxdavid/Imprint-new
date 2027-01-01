import test from "node:test";
import assert from "node:assert/strict";
import {createResearch,firecrawlRetryAfterMs,firecrawlSearch,registryRdap,studyVerified,type Cache,type Search,type ResearchScope,type FirecrawlClock} from "../src/lib/naming-engine/research";

const instant:FirecrawlClock={sleep:async()=>{}};

const publicScope:ResearchScope={
  subcategory:"packaged snacks",market:"Lagos, Nigeria",job:"quick comfort",price:"affordable",industry:"food",
};
const site=(title:string,description:string="",path="one")=>({title,description,url:"https://sample.example/"+path});
const signal=new AbortController().signal;
const none:Search=async()=>({status:"completed",results:[]});

test("Roundup articles surface only verbatim compact company leads from explicit lists",async()=>{
  const research=createResearch({search:async()=>({status:"completed",results:[
    site("Top 10 snack brands in Lagos","Popular brands include Folly Foods, Mince Mill and Sugar Plum."),
    site("Best companies","We visited two companies and enjoyed a warm meal.","second"),
    site("Official list","Brands include flour, cocoa, butter and sugar.","third"),
  ]})});
  const study=await research.market(publicScope);
  assert.deepEqual(study.competitors,["Folly Foods","Mince Mill","Sugar Plum"]);
});

test("Only public research terms are sent. Market sources and analogue queries use the actual price and emotional job",async()=>{
  const queries:string[]=[];
  const engine=createResearch({search:async q=>{
    queries.push(q);
    return {status:"completed",results:[
      site("Rivermill | Packaged snacks"),site("Riverfold — Market snacks","","two"),
      site("Best brands in Lagos","","three"),{url:"javascript:alert(1)",title:"Broken",description:""}]};
  }});
  const result=await engine.market({...publicScope,...{founder:"Private name",email:"hidden@example.net"}});
  assert.equal(result.status,"completed");
  assert.equal(queries.length,4);
  assert.ok(queries[0].includes("packaged snacks Lagos, Nigeria"));
  assert.ok(!queries.some(x=>/Private|@/.test(x)));
  const cross=result.queries.filter(x=>x.purpose==="analogue");
  assert.equal(cross.length,2);
  assert.notEqual(cross[0].query,cross[1].query);
  assert.ok(cross.every(x=>x.query.includes("affordable quick comfort")&&x.query.includes("brand identity case study")&&!x.query.includes("snacks")));
  assert.deepEqual(result.competitors,["Rivermill","Riverfold"]);
  assert.deepEqual(result.crowded,["riv…"]);
  assert.equal(result.references.length,3);
  assert.ok(result.references.every(x=>Date.parse(x.checkedAt)>0&&x.url.startsWith("https:")));
  await assert.rejects(engine.market({...publicScope,job:"https://client.example/"}));
  await assert.rejects(engine.market({...publicScope,market:"call +234 813 555 1234"}));
  assert.equal(queries.length,4);
});

const categoryOnly:ResearchScope={subcategory:"packaged snacks",market:"",job:"",price:""};

test("Category-only research uses the approved category without guessing place, price or job, including fallback",async()=>{
  const engine=createResearch({search:async q=>({status:"completed",results:[
    site("Rivermill | Packaged snacks","",encodeURIComponent(q))]})});
  const result=await engine.market(categoryOnly);
  assert.equal(studyVerified(result),true);
  assert.deepEqual(result.queries.map(q=>[q.purpose,q.query]),[
    ["category","packaged snacks competing brands"],["category","packaged snacks products companies"],
    ["analogue","hospitality brand identity case study"],["analogue","retail brand identity case study"],
  ]);
  const fallback=await createResearch({search:none}).market(categoryOnly);
  assert.equal(studyVerified(fallback),false);
  assert.deepEqual(fallback.queries.filter(q=>q.purpose==="category").slice(2).map(q=>q.query),
    ["packaged snacks brands","packaged snacks companies"]);
  assert.ok(fallback.queries.every(q=>q.purpose!=="market"&&!/  |^ | $|undefined|null/.test(q.query)));
  assert.equal(new Set(fallback.queries.map(q=>q.query)).size,fallback.queries.length);
  const local=await createResearch({search:none}).market({...categoryOnly,market:"Port Harcourt"});
  assert.equal(local.queries[1].purpose,"market");
  assert.equal(local.queries[1].query,"packaged snacks Port Harcourt products companies");
  const withJob=await createResearch({search:none}).market({...categoryOnly,job:"quick comfort",price:"affordable"});
  assert.equal(withJob.queries[1].query,"packaged snacks affordable quick comfort products companies");
});

test("No market replaces the local check with a metered, uncached exact-name search. Language does not pick a country",async()=>{
  const scope={...categoryOnly,language:"Yorùbá"};
  const visited:string[]=[];
  const engine=createResearch({
    cache:{get:async k=>{visited.push(k);return null;},set:async k=>{visited.push(k);}},
    rdap:async()=>({status:"unknown",url:null}),
    search:async q=>({status:"completed",results:q==='"Cedar"'?[site("Cedar","packaged snacks shop")]:[]}),
  });
  const [screen]=await engine.screen(scope,["Cedar"]);
  assert.deepEqual(screen.queries.map(q=>[q.purpose,q.query]),[
    ["name-category",'"Cedar" packaged snacks'],["name-exact",'"Cedar"'],["name-brand",'"Cedar" brand company'],
    ["meaning",'"Cedar" Yorùbá meaning slang dictionary'],
  ]);
  assert.equal(screen.conflict,"same_category");
  assert.deepEqual(visited,[]);
  assert.deepEqual(engine.usage,{searches:4,domains:4,cached:0});
  assert.deepEqual(screen.domains.map(d=>d.domain),["cedar.com","cedar.net","cedar.org","cedar.co"]);
  const [incomplete]=await createResearch({search:async q=>({status:q==='"Cedar"'?"failed":"completed",results:[]})})
    .screen(categoryOnly,["Cedar"]);
  assert.equal(incomplete.queries[3].query,'"Cedar" meaning slang dictionary');
  assert.equal(incomplete.status,"failed");
  assert.equal(incomplete.conflict,"unknown");
});

test("Only the exact empty string omits a public qualifier. Invalid scopes fail before research and screening",async()=>{
  const engine=createResearch({search:none,rdap:async()=>({status:"unknown",url:null})});
  for(const invalid of [{subcategory:""},{job:" "},{market:" "},{price:" "},{job:undefined},{market:null},
    {market:"test@example.org"},{job:"https://private.example"}]){
    const scope={...categoryOnly,...invalid} as ResearchScope;
    await assert.rejects(engine.market(scope),/invalid_public_keyword/);
    await assert.rejects(engine.screen(scope,["Cedar"]),/invalid_public_keyword/);
  }
  assert.deepEqual(engine.usage,{searches:0,domains:0,cached:0});
});

test("Coffee comparison queries stay in brand-adjacent sectors instead of logistics or apparel analogues",async()=>{
  const queries:string[]=[];
  const engine=createResearch({search:async q=>{
    queries.push(q);
    return {status:"completed",results:[site("Rivermill | Coffee","A Lagos coffee brand.",encodeURIComponent(q))]};
  }});
  const result=await engine.market({
    subcategory:"instant coffee",market:"Lagos",job:"Make coffee between shifts",price:"premium",industry:"beverages",
  });
  const cross=result.queries.filter(x=>x.purpose==="analogue");
  assert.equal(cross.length,2);
  assert.ok(cross.every(x=>x.query.includes("premium Make coffee between shifts")));
  assert.ok(cross.every(x=>!/\b(?:logistics|apparel)\b/i.test(x.query)));
  assert.ok(cross.some(x=>/\b(?:hospitality|retail|travel)\b/i.test(x.query)));
});

test("Only public market searches are cached. Expired, failed or malformed records cannot produce a false hit",async()=>{
  const items=new Map<string,string>();
  let time=Date.parse("2026-01-10T12:00:00.000Z");
  const cache:Cache={get:async k=>items.get(k)??null,set:async(k,v,ttl)=>{
    assert.match(k,/^[0-9a-f]{64}$/);assert.equal(ttl,864000);
    items.set(k,v);
  }};
  const engine=createResearch({cache,now:()=>time,search:async q=>({status:"completed",results:[site("Larkspur","",encodeURIComponent(q))]})});
  const a=await engine.market(publicScope);
  time+=86400000*9;
  assert.deepEqual(a,await engine.market(publicScope));
  assert.equal(engine.usage.cached,4);
  time+=86400000;
  await engine.market(publicScope);
  assert.equal(engine.usage.searches,8);
  await engine.screen(publicScope,["Mistle"]);
  assert.equal(items.size,4);
  for(const key of items.keys())items.set(key,"{}");
  const failed=await createResearch({cache,search:async()=>{throw Error("private failure");}}).market(publicScope);
  assert.equal(failed.status,"failed");
  assert.ok(!JSON.stringify(failed).includes("private failure"));
  assert.deepEqual([...items.values()],["{}","{}","{}","{}"]);
});

test("Candidate and meaning queries bypass shared reads and writes. Empty or failed studies are never published",async()=>{
  const visited:string[]=[];
  const studyCache:Cache={
    async get(_key,ticket){visited.push("get-"+ticket?.purpose);return null;},
    async set(_key,_value,_ttl,ticket){visited.push("set-"+ticket?.purpose);},
  };
  const testStudy=createResearch({cache:studyCache,search:none});
  await testStudy.screen(publicScope,["Pine"]);
  assert.equal(visited.length,0);
  await testStudy.market(publicScope);
  assert.ok(visited.includes("get-category")&&visited.includes("get-market"));
  assert.ok(visited.filter(s=>s==="get-analogue").length>=2);
  assert.ok(visited.length>4);
  visited.length=0;
  await createResearch({cache:studyCache,search:async()=>({status:"failed",results:[]})}).market(publicScope);
  assert.equal(visited.filter(s=>s.startsWith("set-")).length,0);
  const malformed:Cache={...studyCache,get:async()=>JSON.stringify({checkedAt:new Date().toISOString(),results:[]})};
  assert.equal((await createResearch({cache:malformed}).market(publicScope)).status,"unavailable");
});

test("Screen complete words with diacritics, category fit and explicit language. Failed or missing checks are not clean",async()=>{
  const samples=[
    ["Ṣíbí","Sibi","packaged snacks shop","same_category"],
    ["Nest","Nest Foods","a food company","adjacent"],
    ["Moss","Moss Travel","trains","unrelated"],
    ["Ami","Family","packaged snacks","no_obvious_match"],
    ["Leaf","Leaf","a brand","unrelated"],
  ];
  for(const [name,match,description,want] of samples){
    const service=createResearch({search:async q=>({status:"completed",results:q.includes("slang")?
      [site("Dictionary",match+" in context")]:[site(match,description)]})});
    const [screen]=await service.screen({...publicScope,language:"Yorùbá"},[name]);
    assert.equal(screen.conflict,want,name);
    assert.equal(screen.preliminary,true);
    assert.equal(screen.queries.length,4);
    assert.equal(screen.meaning,name==="Ami"?"no_obvious_match":"needs_review");
    assert.ok(screen.queries[3].query.includes("Yorùbá Lagos, Nigeria"));
    assert.ok(screen.domains.every(d=>d.status==="unknown"));
    if(name==="Ṣíbí") assert.deepEqual(screen.domains.map(d=>d.domain),["ṣíbí.com","ṣíbí.ng","ṣíbí.com.ng","ṣíbí.co"]);
  }
  for(const status of ["failed","unavailable"] as const){
    const [x]=await createResearch({search:async()=>({status,results:[]})}).screen(publicScope,["Mist"]);
    assert.equal(x.status,status);assert.equal(x.conflict,"unknown");assert.equal(x.meaning,"unknown");
    assert.doesNotMatch(x.queries[3].query,/Yorùbá|Igbo|undefined/);
  }
});

test("Per-run caps cover all queries and domains. Reject overflow and duplicates before spending, obey aborts",async()=>{
  const controller=new AbortController();
  const engine=createResearch({search:none,maxSearches:6,maxDomains:3,signal:controller.signal,
    rdap:async()=>({status:"unknown",url:null})});
  await assert.rejects(engine.screen(publicScope,Array.from({length:33},(_,i)=>"Test"+i)));
  await assert.rejects(engine.screen(publicScope,["Ṣíbí","Sibi"]));
  await assert.rejects(engine.screen(publicScope,["Cedar","user@example.com"]));
  assert.equal(engine.usage.searches,0);
  await engine.market(publicScope);
  const [screen]=await engine.screen(publicScope,["Cedar"]);
  assert.equal(screen.status,"unavailable");
  assert.equal(screen.conflict,"unknown");
  assert.deepEqual(engine.usage,{searches:6,domains:3,cached:0});
  controller.abort();
  await assert.rejects(engine.market(publicScope),{name:"AbortError"});
  await assert.rejects(engine.screen(publicScope,["Hills"]),{name:"AbortError"});
});

test("Unrelated product and media hits stay unrelated after a completed search",async()=>{
  const coffee:ResearchScope={subcategory:"coffee",market:"Ilorin, Nigeria",job:"quiet pause",price:"premium",industry:"beverages"};
  const classify=async(name:string,title:string,description:string)=>{
    const service=createResearch({search:async q=>({status:"completed",results:q.includes("slang")?
      [site("Dictionary",name+" in context")]:[site(title,description)]})});
    return (await service.screen(coffee,[name]))[0];
  };
  const unrelated:[string,string,string][]=[
    ["Porcelain Fold","Google Pixel Fold cases","Porcelain Fold protective cases for a Pixel phone"],
    ["Ease Note","EASE Note Shirt","Ease Note cotton shirt and clothing top"],
    ["Satin Current","Blue Satin Current","Blue Satin Current nail polish"],
    ["Satin Current","WHITE SATIN Current position","Satin Current sailing vessel"],
    ["Quiet Margin","Quiet Margin Press","Quiet Margin Press book publisher and newsletter"],
    ["Lumel","LUMEL CONCEPT Nigeria company profile","Lumel company profile for a Nigeria business"],
    ["Lumel","Lumel Studios & Gather Café","Lumel Studios and Gather Café"],
    ["Lumel","Lumel – Reservas y Gestión para Restaurantes","Reservas y Gestión para Restaurantes"],
  ];
  for(const [name,title,description] of unrelated){
    const row=await classify(name,title,description);
    assert.equal(row.conflict,"unrelated",title);
    assert.equal(row.status,"completed");
    assert.equal(row.queries[0].results[0].url,"https://sample.example/one");
  }
  const queries:string[]=[];
  await createResearch({search:async q=>{queries.push(q);return {status:"completed",results:[site("Amber Field","A sourcing example.",encodeURIComponent(q))]}}}).market(coffee);
  assert.equal(queries.filter(q=>q.includes("brand identity case study")).length,2);
  assert.ok(queries.filter(q=>q.includes("brand identity case study")).every(q=>!q.includes("coffee")));
});

test("Completed non-category hits stay unrelated, coffee-table compounds are not coffee brands, and clean English meaning pages do not block",async()=>{
  const coffee:ResearchScope={subcategory:"coffee",market:"Ilorin, Nigeria",job:"quiet pause",price:"premium",industry:"beverages"};
  const screen=async(name:string,hits:ReturnType<typeof site>[],meaning:ReturnType<typeof site>[]=hits)=>{
    const service=createResearch({search:async q=>({status:"completed",results:q.includes("slang")?meaning:hits})});
    return (await service.screen(coffee,[name]))[0];
  };
  const wellafo=await screen("Wellafo",[site("Wellafo WHOIS RDAP","Domain directory listing for wellafo.com")]);
  assert.equal(wellafo.conflict,"unrelated");
  assert.equal(wellafo.queries[0].results[0].title,"Wellafo WHOIS RDAP");
  const small=await screen("Small Ease",[
    site("Antony Gormley Small Ease auction","Christie's sale of the Small Ease sculpture"),
    site("Small Ease messenger bag","A waxed canvas messenger bag named Small Ease","bag"),
    site("Small Ease Mountain Project","Small Ease climbing route in Colorado","climb"),
  ]);
  assert.equal(small.conflict,"unrelated");
  assert.equal(small.queries[0].results.length,3);
  const inbox=await screen("Before Inbox",[site("TechCrunch","Gmail Inbox and the Before Inbox redesign notes")]);
  assert.equal(inbox.conflict,"unrelated");
  const stir=await screen("The Last Stir",[site("Fudge names","The Last Stir appears on a fudge name-generator listicle")]);
  assert.equal(stir.conflict,"unrelated");
  const linen=await screen("Desk Linen",[site("Table linen ideas","Desk Linen home-decor blogs and table-linen styling")]);
  assert.equal(linen.conflict,"unrelated");
  const table=await screen("Ìsinmi",[site("Isinmi Mini Coffee Table","Furniture listing for an Isinmi Mini Coffee Table")]);
  assert.notEqual(table.conflict,"same_category");
  assert.equal(table.conflict,"unrelated");
  const coffeeShop=await screen("Harbour Roast",[site("Harbour Roast","Harbour Roast coffee shop in Ilorin")]);
  assert.equal(coffeeShop.conflict,"same_category");
  const quiet=await screen("Quiet Win",[],[site("Quiet Win synonyms","Quiet Win appears on a synonym list of everyday phrases")]);
  assert.equal(quiet.meaning,"no_obvious_match");
  const idiom=await screen("Quiet Win",[],[site("Quiet Win","Quiet Win can mean a private victory")]);
  assert.equal(idiom.meaning,"no_obvious_match");
  const song=await screen("All Settled",[],[site("All Settled lyrics","All Settled song lyrics and a blog post about the phrase")]);
  assert.equal(song.meaning,"no_obvious_match");
  const editorial=await screen("Desk Kettle",[site("Desk Kettle essay","A quiet essay about a Desk Kettle and morning coffee")]);
  assert.equal(editorial.conflict,"unrelated");
  const rival=await screen("Desk Kettle",[site("Desk Kettle Coffee","Desk Kettle coffee shop and takeaway brand")]);
  assert.equal(rival.conflict,"same_category");
  const concerning=await screen("Quiet Win",[],[site("Quiet Win","Quiet Win has an offensive slang meaning")]);
  assert.equal(concerning.meaning,"harmful");
  const cultural=createResearch({search:async q=>({status:"completed",results:q.includes("slang")?
    [site("Quiet Win","Quiet Win appears on a synonym list")]:[]})});
  assert.equal((await cultural.screen({...coffee,language:"Yorùbá"},["Quiet Win"]))[0].meaning,"needs_review");
});

test("Adjacent use cannot hide a failed or unavailable query, and direct evidence still blocks a collision",async()=>{
  for(const status of ["failed","unavailable"] as const){
    const service=createResearch({search:async q=>q.includes("brand company")?{status,results:[]}:
      {status:"completed",results:[site("Gully","A food company")]}});
    const [row]=await service.screen(publicScope,["Gully"]);
    assert.equal(row.status,status);
    assert.equal(row.queries[2].status,status);
    assert.equal(row.conflict,"unknown");
  }
  const service=createResearch({search:async q=>({status:"completed",results:q.includes("slang")?
    [site("Gully","A packaged snacks brand in Lagos")]:[]})});
  const [row]=await service.screen(publicScope,["Gully"]);
  assert.equal(row.conflict,"same_category");
  assert.equal(row.meaning,"no_obvious_match");
});

test("Clear dictionary definitions reach the critic with their sources. Ambiguity, slang and spelling drift stay held",async()=>{
  const review=async(results:ReturnType<typeof site>[],language?:string,name="Cedar")=>{
    const service=createResearch({search:async()=>({status:"completed",results})});
    return (await service.screen({...publicScope,language},[name]))[0];
  };
  const tree=site("Cedar | Dictionary","Cedar is an evergreen tree.");
  const ordinary=await review([tree]);
  assert.equal(ordinary.meaning,"definition_found");
  assert.equal(ordinary.conflict,"no_obvious_match");
  assert.equal(ordinary.queries[3].results[0].url,tree.url);
  assert.equal((await review([site("Dictionary","In Yorùbá, Ọ̀nà means path.")],"Yorùbá","Ọ̀nà")).meaning,
    "definition_found");
  assert.equal((await review([site("Dictionary","In Yorùbá, Ona means path.")],"Yorùbá","Ọ̀nà")).meaning,
    "needs_review");
  assert.equal((await review([site("Ọ̀nà | Yorùbá Dictionary","Ona means path.")],"Yorùbá","Ọ̀nà")).meaning,
    "needs_review");
  assert.equal((await review([site("Cedar","Cedar means tree.")])).meaning,"definition_found");
  assert.equal((await review([tree],"Yorùbá")).meaning,"needs_review");
  assert.equal((await review([tree,site("Dictionary","Cedar in context","second")])).meaning,"definition_found");
  assert.equal((await review([tree,site("Dictionary","Cedar is an official brand.","second")])).meaning,"definition_found");
  assert.equal((await review([tree,site("Dictionary","Cedar can mean a tree.","second")])).meaning,"definition_found");
  for(const snippet of [
    "Cedar means an offensive insult.",
    "Cedar means a type of wood in slang.",
  ]){
    const hit=site("Dictionary",snippet,"second");
    assert.equal((await review([tree,hit])).meaning,snippet.includes("offensive")?"harmful":"needs_review",snippet);
  }
});

test("Firecrawl port sends the intended v2 web search only, protects credentials and rejects unusable responses",async()=>{
  let calls=0;
  const send:typeof fetch=async(url,init)=>{
    assert.equal(url,"https://api.firecrawl.dev/v2/search");
    assert.equal(init?.redirect,"error");assert.equal(init?.method,"POST");
    assert.equal(new Headers(init?.headers).get("Authorization"),"Bearer fixture-only");
    assert.deepEqual(JSON.parse(String(init?.body)),{query:"packaged snacks",limit:4,sources:["web"]});
    calls++;
    return Response.json({success:true,data:{web:[site("Quay")]}});
  };
  assert.equal((await firecrawlSearch(undefined,send)("packaged snacks",signal)).status,"unavailable");
  const output=await firecrawlSearch("fixture-only",send)("packaged snacks",signal);
  assert.equal(calls,1);
  assert.deepEqual(output,{status:"completed",results:[site("Quay")]});
  for(const response of [
    ()=>Response.json({success:false,data:{web:[]}}),
    ()=>Response.json({success:true,data:{web:[{url:"https://127.0.0.1/admin",title:"bad"}]}}),
    ()=>Response.json({success:true,data:{web:[]}}, {status:429,headers:{"retry-after":"60"}}),
    ()=>new Response("x".repeat(270000)),
  ]){
    const failed=await firecrawlSearch("fixture-only",async()=>response(),instant)("phrase",signal);
    assert.equal(failed.status,"failed");
    assert.deepEqual(failed.results,[]);
    assert.equal(typeof failed.error,"string");
    assert.ok(failed.error);
  }
});

test("Screening keeps the exact candidate name in every outbound query",async()=>{
  const sent:string[]=[];
  const engine=createResearch({search:async query=>{sent.push(query);return {status:"completed",results:[]};}});
  for(const name of ["Try 2","N2020","3M","5K Run","N7 Bikes","N26","7-Eleven","Studio 54","24 Seven","Ìlérí","O'Neil","N1"]){
    sent.length=0;
    const [screen]=await engine.screen(publicScope,[name]);
    assert.ok(sent.length>=1,name);
    assert.ok(sent.every(query=>query.includes(name)),name+" "+sent.join(" | "));
    assert.ok(sent.every(query=>!query.includes('""')),name);
    assert.notEqual(screen.status,"failed");
  }
});

test("RDAP follows a pinned IANA service only. Invalid 404, wrong domain, and redirects remain unknown",async()=>{
  const requests:string[]=[];
  const provider=registryRdap(async(url,init)=>{
    requests.push(String(url));
    assert.equal(init?.redirect,"error");
    if(String(url)==="https://data.iana.org/rdap/dns.json")
      return Response.json({services:[
        [["ng"],["https://rdap.nic.net.ng/"]],[["co"],["https://unverified.example/"]],
        [["com"],["https://rdap.verisign.com/com/v1/"]],
      ]});
    const name=String(url).split("/").at(-1);
    if(name==="mist.com")return Response.json({objectClassName:"domain",ldhName:"MIST.COM"});
    if(name==="mist.ng")return Response.json({errorCode:404},{status:404});
    if(name==="mist.com.ng")return new Response("not found",{status:404});
    if(name==="myst.com")return Response.redirect("https://other.example/");
    return Response.json({objectClassName:"domain",ldhName:"wrong-domain.example"});
  });
  assert.equal((await provider("mist.com",signal)).status,"taken");
  assert.equal((await provider("mist.ng",signal)).status,"not_found");
  assert.equal((await provider("mist.com.ng",signal)).status,"unknown");
  for(const domain of ["mist.co","myst.com","wrong.com","https://sample.example","one.ng/foo.com"])
    assert.equal((await provider(domain,signal)).status,"unknown");
  assert.equal(requests.length,6);
  assert.ok(requests.every(r=>!r.includes("unverified")&&!r.includes("/foo")));
});

test("A rate limit waits and retries Firecrawl. Query credentials cannot appear as sources. Unicode display names stay intact",async()=>{
  let network=0;
  const waits:number[]=[];
  const limited=firecrawlSearch("fixture-only",async()=>{
    network++;return Response.json({success:false},{status:429,headers:{"retry-after":"60"}});
  },{sleep:async ms=>{waits.push(ms);}});
  const exhausted=await limited("study",signal);
  assert.equal(exhausted.status,"failed");
  assert.equal(exhausted.error,"http_429");
  assert.equal(network,17);
  assert.equal(waits.length,16);
  assert.ok(waits.every(ms=>ms===60_000));
  const again=network;
  const later=await limited("again",signal);
  assert.equal(later.status,"failed");
  assert.equal(later.error,"http_429");
  assert.equal(network,again+17);
  const denied=firecrawlSearch("fixture-only",async()=>{
    network++;return Response.json({success:false},{status:401});
  });
  assert.equal((await denied("study",signal)).status,"failed");
  assert.equal((await denied("again",signal)).status,"unavailable");
  const leaked=firecrawlSearch("fixture-secret-key",async()=>{
    throw Error("Authorization Bearer fixture-secret-key failed");
  });
  const failed=await leaked("study",signal);
  assert.equal(failed.status,"failed");
  assert.ok(!JSON.stringify(failed).includes("fixture-secret-key"));
  const service=createResearch({search:async()=>({status:"completed",results:[site("Leak","", "a?token=hidden")]}),
    rdap:async()=>{throw Error("unexpected DNS query");}});
  const [screen]=await service.screen(publicScope,["朝日"]);
  assert.equal(screen.status,"failed");
  assert.equal(screen.conflict,"unknown");
  assert.ok(!JSON.stringify(screen).includes("hidden"));
  assert.equal(service.usage.domains,0);
  assert.deepEqual(screen.domains.map(d=>d.domain),["朝日.com","朝日.ng","朝日.com.ng","朝日.co"]);
  const [initials]=await createResearch({search:none}).screen(publicScope,["E.S."]);
  assert.equal(initials.name,"E.S.");
});

test("Coffee same_category ignores mid-sentence phrases, listicles and marketplace mug Brand fields",async()=>{
  const coffee:ResearchScope={subcategory:"coffee",market:"Ilorin, Nigeria",job:"quiet pause",price:"premium",industry:"beverages"};
  const classify=async(name:string,hit:{title:string;description:string;url:string})=>{
    const service=createResearch({search:async q=>({status:"completed",results:q.includes("slang")?
      [site("Dictionary",name+" in context")]:[hit]})});
    return (await service.screen(coffee,[name]))[0].conflict;
  };
  assert.notEqual(await classify("Before the Call",{
    title:"Before Duty Calls Coffee Company",
    description:"The barista smiles right before the call comes in at the coffee counter.",
    url:"https://sample.example/duty",
  }),"same_category");
  assert.notEqual(await classify("Before the Bridge",{
    title:"Coffee Shops in Ilorin",
    description:"A quiet table just before the bridge, with coffee and pastries.",
    url:"https://sample.example/shops",
  }),"same_category");
  assert.notEqual(await classify("Unmute",{
    title:"Unmute Yourself! Funny Coffee Mug",
    description:"Brand: Unmute. Novelty coffee mug gift for the office.",
    url:"https://www.amazon.com/unmute-mug",
  }),"same_category");
  assert.notEqual(await classify("Make Mine",{
    title:"Make Mine An Irish Coffee Mugs Gift",
    description:"Brand: Generic. Make Mine An Irish Coffee ceramic mug.",
    url:"https://www.amazon.com/make-mine-mug",
  }),"same_category");
  assert.equal(await classify("Headroom",{
    title:"Headroom Coffee",
    description:"Headroom Coffee is a specialty coffee shop in Ilorin.",
    url:"https://headroom.example/coffee",
  }),"same_category");
  assert.equal(await classify("Intermission",{
    title:"Intermission Coffee",
    description:"Intermission Coffee roasters and cafe.",
    url:"https://intermission.example/coffee",
  }),"same_category");
});

test("Firecrawl 429 waits for Retry-After, shares one cooldown across concurrent queries, then resumes",async()=>{
  const waits:number[]=[];
  let calls=0,limited=0;
  const search=firecrawlSearch("fixture-only",async(_url,init)=>{
    calls++;
    const query=JSON.parse(String(init?.body)).query as string;
    if(limited<2){
      limited++;
      return Response.json({success:false},{status:429,headers:{"retry-after":"12"}});
    }
    return Response.json({success:true,data:{web:[site("Quay",query)]}});
  },{sleep:async ms=>{waits.push(ms);await new Promise(resolve=>setTimeout(resolve,25));}});
  const [a,b]=await Promise.all([search("packaged snacks",signal),search("lagos snacks",signal)]);
  assert.equal(a.status,"completed");
  assert.equal(b.status,"completed");
  assert.deepEqual(waits,[60_000]);
  assert.ok(calls>=3);
  assert.equal(firecrawlRetryAfterMs(null),61_000);
  assert.equal(firecrawlRetryAfterMs("60"),60_000);
});

test("Firecrawl Retry-After shorter than 60 seconds still waits a full minute",()=>{
  assert.equal(firecrawlRetryAfterMs("5"),60_000);
  assert.equal(firecrawlRetryAfterMs("12"),60_000);
  assert.equal(firecrawlRetryAfterMs("0.001"),60_000);
  assert.equal(firecrawlRetryAfterMs("90"),90_000);
  const now=Date.parse("2027-01-01T00:00:00.000Z");
  assert.equal(firecrawlRetryAfterMs(new Date(now+5_000).toUTCString(),now),60_000);
  assert.equal(firecrawlRetryAfterMs(new Date(now+90_000).toUTCString(),now),90_000);
});

test("Firecrawl 402 fails fast without waiting or retrying remaining queries",async()=>{
  let network=0;
  const waits:number[]=[];
  const search=firecrawlSearch("fixture-only",async()=>{
    network++;
    return Response.json({success:false},{status:402});
  },{sleep:async ms=>{waits.push(ms);}});
  assert.equal((await search("study",signal)).status,"failed");
  assert.equal(network,1);
  assert.equal((await search("again",signal)).status,"failed");
  assert.equal(network,1);
  assert.deepEqual(waits,[]);
});

test("A Firecrawl rate-limit wait honours AbortSignal and does not start another request",async()=>{
  const controller=new AbortController();
  let network=0;
  const search=firecrawlSearch("fixture-only",async()=>{
    network++;
    return Response.json({success:false},{status:429});
  },{sleep:async(_ms,abort)=>{
    controller.abort();
    abort.throwIfAborted();
  }});
  await assert.rejects(search("study",controller.signal),{name:"AbortError"});
  await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(network,1);
});
