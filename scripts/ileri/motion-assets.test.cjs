const {test}=require("node:test");
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {checkMotionAssets}=require("./motion-assets.cjs");
const bytes=Buffer.from("approved fixture");
const expected=createHash("sha256").update(bytes).digest("hex");
const png="data:image/png;base64,"+bytes.toString("base64");
for(const [scene,role] of [["studio-bag","bag"],["studio-curtain","reveal"]]){
  const image=url=>'<svg><image data-approved-mark="'+role+'" href="'+url+'"></image></svg>';
  test(scene+" keeps exactly one approved embedded logo",()=>{
    checkMotionAssets(scene,image(png),expected);
    assert.throws(()=>checkMotionAssets(scene,"<svg></svg>",expected),/one approved logo/);
    assert.throws(()=>checkMotionAssets(scene,image(png)+image(png),expected),/one approved logo/);
    assert.throws(()=>checkMotionAssets(scene,image(png).replace(role,"other"),expected),/placement/);
    assert.throws(()=>checkMotionAssets(scene,image("data:image/png;base64,Yg=="),expected),/does not match/);
  });
  test(scene+" rejects expired SVG image references",()=>{
    assert.throws(()=>checkMotionAssets(scene,image("blob:http://localhost/expired"),expected),/temporary/);
    assert.throws(()=>checkMotionAssets(scene,image(png).replace("href=","xlink:href=\"blob:stale\" href="),expected),/temporary/);
  });
}
