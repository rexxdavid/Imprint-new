import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {printLabels} from "../src/lib/studio-live/package-print";

const width=200,height=140;
function linen(alpha=false){
  const channels=alpha?4:3;
  const data=Buffer.alloc(width*height*channels);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*channels;
    for(let c=0;c<3;c++)data[i+c]=222+(x%2)*22+(y%3)*3-12*c;
    if(alpha)data[i+3]=243;
  }
  return sharp(data,{raw:{width,height,channels}}).png().toBuffer();
}
// A bar with unequal transparent margins and an optional detached accent.
async function master(alpha=255,accent=false){
  const w=106,h=38,data=Buffer.alloc(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const ink=x>=4&&x<84&&y>=18&&y<28||accent&&x>=21&&x<27&&y>=8&&y<12;
    data.set(ink?[50,75,105,alpha]:[255,255,255,0],(y*w+x)*4);
  }
  return sharp(data,{raw:{width:w,height:h,channels:4}}).png().toBuffer();
}
const raw=(bytes:Buffer)=>sharp(bytes).raw().toBuffer();
const centre={cx:100,cy:70,width:80};

test("Ink multiplies the native weave and alpha without changing any other pixels or the inputs",async()=>{
  const photo=await linen(true),mark=await master(128,true);
  const before=await raw(photo),original=Buffer.from(mark);
  const out=await printLabels(photo,mark,[centre]);
  const {data,info}=await sharp(out).raw().toBuffer({resolveWithObject:true});
  assert.deepEqual([info.width,info.height,info.channels],[width,height,4]);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4;
    assert.equal(data[i+3],before[i+3]);
    if(x<60||x>=140||y<60||y>=80||y===66)
      assert.ok(data.subarray(i,i+4).equals(before.subarray(i,i+4)));
  }
  assert.ok(data[(62*width+80)*4]<180,"detached accent survives");
  for(const x of [98,99])for(const [c,ink] of [50,75,105].entries()){
    const i=(75*width+x)*4+c;
    const expected=before[i]*(1-(255-ink)*128/255**2);
    assert.ok(Math.abs(data[i]-expected)<=1);
  }
  assert.ok(data[(75*width+98)*4]<data[(75*width+99)*4]);
  assert.deepEqual(await raw(photo),before);
  assert.deepEqual(mark,original);
});

test("Multiple impressions follow independent curvature and clockwise rotations with antialiased edges",async()=>{
  const photo=await linen(),mark=await master();
  const labels=[{...centre,cy:30,bend:8},{...centre,cy:106,angle:20,width:70}];
  const out=await printLabels(photo,mark,labels),data=await raw(out);
  const red=(x:number,y:number)=>data[(y*width+x)*3];
  assert.ok(red(100,30)<60&&red(63,23)<60&&red(136,23)<60);
  assert.ok(red(100,23)>210&&red(62,31)>210);
  assert.ok(red(75,97)<60&&red(125,115)<60&&red(75,115)>210);
  assert.ok(data.some((v,i)=>i%3===0&&v>70&&v<205));
  assert.deepEqual(out,await printLabels(photo,mark,labels));
  assert.deepEqual(await raw(await printLabels(photo,mark,[])),await raw(photo));
});

test("Impressions reject unusable masters, unsafe geometry, clipped and overlapping registrations",async()=>{
  const photo=await linen(),mark=await master();
  for(const item of [{cx:NaN},{cy:Infinity},{width:0},{width:-10},{angle:181},{bend:11},
    {cx:30},{cy:135,bend:-4},{cx:198,angle:90},{cy:22,angle:45}]){
    await assert.rejects(printLabels(photo,mark,[{...centre,...item}]),/package_print_(bounds|registration)/);
  }
  await assert.rejects(printLabels(photo,mark,[centre,centre]),/package_print_overlap/);
  await assert.rejects(printLabels(photo,await master(0),[centre]),/package_print_master/);
  await assert.rejects(printLabels(photo,photo,[centre]),/package_print_format/);
  await assert.rejects(printLabels(photo,mark,Array(33).fill(centre)),/package_print_count/);
});
