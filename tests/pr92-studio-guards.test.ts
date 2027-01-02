import test,{mock} from "node:test";
import fs from "node:fs";
import assert from "node:assert/strict";
import {inspectProof,readProofText} from "../src/lib/studio-live/proof-inspection";
import {readChoice,validCoreDesign} from "../src/lib/studio-live/contract";
import {apply} from "../src/lib/studio-live/service";
import {openStudio} from "../src/lib/studio-live/studio-flow";
import type {Project,Run} from "../src/lib/studio-live/project";
import {ensureStudioAccess} from "../src/lib/studio-live/access";
import {briefPointer,type SharedBrief} from "../src/lib/shared-brief-store";
import type {IdentityState} from "../src/lib/identity-engine/types";
import {coreApproved,projectScreen} from "../src/lib/studio-live/project";
import {assertArtworkInspection,assertVisibleArtworkText} from "../src/lib/artwork-guards";

const brand={name:"Ìlérí",identity:"{}",core:"A line you can feel.",excludedWords:["Glow"]};
const image=Buffer.from("mock image inspected by the supplied local reader");
const description={title:"Everyday gesture",purpose:"The hand and the familiar jar."};
const lock={sessionId:"guard-session",projectId:"guard-project",identityDigest:"a".repeat(64),coreDigest:"b".repeat(64)};
const core={elements:["none"] as const,idea:"The wordmark, colour and photography are enough."};
function context(){
  const boards=[1,2,3].map(n=>({id:"board-"+n,title:"Direction "+n,story:"A daily gesture "+n,
    lock,asset:{id:"art-"+n,digest:String(n).repeat(64)},pixelDigest:String(n).repeat(64)}));
  const project={lock,name:brand.name,coreOptions:[{id:"none",title:"No supporting graphics",detail:core.idea}]} as Project;
  const run={revision:1,stopped:false,expired:false,worker_id:null,proof_digest:null,public_topic:"Body care Lagos",
    payload:{developedCore:{...core,elements:[...core.elements]},state:openStudio(lock,boards)}} as Run;
  return {project,run,identityRevision:1};
}

test("PR92: unavailable or failed OCR holds every generated artwork, including untargeted images",async()=>{
  await assert.rejects(readProofText(new Uint8Array()),/studio_text_reader_(?:unavailable|failed)/);
  await assert.rejects(inspectProof(brand,description,image,async()=>{throw Error("reader crashed");}),/studio_text_reader_failed/);
});

test("PR92: a missing OCR installation is a named repair hold, never an empty successful reading",async()=>{
  const exists=mock.method(fs,"existsSync",()=>false),modules=process.env.IMPRINT_LOCAL_OCR_MODULES;
  delete process.env.IMPRINT_LOCAL_OCR_MODULES;
  try{await assert.rejects(readProofText(image),/studio_text_reader_unavailable/);}
  finally{exists.mock.restore();if(modules!==undefined)process.env.IMPRINT_LOCAL_OCR_MODULES=modules;}
});

test("PR92: the avoid list checks OCR even without a sign, weight or other targeted review",async()=>{
  await assert.rejects(inspectProof(brand,description,image,async()=>"Ìlérí\nGlow body oil"),/studio_avoid_word_detected/);
  await assert.rejects(inspectProof(brand,{title:"Board 03",purpose:"Unselected visual direction"},image,
    async()=>"GLOW"),/studio_avoid_word_detected/);
  assert.ok(!(await inspectProof(brand,description,image,async()=>"The glowworm garden.")).reviewConflict);
});

test("PR92: no supporting graphics is complete only with an explicit current Core approval",()=>{
  const ctx=context();
  assert.ok(validCoreDesign({...core,elements:[...core.elements]},ctx.project.coreOptions!));
  assert.throws(()=>apply(ctx,{type:"select",boardId:"board-1"}),/core_approval_required|unavailable/);
  const command={revision:1,version:lock.identityDigest,event:{type:"approve_core",choice:"proposed"}};
  assert.ok(readChoice(command));
  const approved=apply(ctx,{type:"approve_core",choice:"proposed"});
  assert.ok(coreApproved(ctx.project,approved));
  assert.equal(apply({...ctx,run:{...ctx.run,payload:approved}},{type:"select",boardId:"board-1"}).state?.stage,"planning");
  assert.equal(coreApproved(ctx.project,{...approved,developedCore:{...approved.developedCore!,idea:"Changed behind the approval."}}),false);
  assert.equal(projectScreen({...ctx.project,core:"A daily gesture.",colours:[],fonts:[]},ctx.run).stage,"core");
  assert.equal(readChoice({...command,event:{type:"approve_core",choice:"none",approved:true}}),null);
});

test("PR92: the founder can explicitly choose none instead of a proposed graphic set",()=>{
  const ctx=context();
  ctx.project.coreOptions!.push({id:"graphics",title:"The graphic set",detail:"An arch.",devices:["Arch"]});
  const graphic={elements:["graphics"] as const,idea:"An arch frames the scene.",graphics:[{device:"Arch",role:"Frame the scene",variation:"Open or full",limit:"One per page"}]};
  ctx.run.payload.developedCore={...graphic,elements:[...graphic.elements]};
  const approved=apply(ctx,{type:"approve_core",choice:"none"});
  assert.deepEqual(approved.developedCore?.elements,["none"]);
  assert.ok(coreApproved(ctx.project,approved));
  assert.equal(approved.state,undefined,"previous graphic-led boards must not survive a new none decision");
});

test("PR92: device detection needs a complete visual report and does not mistake OCR for vision",()=>{
  const safe={inspected:true,devices:{phone:false,laptop:false,tablet:false,screen_frame:false},visibleText:["Drop. Dab. Done."]};
  assert.doesNotThrow(()=>assertArtworkInspection(safe));
  for(const device of ["phone","laptop","tablet","screen_frame"])
    assert.throws(()=>assertArtworkInspection({...safe,devices:{...safe.devices,[device]:true}}),/studio_device_detected/);
  for(const report of [{visibleText:[]},{...safe,inspected:false},{...safe,devices:{phone:false}}])
    assert.throws(()=>assertArtworkInspection(report),/studio_visual_check_unavailable/);
  assert.throws(()=>assertArtworkInspection({...safe,visibleText:["Glow"]},["Glow"]),/studio_avoid_word_detected/);
  assert.doesNotThrow(()=>assertVisibleArtworkText("The glowworm garden.",["Glow"]));
});

test("PR92: a kept existing name can enter Studio without an unused Naming search",async()=>{
  const shared={version:1,sessionId:lock.sessionId,revision:1,epoch:1,interview:1,
    foundation:{fields:["offer"],evidence:["Offer · Direct · Body oils"],refs:[],language:"",unanswered:[],
      market:{place:"Lagos",value:"Lagos",turn:1}},
    naming:{name:brand.name,route:"kept",culture:null,selection:[0],review:{}},
    identity:{revision:3,stage:"approved",context:"ref",receipt:"receipt"},
    provenance:[{field:"offer",value:"Body oils",original:"Body oils",status:"confirmed"}],range:{heroes:["Body oils"],proposals:[]}} as SharedBrief;
  const project={...context().project,shared} as Project;
  const state={revision:3,registration:{inspected:true,fontsChecked:true,proof:"c".repeat(64),lettering:brand.name,brief:briefPointer(shared)},
    approvals:{customer:[{kind:"identity_system"},{kind:"logo_direction"}]},reconstruction:{track:"C",human_inspection:{approved:true}}} as IdentityState;
  const queries:{text:string;values?:unknown[]}[]=[];
  const query=(async(text:string,values?:unknown[])=>{queries.push({text,values});return [{confirmed:true,revision:1}];}) as Parameters<typeof ensureStudioAccess>[0];
  assert.equal(await ensureStudioAccess(query,project,state,"15"),true);
  assert.equal(queries.find(row=>row.text.startsWith("insert into imprint_studio_runs"))?.values?.[3],"Body oils Lagos");
  assert.equal(await ensureStudioAccess(query,project,{...state,approvals:undefined},"15"),false);
});
