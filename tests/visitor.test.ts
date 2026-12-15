import assert from "node:assert/strict";
import test from "node:test";
import { sha256, visitorKey } from "../src/lib/http";

const url = "https://brand-discovery.apps.grok.bot/api/sessions";

test("a missing platform address is not a visitor bucket", () => {
  const first = visitorKey(new Request(url));
  const second = visitorKey(new Request(url, { headers: { "x-forwarded-for": "1.2.3.4", "x-vercel-forwarded-for": "5.6.7.8" } }));
  assert.equal(first.trusted, false);
  assert.equal(second.trusted, false);
  assert.equal(first.id, "none");
  assert.equal(second.id, "none");
});

test("a proxy-set client address stays stable", () => {
  const headers = { "x-real-ip": "203.0.113.9" };
  const first = visitorKey(new Request(url, { headers }));
  const second = visitorKey(new Request(url, { headers }));
  assert.equal(first.trusted, true);
  assert.equal(first.id, second.id);
  assert.equal(first.id, sha256("203.0.113.9"));
});

test("a visitor-supplied forwarded address is ignored", () => {
  const headers = {
    "x-forwarded-for": "203.0.113.9",
    "x-vercel-forwarded-for": "203.0.113.8",
    "x-envoy-external-address": "203.0.113.7",
  };
  const key = visitorKey(new Request(url, { headers }));
  assert.equal(key.trusted, false);
  assert.equal(key.id, "none");
});
