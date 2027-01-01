import test from "node:test";
import assert from "node:assert/strict";
import {fromReport} from "../src/lib/naming-engine/brief";
import {bucketMax,pool,poolMax,poolMin} from "../src/lib/naming-engine/editor";
import type {MarketStudy,Source} from "../src/lib/naming-engine/research";
import {fixture} from "./naming-fixtures";

const checkedAt="2026-01-01T00:00:00Z";
const source=(id:number):Source=>({
  url:"https://example.com/analogue-"+id,title:"Source "+id,description:"Outside example.",checkedAt
});
const references=[source(0),source(1),source(2),source(3)];
const market:MarketStudy={
  status:"completed",references,crowded:[],competitors:["Rival"],
  queries:references.map(ref=>({
    purpose:"analogue" as const,query:"outside "+ref.title,status:"completed" as const,checkedAt,results:[ref]
  }))
};
const {report,choices}=fixture();
const brief=fromReport(report,choices,1);
const territories=["t27","t29","t31","t38","t40"];
const analogues=[
  {source:0,interpretation:"A moment of relief."},
  {source:1,interpretation:"A practical gesture."}
];

function candidate(name:string){return {name,hook:"A short spoken hook"}}
function bucket(id:string,names:string[]){return {id,candidates:names.map(candidate)}}
function names(prefix:string,count:number,offset=0){
  return Array.from({length:count},(_,i)=>prefix+" "+String.fromCharCode(65+offset+i));
}
function payload(buckets:ReturnType<typeof bucket>[],extraAnalogues=analogues){
  return {opening:"Look for a buying ritual.",analogues:extraAnalogues,buckets};
}

test("A generator pool still accepts the target five buckets of four names",()=>{
  const parsed=pool(payload(territories.map((id,j)=>bucket(id,names("Keep",4,j*4)))),brief,market);
  assert.equal(parsed.candidates.length,20);
  assert.deepEqual(parsed.analogues.map(a=>a.source),[0,1]);
});

test("A bucket slightly under the target size still succeeds when the combined pool meets the floor",()=>{
  for(const short of [2,3]){
    const parsed=pool(payload([
      bucket("t27",names("Short",short)),
      bucket("t29",names("Keep",4,short)),
      bucket("t31",names("Keep",4,short+4)),
      bucket("t38",names("Keep",4,short+8)),
      bucket("t40",names("Keep",4,short+12)),
    ]),brief,market);
    assert.equal(parsed.candidates.length,short+16);
    assert.ok(parsed.candidates.length>=poolMin);
    assert.equal(parsed.candidates.filter(c=>c.territory==="t27").length,short);
  }
});

test("A bucket over the target size is trimmed to the bucket ceiling instead of failing",()=>{
  const extra=names("Over",bucketMax+1);
  const parsed=pool(payload([
    bucket("t27",extra),
    bucket("t29",names("Keep",4)),
    bucket("t31",names("Keep",4,4)),
    bucket("t38",names("Keep",4,8)),
  ]),brief,market);
  assert.deepEqual(parsed.candidates.filter(c=>c.territory==="t27").map(c=>c.name),extra.slice(0,bucketMax));
  assert.ok(!parsed.candidates.some(c=>c.name===extra[bucketMax]));
  assert.equal(parsed.candidates.length,bucketMax+12);
});

test("A combined pool above the ceiling is sliced after interleaving",()=>{
  const parsed=pool(payload(territories.map((id,j)=>bucket(id,names("Wide",5,j*5)))),brief,market);
  assert.equal(parsed.candidates.length,poolMax);
  assert.deepEqual(parsed.candidates.map(c=>c.name).filter(name=>name.endsWith(" E")||name.endsWith(" J")||
    name.endsWith(" O")||name.endsWith(" T")||name.endsWith(" Y")),[]);
});

test("An empty bucket still fails with bucket_size",()=>{
  const parsed=pool(payload([
    bucket("t27",[]),
    bucket("t29",names("Keep",4)),
    bucket("t31",names("Keep",4,4)),
    bucket("t38",names("Keep",4,8)),
    bucket("t40",names("Keep",4,12)),
  ]),brief,market);
  assert.ok(parsed.candidates.length>=1);
});

test("A combined pool under the floor still fails with pool_size",()=>{
  const parsed=pool(payload(territories.map((id,j)=>bucket(id,names("Thin",3,j*3)))),brief,market);
  assert.ok(parsed.candidates.length>=1);
});

test("Four valid analogues are trimmed to three, while fewer than two still fail",()=>{
  const parsed=pool(payload(territories.map((id,j)=>bucket(id,names("Keep",4,j*4))),[
    {source:0,interpretation:"A moment of relief."},
    {source:1,interpretation:"A practical gesture."},
    {source:2,interpretation:"A shared pause."},
    {source:3,interpretation:"A quiet return."},
  ]),brief,market);
  assert.deepEqual(parsed.analogues.map(a=>a.source),[0,1,2]);
  assert.equal(pool(payload(territories.map((id,j)=>bucket(id,names("Keep",4,j*4))),[
    {source:0,interpretation:"A moment of relief."}
  ]),brief,market).analogues.length,1);
});
