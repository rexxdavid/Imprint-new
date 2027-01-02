import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { GET, POST } from "../app/api/[...path]/route";
import { resetLocalDbForTests, sql } from "../src/lib/db";
import {mockProviderSettings} from "./provider-fixture";

test("isolated discovery API: resume, session isolation, review save/readback, exports and admin access", async () => {
  await resetLocalDbForTests();
  const key = randomBytes(32).toString("hex");
  process.env.IMPRINT_ADMIN_KEY = key;
  const origin = "https://imprint-test.invalid";
  async function call(method: "GET" | "POST", path: string, body?: unknown, cookie = "", sameOrigin = true) {
    const request = new Request(origin + "/api/" + path, {
      method,
      headers: {
        "content-type": "application/json",
        "sec-fetch-site": sameOrigin ? "same-origin" : "cross-site",
        "x-real-ip": "203.0.113.42",
        ...(cookie ? { cookie } : {}),
      },
      ...(method === "POST" ? { body: JSON.stringify(body ?? {}) } : {}),
    });
    const ctx = { params: Promise.resolve({ path: path.split("?")[0].split("/") }) };
    const response = await (method === "POST" ? POST : GET)(request, ctx);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response;
  }
  function cookieOf(response: Response) {
    const value = response.headers.get("set-cookie");
    assert.ok(value);
    assert.match(value, /HttpOnly/);
    assert.match(value, /Secure/);
    return value.split(";")[0];
  }
  assert.equal((await call("POST","sessions",{name:"Blocked cross-origin"},"",false)).status,403);
  assert.equal((await call("GET","sessions/current")).status,401);
  assert.equal((await call("GET","admin/sessions")).status,401);
  const start = await call("POST","sessions",{name:"IMPRINT QA API ONLY", mode:"write"});
  assert.equal(start.status,200);
  const resume = cookieOf(start);
  const created = await start.json();
  const id = created.view.id as string;
  const status = await call("POST","sessions/current/status",{status:{startingFromScratch:true},continue:true},resume);
  assert.equal(status.status,200);
  const first = await call("POST","sessions/current/answers",{text:"A small fictional footwear business.",source:"typed"},resume);
  assert.equal(first.status,200);
  const resumed = await (await call("GET","sessions/current",undefined,resume)).json();
  assert.equal(resumed.view.id,id);
  assert.match(resumed.view.history[0].answer,/fictional footwear/);
  const other = await call("POST","sessions",{name:"IMPRINT QA ISOLATION",mode:"write"});
  const otherCookie = cookieOf(other);
  const identityAssets = [{key:"colours",exists:true,disposition:"keep",detail:"#123456, #AABBCC"},{key:"typography",exists:true,disposition:"keep",detail:"Primary: Example Foundry Custom 27\nBody: Georgia"},{key:"logo",exists:true,disposition:"keep",detail:""}];
  const identitySave = await call("POST","sessions/current/status",{status:{startingFromScratch:false,assets:identityAssets},continue:false},otherCookie);
  assert.equal(identitySave.status,200);
  const logoFixture = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X1ZkAAAAASUVORK5CYII=";
  const upload = await call("POST","sessions/current/files",{kind:"asset",assetKey:"logo",filename:"synthetic-logo.png",mime:"image/png",data:logoFixture},otherCookie);
  assert.equal(upload.status,200);
  const uploaded = await upload.json();
  assert.equal(uploaded.view.files[0].filename,"synthetic-logo.png");
  const logoId = uploaded.view.files[0].id;
  assert.equal((await call("GET","admin/files/"+logoId)).status,401);
  const otherData = await (await call("GET","sessions/current",undefined,otherCookie)).json();
  assert.notEqual(otherData.view.id,id);
  assert.equal(otherData.view.brandStatus.assets.find((a:{key:string})=>a.key==="colours").detail,"#123456, #AABBCC");
  assert.equal(otherData.view.brandStatus.assets.find((a:{key:string})=>a.key==="typography").detail,"Primary: Example Foundry Custom 27\nBody: Georgia");
  assert.equal(otherData.view.files[0].id,logoId);
  const originalSession = await (await call("GET","sessions/current",undefined,resume)).json();
  assert.equal(originalSession.view.files.length,0);
  assert.equal((await call("GET","sessions/current/review",undefined,otherCookie)).status,409);
  // Complete only this synthetic fixture in the isolated PGlite database.
  // No claim that this fixture tests every interactive question transition.
  for (let q=2;q<=20;q++) if(q!==10) await sql("insert into answers(id,session_id,question_id,sub_key,answer,source) values($1,$2,$3,$4,$5,$6)",[id+"-"+q,id,q,"","This is a sufficiently detailed fictional answer for question "+q+".","typed"]);
  for(const [part,value] of [["price","Mid-range"],["channel","Website"]]) await sql("insert into answers(id,session_id,question_id,sub_key,answer,source) values($1,$2,$3,$4,$5,$6)",[id+"-10-"+part,id,10,part,value,"typed"]);
  await sql("update sessions set creative_freedom=$2,phase='review' where id=$1",[id,"Surprise me"]);
  const reviewResponse = await call("GET","sessions/current/review",undefined,resume);
  assert.equal(reviewResponse.status,200);
  const { review } = await reviewResponse.json();
  assert.ok(review.items.length>0);
  const original = review.items[0].original;
  const corrected = "Exact revised fictional wording.\nAge range 25–40.";
  const items = review.items.map((item: {key:string}) => item.key===review.items[0].key ? {...item,reviewed:corrected,status:"confirmed"} : item);
  const saved = await call("POST","sessions/current/review",{evidenceHash:review.evidenceHash,items},resume);
  assert.equal(saved.status,200);
  const fresh = await (await call("GET","sessions/current/review",undefined,resume)).json();
  assert.equal(fresh.review.items[0].reviewed,corrected);
  assert.equal(fresh.review.items[0].original,original);
  assert.equal(fresh.review.items[0].status,"confirmed");
  assert.equal((await call("POST","sessions/current/review",{evidenceHash:"stale",items},resume)).status,409);
  const exported = await (await call("GET","sessions/current/export",undefined,resume)).json();
  assert.equal(exported.record.review_draft.items[0].reviewed,corrected);
  assert.equal(exported.record.raw_answers[0].answer,original);
  assert.ok(exported.text.includes(corrected));
  assert.equal((await call("GET","admin/sessions/"+id)).status,401);
  assert.equal((await call("POST","admin/login",{key:"wrong"})).status,401);
  const login = await call("POST","admin/login",{key});
  assert.equal(login.status,200);
  const admin = cookieOf(login);
  // Readiness follows the admin-selected recipient, never an unused key or Gemini.
  // These fixtures are set only after interview extraction and restored before returning.
  const providerVars = ["OPENAI_API_KEY", "IMPRINT_AVA_CLIENT_KEY", "IMPRINT_LLM_API_KEY", "IMPRINT_GEMINI_API_KEY", "IMPRINT_OPENROUTER_API_KEY"] as const;
  const previous = providerVars.map(name => process.env[name]);
  try {
    for (const name of providerVars) delete process.env[name];
    const readConfig = async () => {
      const response = await call("GET","admin/config",undefined,admin);
      assert.equal(response.status,200);
      return response.json();
    };
    assert.deepEqual(await readConfig(),{llm:false,adminConfigured:true});
    process.env.IMPRINT_GEMINI_API_KEY = "isolated-test-placeholder";
    process.env.IMPRINT_OPENROUTER_API_KEY = "isolated-test-placeholder";
    assert.deepEqual(await readConfig(),{llm:false,adminConfigured:true});
    process.env.OPENAI_API_KEY = "isolated-test-placeholder";
    assert.deepEqual(await readConfig(),{llm:true,adminConfigured:true});
    await mockProviderSettings("openrouter",false);
    delete process.env.IMPRINT_OPENROUTER_API_KEY;
    assert.deepEqual(await readConfig(),{llm:false,adminConfigured:true});
    process.env.IMPRINT_AVA_CLIENT_KEY = "isolated-test-placeholder";
    assert.deepEqual(await readConfig(),{llm:true,adminConfigured:true});
    await mockProviderSettings("openai",false);
    assert.equal((await call("GET","admin/config")).status,401);
  } finally {
    providerVars.forEach((name,index) => {
      if (previous[index] === undefined) delete process.env[name];
      else process.env[name] = previous[index];
    });
  }
  const otherAdmin = await (await call("GET","admin/sessions/"+otherData.view.id,undefined,admin)).json();
  assert.equal(otherAdmin.record.brand_status.assets.find((a:{key:string})=>a.key==="colours").detail,"#123456, #AABBCC");
  assert.equal(otherAdmin.record.brand_status.assets.find((a:{key:string})=>a.key==="typography").detail,"Primary: Example Foundry Custom 27\nBody: Georgia");
  assert.equal(otherAdmin.files[0].id,logoId);
  // File endpoint returns attachment bytes, unlike the JSON helper responses.
  const attachment=await call("GET","admin/files/"+logoId,undefined,admin);
  assert.equal(attachment.status,200);
  assert.match(attachment.headers.get("content-disposition")||"",/attachment/);
  assert.equal(Buffer.from(await attachment.arrayBuffer()).toString("base64"),logoFixture);
  const listing = await (await call("GET","admin/sessions",undefined,admin)).json();
  assert.ok(listing.sessions.some((session: {id:string})=>session.id===id));
  const adminJson = await (await call("GET","admin/sessions/"+id+"/export",undefined,admin)).json();
  assert.equal(adminJson.review_draft.items[0].reviewed,corrected);
  const adminText = await (await call("GET","admin/sessions/"+id+"/export?format=txt",undefined,admin)).text();
  assert.ok(adminText.includes(corrected));
  assert.ok(adminText.includes(original));
  // Invitations are consumed exactly once, including simultaneous start requests.
  const beforeLinks = await (await call("GET","admin/sessions",undefined,admin)).json();
  const invitation = await (await call("POST","admin/links",{label:"QA single-use invitation"},admin)).json();
  assert.equal(invitation.link.label,"QA single-use invitation");
  const afterLink = await (await call("GET","admin/sessions",undefined,admin)).json();
  assert.equal(afterLink.sessions.length,beforeLinks.sessions.length);
  const starts = await Promise.all([
    call("POST","sessions",{linkCode:invitation.link.code,mode:"write",name:"QA A"}),
    call("POST","sessions",{linkCode:invitation.link.code,mode:"voice",name:"QA B"})
  ]);
  assert.deepEqual(starts.map(r=>r.status).sort(),[200,409]);
  const winner=starts.find(r=>r.status===200)!;
  const loser=starts.find(r=>r.status===409)!;
  assert.equal(loser.headers.get("set-cookie"),null);
  const winnerCookie=cookieOf(winner), firstInvite=await winner.json();
  assert.equal(firstInvite.view.linkLabel,"QA single-use invitation");
  assert.equal((await call("POST","sessions",{linkCode:invitation.link.code,mode:"write"},winnerCookie)).status,409);
  assert.equal((await call("POST","sessions",{linkCode:"not-a-real-code",mode:"write"})).status,409);
  const named = await (await call("GET","admin/sessions",undefined,admin)).json();
  assert.equal(named.sessions.filter((row:{linkLabel:string})=>row.linkLabel==="QA single-use invitation").length,1);
  const resumeInvite=await (await call("GET","sessions/current",undefined,winnerCookie)).json();
  assert.equal(resumeInvite.view.id,firstInvite.view.id);
  const {deleteSession}=await import("../src/lib/sessions");
  assert.equal(await deleteSession(firstInvite.view.id),true);
  assert.equal((await call("POST","sessions",{linkCode:invitation.link.code,mode:"write"})).status,409);
  assert.equal((await call("POST","admin/logout",{},admin)).status,200);
  assert.equal((await call("GET","admin/sessions",undefined,admin)).status,401);
  await resetLocalDbForTests();
});
