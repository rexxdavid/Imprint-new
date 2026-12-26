import test from "node:test";
import assert from "node:assert/strict";
import { clientLocationKey, readClientLocation, saveClientLocation } from "../src/lib/client-navigation";
function store() { const values = new Map<string,string>(); return { values, getItem: (key:string) => values.get(key) ?? null, setItem: (key:string,value:string) => { values.set(key,value); }, removeItem: (key:string) => { values.delete(key); } }; }
test("E402 discovery screen survives tab storage without authenticating an interview", () => {
 const s=store(); saveClientLocation("",{screen:"discovery"},s);
 assert.deepEqual(readClientLocation("",s),{screen:"discovery"});
 assert.equal(readClientLocation("other-invitation",s),null);
});
test("E402 active-screen marker is bound to the exact session identity", () => {
 const s=store();saveClientLocation("invite-a",{screen:"session",sessionId:"session-a"},s);
 assert.deepEqual(readClientLocation("invite-a",s),{screen:"session",sessionId:"session-a"});
 assert.equal(readClientLocation("invite-b",s),null);
 assert.doesNotMatch([...s.values.values()].join(""),/token|answers|password|consent/);
});
test("E402 direct-entry and invitation keys cannot collide", () => {
 assert.notEqual(clientLocationKey(""),clientLocationKey("direct"));
 assert.notEqual(clientLocationKey("a/b"),clientLocationKey("a%2Fb"));
});
test("E402 malformed, unsupported and unbound markers are ignored", () => {
 const s=store();for(const value of ['{','null','[]','1','{}','{"version":2,"screen":"discovery"}','{"version":1,"screen":"admin"}','{"version":1,"screen":"session"}','{"version":1,"screen":"session","sessionId":""}','x'.repeat(1025)]){
  s.setItem(clientLocationKey(""),value);assert.equal(readClientLocation("",s),null);
 }
});
test("E402 Back to welcome clears only the route marker, not unrelated saved credentials", () => {
 const s=store();s.setItem("imprint-discovery-v146","existing credential");saveClientLocation("",{screen:"discovery"},s);saveClientLocation("",null,s);
 assert.equal(readClientLocation("",s),null);assert.equal(s.getItem("imprint-discovery-v146"),"existing credential");
});
test("E402 blocked browser storage never throws or authorizes a session", () => {
 const s={getItem(){throw new Error("blocked");},setItem(){throw new Error("blocked");},removeItem(){throw new Error("blocked");}};
 assert.equal(readClientLocation("",s),null);assert.doesNotThrow(()=>saveClientLocation("",{screen:"discovery"},s));assert.doesNotThrow(()=>saveClientLocation("",null,s));
 assert.equal(readClientLocation("",null),null);
});
