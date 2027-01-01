import assert from "node:assert/strict";
import test from "node:test";
import { isLocalToyTrain, savedResearchPlan } from "../components/naming/saved-research";
import { buildIllustrationBrief, localIllustration } from "../src/lib/naming-art-direction";
import { previewRound } from "../src/lib/naming-preview-fixtures";

function rental(){
  const r=previewRound("coffee");
  return {...r,scope:{...r.scope,subcategory:"Toy rental",avoid:""},evidence:["Offer · Direct · We rent toys"]};
}

test("Only the matched local toy drawing receives the train animation",()=>{
  const r=rental();
  const art=localIllustration(r);
  const plan=savedResearchPlan(r,art);
  assert.ok(plan);
  assert.equal(plan.subject,"toy train");
  assert.equal(isLocalToyTrain(r,art,plan),true);
  assert.equal(isLocalToyTrain(r,{...art,source:"directed"},plan),false);
  assert.equal(isLocalToyTrain(r,{...art,source:"fallback"},plan),false);
  assert.equal(isLocalToyTrain(r,art,{...plan,layers:[...plan.layers].reverse()}),false);
  assert.equal(savedResearchPlan(r,{...art,key:"another-round"}),null);
});

test("Respect the customer's evidence, exclusions and subject",()=>{
  const r=rental();
  for(const other of [
    {...r,evidence:[]},
    {...r,evidence:["Background · Direct · My first toy was a train"]},
    {...r,evidence:["Offer · Direct · We rent toys, no trains please"]},
    {...r,scope:{...r.scope,avoid:"Trains"}},
    {...r,scope:{...r.scope,subcategory:"Family rail tours"}}
  ])assert.notEqual(buildIllustrationBrief(other)?.subject,"toy train");
});
