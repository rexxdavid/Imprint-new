import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {clientLogoAccess,logoResearchRequest} from "../src/lib/identity-engine/client-logo-access";

const project={brief:{name:"Folio"},sources:[],sourceRevision:"a".repeat(64)};
const archiveScope="b".repeat(64);

test("The logo brief keeps the server providerScope and the research request sends it",()=>{
  const access=clientLogoAccess({project,ready:true,message:"",archiveScope,providerScope:"ai:openai:r0",providerLabel:"OpenAI",testing:true},"token");
  assert.equal(access.providerScope,"ai:openai:r0");
  assert.equal(access.providerLabel,"OpenAI");
  assert.equal(access.testing,true);
  assert.equal(logoResearchRequest(access,undefined),"ai:openai:r0");
  const source=readFileSync(new URL("../components/identity/ClientLogo.tsx",import.meta.url),"utf8");
  assert.match(source,/clientLogoAccess\(payload,credential\)/);
  const lab=readFileSync(new URL("../components/identity/PaidLogoLab.tsx",import.meta.url),"utf8");
  assert.match(lab,/providerScope:logoResearchRequest\(client,access\?\?undefined\)/);
});

test("Naming, Core and Studio do not take a browser providerScope",()=>{
  for(const file of ["../src/lib/naming-api.ts","../src/lib/studio-live/service.ts","../components/naming/NamingStudio.tsx","../components/studio-live/StudioJourney.tsx"]){
    const source=readFileSync(new URL(file,import.meta.url),"utf8");
    assert.doesNotMatch(source,/providerScope/);
  }
});
