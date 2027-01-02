import assert from "node:assert/strict";
import test from "node:test";
import { materialStatus } from "../src/lib/ava-material-status";
import { assetOf, proposeRoute } from "../src/lib/status";
import type { AvaMaterials } from "../src/lib/ava-materials";

const example: AvaMaterials = {
  stage:"established", business:"Tidewheel Cycles", keep:"Our reputation", change:"Improve product labels",
  references:[{url:"https://example.invalid/gallery",admire:"Spacing",avoid:"Heavy borders"}],
  assets:[{kind:"name",note:"Tidewheel Cycles",disposition:"keep"},
    {kind:"colours",note:"Increase contrast",disposition:"refine"}],
  uploads:[{kind:"logo",note:"Keep the wheel",disposition:"keep",type:"image/png",bytes:670},
    {kind:"photography",note:"Outdated models",disposition:"replace",type:"image/jpeg",bytes:1400}],
};
test("existing route honours name and logo decisions independently from visual reviews and references",()=>{
  const status=materialStatus(example);
  assert.equal(assetOf(status,"name").approved,true);
  assert.equal(assetOf(status,"logo").disposition,"keep");
  assert.equal(assetOf(status,"colours").disposition,"refine");
  assert.equal(assetOf(status,"photos").disposition,"replace");
  assert.equal(assetOf(status,"website").exists,false);
  assert.ok(!JSON.stringify(status).includes("example.invalid"));
  assert.ok(!proposeRoute(status).steps.some(s=>s.id==="naming"||s.label==="Logo development"));
  assert.deepEqual(materialStatus({...example,uploads:example.uploads.map(u=>({...u,reviewFailed:true}))}),status);
});
test("uncertain, conflicting and replacement instructions remain separate",()=>{
  const conflict=materialStatus({...example,assets:[{kind:"logo",note:"New lockup",disposition:"replace"},
    {kind:"name",note:"Tidewheel Cycles",disposition:"replace"},{kind:"typography",note:"Discuss typefaces"}]});
  assert.equal(assetOf(conflict,"logo").disposition,null);
  assert.equal(assetOf(conflict,"logo").approved,false);
  assert.equal(assetOf(conflict,"typography").disposition,null);
  assert.ok(proposeRoute(conflict).steps.some(s=>s.label==="Naming exploration"));
  assert.ok(!proposeRoute(conflict).steps.some(s=>s.label==="Logo development"));
});
