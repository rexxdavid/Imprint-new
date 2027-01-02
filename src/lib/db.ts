import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { AsyncLocalStorage } from "node:async_hooks";

import { resolveDatabaseConfig } from "./database-config.mjs";

const { runtimeUrl: databaseUrl } = resolveDatabaseConfig();
const published = Boolean(process.env.CURSOR_APP_ID?.trim() || process.env.VERCEL === "1" || process.env.IMPRINT_REQUIRE_DATABASE === "1");
const cache = globalThis as unknown as { dbPool?: pg.Pool; dbLocal?: Promise<PGlite> };

type QueryExecutor = <T>(text:string,params:unknown[])=>Promise<T[]>;
const activeTransaction = new AsyncLocalStorage<QueryExecutor>();

export async function transaction<T>(work:()=>Promise<T>):Promise<T>{
 if(activeTransaction.getStore())return work();
 if(databaseUrl!==""){
  cache.dbPool ??= new pg.Pool({connectionString:databaseUrl,max:5});
  const client=await cache.dbPool.connect();
  try{await client.query("begin");const result=await activeTransaction.run(async <R>(text:string,params:unknown[]) => (await client.query(text,params)).rows as R[],work);await client.query("commit");return result;}
  catch(error){await client.query("rollback");throw error;}finally{client.release();}
 }
 const building=process.env.npm_lifecycle_event==="build"||process.env.NEXT_PHASE==="phase-production-build";
 if(published&&!building)throw new Error("Persistent database required");
 cache.dbLocal??=startLocal().catch((error:unknown)=>{cache.dbLocal=undefined;throw error;});
 return (await cache.dbLocal).transaction(tx=>activeTransaction.run(async <R>(text:string,params:unknown[]) => (await tx.query<R>(text,params)).rows,work));
}

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const executor=activeTransaction.getStore();
  if(executor)return executor<T>(text,params);
  if (databaseUrl !== "") {
    cache.dbPool ??= new pg.Pool({ connectionString: databaseUrl, max: 5 });
    return (await cache.dbPool.query(text, params)).rows as T[];
  }
  const building =
    process.env.npm_lifecycle_event === "build" || process.env.NEXT_PHASE === "phase-production-build";
  if (published && !building) {
    throw new Error("DATABASE_URL or IMPRINT_DATABASE_URL is required in hosted environments; configure a dedicated persistent database");
  }
  cache.dbLocal ??= startLocal().catch((error: unknown) => {
    cache.dbLocal = undefined;
    throw error;
  });
  return (await (await cache.dbLocal).query<T>(text, params)).rows;
}

async function startLocal(): Promise<PGlite> {
  const db = new PGlite(process.env.NODE_ENV === "production" ? undefined : ".pglite");
  try {
    await db.exec("create table if not exists schema_migrations (name text primary key)");
    const done = new Set(
      (await db.query<{ name: string }>("select name from schema_migrations")).rows.map((r) => r.name),
    );
    const files = (await readdir("migrations").catch(() => [])).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files.filter((f) => !done.has(f))) {
      const migration = await readFile(`migrations/${file}`, "utf8");
      await db.transaction(async (tx) => {
        await tx.exec(migration);
        await tx.query("insert into schema_migrations (name) values ($1)", [file]);
      });
    }
    return db;
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
}

export async function resetLocalDbForTests(): Promise<void> {
  if (published || databaseUrl !== "") throw new Error("refusing to reset a remote database");
  const pending = cache.dbLocal;
  cache.dbLocal = undefined;
  if (pending) {
    const db = await pending.catch(() => undefined);
    await db?.close().catch(() => undefined);
  }
}
