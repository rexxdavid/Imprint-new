import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {checkStudioExport,proofFromArtwork} from "../src/lib/studio-live/studio-export";

const paper="#F8F7F6";
const mark=async(w=120,h=60,fill="#211B19")=>{
  // Deliberately asymmetric margins and a detached accent at the top right.
  const svg='<svg width="'+(w+100)+'" height="'+(h+50)+'"><g fill="'+fill+'">'+
    '<rect x="12" y="8" width="'+w+'" height="'+(h-12)+'"/>'+
    '<rect x="'+(w+4)+'" y="1" width="8" height="5"/></g></svg>';
  return sharp(Buffer.from(svg)).png().toBuffer();
};
const plate=(i:number)=>sharp(Buffer.from('<svg width="1536" height="1024">'+
  '<rect width="1536" height="1024" fill="rgb('+i*17+',70,135)"/>'+
  '<rect width="22" height="22" fill="#EBB06F"/>'+
  '<rect x="1514" y="1002" width="22" height="22" fill="#CB217D"/></svg>'))
  .removeAlpha().png().toBuffer();
const plates=Promise.all(Array.from({length:11},(_,i)=>plate(i)));
async function bounds(jpeg:Buffer){
  const {data,info:{width,height}}=await sharp(jpeg).greyscale().raw().toBuffer({resolveWithObject:true});
  let l=width,r=-1,t=height,b=-1;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    if(data[y*width+x]>110)continue;
    l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
  }
  assert.ok(Math.abs(l+r+1-width)<=2&&Math.abs(t+b+1-height)<=2);
  return [r-l+1,b-t+1];
}

test("A private artwork proof preserves each complete plate and closes with the exact centred impression",async()=>{
  const artwork=await plates,logo=await mark();
  const proof=await proofFromArtwork({pages:artwork,logo,paper});
  assert.deepEqual(Object.keys(proof).sort(),["pages","pdf","release"]);
  const {pages,pdf,release}=proof;
  assert.equal(release,false);
  assert.equal(pages.length,12);
  assert.ok(await checkStudioExport(pdf,pages));
  assert.equal(await checkStudioExport(pdf,pages.slice().reverse()),false);
  for(const [i,jpeg] of pages.entries()){
    const meta=await sharp(jpeg).metadata();
    assert.deepEqual([meta.format,meta.chromaSubsampling,meta.width,meta.height],["jpeg","4:4:4",1800,1200]);
    assert.ok(pdf.includes(jpeg));
    if(i===11)break;
    const data=await sharp(jpeg).raw().toBuffer();
    assert.ok(Math.abs(data[(600*1800+900)*3]-i*17)<4);
    // Corner details survive, with no overprint and no letterboxing.
    assert.ok(data[0]>220&&data[1]>160&&data.at(-2)!<50&&data.at(-1)!>110);
  }
  const [w,h]=await bounds(pages[11]);
  assert.equal(w,720);
  assert.ok(Math.abs(h-330)<=1);
  const tall=await proofFromArtwork({pages:artwork,logo:await mark(56,118),paper});
  const [tw,th]=await bounds(tall.pages[11]);
  assert.equal(th,576);
  assert.ok(Math.abs(tw-576*56/113)<=1);
});

test("Equivalent RGB and RGBA plates, changed compression and broken plates block the proof",async()=>{
  const pages=await plates,logo=await mark();
  const input=(first:Buffer)=>({paper,logo,pages:[first,...pages.slice(1)]});
  await assert.rejects(proofFromArtwork({logo,paper,pages:pages.slice(1)}),/invalid_artwork_count/);
  await assert.rejects(proofFromArtwork({logo,paper,pages:[...pages,pages[0]]}),/invalid_artwork_count/);
  await assert.rejects(proofFromArtwork(input(pages[1])),/duplicate_artwork_plate/);
  const duplicate=await sharp(pages[1]).ensureAlpha().png({compressionLevel:0}).toBuffer();
  assert.ok(!duplicate.equals(pages[1]));
  await assert.rejects(proofFromArtwork(input(duplicate)),/duplicate_artwork_plate/);
  const alpha=await sharp(pages[0]).ensureAlpha().raw().toBuffer();
  alpha[alpha.length-1]=254;
  const transparent=await sharp(alpha,{raw:{width:1536,height:1024,channels:4}}).png().toBuffer();
  await assert.rejects(proofFromArtwork(input(transparent)),/transparent_artwork_plate/);
  for(const bad of [await sharp(pages[0]).resize(768,512).png().toBuffer(),
    await sharp(pages[0]).jpeg().toBuffer(),pages[0].subarray(0,200)]){
    await assert.rejects(proofFromArtwork(input(bad)));
  }
});

test("A private proof cannot use a substitute paper, opaque block, transparent or low-contrast mark",async()=>{
  const pages=await plates;
  await assert.rejects(proofFromArtwork({paper:"#fff0",pages,logo:await mark()}),/invalid_artwork_paper/);
  for(const logo of [pages[0],await sharp(pages[0]).ensureAlpha().png().toBuffer(),await mark(120,60,"none")])
    await assert.rejects(proofFromArtwork({paper,pages,logo}),/invalid_artwork_(png|master)/);
  for(const logo of [await mark(120,60,paper),await mark(120,60,"#00000018")])
    await assert.rejects(proofFromArtwork({paper,pages,logo}),/studio_invisible_master/);
});
