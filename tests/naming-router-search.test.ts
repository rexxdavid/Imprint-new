import test,{beforeEach,afterEach} from "node:test";
import assert from "node:assert/strict";
import {routerSearch,type RouterSearchOptions} from "../src/lib/naming-engine/router-search";

// The former Exa success/receipt cases are intentionally retired. The product
// now requires Firecrawl-only research; no flags, approval or old receipt may
// revive this adapter. Firecrawl's transport/evidence tests remain separate.
const flags={
  IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_REALTIME_SEMANTIC:"1",
  IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",IMPRINT_OPENROUTER_MODELS:"openai/gpt-6.2-sol",
  IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention",
};
const old=Object.fromEntries(Object.keys(flags).map(key=>[key,process.env[key]]));
beforeEach(()=>Object.assign(process.env,flags));
afterEach(()=>{for(const [key,value] of Object.entries(old)){
  if(value===undefined)delete process.env[key];else process.env[key]=value;
}});
const named=(error:unknown)=>error instanceof Error&&error.name==="FirecrawlRequiredError"&&
  error.message==="firecrawl_required"&&(error as Error&{code?:string}).code==="firecrawl_required";
function fixture(overrides:Partial<RouterSearchOptions>={}){
  let reserved=0,sent=0;
  const options:RouterSearchOptions={key:"legacy-secret-key",approvedExa:true,
    reserve:async()=>{reserved++;return true;},send:async()=>{sent++;return Response.json({});},...overrides};
  return {options,counts:()=>({reserved,sent})};
}

test("The retired Exa adapter rejects even a formerly approved configuration before reservation or HTTP",()=>{
  const {options,counts}=fixture();
  assert.throws(()=>routerSearch(options),named);
  assert.deepEqual(counts(),{reserved:0,sent:0});
});

test("Legacy flags, a valid key or repeated attempts cannot revive the retired search recipient",()=>{
  const {options,counts}=fixture();
  for(const [key,value] of Object.entries(flags)){
    process.env[key]="not-approved";
    assert.throws(()=>routerSearch(options),named);
    process.env[key]=value;
    assert.throws(()=>routerSearch(options),named);
  }
  assert.deepEqual(counts(),{reserved:0,sent:0});
});

test("Missing credentials and revoked legacy consent still return the same clear Firecrawl-only error",()=>{
  for(const override of [{approvedExa:false},{key:""},{key:"private\nkey"},{reserve:async()=>false}]){
    const {options,counts}=fixture(override);
    assert.throws(()=>routerSearch(options),named);
    assert.deepEqual(counts(),{reserved:0,sent:0});
  }
});

test("Retirement never reads old provider receipts, invokes an alternate endpoint or exposes credentials",()=>{
  const {options,counts}=fixture({
    reserve:async()=>{throw Error("Do not debit an old search allowance");},
    send:async()=>{throw Error("Do not inspect or dispatch an old Exa receipt");},
  });
  try{routerSearch(options);assert.fail("The retired adapter must reject");}
  catch(error){
    assert.ok(named(error));
    assert.doesNotMatch(JSON.stringify(error),/legacy-secret-key/);
  }
  assert.deepEqual(counts(),{reserved:0,sent:0});
});
