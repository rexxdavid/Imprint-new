import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {typeBroadside} from "../src/lib/studio-live/type-broadside";
import type {StudioBrief} from "../src/lib/studio-live/studio-director";

const colours=[{role:"canvas",hex:"#F8F7F6"},{role:"ink",hex:"#1D1916"}];
const fonts=[{role:"display",family:"Fraunces",weight:700},{role:"body",family:"Atkinson Hyperlegible",weight:400}];
const brief:StudioBrief={
  name:"Ìlérí",identity:JSON.stringify({colours,fonts}),core:"Amber glass wrapped in raw linen.",
  story:"We make body oils and shea-baobab balms.",excludedWords:["Glow"],publicTopic:"Skincare",
  logo:{id:"l",digest:"d".repeat(64)},
  lock:{projectId:"p",sessionId:"s",coreDigest:"d".repeat(64),identityDigest:"e".repeat(64)}
};
const text={headline:"Care passed down.",detail:"Body oil & shea-baobab balm",
  caption:"The soft, heavy ends of Fraunces pick up the curves of the lettering. Atkinson Hyperlegible keeps the longer product name clear in a narrow space."};
const section=(page:Uint8Array,left:number,top:number,width:number,height:number)=>
  sharp(page).extract({left,top,width,height}).raw().toBuffer();

test("The broadside preserves the two role cuts and isolates the material impression from readable copy",async()=>{
  const proof=await typeBroadside(brief,text);
  const m=await sharp(proof).metadata();
  assert.deepEqual([m.format,m.width,m.height,m.channels],["png",1536,1024,3]);
  const material=await sharp(Buffer.from('<svg width="150" height="100"><rect width="150" height="100" fill="#fff"/>'+
    '<path d="M0 0 L150 100H10Z" fill="#000"/></svg>')).png().toBuffer();
  const printed=await typeBroadside(brief,text,material);
  assert.ok(!printed.equals(proof));
  assert.deepEqual(await section(printed,0,0,970,1024),await section(proof,0,0,970,1024));
  assert.deepEqual(await section(printed,970,690,566,334),await section(proof,970,690,566,334));
  const changed=await typeBroadside({...brief,identity:JSON.stringify({colours,
    fonts:[fonts[0],{...fonts[1],weight:700}]})},text);
  assert.deepEqual(await section(changed,0,0,970,1024),await section(proof,0,0,970,1024));
  assert.notDeepEqual(await section(changed,970,690,566,334),await section(proof,970,690,566,334));
});

test("Other phrases, cuts and palettes reflow, including ligatures and accented headings",async()=>{
  const identity=JSON.stringify({colours:[{role:"background",hex:"#FFFDDF"},{role:"text",hex:"#3A1310"}],
    fonts:[{role:"heading",family:"Bricolage Grotesque",weight:800},{role:"body",family:"DM Sans",weight:400}]});
  const page=await typeBroadside({...brief,identity},{headline:"First rise at the café.",detail:"Bread baked this morning.",
    caption:"Broad, rounded letters make the sign easy to recognise. The lighter cut keeps the opening hours clear."});
  const corner=await section(page,0,0,1,1);
  assert.equal(corner.toString("hex"),"3a1310");
  assert.ok(await typeBroadside(brief,{...text,headline:"Soft."}));
});

test("Prepress blocks unsafe lines, substituted cuts, missing glyphs and unreadable colours",async()=>{
  for(const headline of ["Glow every day.","Use the attached image.","Email our team at abc@example.org"]){
    await assert.rejects(typeBroadside(brief,{...text,headline}),/excluded_board_word|unsafe_board_copy/);
  }
  const identity=(weight:number,paper:string)=>JSON.stringify({fonts:[{...fonts[0],weight},fonts[1]],
    colours:[{...colours[0],hex:paper},colours[1]]});
  await assert.rejects(typeBroadside({...brief,identity:identity(445,"#F8F7F6")},text),/missing_approved_weight/);
  await assert.rejects(typeBroadside({...brief,identity:identity(700,"#211D1B")},text),/insufficient_type_contrast/);
  await assert.rejects(typeBroadside(brief,{...text,caption:"Care 🫶"}),/missing_glyph/);
});
