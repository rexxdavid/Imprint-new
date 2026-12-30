import {test} from "node:test";
import assert from "node:assert/strict";
import {assertSameOrigin, clientToken, cookie, clearCookie, readCookie} from "../src/lib/http";
import {PUBLIC_CLIENT_ORIGIN} from "../src/lib/public-client-links";
import {buildSharedIdentityContext,dnaFromMemory} from "../src/lib/identity-engine/context";
import {initialMemory,type AvaMemory,type AvaCoverage} from "../src/lib/ava-supervisor";
import {approvedProject} from "../src/lib/studio-live/project";
import {phase7ReadyState} from "./identity-phase7-helpers";

function record(m:AvaMemory,field:string,status:AvaCoverage["status"],quote:string,answer=quote){
  const row=m.coverage.find(r=>r.field===field)!;
  const id=m.turns.length+1;
  row.status=status;
  row.evidence.push({turn:id,quote});
  m.turns.push({id,focus:field,question:"Tell me more.",answer,mode:"write",assessment:[]});
}

test("declined and replaced quotes never become identity evidence or Studio copy",async()=>{
  const m=initialMemory();
  record(m,"audience","confirmed","corporate banks");
  record(m,"audience","corrected","restaurant chains");
  record(m,"audience","corrected","Actually, I meant part-time bakers and market vendors, not restaurant chains.");
  record(m,"origin","declined","I would rather not share the family story.");
  record(m,"founder","declined","personal medical history");
  record(m,"personality","planned","playful");
  record(m,"values","contradiction","conflicting values");
  record(m,"difference","confirmed","Local collection");
  const {context}=buildSharedIdentityContext({memory:m,session_id:"fixture",admin_entered:true,supplied_name:"Ladleloop"});
  assert.equal(context.audience.value,"part-time bakers and market vendors");
  assert.deepEqual(context.personality.value,["playful"]);
  assert.equal(context.founder_story,undefined);
  assert.deepEqual(context.values.value,[]);
  const stale=/corporate banks|restaurant chains|family story|personal medical history|conflicting values/i;
  assert.doesNotMatch(JSON.stringify(context),stale);
  const state=await phase7ReadyState({kind:"early",session_id:"fixture"});
  Object.assign(state.context!,{audience:context.audience,founder_story:context.founder_story});
  const story=approvedProject(state,"fixture").story;
  assert.match(story,/part-time bakers and market vendors/);
  assert.doesNotMatch(story,stale);
});

test("suppressed, private or ambiguous corrections never restore the previous value",()=>{
  for(const [quote,answer] of [["A bakery","A bakery. Please do not share this."],["No longer restaurant chains","No longer restaurant chains"],["Our team","Our team. Reach me at sample@example.invalid"]]){
    const m=initialMemory();
    record(m,"audience","confirmed","old crowd");
    record(m,"audience","corrected",quote,answer);
    assert.equal(dnaFromMemory(m).audience,"");
  }
  for(const detail of ["owner@example.invalid","+1 (202) 555-0101","API key: synthetic-test-only"]){
    const m=initialMemory();
    record(m,"founder","confirmed",detail);
    record(m,"values","confirmed","respect");
    const {context}=buildSharedIdentityContext({memory:m,session_id:"fixture"});
    assert.equal(context.founder_story,undefined);
    assert.deepEqual(context.values.value,["respect"]);
    assert.equal(dnaFromMemory(undefined,{founder_story:detail}).founder_story,undefined);
  }
});

const request=(headers:Record<string,string>,base="https://example.invalid")=>new Request(base+"/api/test",{method:"POST",headers});
test("invalid cookie encoding yields no credential and never throws",()=>{
  const broken=request({cookie:"valid=a%3Db; imprint_resume=%; other=3"});
  assert.equal(clientToken(broken),"");
  assert.equal(readCookie(broken,"valid"),"a=b");
  assert.equal(readCookie(broken,"other"),"3");
  assert.equal(clientToken(request({cookie:"imprint_resume=%E0%A4"})),"");
  assert.equal(clientToken(request({cookie:"imprint_resume=%",authorization:"Bearer valid"})),"valid");
});
test("secure cookies also apply on a TLS-terminating proxy",()=>{
  const proxy=request({"x-forwarded-proto":"https"},"http://localhost:3000");
  assert.match(cookie("example","v",proxy,30),/; Secure/);
  assert.match(clearCookie("example",proxy),/; Secure/);
  assert.match(cookie("example","v",request({"x-forwarded-proto":"http"}),30),/; Secure/);
  assert.doesNotMatch(cookie("example","v",request({},"http://localhost:3000"),30),/; Secure/);
});
test("WebViews without Fetch Metadata require a matching Origin or Referer",()=>{
  const origin="https://example.invalid";
  assert.equal(assertSameOrigin(request({origin})),null);
  assert.equal(assertSameOrigin(request({referer:origin+"/some/page"})),null);
  assert.equal(assertSameOrigin(request({origin:PUBLIC_CLIENT_ORIGIN,"x-forwarded-proto":"https","x-forwarded-host":new URL(PUBLIC_CLIENT_ORIGIN).host},"http://localhost:3000")),null);
  const denied:Record<string,string>[]=[{}, {origin:"null",referer:origin},{origin:"http://example.invalid"},{origin:origin+":9000"},{origin:"https://other.invalid",referer:origin},{origin, "sec-fetch-site":"cross-site"},{referer:"relative"},{origin:"https://other.invalid","x-forwarded-host":"other.invalid","x-forwarded-proto":"https"}];
  for(const headers of denied)assert.equal(assertSameOrigin(request(headers))?.status,403);
});

