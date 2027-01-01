import {strict as assert} from "node:assert";
import test from "node:test";
import {editionDigest,validCampaignId} from "../src/lib/studio-live/campaign";
import {readChoice} from "../src/lib/studio-live/contract";
import {projectScreen,type Project,type Run,type RunData} from "../src/lib/studio-live/project";
import {apply,localAssembly} from "../src/lib/studio-live/service";

const lock={sessionId:"owner",identityDigest:"a".repeat(64),projectId:"approved",coreDigest:"b".repeat(64)};
const project:Project={lock,name:"Coffee",core:"Quiet",identity:"{}",story:"{}",svg:"<svg/>",fonts:[],colours:[]};
const asset=(c:string)=>({id:c,digest:c.repeat(64)});
const run:Run={revision:2,stopped:true,expired:false,worker_id:null,remaining_calls:0,
  proof_digest:null,public_topic:"Coffee Lagos",payload:{}};
const context=(r:Run)=>({project,run:r,identityRevision:1});

test("campaign version belongs to a single parent and independent grant",()=>{
  const parent=lock.identityDigest;
  assert.equal(editionDigest(parent),parent);
  const winter=editionDigest(parent,"winter");
  assert.notEqual(winter,parent);
  assert.notEqual(winter,editionDigest(parent,"spring"));
  assert.notEqual(winter,editionDigest("e".repeat(64),"winter"));
  assert.equal(validCampaignId("winter-1"),true);
  for(const bad of ["","../winter","winter/1","x".repeat(49),null])assert.equal(validCampaignId(bad),false);
  const campaigns=[{id:"winter",title:"Winter"}];
  const view=projectScreen({...project,lock:{...lock,identityDigest:winter}},{...run,campaign_id:"winter",campaigns});
  assert.equal(view.version,winter);
  assert.equal(view.campaign,"winter");
  assert.deepEqual(view.campaigns,campaigns);
});

test("an unresolved receipt blocks retry and a spent grant cannot loop after closure",()=>{
  for(const remaining_calls of [0,10]){
    const waiting={...run,remaining_calls,pendingReceipt:true};
    const view=projectScreen(project,waiting);
    assert.equal(view.pendingReceipt,true);
    assert.equal(view.exhausted,undefined);
    assert.throws(()=>apply(context(waiting),{type:"retry"}));
  }
  assert.equal(projectScreen(project,run).exhausted,true);
  assert.throws(()=>apply(context(run),{type:"retry"}));
  assert.equal(apply(context({...run,remaining_calls:1}),{type:"retry"}),run.payload);
});

test("an explicit provider retry clears its error and preserves the founder's Core approval",()=>{
  const developedCore={elements:["none" as const],idea:"The identity stands on its own.",graphics:[]};
  const coreApproval={identityDigest:lock.identityDigest,designDigest:"f".repeat(64),by:"founder" as const,at:"2026-01-01T00:00:00.000Z"};
  const payload={developedCore,coreApproval,operationIssue:{code:"ai_provider_key_missing",message:"Missing selected provider key."}};
  const current={...run,remaining_calls:2,payload};
  const next=apply(context(current),{type:"retry"});
  assert.equal(next.operationIssue,undefined);
  assert.equal(next.developedCore,developedCore);assert.equal(next.coreApproval,coreApproval);
  assert.equal(next.state,undefined);assert.equal(current.payload,payload);
  assert.throws(()=>apply(context({...current,pendingReceipt:true}),{type:"retry"}));
});

test("only a complete approved edition can retry without generation",()=>{
  const b=asset("b");
  const source={lock,boardId:"one",boardDigest:b.digest};
  const data:RunData={logo:asset("c"),edition:{research:asset("d"),applicationOrder:[0,1,2],
    approvalRevision:7,boardDigest:b.digest,mediaOrder:[0],story:"Approved"},
    media:[asset("e")],
    state:{lock,stage:"failed",revision:10,changes:[],approvalRevision:7,
      failure:{reason:"pdf_verification_failed",resume:"building"},
      boards:[{lock,id:"one",asset:b,pixelDigest:b.digest,title:"Board",story:"Test"}],
      selectedBoardId:"one",plan:{...source,research:asset("d"),media:[{medium:"Photo",purpose:"Overview"}]},
      applications:["1","2","3"].map(id=>({...source,id,asset:asset(id),title:id,purpose:"Use "+id}))}};
  assert.equal(localAssembly(data),true);
  for(const payload of [{...data,media:[]},{...data,edition:undefined},{...data,logo:undefined},
    {...data,edition:{...data.edition!,approvalRevision:8}},{...data,edition:{...data.edition!,boardDigest:"f".repeat(64)}}])
    assert.equal(localAssembly(payload),false);
  const r={...run,stopped:false,repairOnly:true,payload:data};
  assert.equal(projectScreen(project,r).repairOnly,true);
  assert.equal(projectScreen(project,r).exhausted,undefined);
  assert.equal(apply(context(r),{type:"retry"}).state?.stage,"building");
  assert.throws(()=>apply(context(r),{type:"select",boardId:"one"}));
  assert.throws(()=>apply(context(r),{type:"start"}));
});

test("a proof inspection is explicit and cannot be inferred from a string",()=>{
  const posted=(inspected:unknown)=>readChoice({version:lock.identityDigest,revision:1,event:{type:"approve",inspected}});
  assert.deepEqual(posted(true)?.event,{type:"approve",inspected:true});
  assert.deepEqual(posted("true")?.event,{type:"approve"});
});
