import assert from "node:assert/strict";
import test from "node:test";
import {GET,POST} from "../app/api/admin/ai-settings/route";
import {loginAdmin,signAdminSession} from "../src/lib/auth";
import {defaultAISettings} from "../src/lib/ai-settings";
import {resetLocalDbForTests} from "../src/lib/db";
const host="https://imprint.studio";
function req(method:string,cookie="",body?:unknown,site="same-origin"){return new Request(host+"/api/admin/ai-settings",{method,headers:{cookie,"sec-fetch-site":site,"content-type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});}
test("AI settings require a live admin session and same-origin writes",async()=>{
 await resetLocalDbForTests();process.env.IMPRINT_ADMIN_KEY="local-admin-settings-test-key-very-long";
 assert.equal((await GET(req("GET"))).status,401);
 assert.equal((await POST(req("POST","",{}))).status,401);
 const login=await loginAdmin(process.env.IMPRINT_ADMIN_KEY);assert.ok(login.ok);if(!login.ok)return;
 const cookie="imprint_admin="+encodeURIComponent(signAdminSession(login.token));
 const snapshot=await (await GET(req("GET",cookie))).json();assert.equal(snapshot.settings.activeProvider,"openai");
 const payload={revision:0,activeProvider:"openrouter",models:defaultAISettings().models};
 assert.equal((await POST(req("POST",cookie,payload,"cross-site"))).status,403);
 assert.equal((await POST(req("POST",cookie,payload))).status,200);
 assert.equal((await POST(req("POST",cookie,payload))).status,409);
 const after=await (await GET(req("GET",cookie))).json();
 assert.equal(after.settings.activeProvider,"openrouter");assert.equal(after.audit.length,1);
 assert.match(after.audit[0].actor,/^admin-session:[a-f0-9]{32}$/);
 assert.ok(after.audit[0].changedAt);assert.ok(!JSON.stringify(after).includes(login.token));
});
