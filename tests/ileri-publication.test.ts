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
