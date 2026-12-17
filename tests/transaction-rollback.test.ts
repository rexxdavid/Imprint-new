import test from "node:test";
import assert from "node:assert/strict";
import {sql,transaction} from "../src/lib/db";
test("accepted-turn transaction rolls back all writes after failure",async()=>{
 await sql("create temporary table if not exists discovery_transaction_probe (value text)");
 await assert.rejects(transaction(async()=>{await sql("insert into discovery_transaction_probe values ($1)",["first"]);await sql("insert into discovery_transaction_probe values ($1)",["second"]);throw new Error("synthetic failure");}),/synthetic failure/);
 assert.equal((await sql("select value from discovery_transaction_probe")).length,0);
 await transaction(async()=>{await sql("insert into discovery_transaction_probe values ($1)",["accepted"]);});
 assert.equal((await sql("select value from discovery_transaction_probe")).length,1);
 await sql("drop table discovery_transaction_probe");
});
