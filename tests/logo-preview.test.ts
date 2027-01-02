import test from "node:test";
import assert from "node:assert/strict";
import { handleIdentityApi } from "../src/lib/identity-engine/identity-api";
import { convergeDirections } from "../src/lib/identity-engine/divergence";
import { checkOcrSpelling } from "../src/lib/identity-engine/ocr-check";
import { explore, initialBrief, present, readBrief } from "../src/lib/identity-engine/logo-engine";
import { validateProductionSvg } from "../src/lib/identity-engine/production-validator";
import type { LogoLabView } from "../src/lib/identity-engine/logo-contract";

const brief = {...initialBrief(),name:"Folio Press",meaning:"A folio is a folded sheet.",
  business:"Hand-bound books",audience:"Photographers",personality:"Quiet and precise",
  positioning:"Books are sewn by hand",use:"Blind impression on linen",avoid:"Open-book icons"};
const enabled = {IMPRINT_ENABLE_IDENTITY_SYSTEM:"1"};
function call(body?:unknown,env:Record<string,string>=enabled,site="same-origin") {
  return handleIdentityApi(new Request("https://imprint.invalid/api/identity/logo?preview=1",{
    method:body ? "POST":"GET",body:body ? JSON.stringify(body) : undefined,
    headers:{"sec-fetch-site":site,authorization:"Bearer no-such-user","content-type":"application/json"}
  }),["logo"],env);
}
async function view(body?:unknown):Promise<LogoLabView> {
  const response=await call(body);
  const data=await response.json();
  assert.equal(response.status,200,data.message);
  return data;
}
const start = {action:"explore",confirmed:true,revision:0,brief};

test("standalone test stays gated, stateless and separate from signed sessions",async()=>{
  assert.equal((await call(undefined,{})).status,404);
  assert.equal((await call(start,enabled,"cross-site")).status,403);
  assert.equal((await call({...start,confirmed:false})).status,400);
  assert.equal((await call({...start,brief:{...brief,name:"<svg>"}})).status,422);
  assert.equal((await call({...start,brief:{...brief,business:"a".repeat(33000)}})).status,413);
  const a=await view(start);
  assert.ok(a.explored>=12 && a.explored<=20);
  assert.equal(a.directions.length,3);
  assert.ok(a.directions.every(d=>d.layout!=="symbol"));
  for (const d of a.directions) for (const svg of [d.svg,d.white,d.black]) {
    assert.equal(validateProductionSvg(svg).status,"pass");
    assert.doesNotMatch(svg,/<text|<image|<script|href=/i);
  }
  const d=a.directions[0];
  const recipe=a.recipe as {choices:unknown[]};
  const approveEarly={action:"approve",revision:a.revision,id:d.id,confirmed:true,digest:d.digest};
  assert.equal((await call({...approveEarly,recipe:{...recipe,choices:recipe.choices.slice(0,2)}})).status,400);
  const other=a.directions[1];
  const duplicate={action:"refine",revision:a.revision,recipe,id:d.id,style:other.style,layout:other.layout,ink:"#999999",spacing:other.spacing};
  assert.equal((await call(duplicate)).status,422);
  assert.equal((await call({...start,brief:{...brief,avoid:"Avoid monograms, symbols, horizontal, kinetic and warm"}})).status,422);
  const change={action:"refine",revision:a.revision,recipe:a.recipe,id:d.id,style:d.style,layout:d.layout,ink:"#602010",spacing:5};
  assert.equal((await call({...change,ink:'" onload="bad'})).status,400);
  const b=await view(change);
  assert.notEqual(b.directions[0].digest,d.digest);
  assert.deepEqual(b.directions.slice(1),a.directions.slice(1));
  const approve={action:"approve",recipe:b.recipe,revision:b.revision,id:d.id,confirmed:true,digest:d.digest};
  assert.equal((await call(approve)).status,409);
  const c=await view({...approve,digest:b.directions[0].digest});
  assert.equal(c.approvedId,d.id);
  assert.equal(c.history.length,0);
  assert.deepEqual((await view()).directions,[]);
});
test("name spelling preserves meaningful accents, punctuation and Unicode equivalents",()=>{
  assert.equal(checkOcrSpelling({approved_name:"Àmì",detected_text:"A\u0300mi\u0300"}).blocked,false);
  for(const detected_text of ["Ami","Àmi","À mì","Àmì!"])
    assert.equal(checkOcrSpelling({approved_name:"Àmì",detected_text}).blocked,true);
  for(const name of ["Àmì","Early Club","SIDESTEP","Rova"]) {
    const result=explore(readBrief({...brief,name,avoid:""}),1);
    assert.equal(result.studies.filter(x=>x.reason==="selected").length,result.draft.choices.length);
    const output=present(result.draft);
    assert.equal(output.length,3);
    assert.equal(new Set(output.map(d=>d.black)).size,3);
    assert.equal(output.some(x=>x.layout!=="monogram"),true);
  }
});
test("direction ranking uses evidence and survives a shuffled input",()=>{
  const rows=[2,1,3,15,12].map((score,i)=>({score,id:String(i),territory:"typographic" as const,distinct:true,verdict:"strong" as const}));
  assert.equal(convergeDirections(rows).presented[0].score,15);
  assert.deepEqual(convergeDirections(rows).presented,convergeDirections([...rows].reverse()).presented);
});
