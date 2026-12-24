import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {initialMemory, type AvaMemory} from "../src/lib/ava-supervisor";
import {
  blank, changeNaming, fresh, namingInputs, refreshNamingLease,
  NAMING_HEARTBEAT_MS, NAMING_LEASE_MS, NAMING_RUN_TIMEOUT_MS, type NamingState,
} from "../src/lib/naming-state";
import type {NamingAction} from "../src/lib/naming-types";
import {add} from "./naming-fixtures";

function discovery():AvaMemory {
  const m:AvaMemory={...initialMemory(),startingFromScratch:true,done:true,focus:"",question:""};
  add(m,"brand","confirmed","We run a bakery by the ferry pier.");
  add(m,"offer","partial","Fresh bread each morning.");
  add(m,"audience","confirmed","Ferry commuters.");
  add(m,"launch","planned","We plan to open in Bristol.");
  return m;
}
const inputs=namingInputs(discovery());
const start:Extract<NamingAction,{action:"start"}>={
  action:"start",mode:"open",approval:true,consent:true,language:"",
  include:["brand","offer","audience"].map(field=>inputs.fields.indexOf(field)),
  scope:{...blank(),subcategory:"Bakery",market:"Bristol",job:"Quick breakfast",price:"Budget",
    businessModel:"Walk up sales at a pier kiosk",channels:"Pier kiosk",character:"Friendly"},
  preferences:{target:"business",styles:["Minimalist"],freedom:"inspired",notes:""},
};
const apply=(s:NamingState,a:unknown)=>changeNaming(s,a as NamingAction,discovery(),3,12,true);

test("The naming worker keeps a 45-minute hard ceiling and a rolling 15-minute lease",()=>{
  assert.equal(NAMING_RUN_TIMEOUT_MS,45*60*1000);
  assert.ok(NAMING_RUN_TIMEOUT_MS>870_000);
  assert.ok(NAMING_RUN_TIMEOUT_MS>35*60*1000);
  assert.equal(NAMING_LEASE_MS,15*60*1000);
  assert.ok(NAMING_HEARTBEAT_MS>0&&NAMING_HEARTBEAT_MS*2<NAMING_LEASE_MS);
  const api=readFileSync(new URL("../src/lib/naming-api.ts",import.meta.url),"utf8");
  assert.match(api,/AbortSignal\.timeout\(NAMING_RUN_TIMEOUT_MS\)/);
  assert.match(api,/refreshNamingLease\(state,run\)/);
  assert.match(api,/NAMING_HEARTBEAT_MS/);
  assert.doesNotMatch(api,/870_000/);
});

test("A rolling lease heartbeat keeps a long rate-limited run alive past the original 15-minute window",()=>{
  const s=fresh();
  apply(s,start);
  const work=s.pending!;
  const started=work.at;
  const revision=s.revision;
  const snapshot=structuredClone({costs:s.costs,rounds:s.rounds,issue:s.issue,step:work.step,run:work.run});
  let now=started;
  while(now-started<40*60*1000){
    now+=NAMING_HEARTBEAT_MS;
    assert.equal(refreshNamingLease(s,work.run,now),true);
    assert.equal(s.pending?.lease.until,now+NAMING_LEASE_MS);
    assert.ok(s.pending!.lease.until>now);
  }
  assert.ok(now-started>NAMING_LEASE_MS);
  assert.ok(s.pending!.lease.until>started+NAMING_LEASE_MS);
  assert.equal(s.revision,revision);
  assert.deepEqual({costs:s.costs,rounds:s.rounds,issue:s.issue,step:s.pending?.step,run:s.pending?.run},snapshot);
});

test("Lease expiry still interrupts a run after heartbeats stop",()=>{
  const s=fresh();
  apply(s,start);
  const work=s.pending!;
  const beatAt=work.at+5*60*1000;
  assert.equal(refreshNamingLease(s,work.run,beatAt),true);
  const until=s.pending!.lease.until;
  assert.equal(until,beatAt+NAMING_LEASE_MS);
  assert.equal(refreshNamingLease(s,work.run,until-1),true);
  const last=s.pending!.lease.until;
  // Heartbeats have stopped. The last refreshed window still expires.
  assert.equal(refreshNamingLease(s,work.run,last),false);
  assert.equal(s.pending?.lease.until,last);
  assert.ok(s.pending!.lease.until<=last);

  const stalled=fresh();
  apply(stalled,start);
  const original=stalled.pending!.lease.until;
  assert.equal(original,stalled.pending!.at+NAMING_LEASE_MS);
  assert.equal(refreshNamingLease(stalled,stalled.pending!.run,original),false);
  assert.equal(stalled.pending?.lease.until,original);
});

test("Heartbeat refuses a cancelled, replaced or already expired run and cancel still clears pending work",()=>{
  const s=fresh();
  apply(s,start);
  const first=s.pending!.run;
  assert.equal(refreshNamingLease(s,first,s.pending!.at+1_000),true);
  s.costs[0].searchUSD=.02;
  apply(s,{action:"cancel"});
  assert.equal(s.pending,undefined);
  assert.equal(s.costs[0].status,"cancelled");
  assert.equal(s.costs[0].searchUSD,.02);
  assert.equal(refreshNamingLease(s,first,Date.now()),false);
  assert.equal(s.pending,undefined);

  const next=fresh();
  apply(next,start);
  const second=next.pending!.run;
  assert.notEqual(second,first);
  assert.equal(refreshNamingLease(next,first,next.pending!.at+1_000),false);
  assert.equal(next.pending?.run,second);
  next.pending!.lease.until=next.pending!.at;
  assert.equal(refreshNamingLease(next,second,next.pending!.at),false);
  apply(next,{action:"cancel"});
  assert.equal(next.pending,undefined);
  assert.equal(next.costs.at(-1)?.status,"cancelled");
});
