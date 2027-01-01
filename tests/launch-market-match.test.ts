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
  for(const market of ["Nigeria","Ghana","Canada","South Africa"])assert.equal(matchesLaunchMarket(market,market),true,market);
  assert.equal(matchesLaunchMarket("UK","United Kingdom"),true);
  assert.equal(matchesLaunchMarket("USA","United States"),true);
  assert.equal(matchesLaunchMarket("London, UK","London, United Kingdom"),true);
  assert.equal(matchesLaunchMarket("Port Harcourt, Nigeria","Port Harcourt"),true);
  assert.equal(matchesLaunchMarket("Port Harcourt","Port Harcourt, Nigeria"),true);
  assert.equal(matchesLaunchMarket("Lagos State","Lagos State"),true);
  assert.equal(matchesLaunchMarket("","Nigeria"),true);
  assert.equal(matchesLaunchMarket("Ghana","Nigeria"),false);
  assert.equal(matchesLaunchMarket("Calabar","Port Harcourt"),false);
  assert.equal(matchesLaunchMarket("Abuja","Lagos"),false);
  assert.equal(matchesLaunchMarket("Port Harcourt, Ghana","Port Harcourt, Nigeria"),false);
});
