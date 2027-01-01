import {test} from "node:test";
import assert from "node:assert/strict";
import {journeyTabs} from "../components/journey-tabs";

const visible=(labels:string[])=>journeyTabs(labels).map(t=>t.compact);

test("Mobile uses initials for design titles and keeps the overview and view controls in full",()=>{
  assert.deepEqual(visible(["All three","The daily pair","Counter card","Linen wrap"]),["All three","TDP","CC","LW"]);
  assert.deepEqual(visible(["In use","Layout sketches"]),["In use","Layout sketches"]);
  assert.deepEqual(visible(["Logo","In use","64 px"]),["Logo","In use","64 px"]);
});

test("Brand reveal keeps the full section names on mobile and desktop",()=>{
  const sections=["Case study","Your story","Guide","Files"];
  const tabs=journeyTabs(sections);
  assert.deepEqual(tabs.map(tab=>tab.compact),sections);
  assert.deepEqual(tabs.map(tab=>tab.label),sections);
  assert.deepEqual(tabs.map(tab=>tab.props["aria-label"]),sections);
});

test("Initials preserve accents, every word and measurements, excluding standalone punctuation",()=>{
  assert.deepEqual(visible(["  Ìlérí   àti\tÒkun ","A ritual in two steps","Porcelain & Graphite","Dry-to-Touch Arc"]),
    ["ÌÀÒ","ARITS","PG","DA"]);
  assert.deepEqual(visible(["Ìlérí","eBay","Typography","64 px","64 px reverse","Direction 12"]),
    ["Ìlérí","eBay","Typography","64 px","64 px R","D12"]);
  assert.equal(visible(["I\u0300le\u0301ri\u0301 store"])[0],"ÌS");
});

test("Conflicting initials stay distinct and an existing one-word label keeps its spelling",()=>{
  assert.deepEqual(visible(["Counter card","Care card","CC","Counter sign"]),["CC 1","CC 2","CC","CS"]);
  assert.deepEqual(visible(["Daily Pair","Discovery Pack"]),["DP 1","DP 2"]);
});

test("Numbers, full names and saved details remain separate from the short label",()=>{
  const input=[{title:"Promise Thread",detail:"Promise Thread, saved"},"Quiet"];
  const [first,second]=journeyTabs(input,{numbered:true});
  assert.deepEqual([first.number,first.compact,second.number,second.compact],["01","PT","02","Quiet"]);
  assert.equal(first.props.title,"Promise Thread");
  assert.match(first.props["aria-label"],/Promise Thread, saved/);
  assert.equal(first.props["aria-label"],"01 Promise Thread, saved");
  assert.equal(journeyTabs(["Counter card"])[0].props.title,"Counter card");
  assert.equal(input[1],"Quiet");
});
