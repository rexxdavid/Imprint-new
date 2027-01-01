import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import {composePhoto,verifyPhoto} from "../src/lib/studio-live/photo-plate";
import {hasProofReader} from "../src/lib/studio-live/proof-inspection";

const quiet=async()=>"";
const plate=(colour:string,width=1536,height=1024)=>
  sharp({create:{width,height,channels:3,background:colour}}).png().toBuffer();
const patch=async (image:Buffer,left:number,top:number,width=1,height=1)=>
  sharp(image).composite([{left,top,input:{create:{width,height,channels:3,background:"#352311"}}}]).png().toBuffer();

test("The full approved RGB frame survives including edge labels, with only the new set visible to OCR",async()=>{
  for(const [width,height] of [[1440,960],[1536,1024]]){
    const frame=await patch(await patch(await plate("#ded2be",width,height),0,0,4,14),width-1,height-1);
    const original=width===1440?await sharp(frame).jpeg({quality:94}).toBuffer():frame;
    const left=width/8,top=height/8;
    let scans=0;
    const composite=await composePhoto(original,await plate("#d9caae"),async bytes=>{
      ++scans;
      const masked=await sharp(bytes).extract({left,top,width,height}).raw().toBuffer();
      assert.ok(masked.every(byte=>byte===255));
      return "i — : .";
    });
    assert.equal(scans,1);
    const {width:w,height:h,format,hasAlpha}=await sharp(composite).metadata();
    assert.deepEqual([w,h,format,hasAlpha],[width*1.25,height*1.25,"png",false]);
    const center=await sharp(composite).extract({left,top,width,height}).raw().toBuffer();
    assert.ok(center.equals(await sharp(original).removeAlpha().raw().toBuffer()));
    const corner=await sharp(composite).extract({left:0,top:0,width:1,height:1}).raw().toBuffer();
    assert.equal(corner.toString("hex"),"d9caae");
    await verifyPhoto(original,composite,quiet);
    for(const [x,y] of [[left,top+52],[left+width-1,top+height-12],[w!/2,h!/2],[left-1,top+22]]){
      await assert.rejects(verifyPhoto(original,await patch(composite,x,y),quiet),/studio_photo_(pixels|seam)/);
    }
    await assert.rejects(verifyPhoto(original,await sharp(composite).jpeg().toBuffer(),quiet),/studio_photo_/);
  }
});

test("A broken plate, translucent source, wrong framing or discontinuous surround never reaches export",async()=>{
  const source=await plate("#eddfc0");
  const translucent=await sharp(source).ensureAlpha(.9).png().toBuffer();
  for(const input of [Buffer.from("bad"),translucent,await plate("#eddfc0",800,800)]){
    await assert.rejects(composePhoto(input,source,quiet),/studio_photo_/);
    await assert.rejects(composePhoto(source,input,quiet),/studio_photo_/);
  }
  await assert.rejects(composePhoto(source,await plate("#282213"),quiet),/studio_photo_seam/);
  await assert.rejects(composePhoto(source,await patch(source,0,0,165,1024),quiet),/studio_photo_seam/);
  await assert.rejects(verifyPhoto(source,source,quiet),/studio_photo_/);
  const composite=await composePhoto(source,source,quiet);
  await assert.rejects(verifyPhoto(source,await patch(composite,0,0,176,1280),quiet),/studio_photo_seam/);
});

test("A generated caption, price or claim in the border blocks both the first export and cached reuse",async()=>{
  const source=await plate("#ddb38d");
  const composite=await composePhoto(source,source,quiet);
  for(const claim of ["Dawnfold","Now in Calabar","₦4,500","20 ml","Free","COLD BREW"]){
    await assert.rejects(composePhoto(source,source,async()=>claim),/studio_photo_text/);
    await assert.rejects(verifyPhoto(source,composite,async()=>claim),/studio_photo_text/);
  }
});

test("The offline reader sees a sales claim printed only on the outer edge",{skip:!hasProofReader()},async()=>{
  const source=await plate("#eddfc0");
  const caption=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="80"><text fill="#1a1a1a" font-size="58" font-family="sans-serif" x="15" y="64">AVAILABLE NOW</text></svg>');
  const scene=await sharp(source).composite([{input:caption,left:304,top:4}]).png().toBuffer();
  await assert.rejects(composePhoto(source,scene),/studio_photo_text/);
});
