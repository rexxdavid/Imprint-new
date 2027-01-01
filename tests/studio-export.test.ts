import test from "node:test";
import assert from "node:assert/strict";
import {PublicationCopyRejected} from "../src/lib/studio-live/publication";
import sharp from "sharp";
import {buildStudioExport,checkStudioExport,checkStudioKit,safeStudioKit,typeSpecimen,type StudioExportInput} from "../src/lib/studio-live/studio-export";

async function fixture():Promise<StudioExportInput>{
  const swatch=(color:string)=>sharp({create:{width:288,height:192,channels:3,background:color}}).png().toBuffer();
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#201009" d="M0 0 H24 V24 H0Z"/></svg>';
  return {name:"Test & Co",story:"A < B & B > C.",core:"Two words.",svg,
    logo:await sharp(Buffer.from(svg)).png().toBuffer(),
    colours:[{name:"Dark",hex:"#201009",role:"Ink"},{name:"Pale",hex:"#FFF0DD",role:"Paper"}],
    fonts:[{family:"Instrument Sans",role:"Headline"},{family:"Newsreader",role:"Body"}],
    board:{title:"A selected board",story:"The idea.",image:await swatch("#A02030")},
    applications:await Promise.all(["#A35C20","#C07010","#F2D11D"].map(async(color,i)=>({
      title:"Idea "+i,purpose:"This design is for "+i+".",image:await swatch(color)
    }))),
    media:[]};
}

test("Studio verifies the actual pages, preserves approved files, and rejects tampered exports",async()=>{
  const f=await fixture();
  const {guide,pdf,pages,kit}=await buildStudioExport(f);
  assert.ok(await checkStudioExport(pdf,pages));
  const saved=Buffer.from(kit);
  assert.equal(checkStudioKit(kit,pdf,guide,f.svg),true);
  assert.equal(checkStudioKit(kit,pdf,pdf,f.svg),false);
  assert.equal(checkStudioKit(kit.slice(0,-1),pdf,guide,f.svg),false);
  assert.equal(checkStudioKit(kit,pdf,guide,f.svg+" "),false);
  assert.equal(checkStudioKit(kit,pdf,guide,f.svg,f.svg),false);
  const leaked=Buffer.from(kit);
  const offset=leaked.indexOf("A selected board");
  assert.ok(offset>0);
  leaked.write("u at x dot tests",offset);
  assert.equal(checkStudioKit(leaked,pdf,guide,f.svg),false);
  assert.equal(safeStudioKit(leaked,f.svg),false);
  assert.equal(safeStudioKit(kit,f.svg),true);
  const damaged=Buffer.from(kit);
  damaged[damaged.indexOf("Applications/01 Layout sketch.jpg")]=90;
  assert.equal(checkStudioKit(damaged,pdf,guide,f.svg),false);
  const files=new Map<string,Buffer>();
  for(let offset=0;saved.readUInt32LE(offset)===0x04034b50;){
    const begin=offset+30+saved.readUInt16LE(offset+26),end=begin+saved.readUInt32LE(offset+18);
    files.set(saved.toString("utf8",offset+30,begin),saved.subarray(begin,end));offset=end;
  }
  const manifest=JSON.parse(files.get("Identity/Identity.json")!.toString());
  for(const [i,item] of f.applications.entries()){
    const view=manifest.applications[i];
    assert.ok(files.get(view.inUse)?.equals(item.image));
    const sketch=await sharp(files.get(view.layoutSketch)).metadata();
    assert.deepEqual([sketch.format,sketch.width,sketch.height],["jpeg",1800,1200]);
  }
  for(const asset of [guide,pdf,...pages,Buffer.from(f.svg),f.logo,f.board.image,...f.applications.map(a=>a.image)]){
    assert.ok(saved.includes(Buffer.from(asset)));
  }
  assert.ok(saved.includes("Identity/Logo.svg"));
  assert.ok(saved.includes("Pages/01.jpg"));
  assert.ok(!saved.includes(".woff")&&!saved.includes(".ttf"));
  assert.equal(await checkStudioExport(guide,pages),false);
  assert.equal(await checkStudioExport(pdf,pages.slice().reverse()),false);
  assert.equal(await checkStudioExport(pdf.slice(0,-6),pages),false);
  const bad=Buffer.from(pdf);
  bad[bad.indexOf("/Width 1800")+7]=50;
  assert.equal(await checkStudioExport(bad,pages),false);
  assert.equal(await checkStudioExport(Buffer.concat([pdf,Buffer.from("extra")]),pages),false);
  const wrong=Buffer.from(pdf),broken=Buffer.from(pages[0]);
  broken.fill(0,2,48);
  broken.copy(wrong,wrong.indexOf(Buffer.from(pages[0])));
  assert.equal(await checkStudioExport(wrong,[broken,...pages.slice(1)]),false);
});

test("typography uses actual distinct demo specimens and no substitute for missing faces",async()=>{
  const newsreader=await typeSpecimen("Newsreader","#ffffff");
  const sans=await typeSpecimen("Instrument Sans","#ffffff");
  assert.ok(newsreader&&sans&&!newsreader.equals(sans));
  const regular=await typeSpecimen("Bricolage Grotesque","#ffffff");
  const heavy=await typeSpecimen("Bricolage Grotesque Extra Bold","#ffffff");
  assert.ok(regular&&heavy&&!regular.equals(heavy));
  const glyphs=await sharp(newsreader).extractChannel("alpha").raw().toBuffer();
  assert.ok(glyphs.includes(0)&&glyphs.includes(255));
  assert.equal(await typeSpecimen("Unlicensed custom face","#ffffff"),undefined);
  const f=await fixture();
  const unknown=await buildStudioExport({...f,fonts:[{family:"Custom face",role:"Headline"}]});
  assert.ok(await checkStudioExport(unknown.pdf,unknown.pages));
});

test("Additional commissioned visuals and long stories are retained in the delivered files",async()=>{
  const f=await fixture();
  const image=await sharp({create:{width:70,height:191,channels:3,background:"#CADA21"}}).png().toBuffer();
  const result=await buildStudioExport({...f,story:"A new chapter. ".repeat(68),
    media:[{image,purpose:"The moment"},{image:f.board.image,purpose:"The detail"}]});
  assert.ok(await checkStudioExport(result.pdf,result.pages));
  assert.ok(Buffer.from(result.kit).includes("Visuals/02.png"));
  assert.ok(Buffer.from(result.kit).includes(image));
  assert.ok(result.pages.length>f.applications.length);
  assert.equal(result.spreads.length,result.pages.length);
  const story=result.spreads.flatMap(page=>page.kind==="story"?[page.copy]:[]);
  assert.equal(story.join(" "),"A new chapter. ".repeat(68).trim());
  assert.equal(result.spreads[0].kind,"cover");
  assert.ok(result.spreads.some(p=>p.kind==="core"&&p.image&&p.caption==="The detail"));
});

test("Missing approvals, unsafe masters, malformed colours and damaged assets fail before export",async()=>{
  const f=await fixture();
  for(const p of [{applications:f.applications.slice(1)},{fonts:[]},{colours:[{name:"A",role:"B",hex:"bad"}]},
    {svg:'<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'},{logo:new Uint8Array([0,1,2])}]){
    await assert.rejects(()=>buildStudioExport({...f,...p}));
  }
});

test("Studio rejects contacts in any source before rendering the PDF or writing the kit",async()=>{
  const f=await fixture();
  for(const svg of [f.svg.replace("<path","<title>kip&#64;demo.invalid</title><path"),
      f.svg.replace("<path",'<path aria-label="Call +٢٠ ٠٠٠٠٠٠٠٠٠٠"')]){
    await assert.rejects(()=>buildStudioExport({...f,svg}),/studio_invalid_master/);
  }
  for(const text of ["Book with us via kip at demo dot invalid.","Call +٢٠ ٠٠٠٠٠٠٠٠٠٠."]){
    for(const fields of [{name:text},{story:text},{core:text},{board:{...f.board,title:text}},
      {applications:f.applications.map((a,i)=>i===2?{...a,purpose:text}:a)},
      {fonts:[{family:"Newsreader",role:text}]},{colours:[{name:text,role:"Ink",hex:"#123456"}]},
      {media:[{image:f.board.image,purpose:text}]}]){
      const source="name" in fields?"name":"story" in fields?"story":undefined;
      if(source)await assert.rejects(()=>buildStudioExport({...f,...fields}),error=>{
        assert.ok(error instanceof PublicationCopyRejected);
        assert.equal(error.name,"PublicationCopyRejected");
        assert.equal(error.code,"publication_copy_rejected");
        assert.equal(error.message,"publication_copy_rejected");
        assert.equal(error.reason,"private copy");
        assert.equal(error.returnTo,"planner");
        assert.deepEqual(error.location,{source});
        return true;
      });
      else await assert.rejects(()=>buildStudioExport({...f,...fields}),/unsafe_studio_copy/);
    }
  }
});
