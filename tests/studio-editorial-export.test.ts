import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import sharp from "sharp";
import {caseZip} from "../src/lib/identity-engine/logo-case-zip";
import {buildStudioExport,inspectKit,readStudioKit,type StudioExportInput} from "../src/lib/studio-live/studio-export";

async function fixture():Promise<StudioExportInput>{
  const image=(background:string)=>sharp({create:{background,width:240,height:160,channels:3}}).png().toBuffer();
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" fill="#131929"/></svg>';
  return {
    name:"Morning",story:"First light.",core:"Follow the curve.",svg,
    logo:await sharp(Buffer.from(svg)).png().toBuffer(),
    colours:[{role:"Ink",name:"Night",hex:"#131929"},{role:"Paper",name:"Day",hex:"#FFF8E0"}],
    fonts:[{role:"Headline",family:"Instrument Sans"}],
    board:{title:"Early hours",story:"A warm start.",image:await image("#CC4411")},
    applications:await Promise.all([2,0,1].map(async layout=>({
      layout,title:"Use "+layout,purpose:"Original copy "+layout,image:await image(["#994411","#992211","#992233"][layout])
    }))),
    media:await Promise.all(["#330099","#553399","#FF0000","#00FF00","#0000FF"].map(async (colour,i)=>({
      purpose:"Photo "+i,image:await image(colour)
    })))
  };
}

test("Five photographs replace only case views, in display order, without extra pages or changes to the guide",async()=>{
  const input=await fixture();
  const legacy=await buildStudioExport(input);
  const out=await buildStudioExport({...input,casePhotos:true});
  assert.equal(legacy.pages.length,out.pages.length+3);
  assert.equal(legacy.spreads.filter(s=>s.kind==="media").length,3);
  assert.equal(out.spreads.some(s=>s.kind==="media"),false);
  assert.deepEqual(out.guide,legacy.guide);
  const old=readStudioKit(legacy.kit,input.svg),current=readStudioKit(out.kit,input.svg);
  assert.equal(old.input.casePhotos,undefined);
  assert.equal(current.input.casePhotos,true);
  const inspect=(kit:Uint8Array)=>inspectKit(kit,out.pdf,out.guide,input.svg,undefined,out.pages,input.fonts,input.name);
  const {spreads}=await inspect(out.kit);
  assert.deepEqual(spreads,out.spreads);
  const digest=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");
  const photos=out.spreads.flatMap(p=>"image" in p&&p.image?[p.image]:[]);
  assert.deepEqual(photos,input.media.map(m=>digest(m.image)));
  for(const [i,app] of input.applications.entries()){
    const path="Applications/0"+(i+1);
    assert.deepEqual(current.files.get(path+".png"),app.image);
    assert.deepEqual(current.files.get(path+" Layout sketch.jpg"),old.files.get(path+" Layout sketch.jpg"));
    assert.deepEqual(out.spreads.at(i-3),{
      kind:"application",title:app.title,copy:app.purpose,image:digest(input.media[i+2].image)
    });
    // Sample the photo area, alternating sides on the three application pages.
    const rgb=await sharp(out.pages.at(i-3)).extract({left:i===1?1100:500,top:600,width:1,height:1}).raw().toBuffer();
    assert.ok(rgb[i]>245&&rgb[(i+1)%3]<10&&rgb[(i+2)%3]<10);
  }
  const repack=async (key:string,bytes:Buffer)=>{
    const files=new Map(current.files);
    files.set(key,bytes);
    return new Uint8Array(await caseZip([...files].map(([name,data])=>({name,data}))).arrayBuffer());
  };
  const manifest="Identity/Identity.json";
  const entry=JSON.parse(current.files.get(manifest)!.toString());
  for(const bad of [{...entry,casePhotos:false},{...entry,visuals:entry.visuals.slice(0,4)}]){
    const kit=await repack(manifest,Buffer.from(JSON.stringify(bad,null,2)));
    assert.throws(()=>readStudioKit(kit,input.svg),/invalid_studio_kit/);
  }
  await assert.rejects(inspect(await repack("Visuals/04.png",current.files.get("Visuals/05.png")!)),/studio_render_mismatch/);
});

test("The five-photo layout rejects extra or missing views and malformed flags",async()=>{
  const f=await fixture();
  for(const media of [f.media.slice(0,4),[...f.media,f.media[0]]])
    await assert.rejects(buildStudioExport({...f,media,casePhotos:true}),/invalid_studio_export/);
  await assert.rejects(buildStudioExport({...f,casePhotos:true,applications:f.applications.slice(0,2)}),/invalid_studio_export/);
  await assert.rejects(buildStudioExport({...f,casePhotos:JSON.parse("false")}),/invalid_studio_export/);
});
