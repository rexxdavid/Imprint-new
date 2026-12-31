import {test} from "node:test";
import assert from "node:assert/strict";
import {unsafeStudioEdition} from "../src/lib/studio-live/publication";
import type {RunData,Project} from "../src/lib/studio-live/project";
const p={story:"{}",identity:"{}",name:"Ìlérí",core:"Amber glass and raw linen"} as Project;
for(const [id,text] of [["page 1","Generate an image of the approved logo."],["page 8","Use the attached reference image. No other text."],["moodboard 01","Phone mockup on a counter"],["application 03","A smartphone screen frame"]]){
  test("Hold Ìlérí "+id+" before exposing the asset",()=>{
    const data={files:{spreads:[{kind:"story",copy:text}]}} as RunData;
    assert.ok(unsafeStudioEdition(p,data));
  });
}
test("Ordinary founder copy about telephone repairs or phone orders stays valid",()=>{
  assert.equal(unsafeStudioEdition(p,{reviewedStory:"We repair phones. Place your order by phone."}),false);
});

test("Original Ìlérí scene instructions cannot ship as captions or page copy",()=>{
  for(const copy of [
    "Show the delivery unboxing moment in a realistic home setting with tactile materials and protective packaging details.",
    "Show the mobile routine page as a functional digital touchpoint that extends the packaging system into everyday use.",
    "Everyday care. Show the delivery unboxing moment in a realistic home setting.",
    "A routine\nShow the mobile routine page as a functional\ndigital touchpoint.",
  ]){
    assert.ok(unsafeStudioEdition(p,{files:{spreads:[{kind:"story",copy}]}} as RunData),copy);
  }
  for(const reviewedStory of [
    "The pictures show the delivery unboxing moment in a realistic home setting.",
    "Show the receipt at collection. You can order by phone.",
    "The mobile routine page is a functional digital touchpoint.",
    "We show the unboxing moment in a realistic setting.",
  ])assert.equal(unsafeStudioEdition(p,{reviewedStory}),false,reviewedStory);
});
