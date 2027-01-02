import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {PUBLIC_CLIENT_ORIGIN, publicClientLink} from "../src/lib/public-client-links";

test("ordinary and repeat invitations use the public HTTPS domain",()=>{
  assert.equal(publicClientLink("/i/synthetic_404-test"),"https://imprintstudio.duckdns.org/i/synthetic_404-test");
});
test("continuation invitations preserve their fragment without exposing it in a query",()=>{
  assert.equal(publicClientLink("/followup#synthetic_e404-test"),PUBLIC_CLIENT_ORIGIN+"/followup#synthetic_e404-test");
});
test("rejects arbitrary origins, protocol-relative paths, controls, traversal and extra parameters",()=>{
  for(const path of ["https://evil.invalid/i/a","//evil.invalid/i/a","/admin","/i/../admin","/i/x?redirect=evil","/i/x#y","/i/x\n","/followup#","/i/","/i/"+"a".repeat(81)])
    assert.throws(()=>publicClientLink(path),/Invalid client invitation path/);
});
test("both admin link surfaces use the shared builder rather than browser origin",()=>{
  for(const file of ["components/AdminApp.tsx","components/AdminContinuation.tsx"]){
    const text=readFileSync(file,"utf8");assert.ok(text.includes("publicClientLink("));assert.ok(!text.includes("window.location.origin"));
  }
});
