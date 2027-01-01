import {before} from "node:test";
import {mockProviderSettings} from "./provider-fixture";
before(async()=>{process.env.OPENAI_API_KEY="fixture-openai";process.env.FIRECRAWL_API_KEY="fixture-firecrawl";await mockProviderSettings("openai",false);});
import assert from "node:assert/strict";
import test from "node:test";
import {initialMemory} from "../src/lib/ava-supervisor";
import {add} from "./naming-fixtures";
import {saveFoundation,saveDirection,saveName} from "../src/lib/shared-brief";
import type {SharedBrief,BriefSql} from "../src/lib/shared-brief-store";
import {creativeEvidence,foundationDossier,namingDossier,researchContext} from "../src/lib/brief-research";
import {researchMarket,viewStudy,type Study} from "../src/lib/strategy";
import {versionRef} from "../src/lib/identity-engine/digest";
import {buildNameIntelligenceProfile} from "../src/lib/identity-engine/name-intelligence";
import {fresh,namingInputs,blank,project} from "../src/lib/naming-state";
import {projectLogoBrief} from "../src/lib/identity-engine/logo-project";
import {freshIdentityState} from "../src/lib/identity-engine/store";
import {isLogoTrio} from "../src/lib/identity-engine/logo-research";
import {buildSharedIdentityContext} from "../src/lib/identity-engine/context";
import {planningContext} from "../src/lib/studio-live/planning-context";

const selected={title:"Before the bus",idea:"Let the morning trip decide the format.",example:"Slip one sachet into a work bag.",difference:"Portability takes priority over café theatre."};
const study:Study={revision:1,interview:1,epoch:1,status:"selected",index:1,directions:[{...selected,example:"Do not select this."},selected],scope:"Abuja coffee"};
const shelf=()=>{
  let current:SharedBrief|undefined;
  return (async (q:string,params:unknown[])=>{
    if(q.startsWith("select payload"))return current?[{payload:current}]:[];
    if(q.startsWith("insert into imprint_brief_versions")){
      current=JSON.parse(params[2] as string);
      return [{}];
    }
    throw Error("Unexpected query");
  }) as unknown as BriefSql;
};

test("Ava → selected strategy stays intact for private creative use and respects narrower consent",async()=>{
  const sql=shelf();
  const m={...initialMemory(),done:true};
  add(m,"offer","confirmed","We sell coffee sachets.");
  add(m,"difference","confirmed","A paper filter grips  the cup.");
  add(m,"origin","declined","My private family story.");
  const first=await saveFoundation(sql,"owner",m,1,1);
  assert.match(JSON.stringify(first.provenance),/grips  the cup/);
  assert.doesNotMatch(JSON.stringify(first.provenance),/private family/);
  const chosen=(await saveDirection(sql,"owner",study))!;
  assert.deepEqual(chosen.direction?.selected,selected);
  assert.doesNotMatch(JSON.stringify(chosen),/Do not select/);
  const naming={name:"Dawnfold",route:"open" as const,culture:null,selection:first.foundation.evidence.map((_,i)=>i),review:{},strategyApproved:true as const};
  assert.deepEqual(creativeEvidence({...chosen,naming}).direction,selected);
  for(const change of [{selection:[0]},{strategyApproved:undefined}]){
    assert.equal(creativeEvidence({...chosen,naming:{...naming,...change}}).direction,undefined);
  }
  const reopened=(await saveDirection(sql,"owner",{...study,status:"review",revision:2}))!;
  assert.equal(reopened.direction?.selected,undefined);
});

test("Foundation keeps attributed observations separate from hypotheses and pooled market notes",async()=>{
  const rows=["Small sachets hang beside tills. | Quick selection matters. | Show the tab at arm’s length. | Avoid copying the rack.",
    "Customers compare roast dates. | Freshness matters. | Test the date at label size. | Avoid the reference seal."];
  const findings=await researchMarket({apiKey:"fake",model:"mock"},study.scope,async(url)=>{
    if(String(url)==="https://api.firecrawl.dev/v2/search")return Response.json({success:true,data:{web:rows.map((description,i)=>({url:"https://publisher"+i+".com/item?q=hidden",title:"Store "+i,description}))}});
    return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({findings:rows.map((line,i)=>{const [observed,interpretation,decision,avoid]=line.split(" | ");return {source:i+1,observed,interpretation,decision,avoid};})})}]}]});
  });
  const source={...study,model:"mock",consentAt:1,findings};
  const dossier=foundationDossier(source)!;
  assert.deepEqual(dossier.sources.map(s=>s.finding),["Small sachets hang beside tills.","Customers compare roast dates."]);
  assert.equal(dossier.sources[0].interpretation,"Quick selection matters.");
  assert.equal(dossier.sources[1].decision,"Test the date at label size.");
  assert.equal(dossier.sources[0].avoid,"Avoid copying the rack.");
  assert.doesNotMatch(researchContext([dossier]),/matters/);
  assert.doesNotMatch(JSON.stringify(dossier),/hidden/);
  assert.doesNotMatch(JSON.stringify(viewStudy(source,[])),/Quick selection/);
  const old=foundationDossier({...source,findings:{summary:"A combined reading.",sources:findings.sources.map(({title,url})=>({title,url}))}})!;
  assert.equal(researchContext([old]),"A combined reading.");
  assert.ok(old.sources.every(s=>!s.finding));
});

test("Naming carries multiple findings and links creative interpretations to the correct analogue",()=>{
  const references=["A paper tag.","A distinctive fold.","A second fold."].map((description,i)=>({
    url:"https://example.org/"+i,title:"Shop "+i,description,checkedAt:"now"}));
  const dossier=namingDossier({status:"completed",references,crowded:[],competitors:[],queries:[
    {query:"bookshops",purpose:"analogue",checkedAt:"now",status:"completed",results:[...references,references[1]]}
  ]},"Lagos","mock",[{source:1,interpretation:"Let the opening gesture identify the packet."}]);
  assert.equal(dossier.sources.length,3);
  assert.equal(dossier.sources.find(s=>s.finding==="A distinctive fold.")?.interpretation,"Let the opening gesture identify the packet.");
  assert.equal(dossier.sources.find(s=>s.finding==="A paper tag.")?.interpretation,undefined);
});

test("Name spelling can be verified while pronunciation and meaning still need review",()=>{
  const profile=buildNameIntelligenceProfile({name:"Ìlérí",name_source:"naming_finalist",
    approved_name_ref:versionRef("name",1,{name:"Ìlérí"}),brand_dna_ref:versionRef("brand",1,{}),
    interpreted:{d01:{literal:[],implied:[]},d02:{accuracy_flags:[]}}});
  assert.equal(profile.name.value,"Ìlérí");
  assert.equal(profile.name.provenance,"verified");
  assert.equal(profile.d04_pronunciation_rhythm_sound.provenance,"interpreted");
  assert.equal(profile.d04_pronunciation_rhythm_sound.confidence,"low");
  for(const id of ["d01","d02","d04"])assert.ok(profile.gaps.some(g=>g.field.startsWith(id)));
});


test("A restored naming run carries its own private research and chosen customer moment to logo planning",async()=>{
  const memory={...initialMemory(),done:true};
  add(memory,"offer","confirmed","Paper filters and coffee sachets.");
  add(memory,"audience","confirmed","Office workers on an early bus.");
  add(memory,"difference","confirmed","No machine is needed for brewing.");
  add(memory,"feeling","confirmed","A moment of calm before the commute.");
  const sql=shelf();
  const id="owner";
  await saveFoundation(sql,id,memory,1,1);
  await saveDirection(sql,id,study);
  const state=fresh();
  const inputs=namingInputs(memory);
  state.rounds.open={run:"earlier",mode:"open",language:"",scope:{...blank(),market:"Abuja",subcategory:"Coffee"},
    evidence:inputs.evidence,sources:[],plan:{groups:[],insight:"",crossover:"",
      hero:{subject:"",title:"",emphasis:"",scenario:"",art:"",palette:"clay"}},
    saved:[0],ratings:{},ideas:[{name:"Dawnfold",say:"",meaning:"A folded packet",story:"A quick brew",why:"An early trip",line:"",quote:"",risk:""}]};
  state.finalist={mode:"open",index:0};
  state.studies=["later","earlier"].map(run=>({run,dossier:{stage:"naming",provider:"mock",scope:"Abuja",at:"today",status:"completed",uncertainty:"unconfirmed",
    sources:[{title:"Source",url:"https://example.org/"+run,finding:run+" observations",purpose:"market",checkedAt:"today"}]}}));
  assert.doesNotMatch(JSON.stringify(project(state,inputs,true,1)),/observations/);
  const sharedBrief=await saveName(sql,id,memory,1,1,state);
  assert.equal(sharedBrief.naming?.strategyApproved,true);
  assert.equal(researchContext(sharedBrief.research),"earlier observations");
  const planning=creativeEvidence(sharedBrief);
  assert.deepEqual(planning.direction,selected);
  assert.ok(planning.signals.some(s=>s.value==="A moment of calm before the commute."));
  const owner={id,semantic_consent:true,semantic_consent_revision:1,link_label:"Test profile",respondent_name:"Owner",respondent_email:"owner@example.org"};
  const projectFor=(checkpoint:SharedBrief)=>projectLogoBrief(id,{owner,interview:{memory,revision:1,consent_revision:1,busy:false,lease:null},
    naming:state,sharedBrief:checkpoint,identity:freshIdentityState(),logoApproved:false});
  const logo=projectFor(sharedBrief);
  assert.ok(logo.brief.research.includes(selected.example)&&logo.brief.research.includes(selected.difference));
  assert.doesNotMatch(logo.publicTopic,/sachet|bus|café/i);
  state.rounds.open.evidence=inputs.evidence.filter((_,i)=>inputs.fields[i]!=="feeling");
  const narrower=await saveName(sql,id,memory,1,1,state);
  assert.equal(creativeEvidence(narrower).direction,undefined);
  assert.ok(!creativeEvidence(narrower).signals.some(s=>s.field==="feeling"));
  assert.ok(!projectFor(narrower).brief.research.includes(selected.example));
});

test("Different names and ink alone cannot turn a single construction into three logo directions",()=>{
  const concepts=["red","blue","yellow"].map((ink,i)=>({title:"Route "+i,idea:"Story "+i,rationale:"Brief "+i,
    construction:"Cut an open counter into a "+ink+" square."}));
  assert.equal(isLogoTrio(concepts),false);
  concepts[1].construction="Rotate a rising stroke around the dot.";
  concepts[2].construction="Join the downstrokes at the baseline.";
  assert.equal(isLogoTrio(concepts),true);
});

test("Legacy inspection evidence is stable, a new registration safely interprets spelling estimates",async()=>{
  const sql=shelf();
  const memory={...initialMemory(),done:true};
  add(memory,"difference","confirmed","Fitted filters open over an ordinary cup.");
  const b=await saveFoundation(sql,"owner",memory,1,1);
  const shared:SharedBrief={...b,naming:{name:"Dawnfold",route:"kept",selection:[0],culture:null,review:{}},
    research:[{stage:"foundation",scope:"Coffee",status:"completed",provider:"mock",at:"today",uncertainty:"Partial",
      sources:[{title:"Reference",purpose:"market",url:"https://shop.org",finding:"One earlier observation.",checkedAt:"today"}]}]};
  const identity=buildSharedIdentityContext({session_id:"owner",supplied_name:"Dawnfold"});
  const key="d04_pronunciation_rhythm_sound";
  const profile=identity.name_profile;
  profile[key]={provenance:"verified",evidence:["computed_from_spelling"],value:{syllables:2,rhythm_notes:"Estimated from spelling."}};
  profile.gaps=profile.gaps.filter(g=>g.field!==key);
  const state={...freshIdentityState(),...identity,registration:{at:"today",by:"Reviewer",notes:"",research:"",proof:"",paper:"",
    sourceRevision:"",reviewRevision:1,selectionDigest:"",lettering:"Dawnfold",fontsChecked:true,inspected:true}};
  const archived=planningContext(state,shared);
  assert.ok(!("decisions" in archived));
  assert.deepEqual(archived.research,[{stage:"foundation",status:"completed",uncertainty:"Partial",findings:["One earlier observation."]}]);
  const current=planningContext({...state,registration:{...state.registration,studioStyleVersion:1}},shared);
  assert.equal(current.nameIntelligence.dimensions[key].provenance,"interpreted");
  assert.equal(current.nameIntelligence.dimensions[key].confidence,"low");
  assert.ok(current.nameIntelligence.gaps.some(g=>g.field===key));
  assert.equal(current.decisions?.signals[0].field,"difference");
  assert.equal(current.decisions?.observations[0].finding,"One earlier observation.");
  assert.doesNotMatch(JSON.stringify(current),/shop\.org|https:/);
  assert.deepEqual(planningContext(state,shared),archived);
});

test("A supplied cultural reading and an independently checked reading carry different evidence",()=>{
  const input={name:"Ìlérí",name_source:"naming_finalist" as const,approved_name_ref:versionRef("name",1,{}),
    brand_dna_ref:versionRef("dna",1,{})};
  const d02={language:"Yorùbá"};
  const supplied=buildNameIntelligenceProfile({...input,interpreted:{d02,provenance:"supplied"}});
  const checked=buildNameIntelligenceProfile({...input,interpreted:{d02,provenance:"verified"}});
  assert.equal(supplied.d02_cultural_origin_and_language.provenance,"supplied");
  assert.ok(supplied.d02_cultural_origin_and_language.value.accuracy_flags.includes("fluent_review_needed"));
  assert.ok(supplied.gaps.some(g=>g.field.startsWith("d02")));
  assert.equal(checked.d02_cultural_origin_and_language.provenance,"verified");
  assert.ok(!checked.gaps.some(g=>g.field.startsWith("d02")));
  assert.equal(checked.d04_pronunciation_rhythm_sound.provenance,"interpreted");
});
