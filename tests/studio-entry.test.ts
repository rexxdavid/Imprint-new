import test from "node:test";
import assert from "node:assert/strict";
import {matchesEntry,surfaceKey,type ApprovedScreen} from "../src/lib/studio-live/entry";
const name="Èkó", master="a".repeat(64), proof="c".repeat(64);
const colours=[{role:"ink",name:"Green",hex:"#2b4224"},{role:"canvas",name:"Paper",hex:"#fefefe"}];
const screen:ApprovedScreen={name,masterDigest:master,identityRevision:7,core:"Type",version:"f".repeat(64),
  revision:1,stage:"ready",boards:[],applications:[],colours,fonts:[{role:"display",family:"Newsreader"},{role:"body",family:"DM Sans"}]};
const surface=surfaceKey({master,display:"Newsreader",body:"DM Sans",colours:[...colours].reverse()});
test("a browser study can continue only into a matching registered system",()=>{
  const entry={name,proof,surface};
  assert.equal(matchesEntry(screen,entry),true);
  for(const change of [{name:"Eko"},{masterDigest:undefined},{masterDigest:"b".repeat(64)},
    {colours:colours.slice(1)},{fonts:screen.fonts.slice(1)},{proof:"b".repeat(64)}]){
    assert.equal(matchesEntry({...screen,...change},entry),false);
  }
  assert.equal(matchesEntry(screen,{name,proof}),false);
  assert.equal(matchesEntry({...screen,proof},{name,proof}),true);
});
test("returning to an approved identity rejects stale and missing revisions",()=>{
  assert.equal(matchesEntry(screen,{name,identityRevision:7}),true);
  assert.equal(matchesEntry(screen,{name,identityRevision:6}),false);
  assert.equal(matchesEntry({...screen,identityRevision:undefined},{name,identityRevision:7}),false);
});
