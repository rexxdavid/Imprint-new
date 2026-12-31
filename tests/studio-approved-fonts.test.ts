import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {readFile} from "node:fs/promises";
import {FONT_CATALOGUE} from "../src/lib/identity-engine/font-catalogue";
import {buildStudioExport, inspectKit, readStudioKit, typeSpecimen} from "../src/lib/studio-live/studio-export";
import {localFace, outlinedText} from "../src/lib/studio-live/studio-type";

test("Each open catalogue weight is declared for browsers and matches an installed local cut",async()=>{
  const css=await readFile("components/identity/specimen-fonts.ts","utf8");
  for(const item of FONT_CATALOGUE){
    if(item.commercial)continue;
    const slug=item.family.toLowerCase().replaceAll(" ","-");
    for(const weight of item.weights){
      const path="@fontsource/"+slug+"/"+weight+".css";
      assert.ok(css.includes('import "' + path + '";'),path);
      assert.ok((await readFile("node_modules/"+path,"utf8")).includes("font-weight: "+weight+";"),path);
      const face=await localFace(item.family,false,weight);
      assert.equal(face?.[0]["OS/2"].usWeightClass,weight,path);
    }
  }
});

test("The archived Ìlérí families produce distinct, correctly weighted local glyphs",async()=>{
  const [heading,copy]=await Promise.all([localFace("Fraunces",true),localFace("Atkinson Hyperlegible")]);
  assert.ok(heading&&copy);
  assert.deepEqual([heading[0].familyName,heading[0]["OS/2"].usWeightClass],["Fraunces",700]);
  assert.deepEqual([copy[0].familyName,copy[0]["OS/2"].usWeightClass],["Atkinson Hyperlegible",400]);
  const [serif,sans]=await Promise.all(["Fraunces","Atkinson Hyperlegible"].map(name=>typeSpecimen(name,"#110022")));
  assert.ok(serif&&sans&&!serif.equals(sans));
  const sample=async (face:typeof heading)=>(await outlinedText(face,"Aa Bb Qq Rr 0123","#110022",2300,180,96))!.data;
  const heavy=await sample(heading);
  const regular=await sample(copy);
  assert.ok(!heavy.equals(serif));
  for(const role of ["display","heading","Headline","Title"]){
    assert.ok((await typeSpecimen("Fraunces","#110022",role))?.equals(heavy),role);
  }
  for(const role of ["body","caption","subheading","ui"]){
    assert.ok((await typeSpecimen("Atkinson Hyperlegible","#110022",role))?.equals(regular),role);
  }
  const render=(label:string)=>outlinedText(copy,label,"#110022",760,140,64);
  const [name,plain,decomposed]=await Promise.all(["Ìlérí","Ileri","Ìlérí".normalize("NFD")].map(render));
  assert.ok(name&&plain&&decomposed&&!name.data.equals(plain.data));
  assert.ok(name.data.equals(decomposed.data));
  await assert.rejects(()=>render("🪐"),/studio_missing_glyph/);
  assert.equal(await typeSpecimen("Unlicensed example","#110022"),undefined);
});

test("Changing just one approved family changes only its role in the case and guide page artwork",async()=>{
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><path d="M0 0H40V40H0Z" fill="#201009"/></svg>';
  const logo=await sharp(Buffer.from(svg)).png().toBuffer();
  const image=await sharp({create:{width:120,height:100,channels:3,background:"#876543"}}).png().toBuffer();
  const input={name:"Ìlérí",story:"A founder in Port Harcourt.",core:"Keep the shape intact.",svg,logo,
    colours:[{role:"Paper",name:"Cream",hex:"#FFF0DD"},{role:"Ink",name:"Coffee",hex:"#201009"}],
    board:{title:"A quiet promise",story:"Care in every detail.",image},
    applications:["Oil","Balm","Pair"].map(title=>({image,title,purpose:"An amber glass bottle."})),media:[]};
  async function render(title:string,body:string,role="heading"){
    const fonts=[{family:body,role:"body"},{family:title,role:"display"},{family:title,role}];
    const {kit,pages,pdf,guide}=await buildStudioExport({...input,fonts});
    const {files,guidePages}=readStudioKit(kit,svg);
    if(role==="subheading"){
      const previous=fonts.map((f,i)=>i===2?{...f,role:"heading"}:f);
      await assert.rejects(inspectKit(kit,pdf,guide,svg,undefined,pages,previous,input.name),/studio_identity_mismatch/);
    }
    const crop=(source:Uint8Array,left:number,top:number,width:number,height:number)=>
      sharp(source).extract({left,top,width,height}).raw().toBuffer();
    return {
      coverTitle:await crop(pages[0],1392,320,380,460),
      coverBody:await crop(pages[0],590,946,1150,240),
      guideTitle:await crop(guidePages[0],65,45,790,70),
      guideBody:await crop(guidePages[0],70,892,1540,240),
      caseSample:await crop(pages[5],548,987,820,106),
      guideSample:await crop(guidePages[2],548,861,820,89),
      sketch:files.get("Applications/01 Layout sketch.jpg")!,
    };
  }
  const original=await render("Fraunces","Atkinson Hyperlegible");
  const otherTitle=await render("Newsreader","Atkinson Hyperlegible");
  const otherBody=await render("Fraunces","Instrument Sans");
  const otherRole=await render("Fraunces","Atkinson Hyperlegible","subheading");
  for(const key of ["caseSample","guideSample"] as const){
    assert.ok(!original[key].equals(otherRole[key]),key);
  }
  for(const key of ["coverTitle","guideTitle","sketch"] as const){
    assert.ok(!original[key].equals(otherTitle[key]),key);
    assert.ok(original[key].equals(otherBody[key]),key);
  }
  for(const key of ["coverBody","guideBody"] as const){
    assert.ok(original[key].equals(otherTitle[key]),key);
    assert.ok(!original[key].equals(otherBody[key]),key);
  }
});
