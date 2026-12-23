import test from "node:test";
import assert from "node:assert/strict";
import {grade} from "../src/lib/naming-engine/editor";
import type {Screen} from "../src/lib/naming-engine/research";

function screen(name:string):Screen {
  return {name,status:"completed",queries:[],domains:[],preliminary:true,
    conflict:"no_obvious_match",meaning:"no_obvious_match"};
}
function review(name:string,scores:number[]) {
  return {name,scores,read:"A light sound",sentence:"I asked for "+name+" today.",
    tradeoff:"Check how listeners spell it."};
}

test("Critic pass is mean 5 and above, including a weaker axis",()=>{
  const names=["Floor","WeakAxis","ExactFive","Below"];
  const scored=grade({reviews:[
    review("Floor",[4,7,7,7,7]),
    review("WeakAxis",[4,6,6,6,6]),
    review("ExactFive",[5,5,5,5,5]),
    review("Below",[4,5,5,5,5]),
  ]},names.map(screen));
  const byName=Object.fromEntries(scored.map(row=>[row.name,row]));
  assert.equal(byName.Floor.mean,6.4);
  assert.equal(byName.Floor.pass,true);
  assert.equal(byName.WeakAxis.mean,5.6);
  assert.equal(byName.WeakAxis.pass,true);
  assert.equal(byName.ExactFive.mean,5);
  assert.equal(byName.ExactFive.pass,true);
  assert.equal(byName.Below.mean,4.8);
  assert.equal(byName.Below.pass,false);
});

test("A high average with one low axis still passes when the mean is at least 5",()=>{
  const [row]=grade({reviews:[review("Amber",[10,10,6,10,10])]},[screen("Amber")]);
  assert.equal(row.mean,9.2);
  assert.equal(row.pass,true);
});
