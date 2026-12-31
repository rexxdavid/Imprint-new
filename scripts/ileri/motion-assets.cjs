// Captures are serialized by Chromium. Reject dangling URLs and a missing,
// wrong or substituted mark before the portable comparison can be written.
const {createHash}=require("node:crypto");
const assert=require("node:assert/strict");
function checkMotionAssets(scene,html,approvedLogo){
  assert.doesNotMatch(html,/\s(?:src|(?:xlink:)?href)="blob:/i,scene+" has a temporary image URL");
  const role=scene==="studio-bag"?"bag":scene==="studio-curtain"?"reveal":null;
  if(!role)return;
  const marks=(html.match(/<image\b[^>]*>/gi)||[]).filter(t=>t.includes("data-approved-mark="));
  assert.equal(marks.length,1,scene+" must have one approved logo");
  assert.ok(marks[0].includes('data-approved-mark="'+role+'"'),scene+" has the wrong logo placement");
  const uri=marks[0].match(/\shref="data:image\/png;base64,([A-Za-z0-9+/]+=*)"/);
  assert.ok(uri,scene+" needs an embedded PNG");
  const bytes=Buffer.from(uri[1],"base64");
  assert.equal(createHash("sha256").update(bytes).digest("hex"),approvedLogo,scene+" does not match the approved PNG");
}
module.exports={checkMotionAssets};
