import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import sharp from "sharp";
import {initialMemory,type AvaMemory} from "../src/lib/ava-supervisor";
import {brandMemoryContext} from "../src/lib/brand-memory";
import {saveFoundation} from "../src/lib/shared-brief";
import type {BriefSql} from "../src/lib/shared-brief-store";
import {buildSharedIdentityContext} from "../src/lib/identity-engine/context";
import {projectLogoBrief} from "../src/lib/identity-engine/logo-project";
import {planLogo} from "../src/lib/identity-engine/logo-strategy";
import {freshIdentityState} from "../src/lib/identity-engine/store";
import {checkCampaignWords,comparePresentations,type Presentation} from "../src/lib/studio-live/board-presentation";
import {planningContext} from "../src/lib/studio-live/planning-context";
import {photoBinding} from "../src/lib/studio-live/photography";
import {createStudioDirector,type StudioBrief} from "../src/lib/studio-live/studio-director";
import {advanceStudio,openStudio} from "../src/lib/studio-live/studio-flow";
import {projectScreen} from "../src/lib/studio-live/project";
import {produce,type JobIO} from "../src/lib/studio-live/jobs";
import {checkedArtwork,offlineResearch,testProvider} from "./helpers/artwork-inspection";
import {add} from "./naming-fixtures";

const brands=[
  {name:"Ìlérí",topic:"Skincare",heroes:["Body oil","Shea balm"],signal:"Raw linen wraps the amber glass.",voice:"Soft and quiet",other:/Dawnfold|coffee|drip bags/i},
  {name:"Dawnfold",topic:"Coffee",heroes:["Whole beans","Drip bags"],signal:"A sunrise stripe identifies each roast.",voice:"Bold and expressive",other:/Ìlérí|linen|shea balm/i}
];
async function project(brand:typeof brands[number]){
  const id="session-"+brand.topic;
  const memory:AvaMemory={...initialMemory(),done:true,range:{heroes:brand.heroes,proposals:[]},
    materials:{stage:"established",business:brand.topic,keep:"",change:"",references:[],uploads:[],
      assets:[{kind:"name",note:brand.name,disposition:"keep"}]}};
  add(memory,"offer","confirmed","We sell "+brand.heroes.join(" and ")+".");
  add(memory,"audience","confirmed","People with busy mornings.");
  add(memory,"difference","confirmed",brand.signal);
  add(memory,"feeling","confirmed",brand.voice);
  add(memory,"origin","declined","Do not share the recipe.");
  const sql:BriefSql=async<T>(q:string)=>q.startsWith("select payload")?[]:[{} as T];
  const shared=await saveFoundation(sql,id,memory,1,1);
  shared.direction={revision:1,status:"selected",selected:{title:"Just in time",idea:"Everyday rituals",
    difference:brand.signal,example:"An ordinary morning.",vision:"Future vision draft.",mission:"Internal mission draft."}};
  shared.research=[{stage:"foundation",provider:"fixture",at:"today",scope:brand.topic,status:"completed",
    uncertainty:"Written material",sources:[{purpose:"comparison",finding:"A published folding technique.",checkedAt:"today",
      url:"https://example.org/study",title:"Techniques"}]}];
  const record={owner:{id,semantic_consent:true,semantic_consent_revision:1,link_label:"Offline",
    respondent_name:"Test Owner",respondent_email:"staff@example.invalid"},interview:{memory,revision:1,consent_revision:1,
    lease:null,busy:false},naming:null,identity:freshIdentityState(),logoApproved:false};
  const logo=projectLogoBrief(id,{...record,sharedBrief:shared},true,true);
  const identity=buildSharedIdentityContext({session_id:id,supplied_name:brand.name});
  const state={...freshIdentityState(),...identity,registration:{at:"today",by:"Reviewer",notes:"",research:"",proof:"",paper:"",
    sourceRevision:"",reviewRevision:1,selectionDigest:"",lettering:brand.name,fontsChecked:true,inspected:true}};
  const registered={...state,registration:{...state.registration,studioStyleVersion:1 as const}};
  const planning=planningContext(registered,shared);
  const narrowed=planningContext(registered,{...shared,naming:{...shared.naming!,narrowed:true}});
  return {logo,planning,shared,narrowed,legacy:planningContext(state,shared)};
}
test("Current evidence influences reviewed Logo anchors, style and Studio without becoming copy, search terms or historical approval data",async()=>{
  for(const brand of brands){
    const {logo,planning,shared,legacy,narrowed}=await project(brand);
    const lines=brandMemoryContext(shared,"logo");
    assert.ok(lines.some(s=>s.includes(brand.signal)));
    const plan=planLogo(logo.brief,logo.symbolEvidence!.slice(0,12));
    for(const value of lines)assert.ok(plan.anchors.some(a=>a.label==="Brand DNA"&&a.value===value));
    const voice=brand.voice.split(" ")[0].toLowerCase();
    assert.ok(logo.styleEvidence?.typeSignals.includes(voice),JSON.stringify(logo.styleEvidence));
    assert.ok(logo.styleEvidence?.colourSignals.includes(voice));
    assert.ok(!logo.styleEvidence?.colourSignals.includes("amber"));
    assert.deepEqual(planning.brandMemory,brandMemoryContext(shared,"studio"));
    assert.ok(planning.brandMemory?.some(line=>line.includes(brand.signal)));
    assert.equal(legacy.brandMemory,undefined);
    assert.ok(planning.decisions?.direction&&planning.research.length);
    assert.equal(narrowed.brandMemory,undefined);
    assert.deepEqual(narrowed.research,[]);
    assert.doesNotMatch(JSON.stringify(narrowed),/folding technique|Just in time/);
    assert.ok(narrowed.decisions?.signals.some(s=>s.value===brand.signal));
    assert.equal(logo.publicTopic,"");
    const data=JSON.stringify([logo,planning]);
    assert.doesNotMatch(data,/draft|recipe|Test Owner|@/i);
    assert.doesNotMatch(data,brand.other);
  }
});

function coffeeEdition(){
  const composition={edge:"left",emphasis:45,focusX:30,focusY:60,tone:"paper",echo:"none"};
  const essays=[
    ["brief","Before the bus","A small morning ritual fits a short commute."],
    ["mark","A rising line","A low curve opens toward the lettering."],
    ["type","At arm’s length","Short words keep the roast easy to read."],
    ["colour","The first light","Dark ink settles against pale paper."],
    ["core","Across the pack","The stripe sits at a different height for each roast."],
    ["use","Opening","The fold leaves the stripe visible."],
    ["use","Choosing","The two heights tell the roasts apart."],
    ["use","Pouring","The same short words reappear on the filter."]
  ].map(([kind,title,body],i)=>({kind,title,body,details:[],index:i<5?-1:i-5,composition}));
  return {story:brands[1].heroes.join(" and "),applicationOrder:[0,1,2],mediaOrder:[],
    storyboard:{premise:"The morning ritual",alternative:"A slower morning",recognition:"A rising stripe",
      ending:"The coffee is ready",experience:2,phase:"during",pace:64,intimacy:37,socialDecision:"Retail only",
      beats:["Open","Choose","Pour"].map((job,index)=>({job,asset:"application",index,source:index%2,core:index===1,
        change:"Bring the stripe closer.",transition:"Move to another scale.",anchor:index*30,focusX:50,focusY:40,weight:25,contrast:40})),
      design:{version:1,headline:"Before the kettle clicks",close:"A cup to go.",essays,art:{subject:"The morning cup",
        opening:composition,closing:composition,contour:[],lenses:[],specimen:["Ready","Before the bus"]}}}};
}

const calls={...testProvider(),enabled:true,quality:"high" as const,textModel:"test",imageModel:"gpt-image-2.6-flare",apiKey:"fixture"};
const media=["Close crop","Spoken letter","Moving shadow"];
const placements=["Large headline above the portrait","The portrait above a large headline","Along a folded edge"];
const presentation=(i:number):Presentation=>({
  finding:0,observation:"Type can establish a rhythm",relevance:"A pattern of small everyday choices.",
  decision:"Let the line follow "+media[i],premise:"A morning framed by "+media[i],medium:media[i],
  reason:"It links a daily gesture to "+media[i],photography:"Changing distance.",colour:"Ink leaves room for paper.",
  material:"Let one real texture carry the idea.",application:"Changes in scale make the words memorable.",
  placement:placements[i],arrangement:media[i],gesture:"Opening the pack.",typography:"Large verbs alternate with small details.",
  social:"omitted",coherence:"The same curve appears at two scales.",
  specificity:"The product gesture returns in "+media[i],comparison:"The contact point changes in "+media[i]
});

test("Repeated choices are a reason to look again, including the first sibling, without forcing a layout change",()=>{
  const [first,second,third]=comparePresentations(media.map((_,i)=>presentation(i)),[],true);
  assert.ok(first.overlaps.includes("placement")&&second.overlaps.includes("placement"));
  assert.ok(!third.overlaps.includes("placement"));
  assert.ok(third.overlaps.includes("typography"));
});

test("Private Core and Studio planning reuse only the selected visual assessment and stop stale work before spending",async()=>{
  const brand=brands[1],{planning}=await project(brand);
  const files=new Map<string,Uint8Array>(),searches:string[]=[],images:string[]=[],operations:string[]=[];
  const requests:{instructions:string;data:Record<string,unknown>}[]=[];
  const picture=(i:number)=>sharp({create:{width:1536,height:1024,channels:3,background:"#262626"}})
    .composite([{input:{create:{width:650,height:500,channels:3,background:"#FAF7EE"}},left:i*56,top:200}]).png().toBuffer();
  const concepts=media.map((title,i)=>({title,purpose:"Encounter "+title,scene:"See the gesture through "+title,
    feeling:"An ordinary morning.",presentation:presentation(i),art:{
      evidence:[brand.heroes[0],brand.heroes[1],brand.signal][i],signature:"A visibly changing edge.",
      composition:placements[i],light:"Side light",headline:title,support:"Just before leaving.",channel:"In person.",posts:[],
      moments:["detail","action","context"].map(view=>({view,job:"Observe "+view,subject:title+" in "+view,cue:"Small changes in "+view}))
    }}));
  let pass=false;
  const io:JobIO={...checkedArtwork,...offlineResearch,
    async read(ref){return files.get(ref.digest)!;},
    async save(_,data){const digest=createHash("sha256").update(data).digest("hex");files.set(digest,data);return {id:digest,digest};},
    async reserve(op){operations.push(op);return true;},
    async fetch(_,init){
      const body=JSON.parse(String(init?.body));
      if(body.images){
        images.push(body.prompt);
        return Response.json({data:[{b64_json:(await picture(images.length)).toString("base64")}]});
      }
      const annotations=["one","two"].map(host=>({type:"url_citation",title:"Coffee",url:"https://"+host+".example/coffee"}));
      let text="Type can establish a rhythm across coffee applications.";
      if(body.tools)searches.push(body.input);
      else{
        requests.push({instructions:body.instructions,data:JSON.parse(body.input[0].content[0].text)});
        const fields=body.text.format.schema.properties;
        if(fields.opening)text=JSON.stringify({concepts,media:[],opening:"Before the bus arrives.",
          developedCore:{elements:["type"],idea:"Short verbs shape the morning ritual.",graphics:[]}});
        else if(fields.boardReview){
          const checks=Object.keys(fields.boardReview.properties).filter(k=>k!=="posts");
          const review=Object.fromEntries(checks.map(k=>[k,{pass:pass||k!=="specificity",seen:
            !pass?"Hidden provider comment about "+k:"The stripe changes the rhythm of "+k}]));
          text=JSON.stringify({boardReview:{...review,posts:[]},media:[],
            concepts:["Open","Choose","Pour"].map(title=>({title,purpose:title+" the pack",scene:"A person will "+title}))});
        }else text=JSON.stringify(coffeeEdition());
      }
      return Response.json({status:"completed",output:[...(body.tools?[{type:"web_search_call",status:"completed"}]:[]),
        {type:"message",role:"assistant",content:[{type:"output_text",text,annotations}]}]});
    }};
  const master=await sharp(Buffer.from('<svg width="300" height="160"><path fill="#262626" d="M10 10H210V100H10Z"/></svg>')).png().toBuffer();
  const b:StudioBrief={name:brand.name,planning,logo:await io.save("logo",master),
    lock:{sessionId:"session-Coffee",projectId:"p",identityDigest:"a".repeat(64),coreDigest:"b".repeat(64)},
    publicTopic:brand.topic,core:"Use the approved type and colour.",availableElements:[{id:"type",title:"Type",detail:"A change in scale."}],
    photoEvidence:{range:{heroes:brand.heroes,proposals:[]},facts:[]},story:JSON.stringify({offer:brand.heroes.join(" and "),difference:brand.signal}),
    identity:JSON.stringify({fonts:[{family:"Lora",role:"display",weight:700},{family:"Figtree",role:"body",weight:400}],
      colours:[{name:"Paper",hex:"#FAF7EE",role:"canvas"},{name:"Ink",hex:"#262626",role:"ink"}],
      decision:{heroes:brand.heroes,unverifiedResearch:"Unverified research fragment"}})};
  const director=createStudioDirector(calls,io);
  assert.doesNotThrow(()=>checkCampaignWords(brand.heroes,b));
  for(const item of [...planning.brandMemory!,"visualObservations: Three stripes."])
    assert.throws(()=>checkCampaignWords([item],b),/unsafe_board_campaign/);
  const {research,developedCore}=await director.prepareCore(b);
  assert.deepEqual(requests[0].data.brandMemory,planning.brandMemory);
  assert.match(requests[0].instructions,/different premise|different answer/);
  const approved={...b,developedCore},changed={...approved,planning:{...planning,brandMemory:["New decision"]}};
  await assert.rejects(director.boards(changed,research),/studio_plan_mismatch/);
  assert.deepEqual(operations,["boards:search","boards:direction"]);
  const {boards}=await director.boards(approved,research);
  const state=advanceStudio(openStudio(b.lock,boards),b.lock,1,{type:"select",boardId:boards[0].id});
  const p={...approved,svg:"",fonts:[],colours:[]};
  const held=await produce(p,{state,logo:b.logo},b.publicTopic,calls,io);
  assert.deepEqual(held.state?.boardFeedback,[{boardId:"board-1",issues:["specificity"]}]);
  assert.doesNotMatch(JSON.stringify(held.state),/Hidden provider comment/);
  const visible=projectScreen(p,{revision:1,payload:held,worker_id:null,public_topic:b.publicTopic,proof_digest:null,expired:false,stopped:false});
  assert.doesNotMatch(JSON.stringify(visible),/specificity|brandMemory|boardFeedback|Hidden provider/);
  pass=true;
  const selected=advanceStudio(held.state!,b.lock,held.state!.revision,{type:"select",boardId:boards[2].id});
  await assert.rejects(director.plan(changed,selected),/studio_plan_mismatch/);
  const plan=await director.plan(approved,selected);
  assert.deepEqual(requests.at(-1)!.data.priorReviewIssues,["specificity"]);
  assert.doesNotMatch(JSON.stringify(requests.at(-1)!.data),/Hidden provider|Spoken letter|Close crop/);
  const work=advanceStudio(selected,b.lock,selected.revision,{type:"plan",plan});
  const apps=await director.applications(approved,work);
  const reviewing=advanceStudio(work,b.lock,work.revision,{type:"applications",applications:apps});
  const done=advanceStudio(reviewing,b.lock,reviewing.revision,{type:"approve",inspected:true});
  const edition=await director.caseStudy(approved,done);
  assert.equal(edition.binding,photoBinding(approved,done,edition));
  assert.notEqual(edition.binding,photoBinding(changed,done,edition));
  assert.doesNotMatch(JSON.stringify(edition),/brandMemory|priorReviewIssues|Hidden provider|changes the rhythm/);
  assert.match(JSON.stringify(requests.at(-1)!.data.visualObservations),/stripe changes the rhythm of specificity/);
  assert.doesNotMatch(JSON.stringify(requests),/draft|Hidden provider/);
  assert.doesNotMatch(searches.join(" "),/brandMemory|Dawnfold|sunrise|drip bags|draft/i);
  assert.doesNotMatch(images.join(" "),/brandMemory|Hidden provider|Unverified research fragment|priorReviewIssues/);
  assert.equal(images.length,6);
});
