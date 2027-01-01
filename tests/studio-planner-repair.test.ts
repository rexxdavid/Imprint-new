import assert from "node:assert/strict";
import test from "node:test";
import {createHash} from "node:crypto";
import sharp from "sharp";
import {produce,publicationRepairHold,type JobIO} from "../src/lib/studio-live/jobs";
import {apply,localAssembly} from "../src/lib/studio-live/service";
import {projectScreen,type Project,type Run,type RunData} from "../src/lib/studio-live/project";
import {PublicationCopyRejected} from "../src/lib/studio-live/publication";
import type {CaseStoryboard} from "../src/lib/studio-live/case-storyboard";
import type {DirectorConfig} from "../src/lib/studio-live/studio-director";
import type {Asset} from "../src/lib/studio-live/studio-flow";
import type {LayoutNode} from "../src/lib/studio-live/publication-plan";
import {checkedArtwork,offlineResearch,testProvider} from "./helpers/artwork-inspection";
import type {UsageEvent} from "../src/lib/ai-usage";

const hash=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");
const config:DirectorConfig={...testProvider("test-model"),enabled:true,apiKey:"sk-"+"0".repeat(24),textModel:"test-model",
  imageModel:"gpt-image-2.6-flare",quality:"high",photography:"protected"};
const badCopy="Camera 50mm f/1.8, soft afternoon light.";

function storyboard():CaseStoryboard{
  const essays=(["brief","mark","colour","type","core","use","use","use"] as const).map((kind,i)=>({
    kind,index:i<5?-1:i-5,title:["A local welcome","The open letter","Paper and ink","Reading clearly","A familiar curve",
      "At the entrance","At the table","On the way home"][i],body:"The curve connects the printed details.",details:[],
  }));
  const image=(source:string):LayoutNode=>({type:"image",source,x:0,y:200,width:1000,height:700,fit:"contain",focusX:500,focusY:500});
  const text=(source:string,y:number):LayoutNode=>({type:"text",source,x:40,y,width:700,height:50,font:0,size:30,
    lineHeight:40,colour:1,align:"left"});
  return {alternative:"The entrance establishes the curve before the smaller details.",
    premise:"A welcome at the counter",recognition:"The curve connects the details",ending:"Return to the door",
    socialDecision:"The approved set concerns visits",experience:0,phase:"during",pace:55,intimacy:50,
    beats:[0,1,2].map(index=>({asset:"application",index,source:index%2,job:"View "+index,change:"Read the curve",
      transition:"Follow the detail",core:index===1,anchor:30+index*20,focusX:50,focusY:50,weight:65,contrast:50})),
    design:{version:2,headline:"A seat by the door",close:"Come in from the street.",essays,
      art:{subject:"The morning counter",specimen:["Morning","By the cup"],contour:[],lenses:[]},
      layout:{version:1,pages:[0,1,2].map(i=>({kind:"application",title:`application-${i}-title`,background:0,
        subject:`application-${i}`,full:true,nodes:[text(`application-${i}-title`,20),image(`application-${i}`),
          ...(i===0?[image("master"),...essays.map((_,j)=>text(`essay-${j}-title`,80+j*55))]:[])]}))}}};
}

async function fixture(){
  const bytes=new Map<string,Uint8Array>(),events:string[]=[];
  const usageEvents=new Map<string,UsageEvent>();
  const put=(id:string,data:Uint8Array):Asset=>{bytes.set(id,data);return {id,digest:hash(data)};};
  const images=await Promise.all([0,1,2,3,4].map(i=>sharp({create:{width:1536,height:1024,channels:3,
    background:{r:40+i*20,g:25,b:55}}}).composite([{input:{create:{width:700,height:320,channels:3,
      background:"#f6e5ca"}},left:130+i*30,top:180}]).png().toBuffer()));
  const logo=put("logo",images[0]),board=put("board",images[1]);
  const lock={projectId:"project",sessionId:"session",identityDigest:"a".repeat(64),coreDigest:"b".repeat(64)};
  const project:Project={lock,name:"Folio",core:"A familiar curve",story:JSON.stringify({narrative:"A welcome at the counter."}),
    svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0 H24 V24 H0Z"/></svg>',
    identity:"{}",fonts:[{family:"Noto Sans",role:"headline",weight:700},{family:"Noto Sans",role:"body",weight:400}],
    colours:[{name:"Paper",role:"canvas",hex:"#FFF3D7"},{name:"Ink",role:"ink",hex:"#10493F"}]};
  project.identity=JSON.stringify({fonts:project.fonts,colours:project.colours});
  const source={lock,boardId:"chosen",boardDigest:board.digest};
  const data:RunData={logo,state:{lock,revision:6,stage:"building",changes:[],approvalRevision:5,selectedBoardId:"chosen",
    boards:[{lock,id:"chosen",asset:board,pixelDigest:board.digest,title:"The counter",story:"A morning welcome."}],
    applications:[0,1,2].map(i=>({...source,id:"app-"+i,title:"Use "+i,purpose:"A visit "+i,asset:put("app-"+i,images[i+2])})),
    plan:{...source,research:board,media:[]}}};
  const proposal=storyboard();
  const io:JobIO={...checkedArtwork,...offlineResearch,
    async usageSink(event){usageEvents.set(event.id,event);},
    async read(ref){events.push("read");return bytes.get(ref.id)!;},
    async save(kind,data){events.push("save:"+kind);return put(kind+"-"+bytes.size,data);},
    async reserve(op){events.push("reserve:"+op);return true;},
    async received(_digest,outcome){events.push("received:"+outcome);},
    async fetch(_url,init){
      const request=JSON.parse(String(init?.body));events.push("fetch:"+(request.tools?"search":"editor"));
      if(request.tools)return Response.json({status:"completed",output:[{type:"web_search_call",status:"completed"},
        {type:"message",role:"assistant",content:[{type:"output_text",text:"Retail signage in West Africa",
          annotations:["one","two"].map(site=>({type:"url_citation",title:"Retail "+site,url:"https://"+site+".example/art"}))}]}]});
      return Response.json({status:"completed",output:[{type:"message",role:"assistant",content:[{type:"output_text",text:JSON.stringify({
        story:"A welcome at the counter.",applicationOrder:[0,1,2],mediaOrder:[],shoot:{shots:[]},storyboard:proposal})}]}]});
    },
  };
  return {project,data,events,io,proposal,board,usageEvents};
}

const run=(payload:RunData):Run=>({revision:8,stopped:false,expired:false,worker_id:null,remaining_calls:10,
  proof_digest:null,public_topic:"Retail identity in West Africa",payload});

test("A persisted rejected caption records one metadata-only planner hold before asset/provider I/O and cannot retry itself",async()=>{
  const {project,data,events,io,proposal,board,usageEvents}=await fixture();
  proposal.design!.essays[0].title=badCopy;
  const original:RunData={...data,edition:{research:board,boardDigest:board.digest,approvalRevision:5,
    applicationOrder:[0,1,2],mediaOrder:[],story:"A welcome at the counter.",storyboard:proposal},
    photography:{binding:"c".repeat(64),frames:[]},media:[board],files:{guide:board,kit:board,pages:[board]}};
  const held=await produce(project,original,"Retail identity in West Africa",config,io);
  assert.deepEqual(events,[]);
  assert.equal(held.state?.stage,"failed");
  assert.equal(held.state?.failure?.reason,"publication_copy_rejected");
  assert.equal(held.plannerRepair?.returnTo,"planner");
  assert.equal(held.plannerRepair?.reason,"camera or lighting directions");
  assert.equal(held.plannerRepair?.source,"essay-0-title");
  assert.equal(held.plannerRepair?.pageId,"page-01");
  assert.match(held.plannerRepair?.layerId??"",/^layer-\d+$/);
  for(const key of ["logo","edition","photography","media","files"] as const)assert.deepEqual(held[key],original[key]);
  assert.doesNotMatch(JSON.stringify(held.plannerRepair),/50mm|afternoon/);
  const view=projectScreen(project,run(held));
  assert.equal(view.deliveryReview,"blocked");
  assert.doesNotMatch(JSON.stringify(view),/plannerRepair|50mm|afternoon|essay-0-title/);
  assert.equal(localAssembly(held),false);
  assert.throws(()=>apply({project,run:run(held),identityRevision:1},{type:"retry"}),/unavailable/);
  assert.equal(await produce(project,held,"Retail identity in West Africa",config,io),held);
  assert.deepEqual(events,[]);
  assert.equal(usageEvents.size,1,"reopening a held edition must not record a new attempt");
  const [usage]=usageEvents.values();
  assert.equal(usage.status,"held");assert.equal(usage.step,"publication_copy_rejected");
  assert.equal(usage.engine,"studio");assert.equal(usage.provider,"local");assert.equal(usage.model,"publication");
  assert.equal(usage.sessionId,project.lock.sessionId);assert.equal(usage.runId,project.lock.identityDigest);
  assert.equal(usage.brandName,project.name);assert.equal(usage.usageKnown,true);
  assert.doesNotMatch(JSON.stringify(usage),/50mm|afternoon|essay-0-title/);
});

test("A fresh mocked planner rejection retains the named reason and dispatches no follow-up work",async t=>{
  const {project,data,events,io,proposal}=await fixture();
  t.mock.method(globalThis,"fetch",async()=>{throw Error("unexpected real network call");});
  proposal.design!.essays[0].title=badCopy;
  const held=await produce(project,data,"Retail identity in West Africa",config,io);
  assert.equal(held.state?.failure?.reason,"publication_copy_rejected");
  assert.equal(held.plannerRepair?.source,"essay-0-title");
  assert.equal(held.plannerRepair?.reason,"camera or lighting directions");
  assert.deepEqual(events.filter(e=>e.startsWith("reserve:")),["reserve:case:search","reserve:case:edit"]);
  assert.deepEqual(events.filter(e=>e.startsWith("fetch:")),["fetch:search","fetch:editor"]);
  assert.equal(events.at(-1),"received:invalid");
  assert(events.filter(e=>e.startsWith("save:")).every(e=>e==="save:research"));
  assert.equal(held.edition,undefined);
  assert.equal(held.files,undefined);
  assert.deepEqual(held.logo,data.logo);
  assert.deepEqual(held.state?.applications,data.state?.applications);
  const stopped=[...events];
  await produce(project,held,"Retail identity in West Africa",config,io);
  assert.deepEqual(events,stopped);
});

test("An existing photo-review reshoot hold retains a new manuscript rejection without any I/O",async()=>{
  const {project,data,events,io,proposal,board}=await fixture();
  proposal.design!.essays[0].title=badCopy;
  const prior:RunData={...data,state:{...data.state!,stage:"failed",failure:{reason:"photo_review_required",resume:"building"}},
    edition:{research:board,boardDigest:board.digest,approvalRevision:5,applicationOrder:[0,1,2],mediaOrder:[],
      story:"A welcome at the counter.",storyboard:proposal},
    photography:{binding:"c".repeat(64),frames:[],inspection:board,
      reshoot:{version:2,parent:"d".repeat(64),inspection:board,attempts:[1]}},
    features:{photos:[board],inspection:board},media:[board]};
  const held=await produce(project,prior,"Retail identity in West Africa",{...config,storyPhotos:true},io);
  assert.deepEqual(events,[]);
  assert.deepEqual(held.state?.failure,{reason:"publication_copy_rejected",resume:"building"});
  assert.equal(held.plannerRepair?.source,"essay-0-title");
  assert.equal(held.plannerRepair?.reason,"camera or lighting directions");
  for(const key of ["logo","edition","photography","features","media"] as const)assert.deepEqual(held[key],prior[key]);
  assert.equal(held.state?.pdf,undefined);
  assert.equal(held.files,undefined);
  assert.equal(prior.state?.failure?.reason,"photo_review_required");
});

test("Planner hold receipts discard non-structural or non-static error data",async()=>{
  const {project,data}=await fixture();
  const held=publicationRepairHold(project,data,new PublicationCopyRejected("Private rejected caption",{
    pageId:"name@example.invalid",layerId:"Camera directions",source:"Private rejected caption"}));
  assert.deepEqual(held.plannerRepair,{code:"publication_copy_rejected",returnTo:"planner",reason:"public copy requires planning"});
});
