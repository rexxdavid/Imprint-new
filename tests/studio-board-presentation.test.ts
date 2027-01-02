import {checkedArtwork,offlineResearch,testProvider} from "./helpers/artwork-inspection";
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import sharp from "sharp";
import {boardContext,directFromBrief,socialDecision} from "../src/lib/studio-live/board-strategy";
import {boardFoundation,boardFindings,checkCampaignWords,comparePresentations,habits,readPresentation,
  type Presentation} from "../src/lib/studio-live/board-presentation";
import {advanceStudio,openStudio} from "../src/lib/studio-live/studio-flow";
import {createStudioDirector,type StudioBrief} from "../src/lib/studio-live/studio-director";
import {produce,type JobIO} from "../src/lib/studio-live/jobs";
import {projectScreen} from "../src/lib/studio-live/project";
import type {SharedBrief} from "../src/lib/shared-brief-store";

const sha=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");
const origin="My family taught me skin care at home.";
const finding="Skincare paper folds can connect several portraits.";
const brief:StudioBrief={
  name:"Ìlérí",publicTopic:"Skincare",boardContext:{origin,channels:["Instagram"]},
  lock:{projectId:"p",sessionId:"s",identityDigest:"c".repeat(64),coreDigest:"d".repeat(64)},
  logo:{id:"master",digest:"a".repeat(64)},core:"Raw linen around amber glass, across the box and counter card.",
  story:JSON.stringify({offer:"Body oil and shea-baobab balm.",audience:"People who want body care in humid weather.",
    difference:"Amber glass wrapped in linen."}),
  identity:JSON.stringify({fonts:[{role:"display",family:"Fraunces",weight:700},{role:"body",family:"Atkinson Hyperlegible",weight:400}],
    colours:[{name:"Graphite",hex:"#1D1916",role:"ink"},{name:"Porcelain",hex:"#F8F7F6",role:"canvas"}],
    decision:{facts:[{field:"futureReach",status:"planned",value:"Calabar"}]}}),
  excludedWords:["Glow"],photoEvidence:{range:{heroes:["Body oil","Shea-baobab balm"],proposals:[]},facts:["Future reach · Calabar"]}};

// The examples belong in a fake provider reply only. The request must reach
// the planner without one of these campaigns or layouts already prescribed.
function plan(b=brief){
  const seed=directFromBrief(b);
  const copy=[["Like this.","A little slower.","That’s it."],["Ah, breeze.","Hair up.","Sleeves up."],["Drop.","Dab.","Done."]];
  const concept=["A gesture passed along","Moving air on a humid day","A routine in two textures"];
  const media=["Concertina","Printed sail","Optical display"];
  const evidence=["My family taught me","humid weather","Body oil and shea-baobab balm"];
  return {opening:"A moment to get ready.",media:[],concepts:seed.concepts.map(({art},i)=>{
    const premise=concept[i],medium=media[i];
    const presentation:Presentation={
      finding:0,observation:"paper folds can connect several portraits",relevance:"The band travels across materials.",
      decision:["Let the paper fold like a cuff.","Give the linen room to move.","Refract the word in the oil."][i],
      premise,medium,reason:premise+" through "+medium,photography:["Hands","Fashion portrait","Macro"][i],
      colour:"Graphite ink stands out on pale cloth.",material:"Linen bands around amber glass.",
      application:"Use the actual pair on the counter.",placement:["Diagonal","At the window","Front of a plinth"][i],
      arrangement:["Staggered folds","Overlapping fabrics","Plinth and lightbox"][i],
      gesture:["Smooth a cuff","Lifted by air","Falling oil"][i],typography:"Big soft verbs and small sans names.",
      social:"Three distinct portraits of "+premise,coherence:"The same texture returns at two scales.",
      specificity:"The link between raw linen and "+premise,comparison:"The material suits this action because of "+medium
    };
    return {title:premise,purpose:premise+".",scene:medium+" shows "+premise,feeling:"Familiar and immediate.",presentation,
      art:{...art,evidence:evidence[i],headline:copy[i][0],support:copy[i][1],signature:presentation.decision,
        composition:presentation.arrangement,light:"Early side light",moments:art.moments.map(m=>({...m,subject:medium+" "+m.job,cue:premise+" "+m.view})),
        posts:art.posts.map((p,j)=>({...p,line:copy[i][j],visual:medium+" "+p.job}))}};
  })};
}

test("The private brief uses selected corrections, never source transcripts or future channels",()=>{
  const values=["My earlier answer","My aunt taught me","A private founder note","Instagram","In person only"];
  const fields=["origin","origin","origin","channels","channels"];
  const shared:SharedBrief={version:1,sessionId:"s",epoch:1,interview:1,revision:1,
    foundation:{evidence:values.map(v=>"Item · Direct · "+v),fields,language:"",unanswered:[],refs:[]},
    naming:{name:brief.name,route:"kept",culture:null,review:{},selection:[0,1,3,4]},
    provenance:values.map((value,i)=>({field:fields[i],original:"a raw turn",value,status:i===1||i===4?"corrected":"confirmed"}))};
  const context=boardContext(shared);
  assert.equal(socialDecision({...brief,boardContext:{channels:["We don’t use Instagram."]}}),false);
  assert.equal(context?.origin,values[1]);
  assert.deepEqual(context?.channels,["In person only"]);
  const foundation=boardFoundation({...brief,boardContext:context});
  assert.doesNotMatch(JSON.stringify(foundation),/earlier|private|raw turn|Calabar|Instagram/i);
  shared.naming!.selection=[3,4];
  assert.equal(boardContext(shared)?.origin,undefined);
  const changed={...brief,story:JSON.stringify({offer:"Body oil",audience:"Swimmers leaving the pool"})};
  assert.match(JSON.stringify(boardFoundation(changed)),/Swimmers/);
  assert.doesNotMatch(JSON.stringify(boardFoundation(changed)),/humid weather/);
});

test("Evidence stays tied to written findings and the founder, separately from creative choices",()=>{
  const sources=[{url:"https://one.example/skincare"},{url:"https://two.example/skincare"}];
  const rows=boardFindings(finding+"\nPooled note",[
    {type:"url_citation",url:sources[0].url,start_index:5,end_index:9},
    {type:"url_citation",url:sources[1].url,start_index:0,end_index:999}],sources);
  assert.deepEqual(rows.map(r=>[r.basis,r.sources]),[["written",[0]],["written",[]]]);
  const {art,presentation:p}=plan().concepts[2];
  assert.deepEqual(readPresentation({...p,extra:"ignore"},rows,brief,art),p);
  for(const change of [{finding:4},{observation:"the photographer saw an open box"},{finding:1},
    {specificity:p.coherence},{social:"omitted"},{application:"Glow"},{material:"Frosted white bottles"}]){
    const locked={...brief,photoEvidence:{...brief.photoEvidence!,facts:["Amber glass"]}};
    assert.throws(()=>readPresentation({...p,...change},rows,locked,art));
  }
  assert.throws(()=>readPresentation(p,rows,brief,{...art,evidence:"Raw linen around amber glass"}),/founder_evidence/);
  for(const phrase of [origin,"Fraunces 700","Atkinson Hyperlegible","#1D1916","We are launching in June"]){
    assert.throws(()=>checkCampaignWords([phrase],brief),/unsafe_board_campaign/);
  }
});

test("Reused presentation choices trigger comparison, and a complete sibling copy is rejected",()=>{
  const [a,b,c]=plan().concepts.map(c=>c.presentation);
  const history=[habits({...c,gesture:"FALLING OIL!"})];
  const report=comparePresentations([a,b,c],history);
  assert.deepEqual(report[2].overlaps,["placement","arrangement","gesture","typography","social"]);
  assert.equal(report[2].reason,c.comparison);
  assert.throws(()=>comparePresentations([a,b,{...a,premise:"Retitled",specificity:"Rewritten as well."}]),/repeated_board_idea/);
  assert.doesNotMatch(JSON.stringify(history),/oil|plinth|lightbox/i);
});

test("Three independent briefs, a single selected direction, and review before any application image",async()=>{
  const files=new Map<string,Uint8Array>(),calls:string[]=[],prompts:string[]=[],plans:string[]=[];
  const answer=plan();
  let pass=false;
  const photo=async (i:number)=>sharp({create:{width:1536,height:1024,channels:3,background:"#1D1916"}})
    .composite([{input:{create:{width:600,height:490,channels:3,background:"#F8F7F6"}},left:i*30,top:190}]).png().toBuffer();
  const io:JobIO={...checkedArtwork,...offlineResearch,read:async a=>files.get(a.id)!,save:async(_,bytes)=>{
    const digest=sha(bytes);files.set(digest,bytes);return {id:digest,digest};
  },reserve:async op=>{calls.push(op);return true;},fetch:async(_,init)=>{
    const req=JSON.parse(String(init!.body));
    if(req.images){
      prompts.push(req.prompt);
      return Response.json({data:[{b64_json:(await photo(prompts.length)).toString("base64")}]});
    }
    const research=req.tools!==undefined;
    const content=req.input?.[0]?.content;
    let text=finding;
    if(research)plans.push(req.input);
    else{
      plans.push(content[0].text);
      const schema=req.text.format.schema.properties;
      if(schema.opening){
        assert.ok(schema.concepts.items.required.includes("presentation"));
        const posts=schema.concepts.items.properties.art.properties.posts;
        assert.deepEqual([posts.minItems,posts.maxItems],[3,3]);
        text=JSON.stringify(answer);
      }else{
        assert.equal(content.at(-1).detail,"high");
        const checks=Object.keys(schema.boardReview.properties).filter(s=>s!=="posts");
        const report:Record<string,unknown>=Object.fromEntries(checks.map(field=>[field,{pass:!["mark","offer"].includes(field)||pass,seen:"Visible linen detail for "+field}]));
        report.posts=["oil","balm","pair"].map(subject=>({pass:true,seen:"A single composition for the "+subject}));
        text=JSON.stringify({boardReview:report,media:[],concepts:["Shelf","Counter","Campaign"].map(title=>({title,purpose:"Experience "+title,scene:"Observe "+title}))});
      }
    }
    const annotations=["one","two"].map(host=>({type:"url_citation",title:"Skincare",url:"https://"+host+".example/skincare"}));
    return Response.json({status:"completed",output:[...(research?[{type:"web_search_call",status:"completed"}]:[]),
      {type:"message",role:"assistant",content:[{type:"output_text",text,annotations}]}]});
  }};
  const master=await sharp(Buffer.from('<svg width="300" height="160"><path fill="#1D1916" d="M10 10H210V100H10Z"/></svg>')).png().toBuffer();
  const b={...brief,logo:await io.save("logo",master)};
  const cfg={...testProvider(),enabled:true,apiKey:"sk-"+"0".repeat(24),textModel:"test",imageModel:"gpt-image-2.6-flare",quality:"high" as const};
  const director=createStudioDirector(cfg,io);
  const posts=answer.concepts[2].art.posts;
  const last=posts.pop()!;
  await assert.rejects(director.boards(b),/incomplete_board_social/);
  assert.deepEqual(calls,["boards:search","boards:direction"]);
  assert.equal(prompts.length,0);
  calls.length=plans.length=0;
  posts.push(last);
  const {boards,research}=await director.boards(b);
  assert.deepEqual(calls,["boards:search","boards:direction","board-1","board-2","board-3"]);
  assert.doesNotMatch(plans[0],/Ìlérí|family|Glow|Calabar/);
  assert.match(plans[1],/humid weather/);
  assert.match(plans[1],/My family/);
  assert.doesNotMatch(plans[1],/Ah, breeze|Dab\.|Concertina|Plinth|Calabar/);
  const record=JSON.parse(Buffer.from(await io.read(research)).toString());
  assert.equal(record.plan.concepts[2].presentation.observation,answer.concepts[2].presentation.observation);
  for(const [i,prompt] of prompts.entries()){
    assert.doesNotMatch(prompt,/triptych|flat profile|font credits|exact HEX|My family|Calabar|paper folds can connect/i);
    assert.match(prompt,/three independent/i);
    const {design,copy}=JSON.parse(prompt.split("\n").at(-1)!);
    assert.equal(design.decision,answer.concepts[i].presentation.decision);
    assert.deepEqual(copy.posts,answer.concepts[i].art.posts);
    assert.ok(!prompt.includes(answer.concepts[(i+1)%3].presentation.medium));
  }
  const selected=advanceStudio(openStudio(b.lock,boards),b.lock,1,{type:"select",boardId:"board-3"});
  const project={...b,svg:"",fonts:[],colours:[]};
  const direction=JSON.parse(selected.boards[2].direction!);
  direction.posts.pop();
  const incomplete={...selected,boards:selected.boards.map((board,i)=>i===2?{...board,direction:JSON.stringify(direction)}:board)};
  const before=calls.length;
  const blocked=await produce(project,{state:incomplete,logo:b.logo},b.publicTopic,cfg,io);
  assert.equal(blocked.state?.stage,"boards");
  assert.equal(blocked.state?.heldBoardId,"board-3");
  assert.equal(calls.length,before);
  const held=await produce(project,{state:selected,logo:b.logo},b.publicTopic,cfg,io);
  assert.equal(held.state?.stage,"boards");
  assert.equal(held.state?.heldBoardId,"board-3");
  assert.equal(held.state?.selectedBoardId,undefined);
  assert.equal(prompts.length,3);
  assert.match(plans.at(-1)!,/Refract the word/);
  assert.doesNotMatch(JSON.stringify(JSON.parse(plans.at(-1)!).selected),/Like this|Ah, breeze|paper folds can connect/);
  const screen=projectScreen(project,{revision:2,worker_id:null,expired:false,stopped:false,public_topic:b.publicTopic,proof_digest:null,payload:held});
  assert.doesNotMatch(JSON.stringify(screen),/specificity|Refract the word|boardCampaign|My family/);
  pass=true;
  const retry=advanceStudio(held.state!,b.lock,held.state!.revision,{type:"select",boardId:"board-3"});
  const accepted=await director.plan(b,retry);
  const replay=JSON.parse(Buffer.from(await io.read(accepted.research)).toString());
  assert.equal(replay.plan.boardReview.specificity.pass,true);
  delete replay.plan.boardReview;
  const stale={...accepted,research:await io.save("research",Buffer.from(JSON.stringify(replay)))};
  await assert.rejects(director.applications(b,advanceStudio(retry,b.lock,retry.revision,{type:"plan",plan:stale})),/board_review_required/);
  assert.equal(prompts.length,3);
  const apps=await director.applications(b,advanceStudio(retry,b.lock,retry.revision,{type:"plan",plan:accepted}));
  assert.equal(apps.length,3);
  assert.ok(prompts.slice(3).every(p=>p.includes("Dab.")&&p.includes("Done.")&&!p.includes("Ah, breeze")&&!p.includes("Like this")));
});
