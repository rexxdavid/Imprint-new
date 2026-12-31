import test from "node:test";
import assert from "node:assert/strict";
import {applyCustomerDecision} from "../src/lib/identity-engine/customer-decision";
import {prepareRegistration} from "../src/lib/identity-engine/register-submission";
import {freshIdentityState} from "../src/lib/identity-engine/store";
import {reviewSelection} from "../src/lib/identity-engine/review-submission";
import {proofSvg} from "../src/lib/identity-engine/production-formats";
import type {LogoProject} from "../src/lib/identity-engine/logo-contract";
import {approvedProject,projectScreen} from "../src/lib/studio-live/project";
import {buildStudioHandoffV1} from "../src/lib/identity-engine/studio-handoff";
import {editorialType} from "../src/lib/studio-live/studio-type";

const env={IMPRINT_ENABLE_IDENTITY_SYSTEM:"1"};
const sessionId="case-evidence";
function signed(weight=700,bodyWeight=400){
  const source:LogoProject={sessionId,sourceRevision:"a".repeat(64),nameSource:"naming",sources:[],
    publicTopic:"Bookbinding",brief:{name:"Folio",business:"Handmade notebooks",audience:"Readers",
      positioning:"Stitched by hand",personality:"quiet",meaning:"A single folded sheet.",
      use:"Book covers",research:"",avoid:"",format:"open",preference:"open"}};
  const draft=reviewSelection(source,{revision:0,sourceRevision:source.sourceRevision,proof:"b".repeat(64),
    display:"Lora",weight,body:"Figtree",bodyWeight,paper:"#FFFFFF",
    logo:proofSvg({width:14,height:14,paths:["M2 2L12 2L7 12Z"]},"#001122"),
    colours:[{role:"canvas",name:"White",hex:"#FFFFFF",proportion:65},
      {role:"ink",name:"Navy",hex:"#001122",proportion:35}]});
  const decision={action:"register",revision:0,reviewRevision:1,proof:draft.proof,actor:"Reviewer",
    lettering:"Folio",inspected:true,fontsChecked:true,research:"Source notes",notes:"Internal inspection"};
  const state=prepareRegistration(source,freshIdentityState(),{revision:1,draft},decision,env).next;
  return applyCustomerDecision(applyCustomerDecision(state,"logo_direction",env),"identity_system",env);
}

test("The inspected non-default cuts and palette balance reach the planner, reader and actual local faces",async()=>{
  const state=signed(600,500);
  const p=approvedProject(state,sessionId);
  const {heading,copy}=await editorialType(p.fonts);
  assert.deepEqual([heading?.[0]["OS/2"].usWeightClass,copy?.[0]["OS/2"].usWeightClass],[600,500]);
  assert.deepEqual(p.colours.map(c=>c.proportion),[65,35]);
  assert.deepEqual(JSON.parse(p.identity).fonts,p.fonts);
  assert.deepEqual(JSON.parse(p.identity).colours,p.colours);
  assert.ok(p.coreOptions?.some(o=>o.id==="none"));
  const handoff=buildStudioHandoffV1(state);
  assert.equal(handoff.typography.roles[0].weight,600);
  assert.equal(handoff.colour.roles[0].proportion,65);
  for(const target of ["weight","proportion","styleVersion"]){
    const changed=structuredClone(state);
    if(target==="styleVersion")delete changed.registration!.studioStyleVersion;
    else if(target==="weight")changed.typography!.roles[0].face.weights_used=[700];
    else changed.colour!.roles[0].usage_proportion_pct=70;
    assert.throws(()=>approvedProject(changed,sessionId),/studio_handoff_blocked/);
  }
});

test("The case editor sees a selected name brief, never inspection notes or a guessed origin for supplied outlines",()=>{
  const p=approvedProject(signed(),sessionId);
  assert.deepEqual(p.designEvidence?.name,{value:"Folio",brief:"A single folded sheet."});
  assert.deepEqual(p.designEvidence?.logo,{});
  assert.doesNotMatch(JSON.stringify(p.designEvidence),/Reviewer|Internal inspection|Source notes|Caller-specified/);
  // Existing journals and customer projections remain independent of the new evidence.
  assert.doesNotMatch(p.identity,/designEvidence|single folded sheet/);
  const view=projectScreen(p,{payload:{},revision:1,stopped:false,expired:false,worker_id:null,
    proof_digest:null,public_topic:"Bookbinding"});
  assert.doesNotMatch(JSON.stringify(view),/single folded sheet|designEvidence/);
});

test("Selected identity decisions stay private and do not change the original approval lock",()=>{
  const state=signed(),before=approvedProject(state,sessionId);
  const profile=state.name_profile!,ctx=state.context!;
  profile.d01_literal_and_implied_meaning={provenance:"supplied",value:{literal:["Leaf"],implied:["unverified"]}};
  state.concepts=[{id:"logo-primary",name:"Fold",story:"An open leaf joins the letters.",
    territory:"conceptual",territory_id:"fold",approach:"lettermark",
    name_profile_links:[profile.profile.id],dna_links:[ctx.dna.id],reconstruction_track:"C",disposition:"approved"}];
  state.colour!.architecture_rationale="Navy ink on the white of a page.";
  state.typography!.pairing_rationale="Open counters hold at spine width.";
  const p=approvedProject(state,sessionId);
  assert.equal(p.identity,before.identity);
  assert.deepEqual(p.lock,before.lock);
  assert.equal(p.designEvidence?.name.meaning,"Leaf");
  assert.equal(p.designEvidence?.logo.form,"lettermark");
  assert.equal(p.designEvidence?.logo.rationale,"An open leaf joins the letters.");
  assert.equal(p.designEvidence?.typography.rationale,"Open counters hold at spine width.");
  assert.equal(p.designEvidence?.colour.rationale,"Navy ink on the white of a page.");
  state.concepts[0].disposition="rejected";
  profile.d01_literal_and_implied_meaning.provenance="interpreted";
  state.influence_traces.find(t=>t.engine==="logo")!.used[0].insight="Write owner@example.org for the meaning";
  state.colour!.architecture_rationale="Navy. Do not share this.";
  state.typography!.pairing_rationale="Please call 0801 234 5678";
  const restricted=approvedProject(state,sessionId);
  assert.deepEqual(restricted.designEvidence?.name,{value:"Folio"});
  assert.doesNotMatch(JSON.stringify(restricted.designEvidence),/share|0801|owner|open leaf|Leaf|lettermark/i);
  ctx.selected_logo={...ctx.selected_logo!,version:2};
  assert.equal(approvedProject(state,sessionId).designEvidence,undefined);
});

test("Only the last explicit decision bound to this exact version can describe the artwork",()=>{
  const state=signed(),ctx=state.context!;
  const logo=ctx.selected_logo!,type=state.typography!.typography,colour=state.colour!.colour;
  ctx.approved_decisions=[
    {stage:"logo",decision:"Earlier treatment.",ref:logo},
    {stage:"logo",decision:"The folded corner sits above the F.",ref:logo},
    {stage:"logo",decision:"Unrelated study.",ref:{...logo,version:9}},
    {stage:"colour",decision:"Off-white paper keeps ink visible.",ref:{...colour,digest:"0".repeat(64)}},
    {stage:"typography",decision:"Use open counters for cloth spines.",ref:type}
  ];
  const evidence=approvedProject(state,sessionId).designEvidence!;
  assert.equal(evidence.logo.rationale,"The folded corner sits above the F.");
  assert.equal(evidence.typography.rationale,"Use open counters for cloth spines.");
  assert.doesNotMatch(JSON.stringify(evidence),/Earlier|Unrelated|Off-white/);
});
