import assert from "node:assert/strict";
import test from "node:test";
import {randomBytes} from "node:crypto";
import {GET,POST,DELETE} from "../app/api/[...path]/route";
import {resetLocalDbForTests,sql} from "../src/lib/db";

const host="https://imprintstudio.duckdns.org";
async function call(method:"GET"|"POST"|"DELETE",path:string,body?:unknown,cookie="",site="same-origin",trusted=true){
  const req=new Request(host+"/api/"+path,{method,headers:{"content-type":"application/json","sec-fetch-site":site,...(trusted?{"x-real-ip":"203.0.113.44"}:{}),...(cookie?{cookie}:{})},...(method!=="GET"?{body:JSON.stringify(body??{})}:{})});
  return (method==="GET"?GET:method==="POST"?POST:DELETE)(req,{params:Promise.resolve({path:path.split("/")})});
}
test("public admin keeps protected reads, writes and downloads behind authentication",async()=>{
  await resetLocalDbForTests();process.env.IMPRINT_ADMIN_KEY=randomBytes(32).toString("hex");
  for(const path of ["admin/sessions","admin/links","admin/config","admin/diagnostic","admin/files/synthetic","admin/sessions/synthetic","admin/sessions/synthetic/export"]){
    const r=await call("GET",path);assert.equal(r.status,401,path);assert.equal(r.headers.get("cache-control"),"no-store");assert.deepEqual(await r.json(),{error:"Sign in required."});
  }
  assert.equal((await call("POST","admin/links",{label:"unauthorized"})).status,401);
  assert.equal((await call("DELETE","admin/sessions/synthetic")).status,401);
  assert.equal((await call("GET","admin/sessions",undefined,"imprint_admin=tampered.signature")).status,401);
});
test("login rejects cross-site and untrusted origins before creating a session",async()=>{
  await resetLocalDbForTests();process.env.IMPRINT_ADMIN_KEY=randomBytes(32).toString("hex");
  assert.equal((await call("POST","admin/login",{key:process.env.IMPRINT_ADMIN_KEY},"","cross-site")).status,403);
  assert.equal((await call("POST","admin/login",{key:process.env.IMPRINT_ADMIN_KEY},"","same-origin",false)).status,403);
  assert.equal((await sql<{count:string}>("select count(*)::text as count from admin_sessions"))[0].count,"0");
});
test("successful login uses signed secure cookies, grants only authenticated access and logout revokes it",async()=>{
  await resetLocalDbForTests();process.env.IMPRINT_ADMIN_KEY=randomBytes(32).toString("hex");
  assert.equal((await call("POST","admin/login",{key:"wrong"})).status,401);
  const login=await call("POST","admin/login",{key:process.env.IMPRINT_ADMIN_KEY});assert.equal(login.status,200);
  const cookie=login.headers.get("set-cookie")!;for(const value of ["Secure","HttpOnly","SameSite=Strict","Max-Age=43200"])assert.ok(cookie.includes(value));
  const token=cookie.split(";")[0];assert.equal((await call("GET","admin/sessions",undefined,token)).status,200);
  assert.equal((await call("POST","admin/links",{label:"CSRF blocked"},token,"cross-site")).status,403);
  assert.equal((await call("POST","admin/logout",{},token)).status,200);
  assert.equal((await call("GET","admin/sessions",undefined,token)).status,401);
});
test("weak or missing admin keys fail closed and repeated wrong attempts are throttled",async()=>{
  await resetLocalDbForTests();process.env.IMPRINT_ADMIN_KEY="too-short";
  assert.equal((await call("POST","admin/login",{key:"too-short"})).status,503);
  process.env.IMPRINT_ADMIN_KEY=randomBytes(32).toString("hex");
  for(let i=0;i<10;i++)assert.equal((await call("POST","admin/login",{key:"wrong"})).status,401);
  assert.equal((await call("POST","admin/login",{key:"wrong"})).status,429);
});
