// Private, local worker journal. No production DB URL or credentials enter it.
// Node 24. The exclusive connection lock is released even on process death.
import {createHash} from "node:crypto";
import {lstatSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";
import type {JobIO} from "../../src/lib/studio-live/jobs";
import type {RunData} from "../../src/lib/studio-live/project";

export const sha=(b:Uint8Array|string)=>createHash("sha256").update(b).digest("hex");
function check(ok:unknown):asserts ok {if(!ok)throw Error("studio_journal_mismatch");}

export function privateFolder(directory:string){
  mkdirSync(directory,{recursive:true,mode:0o700});
  const info=lstatSync(directory);
  check(info.isDirectory()&&!(info.mode&0o077)&&info.uid===process.getuid?.());
}

export function openJournal(directory:string){
  privateFolder(directory);
  const db=new DatabaseSync(join(directory,"run.sqlite"));
  try{
    db.exec("PRAGMA locking_mode=EXCLUSIVE; PRAGMA synchronous=FULL; BEGIN EXCLUSIVE;"+
      "CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY,binding TEXT,payload TEXT);"+
      "CREATE TABLE IF NOT EXISTS blobs(digest TEXT PRIMARY KEY, kind TEXT, body BLOB);"+
      "CREATE TABLE IF NOT EXISTS requests(digest TEXT PRIMARY KEY, operation TEXT,status TEXT,"+
      "usage TEXT,cost_usd REAL,output TEXT,started TEXT DEFAULT CURRENT_TIMESTAMP); COMMIT;");
  }catch(error){db.close();throw error;}
  function select(sql:string,...args:string[]){
    return db.prepare(sql).get(...args) as Record<string,unknown>|undefined;
  }
  function transaction<T>(fn:()=>T){
    db.exec("BEGIN IMMEDIATE");
    try{const result=fn();db.exec("COMMIT");return result;}
    catch(error){db.exec("ROLLBACK");throw error;}
  }
  function pending(){
    return !!db.prepare("SELECT 1 FROM requests WHERE status NOT IN ('saved','invalid','spent-unknown')").get();
  }
  let input:string|undefined,limit=0,finishing=false;
  const io:JobIO={
    async read({digest,id}){
      const row=select("SELECT body FROM blobs WHERE digest=?",digest);
      check(id===digest&&row?.body instanceof Uint8Array&&sha(row.body)===digest);
      return row.body;
    },
    async save(kind,bytes,key){
      const digest=sha(bytes);
      return transaction(()=>{
        db.prepare("INSERT OR IGNORE INTO blobs VALUES (?,?,?)").run(digest,kind,bytes);
        // Store the output and binding in the same transaction. A crash before
        // receipt confirmation must not schedule this provider request again.
        if(key)check(db.prepare("UPDATE requests SET status='saved',output=? WHERE digest=? AND status='validated'")
          .run(digest,key).changes===1);
        return {id:digest,digest};
      });
    },
    async reserve(operation,key){
      check(input&&key&&/^[a-f0-9]{64}$/.test(key));
      if(pending())throw Error("studio_outcome_uncertain");
      if(finishing){
        // An operator can authorize one targeted edit per frame and one
        // independent set check. Never repeat a paid edit after a restart.
        if(!/^case:(?:photo:[0-4]:retouch|retouch-review)$/.test(operation)||
          select("SELECT 1 FROM requests WHERE operation=?",operation))return false;
      }else if(operation.includes("retouch"))return false;
      const row=select("SELECT COUNT(*) AS calls FROM requests");
      if(Number(row?.calls)>=limit)return false;
      // A new repair has a different request key. Replaying the same bad
      // reply or an ambiguous call is not a budget reset.
      return db.prepare("INSERT OR IGNORE INTO requests(digest,operation,status) VALUES(?,?,'reserved')")
        .run(key,operation).changes===1;
    },
    async received(key,status,usage,cost){
      check(db.prepare("UPDATE requests SET status=?,usage=?,cost_usd=? WHERE digest=? AND status='reserved'")
        .run(status,JSON.stringify(usage),cost??null,key).changes===1);
    },
    receipts:{
      async recall(key){
        const row=select("SELECT output FROM requests WHERE digest=? AND status='saved'",key);
        if(!row)return;
        const digest=row.output;
        check(typeof digest==="string");
        return {id:digest,digest};
      },
      async remember(key,asset){
        const receipt=await io.receipts!.recall(key);
        check(receipt?.digest===asset.digest);
      }
    }
  };
  function persist(payload:RunData){
    check(input&&!pending());
    db.prepare("INSERT INTO jobs(binding,payload) VALUES (?,?)").run(input,JSON.stringify(payload));
  }
  return {io,persist,close:()=>db.close(),
    // Explicit local reconciliation only. Count an interrupted dispatch
    // against the cap forever. Its exact request cannot be sent again.
    countLost(key:string){
      check(!input&&/^[a-f0-9]{64}$/.test(key));
      check(db.prepare("UPDATE requests SET status='spent-unknown' WHERE digest=? AND status='reserved' AND output IS NULL")
        .run(key).changes===1);
    },
    resume(binding:string,maxCalls:number,initial:RunData,retouchOnly=false):RunData{
      // One research pass, direction, five shots, five possible corrections,
      // two inspections, and at most one reconciled interrupted dispatch.
      check(binding&&!input&&Number.isSafeInteger(maxCalls)&&maxCalls>=1&&maxCalls<=(retouchOnly?21:15));
      const row=select("SELECT binding,payload FROM jobs ORDER BY id DESC LIMIT 1");
      check(!retouchOnly||row);
      if(pending())throw Error("studio_outcome_uncertain");
      if(row)check(row.binding===binding&&typeof row.payload==="string");
      input=binding;limit=maxCalls;finishing=retouchOnly;
      if(!row){persist(initial);return initial;}
      return JSON.parse(String(row.payload));
    },
    async hasOutput(digest:string){
      return !!db.prepare("SELECT 1 FROM requests WHERE status='saved' AND output=?").get(digest);
    }
  };
}
