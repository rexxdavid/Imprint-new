import assert from "node:assert/strict";
import test from "node:test";
import {commissionedScene,storyContext,storyDirection} from "../src/lib/studio-live/story-shoot";
import {studioPublicTopic} from "../src/lib/studio-live/access";
import type {SharedBrief} from "../src/lib/shared-brief-store";

function context(launch?:string){
  const facts=["offer · Coffee","audience · Early workers","Future reach · Calabar"];
  if(launch!==undefined)facts.push("launch · "+launch);
  type Input=Parameters<typeof storyContext>;
  const asset={id:"asset",digest:"a".repeat(64)};
  const lock={projectId:"coffee",sessionId:"test",identityDigest:"b".repeat(64),coreDigest:"c".repeat(64)};
  return storyContext(
    {lock,name:"Daybreak",story:"Before work",identity:"Daybreak",core:"Paper",logo:asset,publicTopic:"Coffee",
      photoEvidence:{facts,range:{heroes:["Coffee"],proposals:[]}}},
    {lock,asset,pixelDigest:asset.digest,id:"board",title:"Mornings",story:"Before work",feeling:"Quiet"},
    {lighting:"Diffuse",setting:"Kitchen",lens:"50 mm",palette:"#f0f0f0",benchmarks:[],
      shots:[{role:"application",application:1,lead:"Coffee",shown:["Coffee"],purpose:"Coffee",composition:"Close",lettering:[],benchmark:0}]},
    {experience:1,phase:"before",pace:15,intimacy:55} as Input[3]);
}

test("story generation and visual review keep an unspecified launch location neutral",()=>{
  for(const location of [undefined,"","N/A","No fixed location","Online only","Calabar later","I prefer not to give a location."]){
    const scene=context(location);
    for(const index of [0,1] as const){
      const prompt=storyDirection(scene,index);
      assert.match(prompt,/Do not infer a city/);
      assert.doesNotMatch(prompt,/actual launch market|launch setting|Calabar|fixed location|prefer not/i);
      assert.match(commissionedScene(scene,index),/geographically neutral/);
    }
  }
  const located=context("Port Harcourt first, Calabar later.");
  assert.match(storyDirection(located,0),/actual launch market/);
  assert.match(storyDirection(located,1),/Port Harcourt/);
  assert.doesNotMatch(storyDirection(located,1),/Calabar/);
  assert.match(commissionedScene(located,1),/launch setting/);
});

test("Studio honours category-only consent without recovering a location from another source",()=>{
  const project=(market:string,category="Coffee")=>({name:"Daybreak",shared:{
    foundation:{market:{place:"Ilorin"}},
    naming:{route:"open",search:{market,category}},
    research:[{stage:"foundation",status:"completed",scope:"Coffee Ilorin"}]
  } as SharedBrief});
  assert.equal(studioPublicTopic(project("")),"Coffee");
  assert.equal(studioPublicTopic(project("Ilorin")),"Coffee Ilorin");
  assert.equal(studioPublicTopic(project("private client")),"");
  assert.equal(studioPublicTopic(project("","Daybreak")),"");
});
