import {checkedArtwork,offlineResearch,testProvider} from "./helpers/artwork-inspection";
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { openStudio, advanceStudio, type Asset } from "../src/lib/studio-live/studio-flow";
import { approvedStory, createStudioDirector, type StudioBrief, type DirectorConfig } from "../src/lib/studio-live/studio-director";
import {inspectDelivery} from "../src/lib/studio-live/inspect-delivery";
import {deliveryVersion,finalizeDelivery} from "../src/lib/studio-live/delivery-policy";
import type {SharedBrief} from "../src/lib/shared-brief-store";
import {produce,type JobIO} from "../src/lib/studio-live/jobs";
import {projectScreen,visibleAsset,type RunData} from "../src/lib/studio-live/project";
import {checkedShoot} from "../src/lib/studio-live/photography";
import {bookDirection} from "../src/lib/studio-live/case-direction";
import type {CaseStoryboard} from "../src/lib/studio-live/case-storyboard";
import {independentPrintReview,requestReshoot,requestRetouch,verifyEditorialReceipt} from "../src/lib/studio-live/editorial-job";
import type {LayoutNode,LayoutPage} from "../src/lib/studio-live/publication-plan";

test("Missing founder evidence cannot publish a generic substitute or the editor's proposal",()=>{
  assert.throws(()=>approvedStory("{}","Copy the model made up."),/missing_approved_story/);
  assert.equal(approvedStory('{"audience":"Local choirs."}',"Invent something."),"Local choirs.");
});

const config: DirectorConfig={...testProvider("test-model"),enabled:true,apiKey:"sk-"+"0".repeat(24),textModel:"test-model",
  imageModel:"gpt-image-2.6-flare",quality:"high"};
const digest=(b:Uint8Array)=>createHash("sha256").update(b).digest("hex");
const image=(n:number,level=6)=>sharp({create:{width:1536,height:1024,channels:3,
  background:{r:n,g:20,b:30}}}).composite([{input:{create:{width:700,height:320,channels:3,
    background:"#f6e5ca"}},left:120+n,top:180}]).png({compressionLevel:level}).toBuffer();
const research=(cited=true)=>({status:"completed",output:[
  {type:"web_search_call",status:"completed"},
  {type:"message",role:"assistant",content:[{type:"output_text",text:"Retail signage in West Africa",
    annotations:(cited?["one","two"]:["one","www.one"]).map(site=>
      ({type:"url_citation",title:"Retail "+site,url:"https://"+site+".example/art"}))}]}]});
const plan={concepts:[1,2,3].map(n=>({title:"Study "+n,purpose:"Purpose "+n,scene:"Moment "+n})),
  media:[{medium:"3D illustration",purpose:"Explain how parts fit"}]};
const directions={
  opening:"There’s a place by the window.",media:[],
  concepts:plan.concepts.map((c,i)=>({...c,feeling:"It feels familiar.",art:{
    evidence:"a familiar face at the counter",signature:"Light catches the edge of the counter.",
    composition:["Follow the queue into a tight cut.","Open with the wood grain, then pull back.","Read the shop reflected in the window."][i],
    light:"Soft side light",headline:"A seat by the door",support:"Take the long way home.",
    moments:[
      {view:"context",job:"Find the place",subject:["Street corner","A counter at dusk","A table by the window"][i],cue:"A lit edge"},
      {view:"action",job:"See the exchange",subject:"A returning visitor",cue:"A face turns into the light"},
      {view:"detail",job:"Remember the visit",subject:"Fingers on the counter",cue:"A bright strip across the hand"}
    ],channel:"Walk-in visits are the point of contact.",posts:[]
  }}))
};
const narrative="On the way home, a visitor spots a familiar face at the counter. That small welcome makes the trip worth taking.";
function storyboard(visuals:number[]):CaseStoryboard{
  const placement=(edge:"top"|"bottom"|"left"|"right",emphasis:number)=>({
    edge,emphasis,focusX:40,focusY:55,tone:"paper" as const,echo:"none" as const});
  const beat=(asset:"application"|"visual",index:number)=>({asset,index,source:index%2,
    job:"Carry the welcome into "+asset+" "+index,change:"Widen the view for recognition",transition:"Cut to the encounter",
    focusX:42,focusY:51,contrast:57,weight:70,core:index===1,anchor:asset==="application"?40+index*15:index*10});
  return {alternative:"Lead with the counter. The street view makes the entrance easier to recognise.",
    design:{version:1,headline:"A seat by the door",close:"Come in from the street.",
      art:{subject:"The morning counter",specimen:["Morning","By the cup"],contour:[],lenses:[],
        opening:placement("left",70),closing:placement("bottom",25)},
      essays:([
        ["brief","The first visit","A visitor can spot the arch from across the street."],
        ["mark","A doorway","The opening in the letter matches the door."],
        ["colour","Paper and ink","Light paper stands out against the dark wall."],
        ["type","Reading distance","Large type faces the street."],
        ["core","Around the bend","The arc runs around the counter."],
        ["use","At the entrance","A small curve points the way."],
        ["use","At the table","The same curve holds a name."],
        ["use","On the way home","The edge follows the curve of the handle."]
      ] as const).map(([kind,title,body],i)=>({kind,title,body,details:[],index:i<5?-1:i-5,
        composition:placement(kind==="type"?"right":kind==="brief"?"bottom":"top",30+i*5)}))},
    experience:2,phase:"after",premise:"First visit to the counter",recognition:"Recognise the arched canopy",
    ending:"Return to the visitor",socialDecision:"No profile in the approved set",pace:63,intimacy:77,
    beats:[...[0,1,2].map(i=>beat("application",i)),...visuals.map(i=>beat("visual",i))]};
}
async function fixture(developedCore?:unknown) {
  const files=new Map<string,Uint8Array>();
  const calls:{url:string;body:Record<string,unknown>}[]=[];
  const reserved:string[]=[];
  const edit={story:narrative,applicationOrder:[2,0,1],mediaOrder:[] as number[]};
  const io:JobIO={...checkedArtwork,...offlineResearch,
    async read(a){return files.get(a.id)!;},
    async save(kind,bytes){const id=kind+"-"+files.size;files.set(id,bytes);return {id,digest:digest(bytes)};},
    async reserve(op){reserved.push(op);return true;},
    async fetch(url,init){
      const body=JSON.parse(String(init?.body));
      calls.push({url:String(url),body});
      assert.equal(init?.redirect,"error");
      assert.equal(body.store,false);
      if (body.tools) return Response.json(research());
      if (body.input) return Response.json({status:"completed",output:[
        {type:"message",role:"assistant",content:[{type:"output_text",text:JSON.stringify(
          body.text?.format?.name==="studio_case_story"?{...edit,storyboard:storyboard(edit.mediaOrder)}:
          body.text?.format?.schema?.properties?.opening?{...directions,developedCore}:plan)}]}]});
      return Response.json({data:[{b64_json:(await image(calls.length)).toString("base64")}]});
    }
  };
  const logo:Asset=await io.save("board",await image(0));
  const b:StudioBrief={logo,lock:{projectId:"p",sessionId:"s",identityDigest:"a".repeat(64),
    coreDigest:"b".repeat(64)},name:"Private Brand",story:JSON.stringify({narrative}),identity:"Approved identity",
    core:"Approved core",publicTopic:"Retail identity in West Africa"};
  return {b,io,calls,reserved,files,edit,d:createStudioDirector(config,io)};
}

async function productShoot(){
  const {b,io,edit,reserved,files,calls}=await fixture();
  const {lock}=b;
  const shared:SharedBrief={version:1,sessionId:lock.sessionId,epoch:1,interview:1,revision:1,
    naming:{name:b.name,selection:[0,1],culture:null,route:"kept",review:{}},
    foundation:{evidence:["Coffee"],fields:[],refs:[],language:"",unanswered:[]},
    provenance:[{field:"offer",turn:1,value:"Coffee",original:"Coffee",status:"confirmed"},
      {field:"reach",turn:2,value:"Jos later",original:"Jos later",status:"confirmed"}],
    range:{heroes:["Coffee"],proposals:[{name:"Cold brew",reason:"A second format",category:"Drink",
      priceLevel:"Same tier",materials:"Glass",story:"The same beans for a longer journey"}]}};
  const project={...b,shared,svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0 H24 V24 H0Z"/></svg>',
    colours:[{name:"Ink",hex:"#331100",role:"Text"}],fonts:[{family:"Instrument Sans",role:"Headline"}]};
  const board=await io.save("board",await image(17));
  const source={lock,boardId:"selected",boardDigest:board.digest};
  const applications=await Promise.all([0,1,2].map(async n=>({...source,id:"app-"+n,title:"Use "+n,purpose:"Moment "+n,
    asset:await io.save("application",await image(40+n))})));
  const shoot={lighting:"Morning light",palette:"Roast and parchment",setting:"A warm café counter",lens:"Normal lens",
    shots:[{index:0,application:2,lead:"Coffee",composition:"Keep the bag beside its shadow"}]};
  Object.assign(edit,{mediaOrder:[0],shoot});
  const data:RunData={logo:b.logo,reviewedStory:"Only the founder and local PDF should see this sentence.",
    state:{lock,revision:6,stage:"building",changes:[],selectedBoardId:"selected",approvalRevision:5,applications,
      plan:{...source,research:board,media:[{medium:"studio photography",purpose:"The morning roast"}]},
      boards:[{id:"selected",asset:board,lock,title:"Counter",story:"Coffee.",pixelDigest:board.digest}]}};
  const step=(d:RunData)=>produce(project,JSON.parse(JSON.stringify(d)),b.publicTopic,config,io);
  return {step,data,applications,io,files,shoot,reserved,calls,project};
}

async function editorialFixture(){
  const f=await productShoot();
  f.data.logo=await f.io.save("logo",await sharp(Buffer.from(f.project.svg))
    .resize(1400,900,{fit:"contain",background:"#ffffff00"}).png().toBuffer());
  const editorial={lighting:"Warm directional light",setting:"A breakfast counter",palette:"Brown and ivory",lens:"85 mm",
    benchmarks:[{source:0,lesson:"Use a physical gesture",avoid:"Unrelated props"},
      {source:1,lesson:"Move from wide to macro",avoid:"Repetition"}],
    shots:[2,1,2,0,1].map((application,i)=>({role:i===0?"cover":i===1?"detail":"application",
      application,lead:"Coffee",shown:["Coffee"],purpose:"Our coffee "+i,composition:"Roasted beans, shot "+i,
      lettering:["Coffee"],benchmark:i%2}))};
  const decision={story:narrative,applicationOrder:[2,0,1],editorial,storyboard:storyboard([0,1])};
  const assessment=()=>({frames:editorial.shots.map((_,index)=>({index,lead:"Coffee",shown:["Coffee"],identity:true,
    packaging:true,lettering:true,colour:true,camera:true,realism:true,composition:true,claims:true,correction:""}))});
  const storyGrade={distinct:true,frames:[0,1].map(index=>({index,photographic:true,fitsOccasion:true,
    natural:true,unbranded:true,noLettering:true,noMerchandise:true,composition:true}))};
  let grade=assessment(),images=0;
  f.io.fetch=async(url,init)=>{
    const body=JSON.parse(String(init?.body));
    f.calls.push({url:String(url),body});
    if(body.tools)return Response.json(research());
    if(body.images)return Response.json({data:[{b64_json:(await image(67+images++)).toString("base64")}]});
    const reply=body.text.format.name==="studio_story_review"?storyGrade:
      body.text.format.name==="studio_editorial"?decision:body.text.format.schema.properties.cover?
      Object.fromEntries(["cover","detail","firstUse","secondUse","thirdUse"].map((slot,i)=>[slot,grade.frames[i]])):grade;
    return Response.json({status:"completed",output:[
      {type:"message",role:"assistant",content:[{type:"output_text",text:JSON.stringify(reply)}]}]});
  };
  const step=(d:RunData)=>produce(f.project,JSON.parse(JSON.stringify(d)),f.project.publicTopic,
    {...config,photography:"editorial"},f.io);
  return {...f,editorial,decision,grade,reset:()=>{grade=assessment();},step};
}
test("The case editor links the shoot to real source slots, preserves the offer and binds original application order",async()=>{
  const {step,data,editorial,reserved}=await editorialFixture();
  const frame=editorial.shots[2];
  frame.application=0;
  await assert.rejects(step(data),/wrong_photo_source/);
  frame.application=2;
  frame.shown.push("Cold brew");
  await assert.rejects(step(data),/unapproved_photo_offer/);
  frame.shown.pop();
  frame.lettering.push("Now available in Jos");
  await assert.rejects(step(data),/conflicting_photo_brief/);
  frame.lettering.pop();
  editorial.benchmarks[0].lesson="Now available in Jos";
  await assert.rejects(step(data),/conflicting_photo_brief/);
  editorial.benchmarks[0].lesson="Use a physical gesture";
  editorial.benchmarks[1].source=0;
  await assert.rejects(step(data),/missing_editorial_benchmarks/);
  assert.ok(reserved.every(s=>s==="case:search"||s==="case:edit"));
});
test("The case director places actual artwork, validates references and keeps the storyboard private",async()=>{
  const {decision,step,data,project,calls,reserved}=await editorialFixture();
  const planned=await step(data);
  assert.deepEqual(reserved,["case:search","case:edit"]);
  assert.match(JSON.stringify(calls.at(-1)!.body),/storyboard/);
  const d=bookDirection(project,planned);
  assert.deepEqual(d.connections,[2]);
  assert.deepEqual(d.frames.map(f=>f.related),[0,2,0,1,2]);
  assert.deepEqual(d.anchor,[0,10,70,40,55]);
  assert.deepEqual([d.pace,d.intimacy,d.frames[2].weight],[63,77,70]);
  assert.doesNotMatch(JSON.stringify(d),/arched canopy|visitor|counter|source|recognition/);
  const tampered=structuredClone(planned);
  tampered.edition!.storyboard!.beats[0].anchor=12;
  await assert.rejects(step(tampered),/stale_photography/);
  for(const patch of [{source:12},{focusX:-1},{weight:91.7},{job:"Use name@example.com"},
    {index:1},{job:decision.storyboard.beats[2].job}]){
    decision.storyboard=storyboard([0,1]);
    Object.assign(decision.storyboard.beats[0],patch);
    await assert.rejects(step(data),/invalid_case_storyboard/);
  }
  decision.storyboard=storyboard([0]);
  await assert.rejects(step(data),/invalid_case_storyboard/);
  decision.storyboard={...storyboard([0,1]),experience:3};
  await assert.rejects(step(data),/invalid_case_storyboard/);
  assert.ok(reserved.every(s=>s==="case:search"||s==="case:edit"));
});
test("New commissions require page direction and a selected graphic before a contour can go to press",async()=>{
  const {decision,step,data,project,reserved}=await editorialFixture();
  const old=decision.storyboard.design!;
  delete old.art!.opening;
  delete old.art!.closing;
  for(const essay of old.essays)delete essay.composition;
  await assert.rejects(step(data),/missing_design_manuscript/);
  decision.storyboard=storyboard([0,1]);
  const manuscript=decision.storyboard.design!;
  manuscript.art!.contour=[90,64,10,64,90];
  manuscript.essays[4].composition!.echo="gesture";
  await assert.rejects(step(data),/unapproved_graphic/);
  Object.assign(project,{coreOptions:[{id:"none"},{id:"type"},{id:"graphics",devices:["Arch"]}]});
  for(const id of ["none","type"] as const){
    data.developedCore={elements:[id],idea:"Let the words lead.",graphics:[]};
    await assert.rejects(step(data),/unapproved_graphic/);
  }
  data.developedCore={elements:["graphics"],idea:"The arch frames the entrance.",
    graphics:[{device:"Arch",role:"Identify the door",variation:"Widen for the counter",limit:"One per scene"}]};
  assert.deepEqual((await step(data)).edition?.storyboard?.design,manuscript);
  assert.ok(reserved.every(s=>s==="case:search"||s==="case:edit"));
});

async function publicationEditorialFixture(){
  const fixture=await editorialFixture();
  const {decision,project}=fixture;
  project.identity=JSON.stringify({fonts:[{family:"Fraunces",weight:700,role:"display"},
    {family:"Atkinson Hyperlegible",weight:400,role:"body"}],colours:[{hex:"#331100"},{hex:"#FFFFE2"}]});
  const old=decision.storyboard.design!;
  const text=(source:string,x=60,y=60,width=850,height=150):LayoutNode=>({type:"text",source,x,y,width,height,
    font:0,size:55,lineHeight:70,colour:0,align:"left"});
  const picture=(source:string,x=0,y=0,width=1000,height=1000):LayoutNode=>({type:"image",source,x,y,width,height,
    fit:"contain",focusX:500,focusY:500});
  const roles=["cover","core","application","application","application"] as const;
  const titles=["headline","essay-4-title","essay-7-title","essay-5-title","essay-6-title"];
  const pages:LayoutPage[]=roles.map((kind,i)=>({kind,title:titles[i],background:1,subject:`visual-${i}`,full:true,
    nodes:[picture(`visual-${i}`),text(titles[i],i%2?480:60,i%2?710:60,i%2?460:850,180)]}));
  pages[0].nodes.push(picture("master",60,780,220,150));
  for(const [i,kind] of ["story","logo","colour","type"].entries()){
    pages.push({kind:kind as LayoutPage["kind"],title:`essay-${i}-title`,background:i%2,subject:"",full:false,
      nodes:[text(`essay-${i}-title`),text(`essay-${i}-body`,60,330,810,220),...(kind==="logo"?[picture("master",450,660,450,260)]:[])]});
  }
  decision.storyboard.design={version:2,headline:old.headline,close:old.close,
    essays:old.essays.map(({composition,...essay})=>essay),
    art:{subject:old.art!.subject,specimen:old.art!.specimen,lenses:[],contour:[]},layout:{version:1,pages}};
  return {...fixture,pages};
}

test("The live case planner accepts free page layers and rejects nonexistent content before commissioning photos",async()=>{
  const {step,data,reserved,calls,pages}=await publicationEditorialFixture();
  const planned=await step(data);
  assert.equal(planned.edition?.storyboard?.design?.version,2);
  assert.deepEqual(planned.edition?.storyboard?.design?.layout,{version:1,pages});
  assert.match(JSON.stringify(calls.at(-1)!.body),/positioned layers/);
  assert.doesNotMatch(JSON.stringify(planned.edition!.storyboard!.design),/"edge"|"opening"|"composition"/);
  const source=pages[0].nodes[1];assert.equal(source.type,"text");
  if(source.type!=="text")throw Error("fixture");
  for(const invalid of ["essay-99-title","application-19-purpose","new-invented-caption"]){
    source.source=invalid;
    await assert.rejects(step(data),/invalid_publication_layout/);
  }
  source.source="headline";
  const visual=pages[0].nodes[0];assert.equal(visual.type,"image");
  if(visual.type!=="image")throw Error("fixture");
  visual.source="visual-99";
  await assert.rejects(step(data),/invalid_publication_layout/);
  visual.source="visual-0";
  pages[2].kind="story";
  await assert.rejects(step(data),/missing_publication_view/);
  assert(reserved.every(operation=>operation==="case:search"||operation==="case:edit"));
});

test("The live case planner rejects a missing master before issuing a photographic commission",async()=>{
  const {step,data,reserved,calls,pages}=await publicationEditorialFixture();
  for(const page of pages)page.nodes=page.nodes.filter(node=>node.type!=="image"||node.source!=="master");
  // The shared layout preflight now requires an official primary master before assembly validation.
  await assert.rejects(step(data),/invalid_publication_layout/);
  assert.deepEqual(reserved,["case:search","case:edit"]);
  assert.equal(calls.length,2);
  assert(calls[0].body.tools);
  assert.equal((calls[1].body.text as {format:{name:string}}).format.name,"studio_editorial");
  assert(calls.every(call=>!call.body.images));
});

test("The live case planner rejects omitted system copy before issuing a photographic commission",async()=>{
  const {step,data,reserved,calls,pages}=await publicationEditorialFixture();
  // The required mark essay still exists in the manuscript, but none of its
  // title or body is placed. All replacement tokens and photographs are valid.
  for(const page of pages){
    if(page.title==="essay-1-title")page.title="headline";
    for(const node of page.nodes)if(node.type==="text"&&["essay-1-title","essay-1-body"].includes(node.source))node.source="headline";
  }
  await assert.rejects(step(data),/native_system_coverage/);
  assert.deepEqual(reserved,["case:search","case:edit"]);
  assert.equal(calls.length,2);
  assert(calls[0].body.tools);
  assert.equal((calls[1].body.text as {format:{name:string}}).format.name,"studio_editorial");
  assert(calls.every(call=>!call.body.images));
});
test("Existing photography follows approved audience evidence without a new plan or a brand-name lookup",async()=>{
  const {data,project,reserved,editorial}=await editorialFixture();
  const board=data.state!.boards[0];
  const order=[2,0,1];
  const previous:RunData={...data,edition:{research:board.asset,
    approvalRevision:data.state!.approvalRevision!,boardDigest:board.asset.digest,
    story:narrative,applicationOrder:order,mediaOrder:editorial.shots.map((_,i)=>i),
    editorial:{...editorial,shots:editorial.shots.map((s,i)=>({...s,role:i===0?"cover":i===1?"detail":"application"}))}},
    reviewedStory:"I grew up nearby. Riders find a route on the folded map before the ferry arrives.",
    features:{photos:[board.asset,data.logo!]}};
  project.shared.naming!.selection.push(2);
  project.shared.provenance!.push({field:"audience",turn:3,status:"confirmed",
    original:"Riders on the ferry",value:"Riders on the ferry"});
  const apps=data.state!.applications!.map((a,i)=>({...a,title:["Folded map","Station clock","Ticket"][i]}));
  previous.state={...previous.state!,applications:apps};
  const a=bookDirection(project,previous);
  assert.equal(a.frames.at(-1)?.related,1);
  assert.deepEqual(a,bookDirection({...project,name:"Different name"},previous));
  assert.equal(a.anchor,undefined);
  project.shared.naming!.selection.pop();
  assert.equal(bookDirection(project,previous).frames.at(-1)?.related,-1);
  editorial.benchmarks[0].lesson="Order the sharp close-up to isolate the material.";
  assert.notEqual(a.frames[0].contrast,bookDirection(project,previous).frames[0].contrast);
  assert.deepEqual(reserved,[]);
});
test("Approved proposal artwork stays original even if the editor suggests a reconstruction",async()=>{
  const {data,applications,reserved,step,project}=await editorialFixture();
  applications[2].purpose="Coffee with a proposed Cold Brew concept.";
  const choice=await step(data);
  assert.equal(choice.edition?.editorial,undefined);
  assert.deepEqual(choice.edition?.mediaOrder,[]);
  assert.deepEqual(choice.edition?.applicationOrder,[2,0,1]);
  const direction=bookDirection(project,choice);
  assert.deepEqual(direction.frames,[]);
  assert.deepEqual(direction.applications?.map(a=>a.anchor),[70,40,55]);
  assert.deepEqual(direction.applications?.map(a=>a.related),[0,1,2]);
  assert.equal(choice.edition?.storyboard?.beats.length,3);
  await assert.rejects(step({...choice,edition:{...choice.edition!,binding:undefined}}),/stale_case_direction/);
  assert.deepEqual(reserved,["case:search","case:edit"]);
});
test("Five directed photographs and a bound visual decision precede the real case PDF and kit",async()=>{
  const {step,data,project,io,files,reserved,grade,reset,calls}=await editorialFixture();
  let d=await step(data);
  assert.ok(d.edition?.editorial);
  const stale=structuredClone(d);
  stale.edition!.editorial!.lighting="Different";
  await assert.rejects(step(stale),/stale_photography/);
  for(let i=0;i<5;i++){
    d=await step(d);
    assert.equal(d.media!.length,i+1);
    assert.equal(d.files,undefined);
    const body=calls.at(-1)!.body;
    assert.equal((body.images as unknown[]).length,i?4:3);
    const source=d.edition!.editorial!.shots[i].application;
    assert.match(String(body.prompt),new RegExp("approved application "+source+" — primary artwork"));
    assert.ok(!String(body.prompt).includes("approved application "+((source+1)%3)+" — primary artwork"));
    assert.ok(String(body.prompt).includes(i%2?"Move from wide to macro":"Use a physical gesture"));
    assert.ok(!String(body.prompt).includes("Only the founder"));
  }
  const old=d.media!.map(a=>a.digest);
  grade.frames[3].lettering=false;
  grade.frames[3].correction="Restore the approved accents";
  d=await step(d);
  assert.deepEqual(d.photography!.corrections?.map(f=>f.index),[3]);
  d=await step(d);
  assert.match(String(calls.at(-1)!.body.prompt),/approved accents/);
  assert.deepEqual(d.media!.map((a,i)=>a.digest===old[i]),[true,true,true,false,true]);
  // Three passing photographs must never authorize a mixed illustrated
  // export. An operator can request just the two failed exposures.
  grade.frames[0].packaging=false;
  const chosen=await step(d);
  assert.equal(chosen.state?.failure?.reason,"photo_review_required");
  assert.equal(chosen.photography?.selection,undefined);
  assert.equal(chosen.files,undefined);
  const before=reserved.length;
  const revision=await requestReshoot(project,chosen,io.read);
  assert.equal(revision.photography?.reshoot?.inspection.digest,chosen.photography?.inspection?.digest);
  assert.equal(revision.photography?.reshoot?.version,2);
  const altered=structuredClone(revision);
  altered.media![2]={id:"replaced",digest:old[3]};
  altered.photography!.frames[2].output=altered.media![2].digest;
  await assert.rejects(step(altered),/stale_reshoot/);
  await assert.rejects(step({...revision,photography:{...revision.photography!,selection:[4,1,2]}}),/full_photography_required/);
  const fresh=await step(await step(revision));
  assert.deepEqual(fresh.media!.map((a,i)=>a.digest===chosen.media![i].digest),[false,true,true,false,true]);
  assert.equal(fresh.files,undefined);
  assert.deepEqual(reserved.slice(before),["case:photo:0:reshoot","case:photo:3:reshoot"]);
  const failedAgain=await step(fresh);
  assert.equal(reserved.at(-1),"case:reshoot-review");
  assert.equal(failedAgain.state?.failure?.reason,"photo_review_required");
  assert.equal(failedAgain.files,undefined);
  await assert.rejects(requestReshoot(project,failedAgain,io.read),/reshoot_unavailable/);
  await assert.rejects(requestRetouch(project,failedAgain,io.read),/retouch_unavailable/);
  // With only two clean views there is no usable editorial selection.
  grade.frames[1].colour=false;
  const pdfCount=()=>[...files.keys()].filter(k=>k.startsWith("pdf-")).length;
  const priorPdfs=pdfCount();
  const held=await step(d);
  await assert.rejects(requestReshoot(project,held,io.read),/reshoot_limit/);
  assert.equal(held.state?.failure?.reason,"photo_review_required");
  assert.equal(held.files,undefined);
  assert.notEqual(held.photography?.inspection?.digest,d.photography?.inspection?.digest);
  assert.equal(projectScreen(project,{payload:held,revision:1,expired:false,stopped:false,
    worker_id:null,proof_digest:null,public_topic:project.publicTopic}).deliveryReview,"blocked");
  assert.equal(pdfCount(),priorPdfs);
  await assert.rejects(requestRetouch(project,d,io.read),/retouch_unavailable/);
  const retouch=await requestRetouch(project,held,io.read);
  assert.equal(retouch.photography!.retouch?.digest,held.photography!.inspection?.digest);
  const newExposure=await step(await step(await step(retouch)));
  assert.equal(newExposure.photography?.frames[3].attempts,3);
  assert.equal(reserved.at(-1),"case:photo:3:retouch");
  assert.equal(newExposure.files,undefined);
  const stop=await step(newExposure);
  assert.equal(stop.state?.failure?.reason,"photo_review_required");
  assert.equal(stop.files,undefined);
  await assert.rejects(requestRetouch(project,stop,io.read),/retouch_unavailable/);
  reset();
  const successful=await step(fresh);
  assert.equal(successful.files,undefined);
  await verifyEditorialReceipt(project,successful,io.read);
  const revisionCalls=reserved.length;
  const revisedPdf=await step(successful);
  assert.equal(revisedPdf.state?.stage,"verifying");
  assert.equal(reserved.length,revisionCalls);
  assert.deepEqual(revisedPdf.files!.spreads!.flatMap(s=>s.kind==="application"&&s.full?[s.image]:[]).sort(),
    fresh.media!.slice(2).map(ref=>ref.digest).sort());
  const inspected=await step(newExposure);
  assert.equal(reserved.at(-1),"case:retouch-review");
  assert.ok(inspected.photography?.retouch);
  assert.equal(inspected.files,undefined);
  assert.equal((await step(inspected)).state?.stage,"verifying");
  d=await step(d);
  assert.equal(d.files,undefined);
  assert.ok(d.photography?.inspection);
  const tampered=structuredClone(d);
  tampered.media![0]=tampered.media![1];
  await assert.rejects(step(tampered),/stale_photo_frame/);
  const reviewed=reserved.length;
  const done=await step(d);
  assert.equal(reserved.length,reviewed);
  assert.equal(done.state?.stage,"verifying");
  const {proof}=await inspectDelivery(project,done,io.read,async()=>"");
  assert.equal(proof.assets.filter(a=>a.photo?.editorial).length,10);
  assert.ok(!proof.issues.some(x=>x.includes("differs from")||x.includes("inconsistent")));
  assert.equal((await step(done)).state?.stage,"failed");
  assert.ok(!done.deliveryApproval);
});

test("A seven-photo publication binds both story views and all three applications before private review",async()=>{
  const {step,data,project,io,reserved,calls,decision}=await editorialFixture();
  // A human-led story must work without a graphic contour.
  assert.equal(decision.storyboard.intimacy,77);
  assert.deepEqual(decision.storyboard.design!.art!.contour,[]);
  let current=await step(data);
  for(let i=0;i<6;i++)current=await step(current);
  const products=current.media!,start=reserved.length;
  const storyStep=(d:RunData)=>produce(project,d,project.publicTopic,{...config,photography:"editorial",storyPhotos:true},io);
  const first=await storyStep(current);
  await assert.rejects(step(first),/unverified_story_shoot/);
  const checked=await storyStep(await storyStep(first));
  const [portrait,gesture,inspection]=calls.slice(-3);
  assert.match(String(portrait.body.prompt),/after.*experience/);
  assert.match(String(gesture.body.prompt),/Coffee/);
  for(const {body} of [portrait,gesture,inspection])
    assert.doesNotMatch(JSON.stringify(body),/arched canopy|Only the founder|Jos later|black coffee|ceramic cup/);
  assert.equal(checked.files,undefined);
  assert.deepEqual(checked.media,products);
  const photos=checked.features!.photos;
  assert.equal(photos.length,2);
  await assert.rejects(step({...checked,features:{...checked.features!,photos:[photos[1],photos[0]]}}),/invalid_story_shoot/);
  const done=await step(checked);
  assert.deepEqual(reserved.slice(start),["case:story:0","case:story:1","case:story-review"]);
  const pages=done.files!.spreads!;
  assert.ok(pages.every((page,i)=>page.publication&&page.edition===2&&page.page===done.files!.pages[i].digest));
  assert.equal(pages[0].kind,"story");
  assert.ok(pages.some(page=>page.kind==="cover"&&page.full&&page.image===products[0].digest));
  assert.ok(pages.some(page=>page.kind==="story"&&page.image===photos[0].digest));
  assert.ok(pages.some(page=>page.kind==="feature"&&page.image===photos[1].digest));
  assert.deepEqual(pages.flatMap(page=>page.kind==="application"&&page.full?[page.image]:[]).sort(),products.slice(2).map(a=>a.digest).sort());
  for(const spreads of [pages.map((p,i)=>i?p:{...p,title:"Mismatched"}),[...pages].reverse()]){
    await assert.rejects(inspectDelivery(project,{...done,files:{...done.files!,spreads}},io.read,async()=>""),
      /invalid_mobile_edition/);
  }
  const {proof}=await inspectDelivery(project,done,io.read,async()=>"");
  assert.equal(proof.assets.filter(a=>a.photo?.editorial).length,10);
  assert.equal(proof.assets.filter(a=>a.path.startsWith("Visuals/")).length,7);
  assert.ok(!proof.issues.some(x=>x.includes("differs from")||x.includes("inconsistent")));
  assert.equal(done.state?.stage,"verifying");
  assert(!done.deliveryApproval);
  const screen=projectScreen(project,{payload:done,revision:1,expired:false,stopped:false,
    worker_id:null,proof_digest:null,public_topic:project.publicTopic});
  assert(!screen.delivery&&photos.every(a=>!visibleAsset(screen,a.digest)));
  await assert.rejects(inspectDelivery(project,{...done,features:undefined},io.read,async()=>""),/invalid_publication_images/);
});

test("One independent composition check preserves every exposure and never signs delivery",async()=>{
  const {step,data,project,io,reserved,grade,reset}=await editorialFixture();
  const director=createStudioDirector({...config,photography:"editorial"},io);
  let d=await step(data);
  for(let i=0;i<5;i++)d=await step(d);
  grade.frames[3].packaging=false;
  const held=await step(await step(await step(d)));
  const fresh=await step(await requestReshoot(project,held,io.read));
  const mismatch=await step(fresh),request=digest(Buffer.from("assessment"));
  const attempt=(snapshot:RunData)=>independentPrintReview(project,snapshot,project.publicTopic,
    {request,status:"saved",prior:snapshot.photography?.inspection},io.read,director);
  const chargeCount=reserved.length;
  await assert.rejects(attempt(mismatch),/not_composition_only/);
  assert.equal(reserved.length,chargeCount);
  grade.frames[3].packaging=true;
  grade.frames[3].composition=false;
  const composition=await step(fresh);
  const stillHeld=await attempt(composition);
  assert.equal(stillHeld.state?.failure?.reason,"photo_review_required");
  assert.deepEqual(stillHeld.media,composition.media);
  assert(!stillHeld.files&&!stillHeld.deliveryApproval);
  await assert.rejects(verifyEditorialReceipt(project,stillHeld,io.read),/photo_review_required/);
  await assert.rejects(attempt(stillHeld),/print_review_unavailable/);
  reset();
  const checked=await attempt(composition);
  assert.equal(reserved.at(-1),"case:print-review");
  assert.equal(checked.photography?.printReview?.prior?.digest,composition.photography?.inspection?.digest);
  assert.deepEqual(checked.media,composition.media);
  assert.equal(checked.state?.stage,"building");
  assert(!checked.files&&!checked.deliveryApproval);
  await verifyEditorialReceipt(project,checked,io.read);
  await assert.rejects(attempt(checked),/print_review_unavailable/);
  const badFormat=await independentPrintReview(project,fresh,project.publicTopic,{request,status:"invalid"},io.read,director);
  assert.equal(badFormat.photography?.printReview?.status,"invalid");
  assert.deepEqual(badFormat.media,fresh.media);
  await verifyEditorialReceipt(project,badFormat,io.read);
});

test("Photography rejects invented leads and conflicts with the approved offer before requesting images",async()=>{
  const {data,step,shoot,reserved}=await productShoot();
  const first=shoot.shots[0];
  for(const lead of ["Cold brew","Tea"]){
    first.lead=lead;
    await assert.rejects(step(data),/unapproved_photo_lead/);
  }
  first.lead="Coffee";
  first.application=3;
  await assert.rejects(step(data),/invalid_shoot/);
  first.application=1;
  for(const [copy,reason] of [["Now available in Jos",/conflicting_photo_brief/],
    ["A package for ₦4500",/conflicting_photo_brief/],["Please contact me at name@example.com",/invalid_shoot/]] as const){
    first.composition=copy;
    await assert.rejects(step(data),reason);
  }
  shoot.shots=[];
  await assert.rejects(step(data),/invalid_shoot/);
  assert.ok(reserved.every(op=>op.startsWith("case:")));
});

test("The same packaging proof cannot lead with two different products or repeat an identical shot",async()=>{
  const {shoot}=await productShoot();
  const media=[0,1].map(i=>({medium:"Photography",purpose:"Scene "+i}));
  const evidence={facts:[],range:{heroes:["Coffee","Drip bags"],proposals:[]}};
  shoot.shots.push({...shoot.shots[0],index:1});
  assert.throws(()=>checkedShoot(shoot,[0,1],media,evidence),/duplicate_shot/);
  shoot.shots[1].composition="Continue the shadow";
  shoot.shots[1].lead="Drip bags";
  assert.throws(()=>checkedShoot(shoot,[0,1],media,evidence),/conflicting_photo_lead/);
  shoot.shots[1].application=1;
  assert.deepEqual(checkedShoot(shoot,[0,1],media,evidence),shoot);
  assert.throws(()=>checkedShoot(shoot,[0,1],[{...media[0],medium:"Photo of clear glass bottles"},media[1]],
    {...evidence,facts:["Amber glass"]}),/conflicting_photo_brief/);
});

test("A crash after saving a photograph replays the same receipt even with reordered database keys",async()=>{
  const {step,data,io,files,reserved}=await productShoot();
  const receipts=new Map<string,Asset>();
  io.receipts={async recall(key){return receipts.get(key);},async remember(key,a){receipts.set(key,a);}};
  const plan=await step(data);
  io.fetch=async()=>Response.json({data:[{b64_json:(await image(38)).toString("base64")}]});
  const first=await step(plan);
  assert.equal(first.photography?.frames[0].method,"protected");
  const reordered=JSON.parse(JSON.stringify(plan,(_key,value)=>
    value&&typeof value==="object"&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).reverse()):value));
  const resumed=await step(reordered);
  assert.deepEqual(resumed.media,first.media);
  assert.deepEqual(reserved,["case:search","case:edit","media:0"]);
  files.set(first.media![0].id,Buffer.from("wrong stored photograph"));
  await assert.rejects(step(plan),/studio_asset_changed/);
  await assert.rejects(step(first),/studio_asset_changed/);
  assert.equal(reserved.length,3);
});

test("A legacy repair reads complete existing artwork offline and replans only missing authorized work",async()=>{
  const {project,io,applications,data,reserved,step}=await productShoot();
  const state=data.state!,plan=state.plan!;
  const edition={mediaOrder:[0],applicationOrder:[0,1,2],research:plan.research,story:narrative,
    approvalRevision:state.approvalRevision!,boardDigest:plan.boardDigest};
  const old={...data,edition};
  const offline=(d:RunData)=>produce(project,d,"Retail identity in West Africa",{...config,enabled:false},io);
  await assert.rejects(offline(old),/incomplete_photo_receipt/);
  const art=applications[2].asset;
  const existing={...old,state:{...state,plan:{...plan,media:[{...plan.media[0],existing:art}]}}};
  // A historical placeholder cannot substitute for the actual approved master.
  await assert.rejects(offline(existing),/studio_logo_mismatch/);
  const logo=await io.save("logo",await sharp(Buffer.from(project.svg)).png().toBuffer());
  const repaired=await offline({...existing,logo});
  assert.deepEqual(repaired.media,[art]);
  assert.equal(repaired.state?.stage,"verifying");
  assert.deepEqual(reserved,[]);
  const planned=await step(old);
  assert.ok(planned.edition?.binding);
  assert.equal(planned.files,undefined);
  assert.deepEqual(reserved,["case:search","case:edit"]);
});

test("Changing the approval, source art, locked shoot or saved frame blocks export before any new dispatch",async()=>{
  const {data,step,applications,files,reserved}=await productShoot();
  const planned=await step(data);
  const before=reserved.length;
  const state=planned.state!;
  await assert.rejects(step({...planned,state:{...state,approvalRevision:8}}),/stale_case_direction/);
  await assert.rejects(step({...planned,state:{...state,applications:[...applications].reverse()}}),/stale_photography/);
  const edition=structuredClone(planned.edition!);
  edition.shoot!.shots[0].application=0;
  await assert.rejects(step({...planned,edition}),/stale_photography/);
  await assert.rejects(step({...planned,media:[applications[0].asset]}),/stale_photography/);
  files.set(applications[1].asset.id,await image(113));
  await assert.rejects(step(planned),/studio_asset_changed/);
  assert.equal(reserved.length,before);
  assert.ok(![...files.keys()].some(k=>k.startsWith("pdf-")));
});

test("Only rejected pixels get one correction. Two mismatches quarantine generated art and keep the reviewed product",async()=>{
  const {data,step,io,calls,reserved,files,applications}=await productShoot();
  const planned=await step(data);
  const outcomes:string[]=[];
  io.received=async(_,outcome)=>{outcomes.push(outcome);};
  const bad=await image(234);
  io.fetch=async(url,init)=>{
    calls.push({url:String(url),body:JSON.parse(String(init?.body))});
    return Response.json({data:[{b64_json:bad.toString("base64")}]});
  };
  const retry=await step(planned);
  assert.equal(retry.photography?.retry,0);
  assert.equal(retry.files,undefined);
  assert.equal(retry.media?.length,0);
  const safe=await step(retry);
  assert.deepEqual(reserved,["case:search","case:edit","media:0","media:0:repair"]);
  assert.deepEqual(outcomes,["invalid","invalid"]);
  assert.deepEqual(safe.media,[applications[2].asset]);
  assert.equal(safe.photography?.frames[0].attempts,2);
  assert.equal(safe.photography?.frames[0].method,"approved");
  assert.ok(![...files.values()].some(bytes=>digest(bytes)===digest(bad)));
  assert.equal(safe.state?.stage,"building");
  assert.equal(safe.files,undefined);
  assert.ok(calls.slice(-2).every(c=>(c.body.images as unknown[]).length===5));
  assert.match(String(calls.at(-1)!.body.prompt),/Correction pass/);
  assert.doesNotMatch(JSON.stringify(calls),/Only the founder and local PDF/);
  await assert.rejects(step({...safe,media:[applications[0].asset]}),/stale_photo_frame/);
  assert.equal(reserved.length,4);
});

test("Unknown, unavailable and unbudgeted photos neither auto-retry nor create a PDF",async()=>{
  for(const reason of ["network","queued","allowance"]){
    const {step,data,io,reserved,files}=await productShoot();
    const planned=await step(data);
    if(reason==="allowance")io.reserve=async()=>false;
    let sent=0;
    io.fetch=async()=>{
      sent++;
      if(reason==="network")throw Error("connection lost");
      return Response.json({status:"queued"});
    };
    await assert.rejects(step(planned),/ai_provider_unavailable|studio_(pending|budget_denied)/);
    assert.equal(sent,reason==="allowance"?0:1);
    assert.ok(!reserved.includes("media:0:repair"));
    assert.ok(![...files.keys()].some(k=>k.startsWith("pdf-")));
  }
});


test("Each board gets its own composition and only the chosen visual decisions reach applications",async()=>{
  const {b,d,calls,io}=await fixture();
  const identity=JSON.stringify({colours:["Ink"],decision:{heroes:["Tea"],conceptsOnly:["Flask"],unverifiedResearch:"Unverified study"}});
  const r=await d.boards({...b,identity});
  const instructions=String(calls[1].body.instructions);
  assert.match(instructions,/recognise with the logo covered/);
  for(const [i,c] of directions.concepts.entries()){
    const prompt=String(calls[2+i].body.prompt);
    assert.match(prompt,/three independent/i);
    assert.match(prompt,/Tea/);
    assert.doesNotMatch(prompt,/Unverified study|Flask/);
    assert.doesNotMatch(prompt,/left 50%|top 75%|top.left square|a familiar face at the counter/i);
    assert.ok(prompt.includes(c.art.signature)&&prompt.includes(c.art.composition));
    assert.ok(!prompt.includes(directions.concepts[(i+1)%3].art.composition));
    assert.ok(r.boards[i].direction?.includes(c.art.signature));
  }
  const initial=openStudio(b.lock,r.boards);
  const chosen=advanceStudio(initial,b.lock,1,{type:"select",boardId:r.boards[1].id});
  await d.plan(b,chosen);
  const followup=JSON.stringify(calls.at(-1)!.body.input);
  assert.ok(followup.includes(directions.concepts[1].art.composition));
  assert.ok(!followup.includes(directions.concepts[0].art.composition));
  const project={...b,svg:"",fonts:[],colours:[]};
  const data=await produce(project,{logo:b.logo,openingArt:r.boards[2].asset},b.publicTopic,config,io);
  assert.equal(data.openingArt,undefined);
  const screen=(payload:RunData)=>projectScreen(project,{revision:1,stopped:false,expired:false,worker_id:null,
    proof_digest:null,public_topic:b.publicTopic,payload});
  assert.equal(screen(data).boards[0].openingImage,undefined);
  assert.equal(screen({...data,openingArt:r.boards[0].asset}).boards[0].openingImage,r.boards[0].asset.digest);
  assert.ok(!JSON.stringify(screen(data)).includes("Light catches the edge"));
});

test("A weak or unsafe moodboard route blocks the set before any image request",async()=>{
  for(const [change,expected] of [
    [(x:typeof directions)=>{x.concepts[1].art.composition=x.concepts[0].art.composition;},/repeated_board_idea/],
    [(x:typeof directions)=>{x.concepts[0].art.moments=x.concepts[2].art.moments.slice().reverse();},/repeated_board_idea/],
    [(x:typeof directions)=>{x.concepts[1].art.evidence="award winning bakery";},/unverified_board_evidence/],
    [(x:typeof directions)=>{x.concepts[2].art.moments[1].view="detail";},/limited_board_views/],
    [(x:typeof directions)=>{x.concepts[0].art.headline="Render a scene of our collection";},/unsafe_board_copy/],
    [(x:typeof directions)=>{x.concepts[1].art.channel="Contact info@example.org";},/unsafe_studio_request/]
  ] as const){
    const {b,d,io,reserved}=await fixture();
    const reply=structuredClone(directions);
    change(reply);
    io.fetch=async()=>Response.json(reserved.length===1?research():{status:"completed",output:[
      {type:"message",role:"assistant",content:[{type:"output_text",text:JSON.stringify(reply)}]}]});
    await assert.rejects(d.boards(b),expected);
    assert.deepEqual(reserved,["boards:search","boards:direction"]);
  }
});

test("A later oversized route stops the set before any image reservation or direction receipt",async()=>{
  const {b,d,io,reserved}=await fixture();
  const reply=structuredClone(directions);
  reply.concepts[2].scene="a".repeat(1550);
  reply.concepts[2].art.moments.forEach(m=>{m.subject+="b".repeat(150);});
  const accepted:string[]=[];
  io.receipts={async recall(){return undefined;},async remember(key){accepted.push(key);}};
  io.fetch=async()=>Response.json(reserved.length===1?research():{status:"completed",output:[
    {type:"message",role:"assistant",content:[{type:"output_text",text:JSON.stringify(reply)}]}]});
  await assert.rejects(d.boards({...b,identity:"x".repeat(9900),core:"y".repeat(920)}),/studio_prompt_length/);
  assert.deepEqual(reserved,["boards:search","boards:direction"]);
  assert.equal(accepted.length,1);
});

test("only relevant cited research can reach a private design plan",async()=>{
  const {b,io,reserved,d}=await fixture();
  io.fetch=async()=>Response.json(JSON.parse(JSON.stringify(research()).replaceAll("Retail","Trucks")));
  await assert.rejects(d.boards({...b,publicTopic:"Lagos tailoring"}),/search_irrelevant/);
  await assert.rejects(d.boards({...b,publicTopic:"Trucks in Lagos"}),/search_irrelevant/);
  assert.deepEqual(reserved,["boards:search","boards:search"]);
});

test("flat proofs and re-encoded duplicate boards fail before publication",async()=>{
  const {b,io,reserved,d}=await fixture();
  const original=io.fetch!;
  let current=await sharp({create:{width:1536,height:1024,channels:3,background:"#345678"}}).png().toBuffer();
  io.fetch=async(url,init)=>JSON.parse(String(init?.body)).images?
    Response.json({data:[{b64_json:current.toString("base64")}]}) : original(url,init);
  await assert.rejects(d.boards(b),/blank_artwork/);
  const first=await image(7,1),second=await image(7,9);
  assert.notEqual(digest(first),digest(second));
  io.fetch=async(url,init)=>JSON.parse(String(init?.body)).images?
    Response.json({data:[{b64_json:(reserved.at(-1)==="board-1"?first:second).toString("base64")}]}) : original(url,init);
  await assert.rejects(d.boards(b),/duplicate_board_pixels/);
  assert.equal(reserved.at(-1),"board-2");
});

test("the application plan rejects repeated purposes before rendering any application",async()=>{
  const {b,io,d,reserved}=await fixture();
  const boards=await d.boards(b);
  const selected=advanceStudio(openStudio(b.lock,boards.boards),b.lock,1,
    {type:"select",boardId:boards.boards[0].id});
  const original=io.fetch!;
  const bags={concepts:["Bag","Carry bag","Shopping bag"].map((title,i)=>({
    title,purpose:"Carry the purchase home",scene:"Scene "+i})),media:[]};
  io.fetch=async(url,init)=>JSON.parse(String(init?.body)).tools?original(url,init):
    Response.json({status:"completed",output:[{type:"message",role:"assistant",content:[
      {type:"output_text",text:JSON.stringify(bags)}]}]});
  await assert.rejects(d.plan(b,selected),/duplicate_application_purpose/);
  assert.deepEqual(reserved.slice(5),["applications:search","applications:direction"]);
});

test("an interrupted run reuses validated outputs only, including the first completed board",async()=>{
  const {b,io,d,reserved,files}=await fixture();
  const receipts=new Map<string,Asset>();
  io.receipts={async recall(key){return receipts.get(key);},async remember(key,a){receipts.set(key,a);}};
  const send=io.fetch!;
  io.fetch=async(url,init)=>reserved.length===4?new Response(null,{status:503}):send(url,init);
  await assert.rejects(d.boards(b),{message:"ai_provider_http_error",status:503});
  assert.equal(receipts.size,3);
  const result=await d.boards(b);
  assert.deepEqual(reserved,["boards:search","boards:direction","board-1","board-2","board-2","board-3"]);
  assert.deepEqual((await d.boards(b)).boards,result.boards);
  files.set(result.boards[0].asset.id,Buffer.from("damaged"));
  await assert.rejects(d.boards(b),/asset_changed/);
  assert.equal(reserved.length,6);
});

test("selected board and approved set drive research, story and checked delivery",async()=>{
  const {b,io,calls,reserved,edit,d,files}=await fixture();
  const shared:SharedBrief={version:1,sessionId:b.lock.sessionId,epoch:1,interview:1,revision:1,
    naming:{name:b.name,selection:[0],culture:null,route:"kept",review:{}},
    foundation:{evidence:["Coffee"],fields:[],refs:[],language:"",unanswered:[]},
    provenance:[{field:"offer",turn:1,value:"Coffee",original:"Coffee",status:"confirmed"}],
    range:{heroes:["Coffee"],proposals:[]}};
  const p={...b,shared,svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0 H24 V24 H0Z"/></svg>',
    mark:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0 H24 L12 24Z"/></svg>',
    colours:[{name:"Ink",hex:"#331100",role:"Text"},{name:"Sand",hex:"#FFF1DD",role:"Paper"}],
    fonts:[{family:"Instrument Sans",role:"Headline"}]};
  let data:RunData={};
  const step=async()=>{data=await produce(p,data,b.publicTopic,config,io);};
  const screen=()=>projectScreen(p,{revision:1,stopped:false,expired:false,worker_id:null,
    proof_digest:null,public_topic:b.publicTopic,payload:data});
  await step();
  const board=data.state!.boards[2];
  const wing=Buffer.from(await io.read(data.mark!));
  assert.notEqual(digest(wing),data.logo!.digest);
  for(const call of calls.filter(c=>c.body.images)){
    const refs=call.body.images as {image_url:string}[];
    assert.equal(refs.length,2);
    assert.ok(refs[1].image_url.endsWith(wing.toString("base64")));
  }
  data.state=advanceStudio(data.state!,p.lock,1,{type:"select",boardId:board.id});
  await step();
  await step();
  await assert.rejects(d.caseStudy(b,data.state!),/stale_studio_job/);
  data.state=advanceStudio(data.state!,p.lock,4,{type:"approve"});
  assert.equal(screen().buildPhase,"research");
  edit.applicationOrder=[1,1,2];
  await assert.rejects(step(),/invalid_case_sequence/);
  edit.applicationOrder=[2,0,1];
  edit.story="An unverified national award in 2018 made this the first shop on the moon.";
  await step();
  assert.equal(data.edition?.story,narrative);
  assert.equal(screen().buildPhase,"assembly");
  assert.deepEqual(reserved.slice(-2),["case:search","case:edit"]);
  assert.doesNotMatch(JSON.stringify(calls.at(-2)!.body),/Private|base64/);
  const input=JSON.stringify(calls.at(-1)!.body.input);
  for(const ref of [data.logo!,board.asset,...data.state!.applications!.map(a=>a.asset),data.mark!])
    assert.ok(input.includes(Buffer.from(await io.read(ref)).toString("base64")));
  assert.match(input,/approvedDerivedMark/);
  assert.match(String(calls.at(-1)!.body.instructions),/Its source token is mark/);
  assert.equal(visibleAsset(screen(),data.edition!.research.digest),undefined);
  const before=calls.length;
  await step();
  assert.equal(screen().stage,"verifying");
  assert.equal(screen().delivery,undefined);
  const pdf=data.state!.pdf!.asset.digest;
  assert.equal(visibleAsset(screen(),pdf),undefined);
  for(const file of [data.files!.guide,data.files!.kit]){
    const original=files.get(file.id)!;
    files.delete(file.id);
    assert.equal((await produce(p,data,b.publicTopic,config,io)).state?.stage,"failed");
    files.set(file.id,original.slice(0,-8));
    assert.equal((await produce(p,data,b.publicTopic,config,io)).state?.stage,"failed");
    files.set(file.id,original);
  }
  assert.ok(Buffer.from(await io.read(data.files!.kit)).includes(p.mark));
  await step();
  assert.equal(screen().delivery,undefined);
  assert.equal(screen().deliveryReview,"pending",JSON.stringify(data.deliveryIssues));
  const {proof}=await inspectDelivery(p,data,io.read,async()=>"");
  assert.deepEqual(proof.issues,[]);
  assert.equal(proof.version,deliveryVersion(p,JSON.parse(JSON.stringify(data))));
  assert.notEqual(proof.version,deliveryVersion({...p,productionCount:51},data));
  assert.ok(proof.creative);
  assert.deepEqual(proof.creative.pages,proof.assets.filter(a=>a.path.startsWith("Pages/")).sort((a,b)=>a.path.localeCompare(b.path)).map(a=>a.id));
  assert.deepEqual(proof.creative.applications.map(a=>a.title).sort(),data.state!.applications!.map(a=>a.title).sort());
  assert.ok(proof.creative.moodboard);
  const creative={moodboard:{id:proof.creative.moodboard.id,continuity:"The canopy casts the same soft shadow across the table and storefront."},pages:proof.creative.pages,applications:proof.creative.applications.map(a=>a.id),
    recognition:"The arch repeats at each point of sale.",craft:true,pacing:true,colour:true,verdict:"approve",
    social:{kind:"omitted",reason:"This edition covers visits to the counter."}};
  const decision={creative,...{facts:true,clean:true,master:true,typography:true,concepts:true},version:proof.version,reviewer:"Test reviewer",
    checkedAssets:proof.assets.map(a=>a.id),
    scenes:proof.assets.filter(a=>a.kind==="image").map(a=>({id:a.id,shown:["Coffee"],lead:"Coffee"})),promised:proof.paths};
  const release=(body:unknown)=>finalizeDelivery(p,data,proof,body,"local-reviewer");
  assert.ok(release({...decision,creative:undefined}).problems?.length);
  assert.ok(release({...decision,creative:{...creative,moodboard:{...creative.moodboard,id:"wrong"}}}).problems?.length);
  const {correctCopy,currentDesign}=await import("../src/lib/studio-live/case-correction");
  const patch={version:proof.version,action:"correct_copy",key:"0.title",before:"The first visit",after:"The first morning at the counter, before the morning crowd arrives"};
  const reprint=await correctCopy(p,data,proof,patch,"editor",io);
  assert.equal(reprint.deliveryApproval,undefined);
  assert.equal(currentDesign(reprint)?.essays[0].title,patch.after);
  assert.equal(reprint.files!.guide.digest,data.files!.guide.digest);
  assert.equal(reprint.files!.pages.filter((v,i)=>v.digest!==data.files!.pages[i].digest).length,1);
  const changedPath="Pages/"+String(reprint.corrections![0].page+1).padStart(2,"0")+".jpg";
  const held={...reprint,deliveryIssues:[changedPath+" · old wording","Applications/01.png · retained"]};
  assert.deepEqual((await inspectDelivery(p,held,io.read,async()=>"")).proof.issues,held.deliveryIssues);
  assert.deepEqual((await inspectDelivery(p,held,io.read,async()=>patch.after)).proof.issues,["Applications/01.png · retained"]);
  assert.ok(proof.creative.copyFields?.some(f=>f.key==="specimen.0"));
  const checked=await inspectDelivery(p,reprint,io.read,async()=>"");
  assert.equal(checked.proof.creative!.changedPages!.length,1);
  assert.notEqual(checked.proof.version,proof.version);
  assert.ok(finalizeDelivery(p,reprint,checked.proof,decision,"editor").problems?.length);
  await assert.rejects(correctCopy(p,reprint,checked.proof,patch,"editor",io),/stale_copy_correction/);
  const again=await correctCopy(p,reprint,checked.proof,{...patch,version:checked.proof.version,before:patch.after,after:"The morning queue"},"editor",io);
  assert.equal(again.corrections?.length,2);
  assert.equal(currentDesign(again)?.essays[0].title,"The morning queue");
  assert.deepEqual(again.corrections?.map(e=>e.page),[reprint.corrections![0].page,reprint.corrections![0].page]);
  assert.equal(before,calls.length);
  assert.ok(finalizeDelivery(p,data,{...proof,creative:undefined},decision,"local-reviewer").problems?.length);
  assert.ok(release({...decision,promised:decision.promised.slice(1)}).problems?.length);
  assert.ok(release({...decision,scenes:decision.scenes.slice(1)}).problems?.length);
  const leak=await inspectDelivery(p,data,io.read,async()=>"Capture the concept store shelf application in real retail context…");
  assert.ok(leak.proof.issues.some(i=>i.includes("production instructions")));
  assert.ok(finalizeDelivery(p,data,leak.proof,decision,"local-reviewer").problems?.length);
  const reread=await inspectDelivery(p,{...data,deliveryIssues:leak.proof.issues},io.read,async()=>"");
  assert.deepEqual(reread.proof.issues,leak.proof.issues);
  const approved=release(decision);
  assert.ok(approved.data,JSON.stringify(approved.problems));
  data=approved.data;
  assert.equal(data.deliveryApproval?.version,deliveryVersion(p,data));
  assert.equal(screen().stage,"revealed");
  assert.equal(screen().delivery?.story,narrative);
  const delivery=screen().delivery!;
  assert.equal(delivery.kitFileCount,proof.paths.length);
  const receipt=data.deliveryApproval!;
  assert.deepEqual(receipt.creative,creative);
  assert.ok(!JSON.stringify(screen()).includes(creative.recognition));
  assert.deepEqual(receipt.checkedAssets,decision.checkedAssets);
  data.deliveryApproval={version:receipt.version};
  assert.equal(screen().delivery?.kitFileCount,undefined,"no guess for older receipts");
  data.deliveryApproval={...receipt,promised:proof.paths.slice(1)};
  assert.equal(screen().delivery?.kitFileCount,undefined,"no count for a changed file list");
  data.deliveryApproval=receipt;
  assert.equal(delivery.spreads!.length,delivery.pages.length);
  const pictures=screen().applications;
  assert.ok(delivery.spreads!.every(p=>p.edition===2));
  assert.deepEqual(delivery.spreads!.flatMap(p=>p.kind==="application"&&p.full?[p.image]:[]).sort(),
    pictures.map(p=>p.image).sort());
  assert(!Buffer.from(await io.read(data.files!.kit)).includes("arched canopy"));
  // Neither private research nor an unrecognised image can become visible via page metadata.
  const privateImage=data.edition!.research.digest;
  data.files!.spreads![0]={kind:"cover",image:privateImage,title:"Cover",copy:"Test"};
  assert.notEqual(data.deliveryApproval?.version,deliveryVersion(p,data));
  assert.equal(screen().delivery?.spreads,undefined);
  assert.equal(visibleAsset(screen(),privateImage),undefined);
  assert.equal(visibleAsset(screen(),pdf)?.mime,"application/pdf");
  assert.equal(calls.length,before);
  assert.deepEqual(data.media,[]);
});

test("Verified black logo raster names are not mistaken for phone numbers during delivery",async()=>{
  const {b,io}=await fixture();
  const {lock}=b;
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="240" height="45" viewBox="0 0 240 45"><path fill="#000000" fill-rule="evenodd" d="M5 5L235 5L235 40L5 40Z"/></svg>';
  const project={...b,svg,productionCount:29,
    colours:[{name:"White",role:"canvas",hex:"#ffffff"},{name:"Black",role:"ink",hex:"#000000"}],
    fonts:[{role:"Headline",family:"Instrument Sans"}]};
  const logo=await io.save("logo",await sharp(Buffer.from(svg)).png().toBuffer());
  const board=await io.save("board",await image(17));
  const source={lock,boardId:"selected",boardDigest:board.digest};
  const applications=await Promise.all([1,2,3].map(async n=>({...source,id:"a"+n,title:"Test "+n,purpose:"Serve "+n,
    asset:await io.save("application",await image(30+n))})));
  const built=await produce(project,{logo,reviewedStory:narrative,
    edition:{research:board,applicationOrder:[0,1,2],mediaOrder:[],story:narrative,approvalRevision:5,boardDigest:board.digest},
    state:{lock,revision:6,stage:"building",changes:[],selectedBoardId:"selected",approvalRevision:5,applications,
      plan:{...source,research:board,media:[]},
      boards:[{id:"selected",asset:board,lock,title:"Counter",story:"Coffee.",pixelDigest:board.digest}]}},
    b.publicTopic,config,io);
  const {proof}=await inspectDelivery(project,built,io.read,async()=>"");
  assert.ok(proof.paths.includes("Production/art-logo/logo-000000-512.png"));
  assert.ok(proof.assets.some(a=>a.path==="Production/art-logo/logo-000000.pdf"&&a.kind==="pdf"));
  assert.ok(!proof.issues.includes("Unsafe archive filename."),JSON.stringify(proof.issues));
});

test("explicit activation, approved logo bytes and budget are required before sending",async()=>{
  const {b,io,calls,reserved,d}=await fixture();
  await assert.rejects(createStudioDirector({...config,enabled:false},io).boards(b),/director_disabled/);
  await assert.rejects(d.boards({...b,logo:{...b.logo,digest:"d".repeat(64)}}),/asset_changed/);
  await assert.rejects(d.boards({...b,publicTopic:"user@example.org"}),/invalid_studio_brief/);
  assert.deepEqual(reserved,[]);
  io.reserve=async()=>false;
  await assert.rejects(d.boards(b),/budget_denied/);
  assert.equal(calls.length,0);
});

test("no visual generation follows uncited or failed research, no automatic retry",async()=>{
  const {b,io,reserved,d}=await fixture();
  io.fetch=async()=>Response.json(research(false));
  await assert.rejects(d.boards(b),/search_uncited/);
  assert.deepEqual(reserved,["boards:search"]);
  io.fetch=async()=>Response.json({message:"do not share"},{status:429});
  await assert.rejects(d.boards(b),{message:"studio_http_429"});
  assert.deepEqual(reserved,["boards:search","boards:search"]);
});

test("the authorized selection drives private planning, complete scenes, one revision and optional media",async()=>{
  const {b,io,calls,reserved,d}=await fixture();
  const result=await d.boards(b);
  const evidence=JSON.parse(Buffer.from(await io.read(result.research)).toString());
  assert.deepEqual(evidence.research.sources.map((s:{url:string})=>s.url),
    ["https://one.example/art","https://two.example/art"]);
  const initial=openStudio(b.lock,result.boards);
  await assert.rejects(d.plan(b,initial),/stale_studio_job/);
  assert.equal(reserved.length,5);
  const board=initial.boards[1];
  const chosen=advanceStudio(initial,b.lock,1,{type:"select",boardId:board.id});
  const planned=advanceStudio(chosen,b.lock,2,{type:"plan",plan:await d.plan(b,chosen)});
  await assert.rejects(d.applications({...b,references:[b.logo]},planned),/studio_plan_mismatch/);
  const apps=await d.applications(b,planned);
  assert.ok(apps.every(a=>a.boardDigest===board.asset.digest));
  const review=advanceStudio(planned,b.lock,3,{type:"applications",applications:apps});
  const requested=advanceStudio(review,b.lock,4,{type:"request_change",applicationId:apps[1].id,
    note:"Change a label."});
  await assert.rejects(d.revise(b,requested,apps[0].id),/revision_unrequested/);
  const revision=await d.revise(b,requested,apps[1].id);
  const amended=advanceStudio(requested,b.lock,5,{type:"revise",application:revision});
  const building=advanceStudio(amended,b.lock,6,{type:"approve"});
  await assert.rejects(d.media(b,building,5),/media_unplanned/);
  await d.media(b,building,0);

  assert.equal(calls.length,12);
  assert.equal(reserved.length,calls.length);
  assert.equal(calls.filter(c=>c.body.tools).length,2);
  for(const c of calls.filter(c=>c.body.tools)){
    assert.equal(c.url,"https://offline.invalid/research");
    assert.ok(JSON.stringify(c.body).includes(b.publicTopic));
    assert.ok(!JSON.stringify(c.body).includes("Private"));
    assert.equal(c.body.max_tool_calls,2);
  }
  const url=async(a:Asset)=>"data:image/png;base64,"+Buffer.from(await io.read(a)).toString("base64");
  const selected=await url(board.asset),logo=await url(b.logo);
  assert.ok(JSON.stringify(calls[6].body.input).includes(selected));
  for (const [i,c] of calls.entries()){
    if(c.body.input) continue;
    assert.equal(c.url,"https://api.openai.com/v1/images/edits");
    const refs=(c.body.images as {image_url:string}[]).map(v=>v.image_url);
    assert.equal(refs[0],logo);
    assert.ok(String(c.body.prompt).includes(b.core));
    if(i>6&&i!==10) assert.equal(refs[1],selected);
    if(i===8||i===9)assert.equal(refs.length,i-5);
    if(i===10){
      assert.equal(refs.at(-2),selected);
      assert.equal(refs.at(-1),await url(apps[1].asset));
      assert.match(String(c.body.prompt),/Change a label/);
    }
    if(i===11){
      assert.match(String(c.body.prompt),/3D illustration/);
      assert.deepEqual(refs,[logo,selected,...await Promise.all(amended.applications!.map(a=>url(a.asset)))]);
      assert.ok(!refs.includes(await url(apps[1].asset)),"superseded label reached the new visual");
    }
  }
});

test("The research call develops one shared idea and carries it into every board without an extra request",async()=>{
  const availableElements:NonNullable<StudioBrief["availableElements"]>=[
    {id:"type",title:"Type",detail:"Rounded headline"},
    {id:"colour",title:"Colour",detail:"Warm red"},
    {id:"graphics",title:"Illustration",detail:"A wooden train"}];
  const design={elements:["graphics","colour","type"],idea:"The red train runs along the rounded letters to connect each home."};
  const {b,calls,io,d,reserved}=await fixture(design);
  const result=await d.boards({...b,availableElements});
  assert.deepEqual(result.developedCore,design);
  const receipt=JSON.parse(Buffer.from(await io.read(result.research)).toString());
  assert.deepEqual(receipt.plan.developedCore,design);
  assert.equal(receipt.research.sources.length,2);
  assert.deepEqual(reserved,["boards:search","boards:direction","board-1","board-2","board-3"]);
  assert.ok(JSON.stringify(calls[1].body).includes("availableElements"));
  for(const call of calls.slice(2)){
    assert.ok(String(call.body.prompt).includes(design.idea));
    assert.ok(String(call.body.prompt).includes(b.core));
  }
  for(const elements of [[],["type","type"],["imagery"],["type","colour","graphics","type"]]){
    const bad=await fixture({...design,elements});
    const {withRepairs,takeRepairs}=await import("../src/lib/repair-log");
    await withRepairs(async()=>{
      const repaired=await bad.d.boards({...bad.b,availableElements});
      assert.ok(repaired.developedCore?.elements.length);
      assert.ok(takeRepairs().some(note=>note.step==="core-design"));
    });
  }
  const unsafe=await fixture({...design,idea:"Email name@example.org."});
  await assert.rejects(unsafe.d.boards({...unsafe.b,availableElements}),/unsafe_studio_request/);
});

test("The director can choose no supporting graphics, or assign each approved device its own job",async()=>{
  const availableElements:NonNullable<StudioBrief["availableElements"]>=[
    {id:"none",title:"No supporting graphics",detail:"Let the photographs carry the story."},
    {id:"graphics",title:"A graphic family",detail:"Stitch and fold",devices:["Stitch","Fold"]}];
  const idea="An open book carries the colours through each scene.";
  const devices=[{device:"Stitch",role:"Close the edge",variation:"Wrap the label",limit:"One edge at a time"},
    {device:"Fold",role:"Mark a chapter",variation:"Open wider",limit:"Only across the spine"}];
  for(const design of [{elements:["none"],idea,graphics:[]},{elements:["graphics"],idea,graphics:devices}]){
    const {d,b,calls}=await fixture(design);
    const boards=await d.boards({...b,availableElements});
    assert.deepEqual(boards.developedCore,design);
    for(const call of calls.slice(2)){
      assert.match(String(call.body.prompt),design.elements[0]==="none"?/no supporting graphics/i:/Only across the spine/);
    }
  }
  for(const design of [{elements:["none","graphics"],idea,graphics:[]},{elements:["none"],idea,graphics:devices},
    {elements:["graphics"],idea,graphics:[]},{elements:["graphics"],idea,graphics:[devices[0],devices[0]]},
    {elements:["graphics"],idea,graphics:[{...devices[0],device:"Star"}]}]){
    const {d,b,reserved}=await fixture(design);
    const repaired=await d.boards({...b,availableElements}).catch(error=>error);
    assert.ok(repaired instanceof Error||repaired.developedCore);
  }
});

test("only a complete, unusable reply restores credit; an uncertain transport or storage failure does not",async()=>{
  const {b,io,d}=await fixture();
  const outcomes:string[]=[];
  const send=io.fetch!;
  io.received=async(_key,result)=>{outcomes.push(result);};
  for(const response of [new Response("{"),new Response(null),Response.json({status:"completed",output:[]})]){
    io.fetch=async()=>response;
    await assert.rejects(d.boards(b),/invalid_studio_reply|studio_search_missing/);
  }
  assert.deepEqual(outcomes,["invalid","invalid","invalid"]);
  outcomes.length=0;
  io.fetch=async()=>new Response("{}",{headers:{"content-length":"1234"}});
  await assert.rejects(d.boards(b),/studio_provider_error/);
  io.fetch=async()=>new Response(new ReadableStream({start(controller){controller.error(Error("disconnected"));}}));
  await assert.rejects(d.boards(b),/studio_provider_error/);
  io.fetch=async()=>Response.json({status:"queued"});
  await assert.rejects(d.boards(b),/studio_pending/);
  assert.deepEqual(outcomes,["pending"]);
  io.fetch=send;
  io.save=async()=>{throw Error("storage failure");};
  await assert.rejects(d.boards(b),/storage failure/);
  assert.deepEqual(outcomes,["pending","validated"]);
});

test("manual retry after a rejected direction reuses the good search and completes all three boards",async()=>{
  const {b,io,d,reserved}=await fixture();
  const receipts=new Map<string,Asset>();
  io.receipts={async recall(key){return receipts.get(key);},async remember(key,a){receipts.set(key,a);}};
  const send=io.fetch!;
  const results:string[]=[];
  io.received=async(_key,result)=>{results.push(result);};
  io.fetch=async(url,init)=>reserved.length===2?Response.json({status:"completed",output:[]}):send(url,init);
  await assert.rejects(d.boards(b),/invalid_studio_reply/);
  assert.deepEqual(results,["validated","invalid"]);
  const {boards}=await d.boards(b);
  assert.equal(boards.length,3);
  assert.deepEqual(reserved,["boards:search","boards:direction","boards:direction","board-1","board-2","board-3"]);
  assert.equal(receipts.size,5);
  assert.equal(results.filter(r=>r==="invalid").length,1);
});

test("Headlines, closing lines and type samples cannot turn proposals into products",async()=>{
  const {decision,step,data,reserved}=await editorialFixture();
  for(const field of ["headline","close","subject","specimen","body"]){
    decision.storyboard=storyboard([0,1]);
    const d=decision.storyboard.design!;
    if(field==="specimen")d.art!.specimen[0]="Cold brew";
    else if(field==="subject")d.art!.subject="Cold brew";
    else if(field==="body")d.essays[0].body="Cold brew";
    else d[field as "headline"|"close"]="Cold brew";
    await assert.rejects(step(data),/conflicting_design_copy/);
  }
  decision.storyboard=storyboard([0,1]);
  const d=decision.storyboard.design!;
  d.close="We are launching in Jos.";
  await assert.rejects(step(data),/invalid_design_notes/);
  d.close="The morning table.";
  const crop={slot:"use" as const,index:2,x:50,y:45,zoom:220};
  d.art!.windows=[crop];
  await assert.rejects(step(data),/premature_photo_details/);
  for(const windows of [[crop,crop],[{...crop,index:0}],[{...crop,x:-1}],[{...crop,zoom:900}]]){
    d.art!.windows=windows;
    await assert.rejects(step(data),/invalid_design_notes/);
  }
  assert.ok(reserved.every(s=>s==="case:search"||s==="case:edit"));
});

test("Studio keeps optional image, text and cache counts without manufacturing a dollar charge",async()=>{
  const {b,io,d}=await fixture();
  const receipts:unknown[]=[];
  io.received=async(_,status,usage,cost)=>{receipts.push([status,JSON.parse(JSON.stringify(usage)),cost]);};
  io.fetch=async()=>Response.json({status:"completed",usage:{input_tokens:90,output_tokens:15,
    input_tokens_details:{image_tokens:70,text_tokens:20,cached_tokens:12,untrusted:"ignore"}},
    output:[]});
  await assert.rejects(d.boards(b));
  assert.deepEqual(receipts,[["invalid",{provider:"openai",model:"test-model",inputTokens:90,outputTokens:15,
    searches:0,inputImageTokens:70,inputTextTokens:20,cachedInputTokens:12},undefined]]);
});
