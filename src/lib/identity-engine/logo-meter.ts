import { sql, transaction } from "../db";
import { sha256 } from "../http";
import { ensure } from "./logo-engine";

// One shared owner trial on the client database. This is not a daily, per-tab
// or per-login allowance. Store opaque event ids and integer cents only.
export const LOGO_TEST_CENTS = 500;
const prefix = "identity:paid-logo:1:";
const total = prefix+"budget";
const hold = prefix+"hold:";
type Hold = {key:string; cents:number};

export async function remainingLogoCents() {
  const [row] = await sql<{hits:number}>("select hits from request_limits where bucket=$1",[total]);
  return Math.max(0,LOGO_TEST_CENTS-(row?.hits ?? 0));
}

export async function reserveLogoCall(input:{requestId:string; cents:number; run:string; action:"research"|"draw"|"refine"; index?:number}) {
  const {requestId,cents,run,action,index} = input;
  ensure(Number.isSafeInteger(cents) && cents>0 && cents<=LOGO_TEST_CENTS,"Invalid cost.");
  const key = hold+sha256(requestId);
  return transaction(async()=>{
    // PostgreSQL serializes all competing spends on this single row. Keep
    // the debit if a process exits after dispatch or a receipt is missing.
    const debited = await sql(
      "insert into request_limits(bucket,hits,window_start) values($1,$2,now()) " +
      "on conflict(bucket) do update set hits=request_limits.hits+excluded.hits " +
      "where request_limits.hits+excluded.hits<=$3 returning hits", [total,cents,LOGO_TEST_CENTS]);
    ensure(debited.length,"The remaining test allowance is too small for this step.","budget_exhausted",402);
    const once = async (bucket:string,amount:number) => {
      const inserted = await sql(
        "insert into request_limits(bucket,hits,window_start) values($1,$2,now()) on conflict(bucket) do nothing returning hits",
        [bucket,amount]);
      ensure(inserted.length,"This action was already requested. It will not be billed again.","duplicate_request",409);
    };
    await once(key,cents);
    if (action==="draw") await once(prefix+"draw:"+sha256(run+"."+index),1);
    if (action==="refine") {
      const refinements = await sql(
        "insert into request_limits(bucket,hits,window_start) values($1,1,now()) " +
        "on conflict(bucket) do update set hits=request_limits.hits+1 where request_limits.hits<2 returning hits",
        [prefix+"refine:"+sha256(run)]);
      ensure(refinements.length,"Both redraws have been used for this test.","refinement_limit",409);
    }
    return {key,cents};
  });
}

export async function unsettledLogoCents() {
  const [row]=await sql<{cents:number}>(
    "select coalesce(sum(hits),0)::int as cents from request_limits where bucket like $1 and hits>0",[hold+"%"]);
  return row.cents;
}

// Use only a validated provider receipt. A failure before dispatch costs zero.
// A missing/uncertain receipt is never passed to this function.
export async function settleLogoCall(reservation:Hold, usd:number) {
  ensure(Number.isFinite(usd) && usd>=0 && usd<=reservation.cents/100,"Missing provider receipt.","cost_unverified",502);
  const charged = Math.min(reservation.cents,Math.ceil(usd*100));
  return transaction(async()=>{
    const updated = await sql("update request_limits set hits=$3 where bucket=$1 and hits=$2 returning hits",
      [reservation.key,reservation.cents,-charged]);
    ensure(updated.length,"This action was already settled.","duplicate_request",409);
    await sql("update request_limits set hits=hits-$2 where bucket=$1 and hits<=$3",[total,reservation.cents-charged,LOGO_TEST_CENTS]);
    return remainingLogoCents();
  });
}

export async function haltLogoTest() {
  await sql("update request_limits set hits=greatest(hits,$2) where bucket=$1",[total,LOGO_TEST_CENTS+1]);
}
