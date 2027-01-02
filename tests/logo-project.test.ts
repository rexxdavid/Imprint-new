import assert from "node:assert/strict";
import test from "node:test";
import { buildSharedIdentityContext } from "../src/lib/identity-engine/context";
import { versionRef } from "../src/lib/identity-engine/digest";
import { LogoError, readDesignBrief } from "../src/lib/identity-engine/logo-engine";
import { loadLogoProject, projectLogoBrief } from "../src/lib/identity-engine/logo-project";
import { planPart9Discovery, recordPart9Answer } from "../src/lib/identity-engine/part9-discovery";
import { freshIdentityState } from "../src/lib/identity-engine/store";
import { RESEARCH_DOSSIER_VERSION } from "../src/lib/identity-engine/types";
import { blank, changeNaming, fresh, namingInputs, type NamingState } from "../src/lib/naming-state";
import { add, fixture } from "./naming-fixtures";

type Records = Parameters<typeof projectLogoBrief>[1];
const id = "07fae7f9-9f59-4d26-ba77-0573d878d984";
function project():Records {
  const {memory} = fixture();
  const naming = fresh();
  const inputs = namingInputs(memory);
  naming.rounds.open = {
    mode:"open",language:"",run:"coffee-review",scope:{...blank(),subcategory:"Instant coffee",market:"Ilorin",
      character:"Warm and steady",channels:"Canteen cartons",avoid:"Energy claims"},
    evidence:inputs.evidence.filter((_,i)=>["brand","audience"].includes(inputs.fields[i])),sources:[],
    plan:{groups:[],insight:"Look for quiet forms",crossover:"",
      hero:{subject:"",title:"",emphasis:"",scenario:"",art:"",palette:"clay"}},
    saved:[],ratings:{},ideas:["Other option","A\u0300mi\u0300","Lamp","Counter","Shift"].map(name=>({
      name,say:"",meaning:"A mark",story:"The start of the next shift",why:"A short pause at work",line:"",quote:"",risk:"",
    })),
  };
  changeNaming(naming,{action:"confirm",mode:"open",index:1},memory,1,1,false);
  return {owner:{id,semantic_consent:true,semantic_consent_revision:1,link_label:"E441 fictional coffee",
      respondent_name:"Private Respondent",respondent_email:"coffee@example.invalid"},
    interview:{memory,revision:4,consent_revision:1,busy:false,lease:null},
    naming,identity:freshIdentityState(),logoApproved:false};
}
const code = (expected:string) => (e:unknown) => e instanceof LogoError && e.code===expected;

test("an omitted market stays out of public searches and never turns an approved price into a location",()=>{
  const data=project();
  const scope=data.naming!.rounds.open!.scope;
  scope.market="";
  scope.price="Premium";
  const result=projectLogoBrief(id,data,true,true);
  assert.equal(result.publicTopic,"Instant coffee");
  assert.ok(result.symbolEvidence?.includes("Price — Premium"));
  assert.ok(!result.symbolEvidence?.some(line=>line.startsWith("Market — ")));
  scope.market="Private client";
  assert.equal(projectLogoBrief(id,data).publicTopic,"");
  scope.market="Ilorin";
  assert.equal(projectLogoBrief(id,data).publicTopic,"Instant coffee Ilorin");
});

test("admin brief uses the current finalist, approved Ava evidence and public category only", () => {
  const data = project();
  const result = projectLogoBrief(id,data);
  assert.equal(result.nameSource,"naming");
  assert.equal(result.brief.name,"Àmì");
  assert.match(result.brief.business,/blend coffee/);
  assert.match(result.brief.audience,/Night workers/);
  assert.match(result.brief.meaning,/short pause/);
  assert.match(result.brief.research,/quiet forms/);
  data.naming!.rounds.open!.ideas[1].say="Ah-mee";
  assert.match(projectLogoBrief(id,data).brief.research,/Pronunciation from Naming — Ah-mee/);
  assert.equal(result.brief.use,"");
  assert.equal(result.publicTopic,"Instant coffee Ilorin");
  assert.deepEqual(result.sources,["Ava interview","Selected name"]);
  const reviewed = {...result.brief,use:"Packet seam"};
  assert.deepEqual(readDesignBrief(reviewed),reviewed);
  assert.doesNotMatch(JSON.stringify(result),/example\.invalid|Private Respondent|Other option|small sachet|prototype|recording/);
  const scope = data.naming!.rounds.open!.scope;
  scope.subcategory = "Private phone 0800 1234567";
  scope.channels = "https://private.invalid";
  assert.equal(projectLogoBrief(id,data).publicTopic,"");
  assert.equal(projectLogoBrief(id,data).brief.use,"");
  assert.doesNotMatch(JSON.stringify(projectLogoBrief(id,data)),/0800|private\.invalid/i);
});

test("a name spoken to Ava requires separate approval bound to this revision and consent",()=>{
  const data=project(),memory=data.interview.memory;
  const {turn}=add(memory,"naming","confirmed","We are keeping the name Harbour Oats.");
  memory.spellings=[{turn,kind:"brand",heard:"Harbour Oats",value:"Harbour Oats"}];
  const state=fresh();
  data.naming=state;
  const read=()=>projectLogoBrief(id,data,true);
  assert.throws(read,code("name_required"));
  state.keptName={approval:true,name:"Harbour Oats",epoch:1,interview:4};
  const prior=structuredClone(memory);
  assert.equal(read().brief.name,"Harbour Oats");
  assert.equal(read().nameSource,"kept");
  assert.deepEqual(memory,prior);
  assert.deepEqual(state.costs,[]);
  for(const change of [{approval:false},{interview:3},{epoch:2},{name:"Harbor Oats"}]){
    data.naming={...state,keptName:{...state.keptName,...change} as typeof state.keptName};
    assert.throws(read,code("name_required"));
  }
  data.naming=state;
  memory.spellings=[];
  for(const name of ["","Keep our name","https://example.org","secret","a".repeat(49)]){
    state.keptName.name=name;
    assert.throws(read,code("name_required"));
  }
  state.keptName.name="Harbour Oats";
  memory.materials={stage:"established",business:"Coffee",references:[],keep:"",change:"",uploads:[],
    assets:[{kind:"name",note:"Old spelling",disposition:"replace"}]};
  // A current explicit keep decision supersedes an older materials preference.
  assert.equal(read().brief.name,"Harbour Oats");
});

test("a kept name only uses verified direct answers and never invents logo uses", () => {
  const data = project();
  data.naming = null;
  const memory = data.interview.memory;
  assert.throws(()=>projectLogoBrief(id,data),code("name_required"));
  memory.materials = {stage:"established",business:"Hidden description",references:[],keep:"name",change:"",
    assets:[{kind:"name",note:"Folio",disposition:"keep"}],uploads:[]};
  const result = projectLogoBrief(id,data);
  assert.equal(result.nameSource,"kept");
  assert.equal(result.brief.name,"Folio");
  assert.match(result.brief.business,/blend coffee/);
  assert.equal(result.brief.use,"");
  assert.equal(result.publicTopic,"");
  assert.doesNotMatch(JSON.stringify(result),/Hidden description|example\.invalid|small sachet|canteen managers/);
  memory.turns.find(t=>t.focus==="brand")!.reviewRequired = true;
  assert.equal(projectLogoBrief(id,data).brief.business,"");
  memory.materials.assets.push({kind:"logo",note:"Existing logo",disposition:"keep"});
  assert.throws(()=>projectLogoBrief(id,data),code("logo_kept"));
});

test("matching Name Intelligence, applications and Creative Research carry over without foreign evidence", () => {
  const data = project();
  const {context,name_profile} = buildSharedIdentityContext({session_id:id,naming:data.naming as NamingState,
    dna:{applications:["Carton seam"],founder_story:"Hidden founder"},interpreted:{d06:["A break in the rhythm"]}});
  context.research = versionRef("research",2,{fixture:true});
  data.identity = {...data.identity,context,name_profile,research:{
    schema:RESEARCH_DOSSIER_VERSION,dossier:context.research,approved_name:"Àmì",name_source:"naming_finalist",
    context_inputs:{dna:context.dna,name_profile:context.name_profile,visual_discovery:context.visual_discovery},
    competitors:[],category_conventions:[],category_cliches:[],cross_industry_references:[],visual_territories:[],
    differentiation_opportunities:["Use the empty space between stamps"],whitespace_opportunities:["Print on woven linen"],traps_to_avoid:["Steam curls"],
    traps_union:{category_cliches:[],name_literal_traps:[],customer_nos:[],union:[]},
    name_influence:{engine:"research",profile:context.name_profile,used:[],ignored_relevant:[],overly_literal:[],forced_interpretations:[]},
    research_truthfulness:{searches_performed:0,sources:[],gaps:[],fabricated_citations_rejected:[]},
  }};
  const result = projectLogoBrief(id,data);
  assert.ok(result.sources.includes("Name Intelligence") && result.sources.includes("Creative Research"));
  const client=projectLogoBrief(id,data,true);
  assert.ok(client.styleEvidence?.research.includes("linen"));
  assert.equal(client.sourceRevision,result.sourceRevision);
  assert.deepEqual(client.brief,result.brief);
  assert.equal("styleEvidence" in result,false);
  assert.match(result.brief.research,/empty space/);
  assert.match(result.brief.research,/break in the rhythm/);
  assert.match(result.brief.avoid,/Steam curls/);
  assert.match(result.brief.use,/Carton seam/);
  assert.doesNotMatch(JSON.stringify(result),/Hidden founder/);
  context.name_profile = {...context.name_profile,version:99};
  const stale = projectLogoBrief(id,data);
  assert.ok(!projectLogoBrief(id,data,true).styleEvidence?.research.includes("linen"));
  assert.doesNotMatch(JSON.stringify(stale),/Name Intelligence|Creative Research|Steam curls|empty space|break in the rhythm/);
  assert.notEqual(stale.sourceRevision,result.sourceRevision);
  context.name_profile = name_profile.profile;
  context.stale_decisions.push({stage:"brand_dna",reason:"Offer corrected",status:"needs_review",preserved_asset_ids:[]});
  const revised = projectLogoBrief(id,data);
  assert.equal(revised.brief.use,"");
  assert.doesNotMatch(JSON.stringify(revised),/Carton seam|Shared Identity Context|Creative Research/);
});

test("the client receives bounded style cues and exclusions, separate from the drawing brief",()=>{
  const data=project(),naming=data.naming as NamingState;
  const env={IMPRINT_ENABLE_IDENTITY_SYSTEM:"1"};
  const {context,name_profile}=buildSharedIdentityContext({session_id:id,naming,
    interpreted:{d11:{typography:["Rounded expressive letterforms"],colour:["warm cream"],art_direction:["woven paper"]}}});
  let discovery=planPart9Discovery({naming,env}).record;
  discovery=recordPart9Answer(discovery,"typography_style",{note:"Libre Franklin, avoid serif",
    file:"portrait.jpg",preferred:["contact@example.com","Avenir Next"]},{env});
  discovery=recordPart9Answer(discovery,"colour_preferences",{note:"Use #aB2211 and teal, no red",
    avoid:["bright orange"],url:"https://example.invalid",photo:"data:image/png;base64,AAAA"},{env});
  context.visual_discovery=discovery.record;
  data.identity={...data.identity,context,name_profile,visual_discovery:discovery};
  const {styleEvidence,brief,...projectFields}=projectLogoBrief(id,data,true);
  assert.ok(styleEvidence);
  assert.equal(styleEvidence.typeLock,"open");
  assert.equal(styleEvidence.colourLock,"open");
  assert.deepEqual(styleEvidence.typeSignals,["avoid serif","Libre Franklin","rounded","expressive"]);
  for(const cue of ["#aB2211","teal","avoid red","avoid orange","warm","cream"])assert.ok(styleEvidence.colourSignals.includes(cue));
  assert.ok(styleEvidence.research.includes("woven"));
  assert.doesNotMatch(JSON.stringify(styleEvidence),/example|portrait|data:image|Avenir|letterforms|Private Respondent/);
  assert.deepEqual({brief,...projectFields},projectLogoBrief(id,data));
  assert.doesNotMatch(JSON.stringify(brief),/#aB2211|Libre Franklin|rounded|woven/i);
  context.visual_discovery={...discovery.record,version:99};
  const stale=projectLogoBrief(id,data,true).styleEvidence!;
  assert.deepEqual(stale.typeSignals,["rounded","expressive"]);
  assert.deepEqual(stale.colourSignals,["warm","cream"]);
  data.owner.semantic_consent=false;
  assert.throws(()=>projectLogoBrief(id,data,true),code("consent_required"));
});

test("keep overrides refine and stale preferences never open an existing asset for changes",()=>{
  const data=project(),naming=data.naming as NamingState;
  const env={IMPRINT_ENABLE_IDENTITY_SYSTEM:"1"};
  const {context,name_profile}=buildSharedIdentityContext({session_id:id,naming,
    intake:[{kind:"typography",disposition:"refine",may_change:["spacing"],must_preserve:["family"]}]});
  const discovery=planPart9Discovery({naming,env,intake:[{kind:"colours",disposition:"keep",note:"blue"}]}).record;
  context.visual_discovery=discovery.record;
  data.identity={...data.identity,context,name_profile,visual_discovery:discovery};
  const cues=()=>projectLogoBrief(id,data,true).styleEvidence!;
  assert.equal(cues().typeLock,"refine");
  assert.equal(cues().colourLock,"keep");
  assert.ok(cues().colourSignals.includes("blue"));
  context.stale_decisions.push({stage:"discovery",reason:"Changed",status:"needs_review",preserved_asset_ids:[]});
  assert.equal(cues().colourLock,"keep");
  assert.deepEqual(cues().colourSignals,[]);
  data.interview.memory.materials={stage:"established",business:"",references:[],keep:"",change:"",
    assets:[{kind:"typography",note:"Figtree",disposition:"keep"},{kind:"colours",note:"",disposition:"refine"}],uploads:[]};
  assert.equal(cues().typeLock,"keep");
  assert.equal(cues().colourLock,"keep");
  data.identity=freshIdentityState();
  assert.equal(cues().colourLock,"refine");
  data.interview.memory.materials.keep="Retain the palette";
  assert.equal(cues().colourLock,"keep");
});

test("revision binds the session, grant, interview, selected name and approved evidence but ignores ratings", () => {
  const data = project();
  const round = data.naming!.rounds.open!;
  const read = ()=>projectLogoBrief(id,data).sourceRevision;
  const original = read();
  round.ratings["1"] = 10;
  assert.equal(read(),original);
  data.interview.revision++;
  assert.notEqual(read(),original);
  data.interview.revision--;
  data.owner.semantic_consent_revision = data.interview.consent_revision = 2;
  const next = read();
  assert.notEqual(next,original);
  round.scope.channels = "Sachet";
  const changed = read();
  assert.notEqual(changed,next);
  round.saved.push(0);
  data.naming!.finalist!.index = 0;
  assert.notEqual(read(),changed);
  round.evidence.push("Offer · Direct · No longer supported");
  assert.throws(read,code("stale_naming"));
});

test("rejects changed grants, unfinished or busy projects, invalid selections and protected logos", async () => {
  const reject = (expected:string,change:(d:Records)=>void) => {
    const data = project();
    change(data);
    assert.throws(()=>projectLogoBrief(id,data),code(expected));
  };
  reject("project_unavailable",d=>{ d.owner.id = "other"; });
  reject("consent_required",d=>{ d.owner.semantic_consent = false; });
  reject("consent_required",d=>{ d.interview.consent_revision = 2; });
  reject("brief_unavailable",d=>{ d.interview.memory.done = false; });
  reject("brief_unavailable",d=>{ d.interview.lease = "active"; });
  reject("brief_unavailable",d=>{ d.interview.busy = true; });
  reject("naming_busy",d=>{ d.naming!.pending = {run:"active"} as NonNullable<NamingState["pending"]>; });
  reject("name_required",d=>{ d.naming!.finalist = null; });
  reject("name_required",d=>{ d.naming!.rounds.open!.saved = []; });
  reject("name_required",d=>{ d.naming!.rounds.open!.rejected = [1]; });
  reject("existing_identity",d=>{ d.logoApproved = true; });
  reject("existing_identity",d=>{ d.identity.assets.push({kind:"logo_master",status:"approved",asset_id:"a",
    preserved:true,digest:"f",version:1}); });
  await assert.rejects(loadLogoProject("invalid id"),code("project_unavailable"));
});

test("refining, replacing, deciding and starting new remain distinct through the brief revision",()=>{
  const inputs=["none","refine","replace","undecided"] as const;
  const results=inputs.map(disposition=>{
    const data=project();
    data.interview.memory.materials={stage:"established",business:"Coffee",keep:"",change:"",references:[],uploads:[],
      assets:disposition==="none"?[]:[{kind:"logo",disposition,note:"A square cup stamp Keep original proportions"}]};
    return projectLogoBrief(id,data,true);
  });
  assert.equal(new Set(results.map(p=>p.sourceRevision)).size,4);
  assert.ok(results[1].brief.research.includes("Keep original proportions"));
  assert.ok(!results[2].brief.research.includes("original proportions"));
  assert.deepEqual(results[3].scope?.resolve,["logo"]);
});
test("a literal name survives the full logo input without accepting a generic keep command",()=>{
  for(const name of ["Keep Going","Afro.Co","Map  A","Keep my name"]){
    const d=project();d.naming=null;
    d.interview.memory.materials={stage:"established",business:"Coffee",keep:"",change:"",references:[],uploads:[],
      assets:[{kind:"name",disposition:"keep",note:name}]};
    if(name==="Keep my name")assert.throws(()=>projectLogoBrief(id,d,true),code("name_required"));
    else assert.equal(projectLogoBrief(id,d,true).brief.name,name);
  }
});
