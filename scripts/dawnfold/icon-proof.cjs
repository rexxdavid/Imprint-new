// Run after studio-assets.ts with node --import tsx scripts/dawnfold/icon-proof.cjs.
// This optional review aid cannot write into the signed pack or modify the study.
const fs=require("node:fs");
const path=require("node:path");
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const sharp=require("sharp");
const {readStudioKit}=require("../../src/lib/studio-live/studio-export");
const home=path.resolve(__dirname,"../../../work/dawnfold");
const read=name=>fs.readFileSync(path.join(home,"studio",name));
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
const approved=JSON.parse(read("verification.json"));
const source=read("Logo.svg").toString();
const archive=read("verified.zip");
assert.equal(approved.name,"Dawnfold");
assert.equal(sha(source),approved.vector);
assert.equal(sha(archive),approved.zipDigest);
const {files}=readStudioKit(archive,source);
assert.equal(files.size,approved.kitFileCount);

// Isolate only the outer and inner contours of the signed D. Fail closed
// for a changed spelling, regenerated trace or different glyph boundaries.
assert.equal(approved.vector,"b7c158c03c26e6c8dab57429d605c6e3dbd80e3f771a5d8aafe9d84280d29c1a");
const [,ink,geometry]=source.match(/<path fill="(#[0-9a-fA-F]{6})" fill-rule="evenodd" d="([MLQZ\d. ]+)"/);
const letters=geometry.match(/M[^Z]*Z/g).filter(contour=>{
  const coords=contour.match(/[\d.]+/g).map(Number);
  return Math.max(...coords.filter((_,i)=>i%2===0))<180;
});
assert.equal(letters.length,2);
const proposed='<svg xmlns="http://www.w3.org/2000/svg" viewBox="-12.5 82.5 202.5 202.5" width="512" height="512" role="img" aria-labelledby="title"><title id="title">Dawnfold compact D · Proposed icon</title><path fill="'+ink+'" fill-rule="evenodd" d="'+letters.join("")+'"/></svg>\n';
const src=png=>"data:image/png;base64,"+png.toString("base64");
async function inspect(bytes,size){
  const {data,info}=await sharp(bytes).extractChannel("alpha").raw().toBuffer({resolveWithObject:true});
  assert.equal(info.width,size);
  assert.equal(info.height,size);
  assert.equal(info.channels,1);
  const strong=data.filter(a=>a>=192).length;
  return {strong,src:src(bytes)};
}
async function run(){
  const results=[];
  for(const size of [16,32,48]){
    const old=await inspect(files.get("Production/icons/icon-"+size+".png"),size);
    const next=await inspect(await sharp(Buffer.from(proposed)).resize(size,size).png().toBuffer(),size);
    assert.ok(next.strong>old.strong&&next.strong>size*size*.2);
    results.push({size,old,next});
  }
  const row=(d,k,label,zoom=1)=>'<figure><span><img width="'+d.size*zoom+'" height="'+d.size*zoom+'" src="'+d[k].src+'" alt="'+label+' at '+d.size+' pixels"></span><figcaption>'+d[k].strong+' solid pixels</figcaption></figure>';
  const html=`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>Dawnfold · Icon comparison</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#faf7ed;color:#392317;font:16px/1.52 system-ui,sans-serif}main{max-width:840px;margin:auto;padding:24px clamp(14px,4vw,32px) 40px}
header{display:flex;gap:10px;justify-content:space-between;align-items:center;border-bottom:1px solid #d9cab4;padding-bottom:18px;font-size:13px}
header b,h1{font:700 28px/1.04 Georgia,serif;letter-spacing:-.045em}header b:before{content:"";display:inline-block;background:#bd562d;width:22px;height:10px;border-radius:22px 22px 0 0;border-bottom:2px solid #faf7ed;box-shadow:0 2px #bd562d;margin-right:8px}
h1{margin:32px 0 12px;font-size:clamp(36px,6vw,58px)}p{max-width:68ch;margin:0 0 20px}.grid{display:grid;grid-template-columns:60px repeat(2,minmax(0,1fr));align-items:center;text-align:center;border-top:1px solid #d9cab4;gap:5px;padding:10px 0}
.grid b,.grid strong{font-size:14px}.grid b{text-align:left}.grid strong:last-child{color:#953916}figure{margin:0}figure span{display:grid;place-items:center;min-height:58px;background:#fff3d8;border:1px solid #eadabd;border-radius:6px}
figcaption,footer{color:#6b5646;font-size:13px}figcaption{padding-top:4px;font-variant-numeric:tabular-nums}.zoom span{min-height:152px}.zoom img{image-rendering:pixelated;width:min(100%,128px);height:auto}
footer{margin-top:12px;border-top:1px solid #d9cab4;padding-top:16px}details{margin-top:14px;overflow-wrap:anywhere}summary{cursor:pointer}
@media(max-width:470px){header b{font-size:21px}body{font-size:15px}.grid{grid-template-columns:46px repeat(2,minmax(0,1fr))}.grid strong,.grid b{font-size:12px}.zoom span{min-height:125px}figcaption{font-size:11px}}
</style></head><body><main>
<header><b>Dawnfold</b><span>Optional icon proof</span></header>
<h1>One letter at small sizes</h1>
<p>At 16 pixels wide, the full name loses its shape. The proposed icon uses the original D from the signed wordmark, with the same curves and roast brown ink.</p>
<div class="grid"><b>Size</b><strong>Current kit</strong><strong>Proposed D</strong></div>
${results.map(d=>'<div class="grid"><b>'+d.size+' px</b>'+row(d,"old","Full wordmark")+row(d,"next","Compact D")+'</div>').join("")}
<div class="grid zoom"><b>16 px<br>detail</b>${row(results[0],"old","Enlarged wordmark",8)}${row(results[0],"next","Enlarged D",8)}</div>
<footer>The first three rows show actual CSS sizes. The last row enlarges the 16 px images. A solid pixel here has an opacity of at least 192 out of 255. The count measures ink coverage. Please judge legibility at actual size.
<p><b>Awaiting approval.</b> The signed logo and delivery ZIP are unchanged. This proposal is separate from the kit.</p>
<details><summary>Source checksums · SHA-256</summary>Signed SVG <code>${approved.vector}</code><br>Kit <code>${approved.zipDigest}</code></details></footer>
</main></body></html>`;
  assert.equal((html.match(/src="data:image\/png;base64,/g)||[]).length,8);
  assert.equal(sha(read("Logo.svg")),approved.vector);
  assert.equal(sha(read("verified.zip")),approved.zipDigest);
  const out=path.join(home,"icon-proof");
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,"Dawnfold_Icon_Proof.html"),html);
  fs.writeFileSync(path.join(out,"Dawnfold_Compact_D_Proposed.svg"),proposed);
  console.table(results.map(({size,old,next})=>({size,kit:old.strong,proposed:next.strong})));
}
run().catch(error=>{console.error(error);process.exitCode=1});
