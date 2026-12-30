import assert from "node:assert/strict";
import test from "node:test";
import { savedResearchPlan } from "../components/naming/saved-research";
import { buildIllustrationBrief, localIllustration } from "../src/lib/naming-art-direction";
import { previewRound } from "../src/lib/naming-preview-fixtures";

function chocolate(){
  const r=previewRound("coffee");
  return {...r,scope:{...r.scope,subcategory:"Dark chocolate",businessModel:"Sell chocolate bars in two sizes",
    channels:"Cafés and small shops",job:"Share a treat",avoid:""},evidence:["Offer · Direct · We make dark chocolate with sea salt."]};
}

test("An evidenced chocolate bar takes priority over the café that stocks it",()=>{
  const r=chocolate();
  const art=localIllustration(r);
  const plan=savedResearchPlan(r,art);
  assert.ok(plan);
  assert.equal(plan.subject,"chocolate bar");
  assert.equal(plan.headline,"One square or two?");
  assert.equal(plan.layers.length,4);
  assert.deepEqual(localIllustration(r,art),art);
});

test("Do not assume a bar from a flavour, a background detail or an excluded subject",()=>{
  const r=chocolate();
  for(const other of [
    {...r,evidence:["Background · Direct · I used to sell chocolate bars."]},
    {...r,evidence:["Business · Direct · We make chocolate but no bars."]},
    {...r,scope:{...r.scope,avoid:"Chocolate bars"}},
    {...r,scope:{...r.scope,subcategory:"Chocolate cake"}},
    {...r,scope:{...r.scope,businessModel:"Catering",subcategory:"Hot chocolate"}},
    {...r,scope:{...r.scope,businessModel:"Catering"}}
  ])assert.notEqual(buildIllustrationBrief(other)?.subject,"chocolate bar");
});
