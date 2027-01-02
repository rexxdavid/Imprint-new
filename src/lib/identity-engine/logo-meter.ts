import {AsyncLocalStorage} from "node:async_hooks";
import { sql, transaction } from "../db";
import { sha256 } from "../http";
import { ensure } from "./logo-engine";

// The authenticated route binds its server decision to this one request.
// An admin operation on the same process never inherits a client exemption.
const logoScope=new AsyncLocalStorage<boolean>();
export const testingLogo=()=>logoScope.getStore()===true;
export function withLogoScope<T>(testing:boolean,work:()=>Promise<T>){
  return logoScope.run(testing,work);
}

// One shared trial outside client testing. This is not a daily, per-tab
// or per-login allowance. Store opaque event ids and integer cents only.
export const LOGO_TEST_CENTS = 1000;
const originalLimit = 500;
const prefix = "identity:paid-logo:1:";
const total = prefix+"budget";
const extension = prefix+"extension";
const hold = prefix+"hold:";
type Hold = {key:string; cents:number; testing?:boolean};

// Keep the original row, its historical spend, all holds, and the >500
// emergency stop intact. Store only the overflow in the existing limits table.
// Older binaries continue to see a full allowance as exhausted at 500.
async function spentCents(lock=false) {
  if(lock) {
    await sql("insert into request_limits(bucket,hits,window_start) values($1,0,now()) "+
      "on conflict(bucket) do nothing",[total]);
    // Lock before reading both buckets to see the last complete transaction.
    await sql("select hits from request_limits where bucket=$1 for update",[total]);
  }
  const rows=await sql<{bucket:string;hits:number}>(
    "select bucket,hits from request_limits where bucket in ($1,$2)",[total,extension]);
  const first=rows.find(r=>r.bucket===total)?.hits??0;
  const extra=rows.find(r=>r.bucket===extension)?.hits??0;
  if(first>originalLimit || first<0 || extra<0 || extra>LOGO_TEST_CENTS-originalLimit)
    return LOGO_TEST_CENTS+1;
  return first+extra;
}
async function writeSpent(cents:number) {
  ensure(Number.isSafeInteger(cents)&&cents>=0&&cents<=LOGO_TEST_CENTS,"Invalid cost.");
  await sql("update request_limits set hits=$2 where bucket=$1",[total,Math.min(cents,originalLimit)]);
  await sql("insert into request_limits(bucket,hits,window_start) values($1,$2,now()) "+
    "on conflict(bucket) do update set hits=excluded.hits",[extension,Math.max(0,cents-originalLimit)]);
}
export async function remainingLogoCents() {
  return Math.max(0,LOGO_TEST_CENTS-await spentCents());
}

export async function reserveLogoCall(input:{requestId:string; cents:number; run:string; action:"research"|"symbol"|"draw"|"refine"|"develop"; index?:number},testing=false,claimRetry?:()=>Promise<number>) {
  const {requestId,cents,run,action,index} = input;
  ensure(Number.isSafeInteger(cents) && cents>0 && cents<=LOGO_TEST_CENTS,"Invalid cost.");
  const key = hold+sha256(requestId);
  return transaction(async()=>{
    // PostgreSQL serializes all competing spends on this single row. Keep
    // the debit if a process exits after dispatch or a receipt is missing.
    const spent=testing?0:await spentCents(true);
    const existing=await sql("select hits from request_limits where bucket=$1",[key]);
    ensure(!existing.length,"This action was already requested. No new charge was made.","duplicate_request",409);
    ensure(spent+cents<=LOGO_TEST_CENTS,"The remaining test allowance is too small for this step.","budget_exhausted",402);
    if(!testing)await writeSpent(spent+cents);
    const once = async (bucket:string,amount:number) => {
      const inserted = await sql(
        "insert into request_limits(bucket,hits,window_start) values($1,$2,now()) on conflict(bucket) do nothing returning hits",
        [bucket,amount]);
      ensure(inserted.length,"This action was already requested. It will not be billed again.","duplicate_request",409);
    };
    await once(key,cents);
    // Preserve the old debit and direction lock. A confirmed replacement
    // consumes the failed attempt instead, atomically with the new debit.
    let attempt=1;
    if (claimRetry) attempt=await claimRetry();
    else if (action==="draw") await once(prefix+"draw:"+sha256(run+"."+index),1);
    else if (action==="develop") await once(prefix+"develop:"+sha256(run),1);
    if (!testing&&action==="refine") {
      const refinements = await sql(
        "insert into request_limits(bucket,hits,window_start) values($1,1,now()) " +
        "on conflict(bucket) do update set hits=request_limits.hits+1 where request_limits.hits<2 returning hits",
        [prefix+"refine:"+sha256(run)]);
      ensure(refinements.length,"Both redraws have been used for this test.","refinement_limit",409);
    }
    return {key,cents,testing,attempt};
  });
}

export async function unsettledLogoCents() {
  const [row]=await sql<{cents:number}>(
    "select coalesce(sum(hits),0)::int as cents from request_limits where bucket like $1 and hits>0",[hold+"%"]);
  return row.cents;
}

// Use only a validated provider receipt. A failure before dispatch costs zero.
// A missing/uncertain receipt is never passed to this function.
// Converting decimal digits first avoids debiting 8 cents for a 0.07 receipt.
export function receiptCents(usd:number,testing=false) {
  // request_limits.hits is a PostgreSQL signed integer. Never truncate a
  // receipt to the reservation or silently overflow its storage type.
  ensure(Number.isFinite(usd)&&usd>=0&&usd<=(testing?2_147_483_647:LOGO_TEST_CENTS)/100,"Missing provider receipt.","cost_unverified",502);
  const [coefficient,exp="0"]=String(usd).split("e");
  const [whole,fraction=""]=coefficient.split(".");
  const digits=BigInt(whole+fraction);
  const shift=Number(exp)+2-fraction.length;
  if(shift>=0)return Number(digits*10n**BigInt(shift));
  const divisor=10n**BigInt(-shift);
  return Number((digits+divisor-1n)/divisor);
}
export async function settleLogoCall(reservation:Hold, usd:number) {
  ensure(Number.isFinite(usd) && usd>=0 && (reservation.testing||usd<=reservation.cents/100),"Missing provider receipt.","cost_unverified",502);
  const charged=receiptCents(usd,reservation.testing);
  return transaction(async()=>{
    const spent=reservation.testing?0:await spentCents(true);
    const updated = await sql("update request_limits set hits=$3 where bucket=$1 and hits=$2 returning hits",
      [reservation.key,reservation.cents,-charged]);
    ensure(updated.length,"This action was already settled.","duplicate_request",409);
    if (reservation.testing)return 0;
    if (spent<=LOGO_TEST_CENTS) await writeSpent(spent-reservation.cents+charged);
    return remainingLogoCents();
  });
}

export async function haltLogoTest() {
  await sql("insert into request_limits(bucket,hits,window_start) values($1,$2,now()) "+
    "on conflict(bucket) do update set hits=greatest(request_limits.hits,excluded.hits)",[total,originalLimit+1]);
}
