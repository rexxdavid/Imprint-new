// Compare resolved browser tracks, keeping duplicates and ignoring CSS module
// hashes. Only the founder's corrected tick and the dynamic print need
// special handling. Compare the latter against each actual landing rectangle.
const assert=require("node:assert/strict");
const close=(a,b,eps)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<eps,a+" differs from "+b);
function flight(track,words){
  const {destination:rect,frames}=track;
  assert.ok(rect?.width>0);
  assert.deepEqual(frames.map(f=>f.at),[0,.43,.73,1]);
  return frames.map(({transform,...frame},i)=>{
    const match=/^translate3d\(([-.\d]+)px, ([-.\d]+)px, 0px\) rotate\(([-.\d]+)deg\) scale\(([.\d]+)\)$/.exec(transform);
    assert.ok(match,"Missing fingerprint pose");
    const [,x,y,angle,scale]=match.map(Number);
    assert.equal(angle,[0,-10,8,8][i]);
    if(!i)return {...frame,angle,scale};
    close(x,rect.x,.01);close(y,rect.y,.01);
    const zoom=(words?[1,.62,.16,.16]:[1,1.03,.53,.53])[i];
    close(scale,rect.width/285*zoom,.00001);
    return {...frame,angle,zoom};
  });
}
function checkType(samples){
  const poses=samples.map(pair=>pair[1].typePose);
  assert.equal(poses.length,10);
  assert.equal(poses[0].check,0);
  assert.equal(poses[1].check,1);
  assert.equal(poses[2].check,1);
  assert.ok(poses.slice(3).every(p=>p.check===0),"Tick survives the handoff");
  assert.ok(poses.every(p=>!p.check||(!p.capital&&!p.small)),"Tick overlaps Aa");
  assert.ok(poses[4].capital>0);
  assert.ok(poses.slice(-3).every(p=>p.capital===1&&p.small===1));
}
function compareMotion({id,tracks,paths,samples}){
  assert.deepEqual(paths[1],paths[0],id+" SVG trajectory");
  if(id==="identity-to-logo")assert.ok(paths[0].length);
  assert.equal(tracks[1].length,tracks[0].length,id+" layer count");
  if(id==="foundation-opening"){
    for(const [a,b] of samples){
      assert.ok(a.canvas&&b.canvas);
      assert.equal(a.ink,b.ink,"Opening canvas");assert.equal(a.stamp,b.stamp,"Opening pose");
    }
  }
  if(id==="identity-to-type")checkType(samples);
  function signature(list,local){
    let ticks=0,prints=0;
    const keys=list.map(t=>{
      let frames=t.frames;
      if(id==="identity-to-type"&&/(?:-|_)check$/.test(t.target)){
        ticks++;
        if(local){
          assert.deepEqual(frames.map(f=>[f.at,f.opacity]),[[0,"0"],[.08,"0"],[.1,"1"],[.23,"1"],[.29,"1"],[.36,"0"],[1,"0"]]);
          assert.equal(frames[3].strokeDashoffset,"0px");
        }
        frames="selection tick";
      }
      if((id==="name-flight"||id==="name-wordflight")&&t.name==="Animation"){
        prints++;
        frames=flight(t,id==="name-wordflight");
      }
      return JSON.stringify([t.timing,frames]);
    });
    assert.equal(prints,Number(id==="name-flight"||id==="name-wordflight"));
    assert.equal(ticks,Number(id==="identity-to-type"));
    return keys.sort();
  }
  assert.deepEqual(signature(tracks[1],true),signature(tracks[0],false),id+" timings and keyframes");
}
module.exports={checkType,flight,compareMotion};
