import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import sharp from "sharp";
import {createStudioDirector,type DirectorConfig,type DirectorIO,type StudioBrief} from "../src/lib/studio-live/studio-director";
import type {Asset,StudioState} from "../src/lib/studio-live/studio-flow";
import {withAISettings,type AISelection,type AIRole} from "../src/lib/ai-provider";
import {defaultAISettings} from "../src/lib/ai-settings";
import {withUsageContext,estimateUsage,type UsageEvent} from "../src/lib/ai-usage";
import {DEVICE_FREE_ARTWORK_INSTRUCTION} from "../src/lib/artwork-guards";

const hash=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");
const picture=(n:number)=>sharp(Buffer.from('<svg width="1536" height="1024"><rect width="1536" height="1024" fill="#e2c5a0"/><rect x="'+(100+n*20)+'" y="150" width="740" height="580" fill="#373332"/></svg>')).png().toBuffer();
const selected:AISelection={provider:"openrouter",model:"openai/gpt-5.4",key:"test-admin-selected-key",
  baseUrl:"https://openrouter.ai/api/v1",headers:{authorization:"Bearer test-admin-selected-key","content-type":"application/json"},settingsRevision:4};
const roles:Partial<Record<AIRole,string>>={image:"openai/gpt-image-2.6-flare",vision:"openai/gpt-4.1",copy:"openai/gpt-4.1"};
const configuration:DirectorConfig={enabled:true,apiKey:selected.key,textModel:selected.model,imageModel:roles.image!,quality:"high",
  providerSelection:selected,resolveProvider:async role=>({...selected,model:roles[role]??selected.model}),firecrawlKey:"test-firecrawl-key"};
const reply=(value:unknown)=>Response.json({status:"completed",usage:{input_tokens:12,output_tokens:8},output:[
  {type:"message",role:"assistant",content:[{type:"output_text",text:JSON.stringify(value)}]}]});
const safeReport={inspected:true,devices:{phone:false,laptop:false,tablet:false,screen_frame:false},visibleText:["A promise, kept daily."]};
const narrative="On the way home, a visitor spots a familiar face at the counter. That small welcome makes the trip worth taking.";
const concepts=[1,2,3].map(n=>({title:"Encounter "+n,purpose:"Recognise the daily gesture "+n,scene:"A hand at the counter "+n}));
async function fixture(){
  const files=new Map<string,Uint8Array>(),events=new Map<string,UsageEvent>(),calls:{url:string;body:Record<string,unknown>}[]=[];
  const save=async(_:string,bytes:Uint8Array):Promise<Asset>=>{const id=hash(bytes);files.set(id,bytes);return {id,digest:id};};
  const logo=await save("logo",await picture(0)),board=await save("board",await picture(4));
  const lock={sessionId:"unit-session",projectId:"unit-project",identityDigest:"a".repeat(64),coreDigest:"b".repeat(64)};
  const brief:StudioBrief={lock,name:"Ìlérí",logo,story:JSON.stringify({narrative}),identity:"{}",core:"A familiar gesture.",publicTopic:"Body care Lagos"};
  const research=await save("research",Buffer.from(JSON.stringify({scope:"applications",lock,logo,references:[],selected:board,plan:{concepts,media:[]}})));
  const source={lock,boardId:"chosen",boardDigest:board.digest};
  const state:StudioState={lock,revision:3,stage:"applications",selectedBoardId:"chosen",changes:[],
    boards:[{id:"chosen",lock,asset:board,title:"The daily gesture",story:"A familiar counter.",pixelDigest:board.digest}],plan:{...source,research,media:[]}};
  let images=0;
  const io:DirectorIO={read:async a=>files.get(a.id)!,save,reserve:async()=>true,readText:async()=>"",
    usageSink:async event=>{events.set(event.id,event);},fetch:async(url,init)=>{
      const body=JSON.parse(String(init?.body));calls.push({url:String(url),body});
      if(String(url).endsWith("/images"))return Response.json({data:[{b64_json:(await picture(++images)).toString("base64")}],usage:{input_tokens:20,output_tokens:10}});
      return reply(safeReport);
    }};
  return {brief,state,io,calls,events};
}

test("PR92: Studio uses the selected provider and role models for every image and visual check",async()=>{
  const f=await fixture();
  const result=await withUsageContext({engine:"studio",sessionId:f.brief.lock.sessionId,runId:f.brief.lock.identityDigest,brandName:f.brief.name},
    ()=>createStudioDirector(configuration,f.io).applications(f.brief,f.state));
  assert.equal(result.length,3);
  assert.equal(f.calls.length,6);
  assert.ok(f.calls.every(call=>call.url.startsWith(selected.baseUrl)));
  for(const call of f.calls){
    assert.deepEqual(call.body.provider,call.url.endsWith("/images")?{allow_fallbacks:false,data_collection:"deny",zdr:false}:{allow_fallbacks:false});
    assert.equal(call.body.model,call.url.endsWith("/images")?roles.image:roles.vision);
    if(call.url.endsWith("/images"))assert.ok(String(call.body.prompt).includes(DEVICE_FREE_ARTWORK_INSTRUCTION));
  }
  const metered=[...f.events.values()].filter(event=>event.provider==="openrouter");
  assert.equal(metered.length,6,"exactly one usage event per HTTP attempt");
  assert.ok(metered.every(event=>event.sessionId===f.brief.lock.sessionId&&event.runId===f.brief.lock.identityDigest&&event.status==="succeeded"));
  assert.equal(metered.filter(event=>event.units.images===1).length,3);
  for(const event of metered.filter(event=>event.units.images===1)){
    assert.equal(event.imageSize,"1536x1024:high");
    const rates=[{provider:event.provider,model:event.model,unit:"images" as const,variant:"1536x1024:high",per:1,usd:0.25},
      {provider:event.provider,model:event.model,unit:"inputTokens" as const,variant:"",per:1_000_000,usd:5},
      {provider:event.provider,model:event.model,unit:"outputImageTokens" as const,variant:"",per:1_000_000,usd:30}];
    assert.equal(estimateUsage(event,rates).usd,0.25,"an approved flat variant replaces token pricing, never adds to it");
    assert.equal(estimateUsage(event,rates.slice(1)).usd,0.0004,"without an admin flat variant, measured token pricing remains the default");
  }
});

test("PR92: a selected provider failure is explicit and cannot silently dispatch to OpenAI",async()=>{
  const f=await fixture();let calls=0;
  f.io.fetch=async url=>{calls++;assert.ok(String(url).startsWith(selected.baseUrl));return Response.json({error:{message:"unauthorised"}},{status:401});};
  await assert.rejects(createStudioDirector(configuration,f.io).applications(f.brief,f.state),/ai_provider_http_error/);
  assert.equal(calls,1);
  assert.equal([...f.events.values()].filter(event=>event.provider==="openrouter"&&event.status==="failed").length,1);
});

test("PR92: direct workers cannot use legacy keys/models to bypass admin provider selection",async()=>{
  const saved=Object.fromEntries(["IMPRINT_AVA_CLIENT_KEY","IMPRINT_OPENROUTER_API_KEY","OPENAI_API_KEY"].map(key=>[key,process.env[key]]));
  const settings={...defaultAISettings(),activeProvider:"openrouter" as const};
  const legacy:DirectorConfig={enabled:true,apiKey:"sk-"+"0".repeat(24),textModel:"legacy-model",imageModel:"gpt-image-2.6-flare",quality:"high"};
  try{
    process.env.IMPRINT_AVA_CLIENT_KEY="unit-admin-key";process.env.OPENAI_API_KEY="unit-other-provider-key";
    const f=await fixture();
    await withAISettings(settings,()=>createStudioDirector(legacy,f.io).applications(f.brief,f.state));
    assert.equal(f.calls.length,6);assert.ok(f.calls.every(call=>call.url.startsWith(selected.baseUrl)));
    assert.ok(f.calls.every(call=>call.body.model!=="legacy-model"));
    delete process.env.IMPRINT_AVA_CLIENT_KEY;delete process.env.IMPRINT_OPENROUTER_API_KEY;
    const missing=await fixture();
    await assert.rejects(withAISettings(settings,()=>createStudioDirector(legacy,missing.io).applications(missing.brief,missing.state)),/ai_provider_key_missing/);
    assert.equal(missing.calls.length,0,"another provider's key cannot authorize a fallback");
    const noSearch=await fixture();
    await assert.rejects(createStudioDirector(legacy,noSearch.io).boards(noSearch.brief),/firecrawl_key_missing/);
    assert.equal(noSearch.calls.length,0,"raw config must not fall back to native model search");
    let reserved=0;
    const replay=await fixture();replay.io.reserve=async()=>{reserved++;return true;};
    await assert.rejects(createStudioDirector({...legacy,replayOnly:true},replay.io).applications(replay.brief,replay.state),/studio_offline_receipt_missing/);
    assert.equal(reserved,0);assert.equal(replay.calls.length,0,"a historical receipt miss can never reopen generation");
  }finally{for(const[key,value]of Object.entries(saved))if(value===undefined)delete process.env[key];else process.env[key]=value;}
});

const direction={opening:"There’s a place by the window.",media:[],developedCore:{elements:["none"],idea:"The approved identity carries the story."},
  concepts:concepts.map((concept,index)=>({...concept,feeling:"It feels familiar.",art:{
    evidence:"a familiar face at the counter",signature:"Light catches the edge of the counter.",
    composition:["Follow the queue into a tight cut.","Open with the wood grain, then pull back.","Read the shop reflected in the window."][index],
    light:"Soft side light",headline:"A seat by the door",support:"Take the long way home.",
    moments:[{view:"context",job:"Find the place",subject:["Street corner","A counter at dusk","A table by the window"][index],cue:"A lit edge"},
      {view:"action",job:"See the exchange",subject:"A returning visitor",cue:"A face turns into the light"},
      {view:"detail",job:"Remember the visit",subject:"Fingers on the counter",cue:"A bright strip across the hand"}],
    channel:"Walk-in visits are the point of contact.",posts:[]}}))};

test("PR92: Studio research is Firecrawl only, waits for a rate window, and records each real attempt once",async()=>{
  const f=await fixture(),waits:number[]=[],urls:string[]=[];let searchCalls=0,images=0,planning=0;
  f.io.searchClock={sleep:async ms=>{waits.push(ms);}};
  f.io.fetch=async(url,init)=>{
    urls.push(String(url));const body=JSON.parse(String(init?.body));
    if(String(url)==="https://api.firecrawl.dev/v2/search"){
      searchCalls++;
      if(searchCalls===1)return Response.json({error:"rate limit"},{status:429,headers:{"retry-after":"60"}});
      assert.doesNotMatch(body.query,/Ìlérí|familiar face/);
      return Response.json({success:true,creditsUsed:1,data:{web:[
        {url:"https://studio.example/body-care",title:"Body care design in Lagos",description:"A studio uses material contrast to connect its packaging with retail."},
        {url:"https://design.example/body-care",title:"Body care in Lagos",description:"Large lettering connects the shop counter to its street-facing campaign."}
      ]}});
    }
    if(String(url)===selected.baseUrl+"/images")return Response.json({data:[{b64_json:(await picture(++images)).toString("base64")}]});
    assert.equal(String(url),selected.baseUrl+"/responses");
    assert.equal(body.tools,undefined,"no provider-native search fallback");
    if(body.text?.format?.name==="artwork_inspection")return reply(safeReport);
    planning++;
    return reply(direction);
  };
  const b={...f.brief,availableElements:[{id:"none" as const,title:"No supporting graphics",detail:"The approved identity carries the story."}]};
  const result=await withUsageContext({engine:"core",runId:"core-test",sessionId:b.lock.sessionId},()=>createStudioDirector(configuration,f.io).prepareCore(b));
  assert.deepEqual(result.developedCore.elements,["none"]);
  assert.deepEqual(waits,[60_000]);
  assert.equal(urls.length,4);
  const searches=[...f.events.values()].filter(event=>event.provider==="firecrawl");
  assert.equal(searches.length,3);
  assert.deepEqual(searches.map(event=>event.attempt),[1,2,1]);
  assert.deepEqual(searches.map(event=>event.status),["failed","succeeded","succeeded"]);
  assert.ok(searches.every(event=>event.engine==="core"));
  const boards=await createStudioDirector(configuration,f.io).boards({...b,core:result.developedCore.idea,
    approvedContext:b.core,developedCore:result.developedCore},result.research);
  assert.equal(boards.boards.length,3);
  assert.equal(searchCalls,3,"approved Core reuses its research");
  assert.equal(planning,1,"approved Core reuses the planned board directions without another model call");
  const absent=await fixture();let sent=0;absent.io.fetch=async()=>{sent++;throw Error("must not dispatch");};
  await assert.rejects(createStudioDirector({...configuration,firecrawlKey:undefined},absent.io).prepareCore({...b,logo:absent.brief.logo}),/firecrawl_key_missing/);
  assert.equal(sent,0);
});
