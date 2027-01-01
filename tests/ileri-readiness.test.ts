import assert from "node:assert/strict";
import {test} from "node:test";
import {generationReady} from "../src/lib/generation-readiness";
import {initialMemory} from "../src/lib/ava-supervisor";
import {add} from "./naming-fixtures";

test("Consent and confirmed essentials gate both routes independently of interview length",()=>{
  const m={...initialMemory(),done:true};
  const request={route:"new",preferences:{freedom:"close",target:"business",styles:[] as string[],notes:""}} as const;
  const approved={route:"identity",approvedName:"Ìlérí"} as const;
  add(m,"offer","confirmed","We sell body oils and shea-baobab balms.");
  add(m,"audience","confirmed","Women with dry skin.");
  add(m,"naming","confirmed","Please find a new brand name.");
  assert.equal(generationReady(m,true,request),false);
  assert.equal(generationReady(m,true,approved),false);
  add(m,"difference","confirmed","We wrap every amber glass bottle in raw linen.");
  assert.equal(generationReady(m,true,request),true);
  assert.equal(generationReady(m,true,{route:"new"}),false);
  assert.equal(generationReady(m,true,approved),true);
  assert.equal(generationReady(m,true,{route:"identity",approvedName:""}),false);
  for(const choice of [request,approved]){
    assert.equal(generationReady(m,false,choice),false);
    assert.equal(generationReady({...m,done:false},true,choice),false);
    assert.equal(generationReady({...m,coverage:m.coverage.map(r=>r.field==="offer"?{...r,status:"contradiction"}:r)},true,choice),false);
  }
});
