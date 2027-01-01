import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {caseZip} from "../src/lib/identity-engine/logo-case-zip";
import {buildStudioExport,checkStudioKit,safeStudioKit,inspectKit,type StudioExportInput} from "../src/lib/studio-live/studio-export";

async function fixture():Promise<StudioExportInput>{
  const image=(background:string)=>sharp({create:{background,width:256,height:192,channels:3}}).png().toBuffer();
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="5" y="3" width="16" height="16" fill="#131929"/></svg>';
  const logo=await sharp(Buffer.from(svg)).resize(1400,900,{fit:"contain",background:"#ffffff00"}).png().toBuffer();
  return {name:"Ìlérí",story:"The first coffee to reach the night shift.",core:"A small square.",svg,logo,
    colours:[{role:"Ink",name:"Night",hex:"#131929"},{role:"Paper",name:"Day",hex:"#FFF8E0"}],
    fonts:[{role:"Headline",family:"Instrument Sans"},{role:"Body",family:"Unlicensed example"}],
    board:{title:"Early hours",story:"A warm start.",image:await image("#B14C25")},
    applications:await Promise.all(["#A35C20","#C07010","#F2D11D"].map(async(color,i)=>({
      title:"Example "+i,purpose:"Design "+i,image:await image(color),layout:[2,0,1][i]
    }))),
    media:[{purpose:"The night shift",image:await image("#21495F")}],
  };
}

test("Studio checks the exact signed-off edition before file delivery",async t=>{
  const f=await fixture();
  const {kit,pages,pdf,guide}=await buildStudioExport(f);
  const inspect=(archive:Uint8Array,guidePdf=guide,fonts=f.fonts,name=f.name)=>
    inspectKit(archive,pdf,guidePdf,f.svg,f.mark,pages,fonts,name);
  const files=new Map<string,Buffer>();
  const zip=Buffer.from(kit);
  for(let offset=0;zip.readUInt32LE(offset)===0x04034b50;){
    const start=offset+30+zip.readUInt16LE(offset+26),end=start+zip.readUInt32LE(offset+18);
    files.set(zip.toString("utf8",offset+30,start),zip.subarray(start,end));
    offset=end;
  }
  const repack=async(path:string,data?:Buffer)=>{
    const changed=new Map(files);
    if(data)changed.set(path,data);else changed.delete(path);
    return new Uint8Array(await caseZip([...changed].map(([name,data])=>({name,data}))).arrayBuffer());
  };
  await t.test("entry CRC rejects a changed layout sketch even when all names and lengths match",()=>{
    const changed=Buffer.from(kit);
    changed[changed.indexOf(files.get("Applications/01 Layout sketch.jpg")!)+220]^=1;
    assert.equal(checkStudioKit(changed,pdf,guide,f.svg),false);
    assert.equal(safeStudioKit(changed,f.svg),false);
  });
  await t.test("inconsistent file sizes, flags, disk counts, unknown paths and missing entries fail",async()=>{
    for(const offset of [6,22,kit.length-14]){
      const changed=Buffer.from(kit);
      changed[offset]^=1;
      assert.equal(safeStudioKit(changed,f.svg),false);
    }
    for(const changed of [await repack("extra.txt",Buffer.from("Unpromised")),await repack("Visuals/01.png"),
      await repack("Pages/01.jpg"),await repack("Identity/Logo.png"),await repack("Pages/02.jpg",files.get("Pages/01.jpg"))]){
      assert.equal(safeStudioKit(changed,f.svg),false);
    }
  });
  await t.test("canonical guide pages, every image and actual font proof survive re-reading",async()=>{
    const {guidePages,fontProof,files:result}=await inspect(kit);
    assert.equal(guidePages.length,5);
    assert.deepEqual(result,files);
    assert.deepEqual(fontProof,f.fonts.map((font,i)=>({...font,embedded:false,specimen:i?"unavailable":"available"})));
  });
  await t.test("a repackaged guide with corrupt streams or xref still fails",async()=>{
    const damaged=Buffer.from(guide);
    damaged[damaged.indexOf("/Width 1800")+7]^=1;
    const changed=await repack("Brand guide.pdf",damaged);
    assert.equal(checkStudioKit(changed,pdf,damaged,f.svg),false);
    await assert.rejects(inspect(changed,damaged));
    await assert.rejects(inspect(await repack("Brand guide.pdf",Buffer.from(pdf)),pdf));
  });
  await t.test("correct CRC cannot mask a damaged sketch, mismatched logo or substituted approval",async()=>{
    const bad=Buffer.from(files.get("Applications/02 Layout sketch.jpg")!);
    bad.fill(0,2,80);
    await assert.rejects(inspect(await repack("Applications/02 Layout sketch.jpg",bad)));
    const rerouted=await repack("Applications/01 Layout sketch.jpg",files.get("Applications/02 Layout sketch.jpg"));
    await assert.rejects(inspect(rerouted),/studio_layout_mismatch/);
    const manifest=files.get("Identity/Identity.json")!.toString().replace("The night shift","Changed caption");
    await assert.rejects(inspect(await repack("Identity/Identity.json",Buffer.from(manifest))),/studio_render_mismatch/);
    const wrong=await sharp(f.logo).negate().png().toBuffer();
    await assert.rejects(inspect(await repack("Identity/Logo.png",wrong)));
    await assert.rejects(inspect(kit,guide,[...f.fonts].reverse()));
    await assert.rejects(inspect(kit,guide,f.fonts,"A different project"));
    await assert.rejects(inspectKit(kit,pdf,guide,f.svg,f.mark,[...pages].reverse(),f.fonts,f.name));
  });
});

test("A verified kit includes every promised production variant and rejects tampering", {timeout:120000},async()=>{
  const f=await fixture();
  f.svg='<svg xmlns="http://www.w3.org/2000/svg" width="240" height="90" viewBox="0 0 240 90"><path fill="#1D1916" fill-rule="evenodd" d="M10 10L225 40L50 80Z"/></svg>';
  f.logo=await sharp(Buffer.from(f.svg)).resize(1400,900,{fit:"contain",background:"#ffffff00"}).png().toBuffer();
  f.colours=[{role:"canvas",name:"Porcelain",hex:"#F8F7F6"},{role:"ink",name:"Graphite",hex:"#1D1916"}];
  f.productionCount=51;
  const {kit,pdf,guide,pages}=await buildStudioExport(f);
  const inspect=(zip:Uint8Array,count=51)=>inspectKit(zip,pdf,guide,f.svg,undefined,pages,f.fonts,f.name,count);
  const {files}=await inspect(kit);
  const production=[...files.keys()].filter(path=>path.startsWith("Production/"));
  assert.equal(production.length,51);
  assert.equal(files.get("Production/art-logo/logo-1d1916.svg")?.toString(),f.svg);
  await assert.rejects(inspect(kit,62),/promise_mismatch/);
  await assert.rejects(buildStudioExport({...f,productionCount:40}),/invalid_studio_production/);
  const repack=(items:Map<string,Buffer>)=>caseZip([...items].map(([name,data])=>({name,data}))).arrayBuffer().then(b=>new Uint8Array(b));
  const copy=new Map(files);
  copy.delete("Production/icons/favicon.ico");
  assert.equal(safeStudioKit(await repack(copy),f.svg,undefined,51),false);
  const path="Production/art-logo/logo-1d1916.pdf";
  copy.set("Production/icons/favicon.ico",files.get("Production/icons/favicon.ico")!);
  copy.set(path,files.get("Case study.pdf")!);
  await assert.rejects(inspect(await repack(copy)),/invalid_studio_production/);
});
