const test=require("node:test");
const assert=require("node:assert/strict");
const {checkType,flight,compareMotion}=require("./motion-parity.cjs");

test("The selection check disappears before A and a become visible",()=>{
  const poses=Array.from({length:10},(_,i)=>[{}, {typePose:{check:+(i===1||i===2),capital:+(i>=4),small:+(i>=6)}}]);
  checkType(poses);
  for(const i of [3,4,7,9]){
    const bad=structuredClone(poses);bad[i][1].typePose.check=.01;
    assert.throws(()=>checkType(bad));
  }
});
test("A duplicate, changed easing, shifted delay or different SVG trajectory fails comparison",()=>{
  const t={timing:{duration:1650,delay:20},frames:[{at:0,easing:"linear",opacity:0}]};
  const source={id:"studio-curtain",tracks:[[t],[structuredClone(t)]],paths:[[],[]]};
  compareMotion(source);
  for(const mutate of [s=>s.tracks[1].push(t),s=>s.tracks[1][0].frames[0].easing="ease",
    s=>s.tracks[1][0].timing.delay++,s=>s.paths[1].push("M1 0")]){
    const changed=structuredClone(source);mutate(changed);assert.throws(()=>compareMotion(changed));
  }
});
test("A print must land on its actual word or artwork at the original angle and magnification",()=>{
  const t={destination:{x:10,y:-2,width:285},frames:[0,.43,.73,1].map((at,i)=>({at,
    transform:"translate3d(10px, -2px, 0px) rotate("+[0,-10,8,8][i]+"deg) scale("+[1,.62,.16,.16][i]+")"}))};
  assert.equal(flight(t,true).length,4);assert.throws(()=>flight(t,false));
  t.destination.x++;assert.throws(()=>flight(t,true));
});
