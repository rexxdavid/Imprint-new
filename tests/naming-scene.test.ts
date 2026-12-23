import assert from "node:assert/strict";
import test from "node:test";
import {directedScene,withScene} from "../src/lib/naming-scene";
import {buildIllustrationBrief,localIllustration} from "../src/lib/naming-art-direction";
import {previewRound} from "../src/lib/naming-preview-fixtures";
import type {ApprovedIllustration} from "../src/lib/naming-illustration";
import type {Job} from "../src/lib/naming-engine/editor";
import type {NamingBrief} from "../src/lib/naming-types";

function brief(offer:string):NamingBrief {
  const {scope}=previewRound("coffee");
  return {mode:"open",language:"",sources:[],evidence:["Offer · Direct · "+offer],
    scope:{...scope,subcategory:offer,businessModel:"Bookings",job:"Prepare for the weekend",market:"Lagos",avoid:""}};
}
function art(b:NamingBrief){
  return {ref:buildIllustrationBrief(b)!.evidenceIds[0],subject:"A pair of shears",
    title:["Who gets","the last cut?"],moment:"Your favourite pair needs a sharper edge. Who do you call?",
    layers:[
      [["e","shadow",143,225,102,12]],
      [["p","ocean",85,199,188,49,151,173],["p","teal",74,65,128,189,168,210]],
      [["e","gold",98,196,28,25],["e","clay",170,197,26,24],["e","ink",134,146,9,9]],
      [["e","cream",98,196,17,15],["e","cream",170,197,15,13],["l","cream",129,146,138,146,2]]]};
}
test("New objects follow validated evidence, hide no silhouette, preserve the fallback",()=>{
  const b=brief("Shear sharpening service");
  const scene=art(b);
  assert.ok(localIllustration(b).fallback);
  const drawn=directedScene(scene,b);
  assert.equal(drawn?.source,"directed");
  assert.equal(drawn?.plan?.subject,scene.subject);
  assert.deepEqual(drawn?.plan?.layers.map(l=>l.role),["base","subject","detail","accent"]);
  assert.equal(localIllustration(b,drawn)?.source,"directed");
  assert.equal(directedScene({...scene,ref:"outside"},b),null);
  assert.equal(directedScene({...scene,subject:"<script>bad</script>"},b),null);
  for(const shape of [["r","ink",20,20,999,24],["r","ink",10,4,-2,6],["l","url(foo)",0,0,1,2,2],["e","gold",2,2,4,6]]){
    assert.equal(directedScene({...scene,layers:[[shape],...scene.layers.slice(1)]},b),null);
  }
  const same=[["r","ocean",40,40,200,168]];
  assert.equal(directedScene({...scene,layers:[same,same,...scene.layers.slice(2)]},b),null);
  assert.equal(directedScene({...scene,layers:[scene.layers[0],same,same,scene.layers[3]]},b),null);
  assert.equal(directedScene({...scene,layers:[]},b),null);
});

test("One approved request provides the optional scene without leaking it to review or requesting a retry",async()=>{
  const b=brief("Mobile tool sharpening");
  const jobs:Job[]=[];
  const scenes:ApprovedIllustration[]=[];
  const model=withScene(b,async j=>{
    jobs.push(j);
    return {value:jobs.length===1?{buckets:[],scene:art(b)}:{test:true},costUSD:.01};
  },a=>scenes.push(a));
  const signal=new AbortController().signal;
  const job:Job={role:"generator",data:{brief:{hard:[],soft:[]}},system:"Name"};
  const response=await model(job,signal);
  assert.deepEqual(response,{value:{buckets:[]},costUSD:.01});
  assert.equal(scenes.length,1);
  assert.match(jobs[0].system,/scene/);
  await model({...job,role:"director"},signal);
  await model(job,signal);
  assert.deepEqual(jobs.map(j=>j.role),["generator","director","generator"]);
  assert.deepEqual(jobs.slice(1).map(j=>j.system),["Name","Name"]);
  assert.equal(scenes.length,1);
});

test("A large prompt or an invalid drawing leaves the naming result usable",async()=>{
  for(const system of ["Name","a".repeat(27800)]){
    let calls=0;
    const job:Job={role:"generator",data:{},system};
    const model=withScene(brief("Violin repair"),async j=>{
      calls++;
      if(system.length>100)assert.equal(j,job);
      return {value:system.length>100?{names:[]}:{names:[],scene:{bad:true}},costUSD:.03};
    },()=>assert.fail("invalid art accepted"));
    assert.deepEqual((await model(job,new AbortController().signal)).value,{names:[]});
    assert.equal(calls,1);
  }
});
