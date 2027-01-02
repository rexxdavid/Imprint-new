import {strict as assert} from "node:assert";
import test from "node:test";
import {canBuildFromAnswers,blocked, chosen, submitted, viewStudy, type Study} from "../src/lib/strategy";
import {readChoice, type CoreOption} from "../src/lib/studio-live/contract";
import {unsafeStudioEdition} from "../src/lib/studio-live/publication";
import {visibleAsset,coreForRun, projectScreen, type Project, type Run} from "../src/lib/studio-live/project";
import {apply} from "../src/lib/studio-live/service";
import {openStudio} from "../src/lib/studio-live/studio-flow";

const study:Study={interview:7,epoch:2,revision:4,status:"ready",scope:"Toy libraries Lagos"};
const request={action:"answers",interview:study.interview,revision:study.revision};
const directions=["Room to play","Trade places","Keep a favourite"].map((title,i)=>({
  title,idea:"Family idea "+i,example:"A customer moment "+i,difference:"Trade-off "+i
}));

for(const status of ["failed","research","creating"] as const){
  test("Interview directions recover a "+status+" study without skipping or crediting failed research",()=>{
    const previous:Study={...study,status,run:"original",consentAt:1,model:"reserved-model",expires:2,
      findings:{summary:"Outdated research",sources:[{title:"An old source",url:"https://example.org"}]},
      questions:[{field:"offer",question:"Old question"}],notes:["Old note"]};
    const recovered=submitted({...request,directions:[]},previous,directions);
    assert.equal(recovered.status,"review");
    assert.equal(recovered.revision,5);
    assert.ok(blocked(recovered));
    assert.equal(chosen(recovered),undefined);
    assert.deepEqual(recovered.directions,directions);
    assert.equal(recovered.run,previous.run);
    assert.equal(recovered.consentAt,previous.consentAt);
    assert.equal(recovered.model,previous.model);
    assert.equal(recovered.scope,"");
    for(const field of ["expires","findings","questions","notes"] as const)assert.equal(recovered[field],undefined);
    const shown=viewStudy(recovered,[]);
    assert.ok(shown.status==="review");
    assert.deepEqual(shown.sources,[]);
    assert.throws(()=>submitted(request,recovered,directions),/strategy_unavailable/);
    const approved=submitted({...request,action:"choose",revision:5,index:2},recovered);
    assert.equal(chosen(approved),"Keep a favourite · Family idea 2 · Trade-off 2");
    assert.equal(blocked(approved),false);
    assert.equal(previous.status,status);
    assert.equal(previous.findings?.sources.length,1);
  });
}

test("Ready studies can review three directions. Working, skipped or stale studies cannot be overwritten",()=>{
  const review=submitted(request,study,directions);
  assert.equal(review.status,"review");
  assert.equal(review.run,undefined);
  assert.equal(review.scope,"");
  assert.ok(blocked(review));
  for(const status of ["research","creating","clarify","skipped","review","selected"] as const){
    assert.throws(()=>submitted(request,{...study,status,expires:Date.now()+60_000},directions),/strategy_unavailable/);
  }
  for(const status of ["failed","research","ready"] as const){
    const current={...study,status,expires:1};
    for(const patch of [{revision:3},{revision:5},{interview:6}]){
      assert.throws(()=>submitted({...request,...patch},current,directions),/strategy_unavailable/);
    }
    for(const incomplete of [undefined,[],directions.slice(0,2),directions.concat(directions)]){
      assert.throws(()=>submitted({...request,directions},current,incomplete),/strategy_unavailable/);
    }
  }
});

const lock={sessionId:"founder",projectId:"studio",identityDigest:"a".repeat(64),coreDigest:"b".repeat(64)};
const options:CoreOption[]=[
  {id:"colour",title:"Colour",detail:"Oat and orange."},
  {id:"type",title:"Type",detail:"Bold lettering."},
  {id:"graphics",title:"The graphic set",detail:"Checker band · Oval · Orange shape"},
  {id:"imagery",title:"Imagery",detail:"Morning light."}
];
const project:Project={lock,name:"Morning",identity:"{}",story:"{}",core:"Approved system",coreOptions:options,svg:"<svg/>",fonts:[],colours:[]};
const run:Run={revision:2,worker_id:null,public_topic:"Breakfast",stopped:false,expired:false,proof_digest:null,
  remaining_calls:2,payload:{logo:{id:"master",digest:"f".repeat(64)}}};
const context={project,run,identityRevision:1};
const post=(event:unknown)=>readChoice({revision:run.revision,version:lock.identityDigest,event});
const boards=["1","2","3"].map(id=>({id,lock,title:"Mood "+id,story:"Story "+id,feeling:"Warm "+id,
  opening:"A square for you",asset:{id,digest:id.repeat(64)},pixelDigest:id.repeat(64)}));

test("The founder can start a study but cannot prescribe or override the Core design",()=>{
  assert.deepEqual(post({type:"start"})?.event,{type:"start"});
  assert.equal(apply(context,{type:"start"}),run.payload);
  assert.equal("coreOptions" in projectScreen(project,run),false);
  for(const patch of [{coreLead:"graphics"},{coreLead:null},{elements:["colour","type"]},{idea:"Use a crown."}]){
    const event={type:"start" as const,...patch};
    assert.equal(post(event),null);
    assert.throws(()=>apply(context,event),{status:409});
  }
});

test("One developed idea can use one, two or three approved elements across tabs, selection and reload",()=>{
  const state=openStudio(lock,boards);
  for(const n of [1,2,3]){
    const developedCore={elements:options.slice(0,n).map(o=>o.id),idea:"The orange wrapper echoes the first light of morning."};
    const pending={...run,payload:structuredClone({developedCore,state})};
    const screen=projectScreen(project,pending);
    assert.equal(screen.stage,"core");
    assert.equal(screen.coreApproval?.approved,false);
    assert.throws(()=>apply({...context,run:pending},{type:"select",boardId:"2"}),{status:409});
    const approved=apply({...context,run:pending},{type:"approve_core",choice:"proposed"});
    const saved={...pending,payload:approved};
    assert.equal(projectScreen(project,saved).coreApproval?.approved,true);
    assert.equal(screen.core,developedCore.idea);
    assert.deepEqual(screen.coreElements,developedCore.elements);
    assert.equal(screen.boards[0].opening,"A square for you");
    assert.equal(screen.boards[1].feeling,"Warm 2");
    assert.throws(()=>apply({...context,run:saved},{type:"start"}),{status:409});
    const choice=post({type:"select",boardId:"2",developedCore:{idea:"client override"}});
    assert.ok(choice);
    const planned=apply({...context,run:saved},choice.event);
    assert.equal(planned.state?.stage,"planning");
    assert.deepEqual(planned.developedCore,developedCore);
    assert.equal(planned.coreApproval,approved.coreApproval);
    const next=projectScreen(project,{...saved,payload:planned});
    assert.equal(next.selected,"2");
    assert.equal(next.core,screen.core);
  }
  const fake={elements:options.map(o=>o.id),idea:"Too many."};
  assert.throws(()=>coreForRun(project,undefined,fake),/invalid_core_design/);
  assert.throws(()=>coreForRun(project,undefined,{...fake,elements:["colour","colour"]}),/invalid_core_design/);
  assert.equal(unsafeStudioEdition(project,{developedCore:{elements:["type"],idea:"name@example.org"}}),true);
});

test("Previously issued single-lead work keeps its original approval and cannot add unapproved graphics",()=>{
  assert.equal(coreForRun(project),project.core);
  for(const {id,title,detail} of options){
    assert.equal(coreForRun(project,id),title+" · "+detail);
  }
  const restrained={...project,coreOptions:options.filter(o=>o.id!=="graphics")};
  assert.throws(()=>coreForRun(restrained,"graphics"),/unknown_core_lead/);
  assert.throws(()=>coreForRun(restrained,undefined,{elements:["graphics"],idea:"A crown."}),/invalid_core_design/);
});

test("Only a linked opening photograph is visible. Research files stay private",()=>{
  const openingArt={id:"photo",digest:"c".repeat(64)};
  const boardResearch={id:"research",digest:"e".repeat(64)};
  const state=openStudio(lock,boards);
  const screen=projectScreen(project,{...run,payload:{state,openingArt,boardResearch}});
  assert.equal(screen.boards[0].openingImage,openingArt.digest);
  assert.equal(screen.boards[1].openingImage,undefined);
  assert.equal(visibleAsset(screen,openingArt.digest)?.mime,"image/png");
  assert.equal(visibleAsset(screen,boardResearch.digest),undefined);
  const old=projectScreen(project,{...run,payload:{state}});
  assert.equal(visibleAsset(old,openingArt.digest),undefined);
});

test("New moodboard lines and core options pass through the publication check",()=>{
  const state=openStudio(lock,boards);
  assert.equal(unsafeStudioEdition(project,{state}),false);
  const contact="contact@example.org";
  for(const key of ["feeling","opening"] as const){
    const withText={...state,boards:state.boards.map(b=>({...b,[key]:contact}))};
    assert.equal(unsafeStudioEdition(project,{state:withText}),true);
  }
  assert.equal(unsafeStudioEdition({...project,coreOptions:[{...options[0],detail:contact}]},{state}),true);
});

test("Failed and expired studies accept clarification notes. New submissions cannot bypass directions",()=>{
  for(const current of [study,{...study,status:"failed" as const},{...study,status:"research" as const,expires:1}]){
    assert.equal(canBuildFromAnswers(current),true);
    assert.throws(()=>submitted({...request,action:"skip"},current),/strategy_unavailable/);
  }
  assert.equal(canBuildFromAnswers({...study,status:"research",expires:Date.now()+30000}),false);
  assert.equal(canBuildFromAnswers({...study,status:"selected"}),false);
});
