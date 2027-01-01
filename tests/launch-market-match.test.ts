import test from "node:test";
import assert from "node:assert/strict";
import {matchesLaunchMarket} from "../src/lib/naming-terms";

test("A market refinement of the same city does not count as a launch market change",()=>{
  assert.equal(matchesLaunchMarket("Port Harcourt, Nigeria","Port Harcourt"),true);
  assert.equal(matchesLaunchMarket("port harcourt","Port Harcourt"),true);
  assert.equal(matchesLaunchMarket("Port  Harcourt.","Port Harcourt"),true);
  assert.equal(matchesLaunchMarket("Lagos","Port Harcourt"),false);
  assert.equal(matchesLaunchMarket("Calabar, Nigeria","Port Harcourt"),false);
  assert.equal(matchesLaunchMarket("London, Canada","London, United Kingdom"),false);
  assert.equal(matchesLaunchMarket("London, United Kingdom","London"),true);
});
