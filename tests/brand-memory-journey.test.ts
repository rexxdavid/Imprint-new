import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import {POST} from "../app/api/[...path]/route";
import type {MemoryItem} from "../src/lib/brand-memory";
import {brandMemoryContext,planResearch,rankedResearch,recallBrandMemory} from "../src/lib/brand-memory";
import {handleStrategy} from "../src/lib/strategy-service";
import {readStrategy} from "../src/lib/strategy-store";
import {handleAva} from "../src/lib/ava-api";
import {resetLocalDbForTests,sql,transaction} from "../src/lib/db";
import {sha256} from "../src/lib/http";
import {handleIdentityApi} from "../src/lib/identity-engine/identity-api";
import type {LogoBrief} from "../src/lib/identity-engine/logo-contract";
import {handleClientLogo} from "../src/lib/identity-engine/logo-test-api";
import {loadClientLogoProject} from "../src/lib/identity-engine/logo-project";
import {proofSvg} from "../src/lib/identity-engine/production-formats";
import {createIdentityStore} from "../src/lib/identity-engine/store";
import {handleNaming} from "../src/lib/naming-api";
import {blank} from "../src/lib/naming-state";
import type {NamingView} from "../src/lib/naming-types";
import {createSession} from "../src/lib/sessions";
import {advanceStudio as recordStudioStep,briefPointer,readSharedBrief,studioBrief} from "../src/lib/shared-brief-store";
import {ensureStudioAccess} from "../src/lib/studio-live/access";
import {produce,type JobIO} from "../src/lib/studio-live/jobs";
import {approvedProject,coreApproved,type Project,type RunData} from "../src/lib/studio-live/project";
import {apply,handleStudio} from "../src/lib/studio-live/service";
import {advanceStudio,openStudio} from "../src/lib/studio-live/studio-flow";
import {checkedArtwork} from "./helpers/artwork-inspection";
import {clientTestingEnv} from "./helpers/client-testing";
import {generatorBuckets,namingSamples} from "./naming-fixtures";

const founders=[
  {name:"Ìlérí",category:"Skincare",market:"Port Harcourt",later:"Calabar",heroes:["Body oil","shea-baobab balm"],
    audience:"Women with dry skin",difference:"We wrap amber glass in raw linen.",signal:"raw linen",
    story:"A familiar gesture of care passes from hand to hand.",avoid:"Glow",foreign:/Dawnfold|Abuja|sunrise stripe|drip bags/i,
    paper:"#F8F7F6",ink:"#1D1916",canvas:"Porcelain",colour:"Graphite",display:"Fraunces",body:"Atkinson Hyperlegible"},
  {name:"Dawnfold",category:"Coffee",market:"Abuja",later:"Jos",heroes:["Whole beans","drip bags"],
    audience:"Commuters who want coffee without a machine",difference:"A sunrise stripe marks each roast level.",signal:"sunrise stripe",
    story:"Two sisters brewed a cup before the first bus.",avoid:"Buzz",foreign:/Ìlérí|Port Harcourt|raw linen|body oil/i,
    // Select a different pair from scripts/dawnfold/selection.js to make accidental crossover observable.
    paper:"#FFF3D8",ink:"#392317",canvas:"Parchment",colour:"Roast",display:"Instrument Sans",body:"Newsreader"}
];
type Founder=typeof founders[number];
type Client={id:string;token:string;brand:Founder};
const request=(token:string,path:string,post?:object)=>new Request("https://example.invalid/api/"+path,{
  method:post?"POST":"GET",headers:{"sec-fetch-site":"same-origin","content-type":"application/json",authorization:"Bearer "+token},
  body:post?JSON.stringify(post):undefined});
async function checked(response:Response,step:string){
  const value=await response.json();
  assert.equal(response.status,200,step+" "+JSON.stringify(value).slice(0,450));
  return value;
}
const visitor={trusted:true,id:"offline-founder"};
const fact=(field:string,quote:string,intent="other",value="")=>({field,quote,intent,value,status:"confirmed"});

// All external transports stop at this boundary. The interview, Naming queue,
// research records, signed handoffs and local production pipeline remain real.
const observations=[
  "A lettering study compares logo shape and wordmark legibility.",
  "A palette uses colour contrast and type hierarchy to distinguish sizes.",
  "Retail packaging, campaign photography and social applications share one material."
];
function directionReply(brand:Founder){
  const titles=brand.category==="Skincare"?["The first touch","Hand to hand","Drop, dab, done"]:["Before the bus","First light","Two ways to brew"];
  return {directions:titles.map((title,i)=>({title,idea:brand.category+" through "+title,
    example:title+" — "+brand.story,difference:title+" — "+brand.difference,
    vision:"Make room in the morning for "+title+".",mission:"Bring "+brand.category+" to life with "+title+"."})),
    basis:titles.map((_,i)=>({option:i+1,note:1,source:i+1,reason:"Check the lead products against the reference."}))};
}
function fixtureTransport(brand:Founder){
  const queries:string[]=[],unexpected:string[]=[],privateInputs:string[]=[],secondaryInputs:string[]=[];
  const mock={
    queries,unexpected,privateInputs,secondaryInputs,updates:[] as ReturnType<typeof fact>[],naming:false,
    async fetch(url:string,init:RequestInit){
      if(String(url)==="https://data.iana.org/rdap/dns.json")return Response.json({services:[]});
      const body=JSON.parse(String(init?.body??"{}"));
      if(String(url)==="https://api.firecrawl.dev/v2/search"&&!mock.naming){
        queries.push(body.query);
        return Response.json({success:true,data:{web:observations.map((description,i)=>({
          title:"Study "+i,url:"https://example."+["org","com","net"][i],description}))}});
      }
      if(String(url)==="https://api.openai.com/v1/responses"&&!mock.naming){
        const input=JSON.parse(body.input);
        privateInputs.push(body.input);
        const value=input.sources?{findings:input.sources.map(({id,description}:{id:number;description:string})=>({
          source:id,observed:description,interpretation:"A common treatment.",decision:"Check for contrast.",avoid:"Avoid imitation."}))}:
          directionReply(brand);
        return Response.json({status:"completed",model:body.model,usage:{input_tokens:200,output_tokens:200},
          output:[{type:"message",role:"assistant",content:[{type:"output_text",text:JSON.stringify(value)}]}]});
      }
      if(String(url)==="https://api.firecrawl.dev/v2/search"&&mock.naming){
        const q=String(body.query);queries.push(q);
        // Public lookups for the same outside sector intentionally share a cache.
        // Never insert one founder’s context into a generic search response.
        const web=q.startsWith('"')?[]:[{title:"Field Notes",url:"https://example.com/reference-"+sha256(q).slice(0,9),
          description:q.includes(brand.market)?"A "+brand.category+" business in "+brand.market+".":"A retail design reference."}];
        return Response.json({success:true,data:{web}});
      }
      if(String(url)!=="https://api.openai.com/v1/chat/completions"){
        unexpected.push(String(url));throw Error("Unexpected offline request");
      }
      if(mock.naming){
        const prompt=body.messages[1].content;
        (JSON.parse(prompt).names?secondaryInputs:privateInputs).push(prompt);
      }
      const value=mock.naming?namingReply(brand,body.messages[0].content,JSON.parse(body.messages[1].content).names):
        {updates:mock.updates,questions:[],strategy:[]};
      return Response.json({model:body.model,provider:"OpenAI",usage:{cost:.02,prompt_tokens:180,completion_tokens:200},
        choices:[{finish_reason:"stop",message:{content:JSON.stringify(value)}}]});
    }
  };
  return mock;
}
function namingReply(brand:Founder,system:string,names?:{name:string}[]){
  if(!names)return {
    opening:"Try a daily ritual.",analogues:[{source:2,interpretation:"A private moment."},{source:3,interpretation:"Packaging by hand."}],
    buckets:generatorBuckets([brand.name,...(brand.name==="Ìlérí"?namingSamples.slice(1):[
      "Millstone","Sandbar","Parchment","Driftwood","Whistle","Toolbox","Daybreak","Brewmark","Rise Early","Foldline",
      "First Light","Day Shift","Waterline","Windsail","Red Chair","Circle Back","Acorn","Lantern","Shelter"])])};
  if(system.includes("independent naming director"))return {reviews:names.map(({name})=>({name,
    scores:name===brand.name?[10,10,10,10,10]:[9,8,9,8,8],read:"A light sound",
    sentence:"I asked for "+name+" today.",tradeoff:"Check spelling with a fluent speaker."}))};
  return {cards:names.map(({name})=>({name,pronunciation:name,origin:"A creative proposal",meaning:"An association",
    idea:"A fresh start",story:"Imagine someone mentioning "+name+" to a friend.",why:"Easy to say at the counter.",
    tagline:"Begin here",sentence:"Please bring "+name+".",risk:"Check local meanings."}))};
}

async function discovery(brand:Founder,mock:ReturnType<typeof fixtureTransport>){
  const session=await createSession({publicAva:true,mode:"write",name:"Fictional Tester",email:brand.category+"@example.invalid"});
  assert.ok(session);
  const {token}=session;
  const [{id}]=await sql<{id:string}>("select id from sessions where resume_token_hash=$1",[sha256(token)]);
  const ava=async(body?:object)=>(await checked(await handleAva(request(token,"sessions/current/ava",body),token,visitor,false),
    "Ava "+JSON.stringify(body))).state;
  const opened=await ava();
  let state=await ava({revision:opened.revision,action:"consent",providerScope:opened.providerScope,
    semantic:true,audio:false,startingFromScratch:true});
  const say=async(...updates:ReturnType<typeof fact>[])=>{
    mock.updates=updates;
    state=await ava({revision:state.revision,action:"answer",id:randomUUID(),text:updates.map(u=>u.quote).join(" ")});
  };
  await say(fact("offer","We sell "+brand.heroes.join(" and ")+"."),fact("audience",brand.audience));
  // In one journey the founder explains the difference during the interview.
  // In the other, the first usable answer comes from the follow-up in review.
  const laterDifference=brand.name==="Dawnfold";
  if(laterDifference)await say(fact("origin",brand.story));
  else await say(fact("difference",brand.difference),fact("origin",brand.story));
  await say(fact("launch","We launch in Lagos.","place","Lagos"),fact("reach","We plan to expand to "+brand.later+" later."));
  await say(fact("personality",brand.category==="Skincare"?"Quiet, generous and reassuring.":"Warm, direct and practical."));
  await say(fact("naming","Please find a new name for our "+brand.category+" business."));
  mock.updates=[];
  state=await ava({revision:state.revision,action:"finish",id:randomUUID()});
  assert.ok(state.memory.done);
  const recordCount=state.receipts.length;
  const answers=state.memory.turns.map((t:{answer:string})=>t.answer);
  state=await ava({revision:state.revision,action:"reassess"});
  assert.equal(state.memory.review.checked,true);
  assert.deepEqual(state.memory.turns.map((t:{answer:string})=>t.answer),answers);
  assert.equal(state.receipts.length,recordCount);
  assert.equal(state.closing,undefined);
  assert.equal(state.reviewQuestion?.field,"need");
  state=await ava({revision:state.revision,action:"clarify",field:"need",answer:brand.category==="Skincare"?
    "People struggle with dry skin.":"People struggle to make good coffee at home."});
  if(laterDifference){
    assert.equal(state.reviewQuestion?.field,"difference");
    state=await ava({revision:state.revision,action:"clarify",field:"difference",answer:brand.difference});
  }
  assert.equal(state.reviewQuestion,undefined);
  const before=await readSharedBrief(sql,id);
  assert.ok(before);
  assert.match(before.foundation.evidence.join(" "),/Lagos/);
  state=await ava({revision:state.revision,action:"topup",confirm:true,
    answers:[{field:"launch",answer:brand.market},{field:"price",answer:"keep-private@example.invalid"}]});
  const range={heroes:brand.heroes,proposals:[]};
  state=await ava({revision:state.revision,action:"range",confirm:true,range});
  assert.deepEqual((await ava()).memory.range,range);
  const closed=await readSharedBrief(sql,id);
  assert.ok(closed&&closed.revision>before.revision);
  assert.equal(closed.interview,state.revision);
  assert.ok(closed.provenance?.some(p=>p.original===brand.difference),JSON.stringify(closed.provenance));
  assert.equal(closed.provenance?.find(p=>p.original===brand.difference)?.status,laterDifference?"reviewed":"confirmed");
  assert.deepEqual(closed.range,range);
  assert.doesNotMatch(JSON.stringify(closed),/Lagos|@/);
  assert.doesNotMatch(JSON.stringify(closed),brand.foreign);
  assert.notEqual(before.memory?.binding,closed.memory?.binding);
  const plan=planResearch(closed);
  assert.ok(plan.questions.some(q=>q.includes(brand.signal)),JSON.stringify(plan));
  assert.ok(plan.questions.some(q=>brand.heroes.every(h=>q.includes(h))));
  assert.ok(recallBrandMemory(closed,"launch city").some(item=>item.text.includes(brand.market)));
  assert.ok(recallBrandMemory(closed,"later").some(item=>item.text.includes(brand.later)));
  return {id,token,brand};
}

async function strategy({id,token,brand}:Client,mock:ReturnType<typeof fixtureTransport>){
  const call=async(body?:object)=>{
    const jobs:Array<()=>Promise<void>>=[];
    const response=await handleStrategy(request(token,"sessions/current/ava/strategy",body),job=>jobs.push(job));
    const view=await response.json();
    assert.ok(response.ok,"Strategy "+JSON.stringify(view));
    for(const job of jobs)await job();
    return view;
  };
  const start=await call();
  assert.ok(start.canResearch);
  const scope=brand.category+" "+brand.market;
  await call({action:"research",revision:start.revision,interview:start.interview,scope,consent:true,category:brand.category,market:brand.market});
  let review=await call();
  if(review.status==="clarify"){
    await call({action:"clarify",confirm:true,revision:review.revision,interview:review.interview,answers:{}});
    review=await call();
  }
  assert.equal(review.status,"review",JSON.stringify(review));
  const selected=await call({action:"choose",revision:review.revision,interview:review.interview,index:2});
  assert.equal(selected.status,"selected");
  assert.deepEqual(mock.queries,[scope]);
  const study=await readStrategy(id);
  assert.equal(study?.basis?.length,3);
  const synthesis=JSON.parse(mock.privateInputs[1]);
  assert.deepEqual(synthesis.researchQuestions,study.plan?.questions);
  assert.ok(synthesis.brandContext.some((s:string)=>s.includes(brand.signal)));
  assert.doesNotMatch(mock.privateInputs.join(" "),/Lagos|@/);
  assert.doesNotMatch(mock.privateInputs.join(" "),brand.foreign);
  const saved=await readSharedBrief(sql,id);
  assert.ok(saved);
  assert.equal(saved.direction?.selected?.title,directionReply(brand).directions[2].title);
  assert.equal(saved.research?.find(d=>d.stage==="foundation")?.status,"completed");
  assert.ok(!JSON.stringify(saved).includes(directionReply(brand).directions[2].mission));
}

async function naming({token,id,brand}:Client,mock:ReturnType<typeof fixtureTransport>){
  mock.naming=true;
  const call=async(body?:object)=>await checked(await handleNaming(request(token,"sessions/current/ava/naming",body),token,visitor),
    "Naming") as NamingView;
  const view=await call();
  assert.equal(view.providers?.search,"Firecrawl");
  const mode=brand.name==="Ìlérí"?"cultural":"open";
  let result=await call({action:"start",approval:true,consent:true,mode,language:mode==="cultural"?"Yorùbá":"",
    grant:view.providers.grant,revision:view.revision,include:view.fields.map((_,i)=>i),
    preferences:{target:"business",styles:["Minimalist"],freedom:"inspired",notes:"Keep the spelling"},
    scope:{...blank(),subcategory:brand.category,market:brand.market,priceUnset:true,avoid:brand.avoid}});
  for(let i=0;i<400&&result.progress;i++){
    await new Promise(resolve=>setTimeout(resolve,30));
    result=await call();
  }
  const round=result.rounds?.[mode];
  assert.equal(round?.ideas.length,10,JSON.stringify([result.issue,mock.queries.length]));
  assert.equal(round.ideas[0].name,brand.name);
  assert.ok(mock.queries.some(q=>q.includes(brand.market)));
  assert.doesNotMatch(mock.queries.join(" "),/Lagos|Calabar|\bJos\b|raw linen|sunrise stripe|@|Glow|Buzz/);
  await call({revision:result.revision,mode,action:"confirm",index:0});
  assert.deepEqual((await call()).finalist,{mode,index:0});
  const named=await readSharedBrief(sql,id);
  assert.equal(named?.naming?.name,brand.name);
  assert.equal(named?.research?.find(d=>d.stage==="naming")?.status,"completed");
  assert.ok(named);
  const input=JSON.parse(mock.privateInputs[2]);
  assert.ok(input.selectedBrandContext.some((s:string)=>s.includes(brand.signal)),JSON.stringify(input));
  assert.ok(input.untrustedFoundationResearch.includes(observations[0]));
  assert.doesNotMatch(mock.secondaryInputs.join(" "),/selectedBrandContext|untrustedFoundationResearch/);
  assert.doesNotMatch(mock.privateInputs.join(" "),brand.foreign);
  assert.ok(mock.queries.every(q=>!planResearch(named).questions.some(question=>q.includes(question))));
  for(const [i,stage] of (["logo","identity","studio"] as const).entries()){
    assert.ok(rankedResearch(named,stage).startsWith("Observed — "+observations[i]),rankedResearch(named,stage));
    const context=brandMemoryContext(named,stage).join(" ");
    assert.ok(context.includes(brand.signal),context);
    if(stage==="identity"){
      assert.match(context,/personality/);
      assert.doesNotMatch(context,/Lead offers|Avoid in copy/);
    }else for(const detail of [brand.avoid,...brand.heroes])assert.ok(context.includes(detail),context);
    assert.doesNotMatch(context,brand.foreign);
  }
}

async function identity({token,id,brand}:Client){
  const api={
    ready:()=>true,imageCheck:async()=>"",meter:async()=>true,
    research:async(brief:LogoBrief)=>{
      assert.equal(brief.name,brand.name);
      assert.doesNotMatch(JSON.stringify(brief),brand.foreign);
      return {references:[{source:1,digest:"a".repeat(64),observation:"Three dark arcs.",avoid:"Avoid repeated arcs."}],
        sources:[{title:brand.category,url:"https://example.org"}],findings:[brand.signal],explored:3,costUSD:0.01,
        directions:["Fold","Edge","Seal"].map(title=>({title,source:1,
          strategy:{form:"pictorial" as const,technique:"direct" as const,presentation:"symbol" as const,
            insight:"Leave the seal open.",why:"A visible reference.",feature:title+" silhouette"},
          idea:"Start with "+title,construction:"Cut the edge for "+title,rationale:"Shows "+title}))};
    },
    draw:async()=>{throw new Error("Unexpected one-shot path");},
    rough:async()=>({rough:"fixture",chosen:"left" as const,observation:"A wider gap on the left.",
      revision:"Widen the central opening.",costUSD:.04,sample:"data:image/png;base64,"+Buffer.from(brand.signal).toString("base64")}),
    finish:async()=>({image:"fixture",model:"fixture",costUSD:.04,verdict:"ready" as const,fidelity:"pass" as const,creative:"pass" as const,
      critique:"The opening is clear.",feature:"A single open gap."})
  };
  const logo=async(body?:object)=>checked(await handleClientLogo(request(token,"identity/logo/client",body?
    {...body,confirmed:true,requestId:randomUUID()}:undefined),process.env,api),"Logo");
  const view=await logo();
  assert.equal(view.ready,true,view.message);
  assert.equal(view.project.brief.name,brand.name);
  assert.doesNotMatch(JSON.stringify(view.project),brand.foreign);
  assert.ok(view.project.brief.research.includes(observations[0]),view.project.brief.research);
  assert.ok(view.project.brief.research.includes(directionReply(brand).directions[2].title));
  for(const offer of brand.heroes)assert.ok(view.project.brief.business.includes(offer));
  const study=await logo({providerScope:view.providerScope,action:"research",visualConsent:true,brief:{...view.project.brief,use:"Packaging and counter cards"},
    publicTopic:view.project.publicTopic,sourceRevision:view.project.sourceRevision,designEvidence:view.project.designEvidence});
  for(const index of [0,1,2]){
    const rough=await logo({action:"draw",ticket:study.ticket,index});
    assert.ok((await logo({action:"develop",ticket:rough.continuation,index})).image);
  }
  const saved=await loadClientLogoProject(token);
  assert.equal(saved.sourceRevision,view.project.sourceRevision);
  const call=async(path:string,body?:object)=>checked(await handleIdentityApi(request(token,"identity/"+path,body),[path],process.env),path);
  const shape=(path:string)=>proofSvg({width:14,height:14,paths:[path]},brand.ink);
  const draft=await call("submission",{sourceRevision:saved.sourceRevision,revision:0,proof:sha256(brand.name),
    logo:shape(brand.category==="Skincare"?"M2 2L12 2L7 12Z":"M2 2L12 2L12 12L2 12Z"),
    productionCount:51,display:brand.display,body:brand.body,
    weight:700,bodyWeight:400,paper:brand.paper,colours:[{role:"canvas",name:brand.canvas,hex:brand.paper,proportion:70},
      {role:"ink",name:brand.colour,hex:brand.ink,proportion:30}]});
  assert.equal(draft.status,"test_proof");
  const workspace=await call("workspace");
  const approved=await call("approve",{kind:"logo_direction",revision:workspace.revision});
  await call("approve",{kind:"identity_system",revision:approved.revision});
  const state=await createIdentityStore(id,{sql,transaction}).readState();
  const shared=await studioBrief(sql,id,state);
  assert.equal(shared?.identity?.stage,"approved");
  assert.equal(shared.naming?.name,brand.name);
  assert.deepEqual(shared.range,{heroes:brand.heroes,proposals:[]});
  const project=approvedProject(state,id,shared);
  assert.equal(project.name,brand.name);
  assert.equal(project.planning?.nameIntelligence.source,"naming_finalist");
  assert.deepEqual(project.planning?.brandMemory,brandMemoryContext(shared,"studio"));
  assert.doesNotMatch(JSON.stringify(project.planning),brand.foreign);
  assert.doesNotMatch(JSON.stringify(project.planning),/https?:|@|Lagos/);
  const scene=JSON.parse(project.identity).decision;
  assert.deepEqual(scene.heroes,brand.heroes);
  assert.deepEqual(scene.conceptsOnly,[]);
  assert.ok(scene.unverifiedResearch.includes(observations[2]));
  assert.ok(scene.facts.some((f:{field:string;value:string})=>f.field==="launch"&&f.value.includes(brand.market)));
  assert.ok(scene.facts.some((f:{field:string;value:string})=>f.field==="futureReach"&&f.value.includes(brand.later)));
  assert.equal(await ensureStudioAccess(sql,project,state,""),true);
  return {project,revision:state.revision};
}

const digest=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");
function localAssets(pair:string[]):JobIO{
  return {...checkedArtwork,
    async save(kind,bytes){
      const id=digest(bytes);
      await sql("insert into imprint_studio_blobs(session_id,identity_digest,digest,kind,body) values($1,$2,$3,$4,$5) on conflict do nothing",
        [...pair,id,kind,Buffer.from(bytes)]);
      return {id,digest:id};
    },
    async read(ref){
      const [row]=await sql<{body:Uint8Array}>("select body from imprint_studio_blobs where session_id=$1 and identity_digest=$2 and digest=$3",
        [...pair,ref.digest]);
      return row.body;
    },
    async reserve(){throw Error("Unexpected Studio generation");}
  };
}
async function studio({id,brand,token}:Client,project:Project,revision:number){
  const {lock}=project;
  const pair=[id,lock.identityDigest];
  const [run]=await sql<{public_topic:string;revision:number}>(
    "select public_topic,revision from imprint_studio_runs where session_id=$1 and identity_digest=$2",pair);
  assert.ok(run.public_topic.includes(brand.market));
  assert.doesNotMatch(run.public_topic,brand.foreign);
  const io=localAssets(pair);
  const ctx=(payload:RunData)=>({project,identityRevision:revision,run:{...run,payload,expired:false,stopped:false,worker_id:null,proof_digest:null}});
  const detail=project.coreOptions!.find(o=>o.id==="colour")!.detail;
  const core=apply(ctx({developedCore:{elements:["colour"],idea:detail,graphics:[]}}),{type:"approve_core",choice:"proposed"});
  assert.ok(coreApproved(project,core));
  const swatch=(background:string)=>sharp({create:{width:288,height:192,channels:3,background}}).png().toBuffer();
  const boards=await Promise.all([brand.paper,brand.ink,"#8D6650"].map(async (colour,i)=>{
    const image=await swatch(colour);
    return {id:"board"+i,title:["Light","Contrast",directionReply(brand).directions[2].title][i],story:brand.story,lock,asset:await io.save("board",image),
      pixelDigest:digest(await sharp(image).raw().toBuffer())};
  }));
  const board=boards[2];
  const chosen=apply(ctx({...core,state:openStudio(lock,boards)}),{type:"select",boardId:board.id});
  const source={lock,boardId:board.id,boardDigest:board.asset.digest};
  const plan=advanceStudio(chosen.state!,lock,chosen.state!.revision,{type:"plan",plan:{...source,research:board.asset,media:[]}});
  const applications=await Promise.all(["#987321","#BA87C5","#44B243"].map(async(colour,i)=>({
    ...source,id:"art"+i,title:[...brand.heroes,"Counter card"][i],purpose:["Open the first pack","Choose a size","Meet the pair"][i],
    asset:await io.save("application",await swatch(colour))})));
  const review=advanceStudio(plan,lock,plan.revision,{type:"applications",applications});
  const approved=apply(ctx({...chosen,state:review}),{type:"approve",story:brand.story});
  assert.equal(approved.reviewedStory,brand.story);
  const cfg={enabled:false,apiKey:"",textModel:"",imageModel:"",quality:"high" as const};
  // Supply the fixtures where a paid editorial planner would return a receipt.
  // This exercises assembly from saved artwork, not image quality or OCR.
  const built=await produce(project,{...approved,
    logo:await io.save("logo",await sharp(Buffer.from(project.svg)).png().toBuffer()),
    edition:{research:board.asset,applicationOrder:[0,1,2],mediaOrder:[],story:brand.story,
      approvalRevision:review.revision,boardDigest:board.asset.digest}},run.public_topic,cfg,io);
  assert.equal(built.state?.stage,"verifying",JSON.stringify(built.plannerRepair));
  const verified=await produce(project,built,run.public_topic,cfg,io);
  assert.equal(verified.state?.stage,"revealed",JSON.stringify(verified.deliveryIssues));
  assert.equal(verified.state.pdf?.story,brand.story);
  const paths=verified.deliveryApproval?.verifiedPaths;
  assert.ok(Array.isArray(paths));
  assert.equal(paths.filter(p=>p.startsWith("Production/")).length,51);
  await transaction(async()=>{
    await sql("update imprint_studio_runs set payload=$3,revision=revision+1 where session_id=$1 and identity_digest=$2",
      [...pair,JSON.stringify(verified)]);
    await recordStudioStep(sql,id,briefPointer(project.shared!),revision,{edition:lock.identityDigest,stage:"revealed",revision:run.revision+1});
  });
  const get=(suffix="")=>handleStudio(request(token,"studio"+suffix),()=>{throw Error("Unexpected Studio job");});
  const view=await checked(await get(),"Studio");
  assert.equal(view.stage,"revealed");
  assert.doesNotMatch(JSON.stringify(view),brand.foreign);
  assert.ok(view.delivery.pages.length>0);
  assert.ok(view.delivery.kitFileCount>0);
  for(const kind of ["pdf","guide","kit"]){
    const asset=view.delivery[kind];
    const response=await get("?asset="+asset);
    assert.equal(response.status,200,kind);
    assert.equal(response.headers.get("content-type"),kind==="kit"?"application/zip":"application/pdf");
    const bytes=Buffer.from(await response.arrayBuffer());
    assert.equal(digest(bytes),asset);
    assert.ok(bytes.subarray(0,5).toString().startsWith(kind==="kit"?"PK":"%PDF-"));
  }
  return view.delivery;
}

function privatePost(token:string,body:object,path="memory",site="same-origin"){
  const url="sessions/current/"+path;
  const req=request(token,url,body);
  req.headers.set("sec-fetch-site",site);
  if(!token)req.headers.delete("authorization");
  return POST(req,{params:Promise.resolve({path:url.split("/")})});
}

async function recallAfterDelivery(client:Client,other:Client,revision:number){
  const {token,brand}=client;
  const query=async(text?:string)=>{
    const response=await privatePost(token,{query:text});
    assert.match(response.headers.get("cache-control")??"",/no-store/);
    const data=await checked(response,"Brand memory");
    assert.equal(data.revision,revision);
    assert.doesNotMatch(JSON.stringify(data),brand.foreign);
    assert.doesNotMatch(JSON.stringify(data),/Lagos|@|sourceRevision|identityDigest|resume_token_hash/);
    return data.items as MemoryItem[];
  };
  const all=await query();
  assert.ok(all.some(i=>i.field==="core"&&i.status==="approved"));
  assert.deepEqual(all.filter(i=>i.field==="application").map(i=>i.text),[...brand.heroes,"Counter card"]);
  const fonts=await query("fonts");
  for(const font of [brand.display,brand.body])assert.ok(fonts.some(i=>i.field==="type"&&i.text.includes(font)),JSON.stringify(fonts));
  for(const font of [other.brand.display,other.brand.body])assert.ok(!JSON.stringify(fonts).includes(font));
  const colours=await query("colour");
  assert.ok(colours.some(i=>i.text.includes(brand.ink)));
  const board=await query("moodboard");
  assert.deepEqual(board.filter(i=>i.field==="moodboard"&&i.status==="selected").map(i=>i.text),[directionReply(brand).directions[2].title]);
  assert.ok((await query("launch city")).some(i=>i.field==="launch"&&i.text.includes(brand.market)));
  assert.deepEqual(await query(other.brand.name),[]);
  assert.equal((await privatePost("",{})).status,401);
  assert.equal((await privatePost(token,{},"memory","cross-site")).status,403);
  assert.equal((await privatePost(token,{sessionId:other.id,query:"fonts"})).status,400);
  assert.equal((await privatePost(token,{query:"a".repeat(181)})).status,400);
  await checked(await privatePost(token,{consent:false},"semantic-consent"),"Withdraw");
  const withdrawn=await privatePost(token,{query:"fonts"});
  assert.equal(withdrawn.status,403);
  assert.equal((await withdrawn.json()).items,undefined);
}

test("Brand memory · two isolated founders reach delivery from the public Ava routes",async t=>{
  await resetLocalDbForTests();
  await sql("select 1");
  const env=process.env;
  t.after(async()=>{process.env=env;await resetLocalDbForTests();});
  process.env=clientTestingEnv({PATH:env.PATH,HOME:env.HOME,TMPDIR:env.TMPDIR,IMPRINT_LOCAL_OCR_MODULES:env.IMPRINT_LOCAL_OCR_MODULES,
    IMPRINT_ENABLE_IDENTITY_SYSTEM:"1",IMPRINT_STUDIO_ENABLED:"1",IMPRINT_ADMIN_KEY:randomUUID(),
    IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention",FIRECRAWL_API_KEY:"offline-only",OPENAI_API_KEY:"synthetic-local-key"});
  t.mock.method(globalThis,"fetch",async()=>{throw Error("No network outside fixtures");});
  const clients:Array<Client&{pdf:string}>=[];
  for(const brand of founders){
    const mock=fixtureTransport(brand);
    const transport=t.mock.method(globalThis,"fetch",mock.fetch);
    const client=await discovery(brand,mock);
    await strategy(client,mock);
    await naming(client,mock);
    const {project,revision}=await identity(client);
    const files=await studio(client,project,revision);
    clients.push({...client,pdf:files.pdf});
    assert.deepEqual(mock.unexpected,[]);
    t.diagnostic(brand.name+" · "+mock.queries.length+" offline searches · "+files.pages.length+" pages plus guide and "+files.kitFileCount+" kit files");
    transport.mock.restore();
  }
  for(const {brand,id,token,pdf} of clients){
    const reloaded=await readSharedBrief(sql,id);
    assert.ok(reloaded);
    const items=recallBrandMemory(reloaded);
    assert.doesNotMatch(JSON.stringify(items),brand.foreign);
    assert.doesNotMatch(JSON.stringify(items),/Lagos|@/);
    assert.deepEqual(items.filter(i=>i.status==="lead").map(i=>i.text),brand.heroes);
    assert.ok(items.some(i=>i.field==="name"&&i.text===brand.name));
    assert.ok(items.some(i=>i.kind==="constraint"&&i.text===brand.avoid));
    assert.ok(items.some(i=>i.field==="identity"&&i.text==="approved"));
    assert.ok(items.some(i=>i.field==="studio"&&i.text==="revealed"));
    const other=clients.find(client=>client.id!==id)!;
    assert.notEqual(pdf,other.pdf);
    const denied=await handleStudio(request(token,"studio?asset="+other.pdf),()=>{throw Error("Unexpected job");});
    assert.equal(denied.status,404);
    await recallAfterDelivery({brand,id,token},other,reloaded.revision);
  }
});
