import assert from "node:assert/strict";
import test from "node:test";
import {parseMarkArt} from "../src/lib/identity-engine/mark-art";
import {traceMark,traceParts} from "../src/lib/identity-engine/mark-trace";

function sheet(ink:(x:number,y:number)=>boolean,width=80,height=100){
  const data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const v=ink(x,y)?24:242;
    data.set([v,v,v,255],4*(y*width+x));
  }
  return {data,width,height};
}
const circle=(x:number,y:number,r:number)=>x*x+y*y<=r*r;
const ring=(x:number,y:number)=>circle(x,y,22)&&!circle(x,y,10);
const eight=sheet((x,y)=>ring(x-40,y-30)||ring(x-40,y-70));
const accent=sheet((x,y)=>(x>=28&&x<48&&y>=30&&y<94)||circle(x-38,y-14,9));
const angular=sheet((x,y)=>x>=11&&x<69&&y>=7&&y<94&&(x<27||y<21||(y>44&&y<57&&x<59)));

test("digit counters stay inside one even-odd path and curved edges use quadratics",()=>{
  const art=traceMark(eight.data,eight.width,eight.height);
  assert.ok(art);
  assert.deepEqual(parseMarkArt(art),art);
  assert.equal(art.paths.length,1);
  assert.equal(art.paths[0].match(/M/g)?.length,3);
  assert.match(art.paths[0],/Q/);
  assert.deepEqual(traceParts([eight]),art);
});

test("straight stems retain corners, and a dot survives removal of paper speckles",()=>{
  const art=traceParts([angular])!;
  assert.doesNotMatch(art.paths[0],/Q/);
  assert.equal(art.paths[0].match(/L/g)?.length,9);
  const speckled=structuredClone(accent);
  speckled.data.set([9,9,9,255],4*(3*accent.width+1));
  speckled.data.set([196,12,22,255],4*(5*accent.width+1));
  const dotted=traceParts([accent])!;
  assert.equal(dotted.paths[0].match(/M/g)?.length,2);
  assert.deepEqual(traceParts([speckled]),dotted);
  assert.notDeepEqual(art,dotted);
});

test("initials share a baseline without clipping accents or merging separate parts",()=>{
  const art=traceParts([angular,accent,eight])!;
  assert.deepEqual(art,parseMarkArt(art));
  assert.equal(art.paths.length,3);
  const bounds=art.paths.map(d=>{
    const values=d.match(/[0-9.]+/g)!.map(Number);
    assert.ok(values.every(n=>n>=6&&n<=94));
    const x=values.filter((_,i)=>i%2===0),y=values.filter((_,i)=>i%2===1);
    return {left:Math.min(...x),right:Math.max(...x),top:Math.min(...y),bottom:Math.max(...y)};
  });
  assert.ok(bounds[0].right<bounds[1].left&&bounds[1].right<bounds[2].left);
  assert.ok(bounds[1].top<bounds[0].top);
  assert.ok(Math.abs(bounds[0].bottom-bounds[1].bottom)<.15);
});

test("three high-resolution round initials fit the path budget with all counters",()=>{
  const round=sheet((x,y)=>circle(x-128,y-128,107)&&!circle(x-128,y-128,62),256,256);
  const art=traceParts([round,round,round])!;
  assert.deepEqual(parseMarkArt(art),art);
  assert.ok(art.paths.join("").length<=2200);
  assert.equal(art.paths.length,3);
  for(const path of art.paths){
    assert.equal(path.match(/M/g)?.length,2);
    assert.match(path,/Q/);
  }
});

test("blank, solid, low-contrast, noisy or invalid slices cannot silently produce a mark",()=>{
  const faded=structuredClone(angular);
  for(let p=0;p<faded.data.length;p+=4)faded.data[p+3]=20;
  for(const invalid of [sheet(()=>false),sheet(()=>true),sheet((x,y)=>x>9&&x<61&&y>8&&y<90),
    sheet((x,y)=>(x+y)%2===0),sheet((x,y)=>x%9<3&&y%9<3),faded,
    {...angular,width:0},{...angular,height:1.1},{...angular,width:2049},{...angular,data:new Uint8ClampedArray(3)}]){
    assert.equal(traceParts([invalid]),null);
    assert.equal(traceParts([angular,invalid]),null);
  }
  assert.equal(traceParts([]),null);
  assert.equal(traceParts([angular,accent,angular,accent]),null);
});
