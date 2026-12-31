// Private, local worker journal. No production DB URL or credentials enter it.
// Node 24. The exclusive connection lock is released even on process death.
import {createHash} from "node:crypto";
import {lstatSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";
import {digestOf} from "../../src/lib/identity-engine/digest";
import type {JobIO} from "../../src/lib/studio-live/jobs";
import type {RunData} from "../../src/lib/studio-live/project";
import type {PriorPhotoReview} from "../../src/lib/studio-live/photography";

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
  let input:string|undefined,limit=0,finishing=false,reshooting=false,storyOnly=false,reviewOnly=false,reviewReady=false;
  let fitOnly=false,fitReady=false;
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
      if(fitOnly){
        if(!fitReady||operation!=="case:story-fit"||select("SELECT 1 FROM requests WHERE operation=?",operation))return false;
      }else if(reviewOnly){
        if(!reviewReady||operation!=="case:print-review"||
          select("SELECT 1 FROM requests WHERE operation=?",operation))return false;
      }else if(operation==="case:print-review")return false;
      else if(storyOnly){
        // Persist the two allowed exposures and the single evaluation in
        // order. An invalid, interrupted or completed call cannot be bought
        // a second time, even with a changed request digest.
        const allowed=["case:story:0","case:story:1","case:story-review"];
        const rows=db.prepare("SELECT operation,status FROM requests WHERE operation LIKE 'case:story%' ORDER BY rowid").all() as
          {operation:string;status:string}[];
        if(allowed[rows.length]!==operation||rows.some((r,i)=>r.operation!==allowed[i]||r.status!=="saved"))return false;
      }else if(operation.startsWith("case:story"))return false;
      else if(reshooting){
        // A separate version permits no more than two distinct replacement
        // exposures, followed by one complete review, even across restarts.
        const rows=db.prepare("SELECT operation,status FROM requests WHERE operation LIKE '%reshoot%'").all() as
          {operation:string;status:string}[];
        if(rows.some(r=>r.operation===operation||r.status!=="saved"||r.operation==="case:reshoot-review"))return false;
        if(operation==="case:reshoot-review"){
          if(rows.length<1||rows.length>2)return false;
        }else if(!/^case:photo:[0-4]:reshoot$/.test(operation)||rows.length>=2)return false;
      }else if(operation.includes("reshoot"))return false;
      else if(finishing){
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
    // Use the journal's exclusive connection, never a snapshot or a second ledger.
    summary(){
      const rows=db.prepare("SELECT operation,status,cost_usd FROM requests ORDER BY rowid").all() as
        {operation:string;status:string;cost_usd:number|null}[];
      return rows.map(({operation,status,cost_usd})=>({operation,status,cost_usd}));
    },
    // Explicit local reconciliation only. Count an interrupted dispatch
    // against the cap forever. Its exact request cannot be sent again.
    countLost(key:string){
      check(!input&&/^[a-f0-9]{64}$/.test(key));
      check(db.prepare("UPDATE requests SET status='spent-unknown' WHERE digest=? AND status='reserved' AND output IS NULL")
        .run(key).changes===1);
    },
    resume(binding:string,maxCalls:number,initial:RunData,mode:boolean|"reshoot"|"story"|"review"|"offline"|"fit"=false):RunData{
      // One research pass, direction, five shots, five possible corrections,
      // two inspections, and at most one reconciled interrupted dispatch.
      const cap=mode==="fit"?29:mode==="review"||mode==="story"?28:mode==="reshoot"?24:mode?21:15;
      check(binding&&!input&&Number.isSafeInteger(maxCalls)&&
        (mode==="offline"?maxCalls===0:maxCalls>=1&&maxCalls<=cap));
      const row=select("SELECT binding,payload FROM jobs ORDER BY id DESC LIMIT 1");
      check(!mode||row);
      if(pending())throw Error("studio_outcome_uncertain");
      if(row)check(row.binding===binding&&typeof row.payload==="string");
      const saved:RunData=row?JSON.parse(String(row.payload)):initial;
      if(saved.photography?.reshoot){
        const prior=select("SELECT payload FROM jobs WHERE binding=? AND json_type(payload,'$.photography.reshoot') IS NULL ORDER BY id DESC LIMIT 1",binding);
        check(typeof prior?.payload==="string"&&digestOf(JSON.parse(prior.payload))===saved.photography.reshoot.parent);
      }
      input=binding;limit=maxCalls;finishing=mode===true;reshooting=mode==="reshoot";storyOnly=mode==="story";
      reviewOnly=mode==="review";
      fitOnly=mode==="fit";
      if(!row){persist(initial);return initial;}
      return saved;
    },
    async sceneSource(data:RunData,textModel:string):Promise<unknown>{
      const latest=select("SELECT payload FROM jobs WHERE binding=? ORDER BY id DESC LIMIT 1",input!);
      check(fitOnly&&typeof latest?.payload==="string"&&digestOf(JSON.parse(latest.payload))===digestOf(data));
      check(!data.features?.inspection&&data.features?.photos.length===2&&data.edition?.binding);
      const rows=db.prepare("SELECT operation,status,usage,output FROM requests WHERE operation LIKE 'case:story%' ORDER BY rowid")
        .all() as {operation:string;status:string;usage:string;output:string}[];
      check(rows.length===3&&rows.every((r,i)=>r.status==="saved"&&r.output&&
        r.operation===["case:story:0","case:story:1","case:story-review"][i]));
      const usage=JSON.parse(rows[2].usage);
      check(usage.model===textModel&&usage.requestId&&usage.outputTokens>0);
      const outputs=data.features.photos.map(a=>a.digest);
      check(outputs.every((d,i)=>d===rows[i].output));
      const digest=rows[2].output;
      const prior=JSON.parse(Buffer.from(await io.read({id:digest,digest})).toString());
      const {requireSceneReview}=await import("../../src/lib/studio-live/story-shoot");
      requireSceneReview(prior,data.edition.binding,outputs);
      fitReady=true;
      return prior;
    },
    async reviewSource(data:RunData,textModel:string):Promise<PriorPhotoReview>{
      check(reviewOnly&&data.photography?.reshoot&&data.media?.length===5&&!data.photography.printReview);
      const latest=select("SELECT payload FROM jobs WHERE binding=? ORDER BY id DESC LIMIT 1",input!);
      check(typeof latest?.payload==="string"&&digestOf(JSON.parse(latest.payload))===digestOf(data));
      const rows=db.prepare("SELECT digest,operation,status,usage,output FROM requests WHERE operation LIKE '%reshoot%' ORDER BY rowid")
        .all() as {digest:string;operation:string;status:string;usage:string;output:string|null}[];
      check(rows.length===3);
      const [first,second,review]=rows;
      check(first.operation!==second.operation&&review.operation==="case:reshoot-review");
      for(const row of [first,second]){
        const index=/^case:photo:([0-4]):reshoot$/.exec(row.operation)?.[1];
        check(index!==undefined&&row.status==="saved"&&row.output===data.media[Number(index)].digest);
      }
      for(const ref of data.media){
        check(select("SELECT 1 FROM requests WHERE status='saved' AND operation LIKE 'case:photo:%' AND output=?",ref.digest));
        await io.read(ref);
      }
      const usage=JSON.parse(review.usage);
      check(usage.model===textModel&&usage.requestId&&usage.outputTokens>0);
      const prior=data.photography.inspection;
      if(review.status==="invalid"){
        check(!prior&&!review.output);
        reviewReady=true;
        return {request:review.digest,status:"invalid"};
      }
      check(review.status==="saved"&&review.output&&prior);
      const bytes=await io.read({id:review.output,digest:review.output});
      const load=(b:Uint8Array)=>digestOf(JSON.parse(Buffer.from(b).toString("utf8")));
      check(load(bytes)===load(await io.read(prior)));
      reviewReady=true;
      return {request:review.digest,status:"saved",prior};
    },
    async hasOutput(digest:string){
      return !!db.prepare("SELECT 1 FROM requests WHERE status='saved' AND output=?").get(digest);
    }
  };
}
