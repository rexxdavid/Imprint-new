import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveDatabaseConfig } from "../src/lib/database-config.mjs";

test("accepts Neon integration aliases without copying secrets", () => {
  assert.deepEqual(resolveDatabaseConfig({ IMPRINT_DATABASE_URL: " pooled ", IMPRINT_DATABASE_URL_UNPOOLED: " direct " }), {runtimeUrl:"pooled", migrationUrl:"direct"});
});
test("retains explicit canonical configuration", () => {
  assert.deepEqual(resolveDatabaseConfig({DATABASE_URL:"pool", DATABASE_URL_UNPOOLED:"direct"}), {runtimeUrl:"pool",migrationUrl:"direct"});
});
test("rejects conflicting runtime aliases without exposing values", () => {
  assert.throws(() => resolveDatabaseConfig({DATABASE_URL:"secret-a",IMPRINT_DATABASE_URL:"secret-b"}), {message:"Conflicting database URL aliases; configure only the intended database"});
});
test("rejects conflicting direct aliases when both runtime aliases match", () => {
  assert.throws(() => resolveDatabaseConfig({DATABASE_URL:"pool",IMPRINT_DATABASE_URL:"pool",DATABASE_URL_UNPOOLED:"one",IMPRINT_DATABASE_URL_UNPOOLED:"two"}), /Conflicting direct/);
});
test("allows matching aliases and their explicit direct connection", () => {
  assert.deepEqual(resolveDatabaseConfig({DATABASE_URL:"pool",IMPRINT_DATABASE_URL:"pool",IMPRINT_DATABASE_URL_UNPOOLED:"direct"}), {runtimeUrl:"pool",migrationUrl:"direct"});
});
test("never crosses connection namespaces or silently substitutes a pooler for migrations", () => {
  assert.deepEqual(resolveDatabaseConfig({DATABASE_URL:"pool",IMPRINT_DATABASE_URL_UNPOOLED:"unrelated"}), {runtimeUrl:"pool",migrationUrl:""});
  assert.deepEqual(resolveDatabaseConfig({IMPRINT_DATABASE_URL:"pool",DATABASE_URL_UNPOOLED:"unrelated"}), {runtimeUrl:"pool",migrationUrl:""});
});
test("missing or whitespace-only runtime credentials remain unconfigured", () => {
  assert.deepEqual(resolveDatabaseConfig({IMPRINT_DATABASE_URL:" ",IMPRINT_DATABASE_URL_UNPOOLED:"direct"}), {runtimeUrl:"",migrationUrl:""});
});
