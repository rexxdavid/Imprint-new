import test from "node:test";
import assert from "node:assert/strict";
import {editorDraft,emptyMaterial} from "../components/client-intake";
import {parseMaterials} from "../src/lib/ava-materials";
import {receiptCents} from "../src/lib/identity-engine/logo-meter";
import {matchesType,matchesColours,originalType,originalPalette} from "../src/lib/identity-engine/protected-style";
import type {LogoStyleEvidence} from "../src/lib/identity-engine/logo-contract";
import {apply,deliveryReadable,studioReadsEnabled} from "../src/lib/studio-live/service";
import {readChoice} from "../src/lib/studio-live/contract";
import {projectScreen,type Run,type Project} from "../src/lib/studio-live/project";
import {openStudio,advanceStudio} from "../src/lib/studio-live/studio-flow";

test("all whole-cent receipts stay exact while genuine fractions round upward",()=>{
  for(let i=0;i<=1000;i++)assert.equal(receiptCents(i/100),i);
  assert.equal(receiptCents(0.0101),2);
  assert.equal(receiptCents(1e-7),1);
  for(const bad of [Infinity,NaN,-0.01,10.01])assert.throws(()=>receiptCents(bad));
});
test("a required external reference retains its binding decision and dotted names stay text only",()=>{
  const other={...emptyMaterial("other"),inspiration:false,value:"Striped sleeve",reference:"https://example.org/pack",disposition:"keep" as const};
  const {references,rows}=editorDraft({other});
  assert.equal(rows.length,1);
  const base={stage:"new",business:"Coffee",keep:"",change:"",references};
  const name={kind:"name",disposition:"keep",note:"Afro.Co"};
  const m=parseMaterials({...base,assets:[...rows,name]});
  assert.equal(m.assets[0].disposition,"keep");
  assert.equal(m.assets[1].note,name.note);
  for(const note of ["https://Afro.Co","a.example.org","Afro.Co/track","sample.pdf","Afro.Co?x"])
    assert.throws(()=>parseMaterials({...base,assets:[{...name,note}]}));
  assert.throws(()=>parseMaterials({...base,assets:[{...name,kind:"logo"}]}));
});
test("protected families and inks admit only the exact owner selection",()=>{
  for(const lock of ["keep","refine"] as const){
    const rules:LogoStyleEvidence={typeLock:lock,colourLock:lock,preservedType:["DM Sans"],preservedColours:["#332233"],research:[],typeSignals:[],colourSignals:[]};
    const type=originalType(rules)!,palette=originalPalette(rules)!;
    assert.equal(type.display,type.body);
    assert.equal(matchesType(rules,type),true);
    assert.equal(matchesType(rules,{...type,display:"Lora"}),false);
    assert.ok(palette.roles.some(c=>c.hex==="#332233"));
    assert.ok(palette.contrast>=4.5);
    assert.equal(matchesColours(rules,palette.roles),true);
    assert.equal(matchesColours(rules,palette.roles.slice(1)),false);
    assert.equal(originalPalette({...rules,preservedColours:["#AAAAAA","#AAAAAB"]}),undefined);
    assert.equal(matchesType({...rules,preservedType:undefined},type),false);
  }
});
function context(){
  const asset=(id:string)=>({id,digest:id.repeat(64)});
  const lock={projectId:"project",sessionId:"session",identityDigest:asset("a").digest,coreDigest:asset("b").digest};
  const boards=["1","2","3"].map(id=>({id,asset:asset(id),lock,story:"Editorial",title:"Look "+id,pixelDigest:asset(id).digest}));
  const s=openStudio(lock,boards);
  const src={boardId:"1",boardDigest:asset("1").digest,lock};
  const chosen=advanceStudio(s,lock,s.revision,{type:"select",boardId:"1"});
  const plan=advanceStudio(chosen,lock,chosen.revision,{type:"plan",plan:{...src,research:asset("a"),media:[]}});
  const applications=["4","5","6"].map(id=>({...src,id,title:"Design "+id,purpose:"Usage "+id,asset:asset(id)}));
  const state=advanceStudio(plan,lock,plan.revision,{type:"applications",applications});
  const project={name:"Kept",lock,fonts:[],colours:[],core:"Thread",svg:"",story:"",identity:""} as Project;
  const run:Run={public_topic:"sewing",payload:{state},expired:false,revision:4,worker_id:null,stopped:false,proof_digest:null};
  return {project,run,identityRevision:1};
}
test("keep, reopen, block approval and board replacement, then clear the exact proof",()=>{
  const ctx=context(),{project,run}=ctx;
  const event={type:"keep_note" as const,applicationId:"4",image:"4".repeat(64),note:"Raise the seam."};
  const read=(image:string)=>readChoice({event:{...event,image},revision:4,version:project.lock.identityDigest});
  assert.equal(read("wrong"),null);
  assert.deepEqual(read(event.image)?.event,event);
  assert.throws(()=>apply(ctx,{...event,image:"5".repeat(64)}));
  run.payload=JSON.parse(JSON.stringify(apply(ctx,event)));
  assert.equal(projectScreen(project,run).notes?.[event.image],event.note);
  assert.throws(()=>apply(ctx,{type:"approve"}));
  assert.throws(()=>apply(ctx,{type:"select",boardId:"2"}));
  run.payload=apply(ctx,{...event,note:""});
  assert.equal(apply(ctx,{type:"approve"}).state?.stage,"building");
});
test("a lost Studio response cannot be retried before reconciliation",()=>{
  const ctx=context();
  ctx.run.stopped=true;
  ctx.run.pendingReceipt=true;
  assert.throws(()=>apply(ctx,{type:"retry"}));
  assert.equal(projectScreen(ctx.project,ctx.run).pendingReceipt,true);
  ctx.run.pendingReceipt=false;
  assert.equal(apply(ctx,{type:"retry"}),ctx.run.payload);
});
test("retrieval keeps runtime switches and does not depend on image generation settings",()=>{
  const env:NodeJS.ProcessEnv={NODE_ENV:"production",IMPRINT_AVA_QA:"1",IMPRINT_ENABLE_IDENTITY_SYSTEM:"1",IMPRINT_STUDIO_ENABLED:"1"};
  assert.equal(studioReadsEnabled(env),true);
  assert.equal(studioReadsEnabled({...env,IMPRINT_STUDIO_ENABLED:"0"}),false);
  assert.equal(studioReadsEnabled({...env,IMPRINT_AVA_QA:"0"}),false);
  assert.equal(studioReadsEnabled({...env,IMPRINT_ENABLE_IDENTITY_SYSTEM:"0"}),false);
});
test("only completed deliveries survive expiry of the generation allowance",()=>{
  const {run}=context();
  assert.equal(deliveryReadable(run),false);
  run.payload.state={...run.payload.state!,stage:"revealed"};
  assert.equal(deliveryReadable(run),false);
  const asset={id:"a",digest:"a".repeat(64)};
  run.payload.files={pages:[asset],guide:asset,kit:asset};
  assert.equal(deliveryReadable(run),true);
  assert.equal(deliveryReadable({...run,stopped:true}),false);
  assert.equal(deliveryReadable({...run,worker_id:"busy"}),false);
});
