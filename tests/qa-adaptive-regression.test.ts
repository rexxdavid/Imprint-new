import test from "node:test";
import assert from "node:assert/strict";
import {derive,interpretNaming,type SavedAnswer} from "../src/lib/adapt";
import {emptyStatus,normalizeStatus} from "../src/lib/status";
const row=(questionId:number,answer:string,subKey=""):SavedAnswer=>({questionId,subKey,answer,source:"typed",presentedAsk:"",presentedLead:""});
const early=[row(1,"We are planning a home fragrance business selling candles. We have not opened yet."),row(2,"We plan to sell soy candles and reed diffusers with reusable glass vessels."),row(3,"I worked in retail and learned how customers choose gifts."),row(4,"I wanted affordable ways for people to make their homes feel welcoming."),row(5,"We will start in Lagos and eventually sell across Nigeria.")];
for(const mode of ["write","voice"] as const){
 test("E321 regression: generic customer mention does not skip audience in "+mode,()=>{
 const view=derive({answers:early,followups:[],freedom:"",mode,realtimeClarification:false});
 assert.equal(view.prompt.questionId,6);
 assert.ok(!view.resolved.includes(6));
 });
 test("E321 regression: affordability does not satisfy pricing in "+mode,()=>{
 const answers=[...early,row(6,"People aged 25 to 40 who buy candles for their homes after work."),row(7,"They need scents that are not overpowering and clear burn-time information."),row(8,"We test burn times and print the results on each label."),row(9,"Not sure yet")];
 const view=derive({answers,followups:[],freedom:"",mode,realtimeClarification:false});
 assert.equal(view.prompt.questionId,10);
 assert.equal(view.prompt.input,mode==="write"?"split10":"text");
 assert.equal(view.prompt.subKey,mode==="voice"?"price":"");
 const next=derive({answers:[...answers,row(10,"Mid-range prices","price")],followups:[],freedom:"",mode,realtimeClarification:false});
 assert.equal(next.prompt.questionId,10);
 assert.equal(next.prompt.subKey,"channel");
 });
}
test("E321 regression: new business name is not an extra naming task",()=>{
 assert.deepEqual(interpretNaming("We need a new business name.",normalizeStatus({startingFromScratch:true})),{locked:false,scope:"business",alsoNaming:false});
 assert.equal(interpretNaming("We need a new business name.",emptyStatus()).alsoNaming,false);
});
