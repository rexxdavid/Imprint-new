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

test("Naming starts with the fingerprint and keeps progress for screen readers",()=>{
  const research='<div data-testid="naming-fingerprint"></div><div data-research-status=""><p role="status" aria-live="polite">Reading your brief</p></div>';
  const check=html=>checkMotionAssets("name-study",html);
  check(research);
  assert.throws(()=>check(research.replace("naming-fingerprint","placeholder")),/fingerprint/);
  assert.throws(()=>check(research.replace("data-research-status","class")),/off screen/);
  assert.throws(()=>check(research.replace("polite","off")),/accessible/);
  for(const label of ["Research · 01 / 06","Opening research…","This can take a few minutes."]){
    assert.throws(()=>check(research+"<p>"+label+"</p>"),/progress message/);
  }
});
