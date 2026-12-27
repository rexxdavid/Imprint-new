import assert from "node:assert/strict";
import test from "node:test";
import {logoColourOptions} from "../src/lib/identity-engine/logo-colour";
import type {PaletteStudy} from "../src/lib/identity-engine/palette-study";

function palette(...hexes:string[]):PaletteStudy{
  return {id:"proof",title:"Proof",rationale:"",contrast:10,roles:hexes.map((hex,i)=>({
    name:"Colour "+i,role:["canvas","ink","accent","support"][i],hex,proportion:100/hexes.length
  }))};
}
test("logo treatments retain the saved palette values and use each accent on its clearer ground",()=>{
  const p=palette("#F9F8EF","#132117","#Cee76e","#840C34");
  const before=structuredClone(p);
  const options=logoColourOptions(p);
  assert.deepEqual(options.map(o=>[o.ink,o.paper]),[
    ["#132117","#F9F8EF"],["#F9F8EF","#132117"],["#Cee76e","#132117"],["#840C34","#F9F8EF"]
  ]);
  assert.equal(new Set(options.map(o=>o.id)).size,4);
  assert.deepEqual(p,before);
});
test("dark and restrained palettes start with their own ink and do not acquire extra colours",()=>{
  const p=palette("#200B06","#dedeee");
  const options=logoColourOptions(p);
  assert.equal(options[0].ink,"#dedeee");
  assert.deepEqual(logoColourOptions(palette("#200B06","#dedeee","#DEDEEE")),options);
  assert.equal(options.length,2);
  assert.equal(logoColourOptions(palette("#EEEEEE","#131313","#737373")).length,2);
  assert.deepEqual(logoColourOptions(palette("#DFDFDF","#FFFFFF")),[]);
  assert.deepEqual(logoColourOptions(palette("#DFDFDF","invalid")),[]);
  assert.deepEqual(logoColourOptions(palette()),[]);
});
