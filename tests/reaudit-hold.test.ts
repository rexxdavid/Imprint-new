import test from "node:test";
import assert from "node:assert/strict";
import {changeNaming,fresh} from "../src/lib/naming-state";
import {present} from "../src/lib/naming-presentation";
import {validateAssessment,followupEvidence,TOPICS,type Gap} from "../src/lib/followup";
import {takeRepairs,noteRepair} from "../src/lib/repair-log";
import {collectionStarts} from "../src/lib/naming-collections";

test("A short published shortlist can be saved, rated and confirmed",()=>{
  for(const sizes of [[4,3],[1]]){
    const ready={status:"ready" as const,collections:sizes.map((count,group)=>Array.from({length:count},(_,i)=>{
      const name="Name "+group+"-"+i;
      return {name,pronunciation:"Guide",origin:"Route",idea:"Idea",meaning:"Meaning",story:"Story "+name,why:"Why",tagline:"Line",sentence:"Ask for "+name,risk:"Check",
        notice:"Preliminary",interpretation:"creative_proposal" as const,rating:null,saved:false,
        critic:{name,mean:8,scores:[8,8,8,8,8],pass:true,read:"Clear",sentence:"Ask for "+name,tradeoff:"Short"},
        screen:{name,status:"completed" as const,preliminary:true as const,conflict:"no_obvious_match" as const,meaning:"no_obvious_match" as const,domains:[],queries:[]}};
    })),stats:{calls:1,paid:0,screened:1,domains:0,searches:1,cached:0}};
    const market={status:"completed" as const,references:[],crowded:[],competitors:["A bakery"],
      queries:[{purpose:"category" as const,query:"bakery",status:"completed" as const,checkedAt:"2026-01-01T00:00:00Z",
        results:[{title:"Bakery",url:"https://example.com/bakery",checkedAt:"2026-01-01T00:00:00Z",description:"Bread"}]}]};
    const brief={mode:"open" as const,language:"",sources:[],evidence:[],
      scope:{subcategory:"Bakery",market:"Bristol",businessModel:"Counter",price:"",job:"",balance:"regional" as const,audience:"",channels:"",character:"",avoid:"",marksRequired:false}};
    const round=present("run",brief,ready,market,{opening:"Opening",analogues:[]});
    assert.deepEqual(collectionStarts(round),sizes.length===1?[0]:[0,4]);
    const state=fresh();
    state.rounds.open=round;
    changeNaming(state,{action:"review",mode:"open",saved:[0],ratings:{0:8},reasons:{},rejected:[]},{} as never,1,1,true);
    changeNaming(state,{action:"confirm",mode:"open",index:0},{} as never,1,1,true);
    assert.deepEqual(state.finalist,{mode:"open",index:0});
    assert.deepEqual(state.rounds.open?.saved,[0]);
    assert.equal(state.rounds.open?.ratings[0],8);
  }
});


test("One bad follow-up row is dropped and the valid rows stay",()=>{
  const evidence=followupEvidence([{questionId:6,subKey:"",answer:"Everyone matters",source:"typed",presentedLead:"",presentedAsk:"Who buys?"}]);
  const rows:Gap[]=Object.entries(TOPICS).map(([field,questionId])=>({field,questionId,status:"not_applicable",evidenceIds:[],reason:"Fixture",owner:"none",priority:3,blocking:false,question:null}));
  rows[0]={...rows[0],questionId:999 as never};
  const kept=validateAssessment({fields:rows},evidence);
  assert.ok(kept&&kept.length===rows.length-1);
  assert.ok(!kept.some(row=>row.field===rows[0].field));
});

import {withUsageContext,withUsageSink,recordUsageWarning,type UsageEvent} from "../src/lib/ai-usage";

test("repair warnings belong to their own session and run across concurrent work",async()=>{
  const events:UsageEvent[]=[];
  const warning=async()=>{
    for(const note of takeRepairs())await recordUsageWarning({step:note.step,provider:"local",model:"repair",errorCode:"repaired_output"});
  };
  let release!:()=>void;
  const interleave=new Promise<void>(done=>{release=done;});
  await withUsageSink(async e=>{if(e.status==="succeeded")events.push(e);},async()=>{
    const ava=withUsageContext({engine:"ava",sessionId:"first",runId:"interview"},async()=>{
      noteRepair("ava-assessment","private detail");
      await interleave;
      await warning();
      await warning();
    });
    await withUsageContext({engine:"studio",sessionId:"second",runId:"board"},async()=>{
      noteRepair("studio-review","other detail");
      await warning();
    });
    release();
    await ava;
    await assert.rejects(withUsageContext({engine:"logo",sessionId:"third"},async()=>{
      noteRepair("aborted","aborted detail");
      throw Error("synthetic");
    }));
    await withUsageContext({engine:"ava",sessionId:"fourth"},warning);
  });
  assert.deepEqual(events.map(e=>[e.engine,e.sessionId,e.runId,e.step]),[
    ["studio","second","board","studio-review"],["ava","first","interview","ava-assessment"]
  ]);
  assert.ok(!JSON.stringify(events).includes("detail"));
  assert.deepEqual(takeRepairs(),[]);
});
