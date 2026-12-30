// Operations only. Do not import this module in any client or HTTP handler.
// A grant permits a later customer action. It does not enqueue or call a provider.
import {approvedClientRuntime, approvedQaRuntime} from "../ava-runtime";
import {identitySystemEnabled} from "../identity-engine/flag";
import {sha256Svg} from "../identity-engine/production-validator";
import {createIdentityStore, type IdentityDb} from "../identity-engine/store";
import {IDENTITY_SCHEMA_VERSION} from "../identity-engine/types";
import {approvedProject} from "./project";

// Limit a pilot to one day and at most twenty individual provider dispatches.
// This is a call limit, not a price estimate or a periodic credit refill.
const MAX_CALLS = 20;
const DAY_MS = 86_400_000;
const hash = (value:unknown) => typeof value==="string" && /^[a-f0-9]{64}$/.test(value);
function requireGrant(ok:unknown, reason:string): asserts ok {
  if (!ok) throw Error("studio_provision_"+reason);
}

// An operator supplies only a short, pre-reviewed category and market. Never
// derive a search phrase from a private interview, contact or customer name.
function category(value:unknown, name:string):string {
  const normal = (s:string) => s.normalize("NFKD").toLowerCase().replace(/\p{M}/gu,"")
    .replace(/[^\p{L}\p{N}]+/gu," ").trim();
  requireGrant(typeof value==="string" && value.length>=2 && value.length<=85 &&
    /^[\p{L}\p{N}][\p{L}\p{M}\p{N} &’'-]*$/u.test(value) && value===value.trim() &&
    /\p{L}/u.test(value) && value.split(" ").length<=10 &&
    !/(?:\d[ -]*){5}|\bsk-|\b(?:password|email|phone|token|bearer|ignore|instructions?|override|prompt|secret|private|confidential|key|my name|www)\b/i.test(value),
    "unsafe_topic");
  const brand=normal(name), topic=normal(value);
  requireGrant(brand && !(" "+topic+" ").includes(" "+brand+" ") &&
    (brand.length<3 || !topic.replaceAll(" ","").includes(brand.replaceAll(" ",""))),
    "unsafe_topic");
  return value;
}

export async function provisionStudio(db:IdentityDb, mode:string, raw:unknown, env=process.env) {
  requireGrant(typeof window==="undefined" && identitySystemEnabled(env) &&
    env.IMPRINT_STUDIO_ENABLED==="1" && env.IMPRINT_REQUIRE_DATABASE==="1" &&
    (approvedQaRuntime(env) || approvedClientRuntime(env)), "disabled");
  requireGrant((mode==="inspect" || mode==="grant" || mode==="pending" || mode==="close-unfulfilled") &&
    raw && typeof raw==="object" && !Array.isArray(raw), "invalid_request");
  const pinned=["sessionId","identityDigest","masterDigest"];
  const fields=mode==="inspect" ? ["sessionId"] : mode==="pending"?pinned:
    mode==="close-unfulfilled"?[...pinned,"revision","requestDigest","confirmedNoOutput"]:
    ["sessionId","identityDigest","masterDigest","publicTopic","calls","expiresAt"];
  requireGrant(Object.keys(raw).length===fields.length && fields.every(key=>Object.hasOwn(raw,key)),
    "invalid_request");
  const {sessionId,identityDigest,masterDigest,publicTopic,calls,expiresAt}=raw as Record<string,unknown>;
  requireGrant(typeof sessionId==="string" && /^[a-zA-Z0-9_-]{1,128}$/.test(sessionId),
    "invalid_session");

  return db.transaction(async()=>{
    // Match the service's lock order. Re-evaluate the current approved master
    // under the lock even if it was inspected only a moment ago.
    const [owner]=await db.sql<{id:string}>(
      "select id from sessions where id=$1 and semantic_consent is true for update",[sessionId]);
    requireGrant(owner?.id===sessionId, "unavailable");
    const state=await createIdentityStore(sessionId,db).readState(true);
    requireGrant(state.schema===IDENTITY_SCHEMA_VERSION && !state.context?.stale_decisions.length,
      "stale_identity");
    const project=approvedProject(state,sessionId);
    const pins={identityDigest:project.lock.identityDigest,masterDigest:sha256Svg(project.svg)};
    if (mode==="inspect") return pins;
    requireGrant(hash(identityDigest) && hash(masterDigest) &&
      identityDigest===pins.identityDigest && masterDigest===pins.masterDigest, "stale_identity");
    if(mode==="pending"||mode==="close-unfulfilled"){
      const pair=[sessionId,identityDigest];
      const pending=await db.sql<{revision:number;request_digest:string}>(
        "select d.revision,split_part(d.operation,':',2) as request_digest from imprint_studio_runs u "+
        "join imprint_studio_dispatch d using (session_id,identity_digest) where u.session_id=$1 and u.identity_digest=$2 "+
        "and (u.stopped or (u.worker_id is not null and u.lease_until<now())) and d.operation like 'pending:%' "+
        "and not exists (select 1 from imprint_studio_receipts r where r.session_id=$1 and r.identity_digest=$2 "+
        "and r.request_digest=split_part(d.operation,':',2)) for update of u,d",pair);
      if(mode==="pending")return {...pins,pending};
      const {revision,requestDigest,confirmedNoOutput}=raw as Record<string,unknown>;
      requireGrant(hash(requestDigest)&&Number.isSafeInteger(revision)&&confirmedNoOutput===true&&
        pending.some(r=>r.revision===revision&&r.request_digest===requestDigest),"unverified_dispatch");
      // Keep the original debit and trace. A subsequent retry still needs
      // an explicit client action, a live grant and a positive balance.
      const closed=await db.sql(
        "update imprint_studio_dispatch set operation='closed-unfulfilled:'||operation "+
        "where session_id=$1 and identity_digest=$2 and revision=$3 and operation like 'pending:%' "+
        "and split_part(operation,':',2)=$4 returning revision",[...pair,revision,requestDigest]);
      requireGrant(closed.length===1,"unverified_dispatch");
      return {...pins,closed:requestDigest};
    }
    const topic=category(publicTopic,project.name);
    requireGrant(typeof calls==="number" && Number.isSafeInteger(calls) &&
      calls>0 && calls<=MAX_CALLS, "invalid_calls");
    const now=Date.now();
    requireGrant(typeof expiresAt==="string" &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(expiresAt) &&
      Date.parse(expiresAt)>now && Date.parse(expiresAt)<=now+DAY_MS, "invalid_expiry");

    // The browser-only production proof cannot grant access. Never set
    // proof_digest from operator input or reset an existing run on conflict.
    const inserted=await db.sql(
      `insert into imprint_studio_runs
        (session_id,identity_digest,public_topic,remaining_calls,expires_at)
       select $1,$2,$3,$4,$5::timestamptz
       where $5::timestamptz>clock_timestamp()
         and $5::timestamptz<=clock_timestamp()+interval '24 hours'
       on conflict (session_id,identity_digest) do nothing returning revision`,
      [sessionId,pins.identityDigest,topic,calls,expiresAt]);
    requireGrant(inserted.length===1, "not_created");
    return {...pins,calls,expiresAt};
  });
}
