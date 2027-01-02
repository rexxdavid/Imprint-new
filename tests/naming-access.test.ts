import test from "node:test";
import assert from "node:assert/strict";
import { namingEntry } from "../src/lib/naming-access";
import { namingDetailsOpen } from "../src/lib/ava-examples";
import { fixture } from "./naming-fixtures";

function undecided(){
  const {memory}=fixture();
  delete memory.startingFromScratch;
  return memory;
}

test("A completed coffee interview can opt into naming even if Ava never asked, without changing discovery",()=>{
  const m=undecided(),original=structuredClone(m);
  assert.equal(namingDetailsOpen(m.coverage),false);
  assert.equal(namingEntry(m),"optional");
  assert.deepEqual(m,original);
  assert.equal(namingEntry({...m,done:false}),"closed");
  assert.equal(namingEntry({...m,turns:[]}),"closed");
  assert.equal(namingEntry({...m,startingFromScratch:true}),"requested");
  const row=m.coverage.find(c=>c.field==="naming")!;
  for(const status of ["unknown","partial","research","assumption"] as const){
    row.status=status; assert.equal(namingEntry(m),"optional");
  }
  row.status="confirmed";row.evidence=[{turn:1,quote:"We need a new name for our coffee."}];
  assert.equal(namingEntry(m),"requested");
});

test("A fixed or declined name remains closed, including from-scratch sessions and naming notes",()=>{
  const m=undecided();
  m.startingFromScratch=true;
  const row=m.coverage.find(c=>c.field==="naming")!;
  for(const status of ["declined","not_applicable","contradiction","founder_note"] as const){
    row.status=status;assert.equal(namingEntry(m),"closed");
  }
  row.status="missing";
  for(const answer of ["We are keeping the name Harbour Oats.","No thanks","Nothing","I do not need a new name."]){
    assert.equal(namingEntry({...m,topUp:[{field:"naming",question:"What needs naming?",answer}]}),"closed");
    row.evidence=[{turn:1,quote:answer}];assert.equal(namingEntry(m),"closed");row.evidence=[];
  }
  m.materials={stage:"established",business:"Coffee",keep:"",change:"",assets:[{kind:"name",note:"Coffee",disposition:"keep"}],references:[],uploads:[]};
  assert.equal(namingEntry(m),"closed");
  delete m.materials;
  m.coverage.find(r=>r.area>15)!.status="not_applicable";
  assert.equal(namingEntry(m),"closed");
});
