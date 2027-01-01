import {clientTesting} from "../client-testing";
import {privateStudioText} from "./publication";
import {unsafePublicContact} from "../ava-privacy";
// Operations only. Do not import this module in any client or HTTP handler.
// A grant permits a later customer action. It does not enqueue or call a provider.
import {approvedClientRuntime, approvedQaRuntime} from "../ava-runtime";
import {identitySystemEnabled} from "../identity-engine/flag";
import {sha256Svg} from "../identity-engine/production-validator";
import {createIdentityStore, type IdentityDb} from "../identity-engine/store";
import {IDENTITY_SCHEMA_VERSION} from "../identity-engine/types";
import {createHash} from "node:crypto";
import {editionDigest,validCampaignId} from "./campaign";
import {studioBrief} from "../shared-brief-store";
import {restoreDispatch} from "./allowance";
import {habitFields} from "./board-presentation";
import {approvedProject} from "./project";
import {hasConfirmedStudioPayment} from "../studio-payment";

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
    !unsafePublicContact(value) && !/(?:\d[ -]*){5}|\bsk-|\b(?:password|email|token|bearer|ignore|instructions?|override|prompt|secret|private|confidential|key|my name|www)\b/i.test(value),
    "unsafe_topic");
  const brand=normal(name), topic=normal(value);
  requireGrant(brand && !(" "+topic+" ").includes(" "+brand+" ") &&
    (brand.length<3 || !topic.replaceAll(" ","").includes(brand.replaceAll(" ",""))),
    "unsafe_topic");
  return value;
}

// Freeze only content-free comparisons at grant time, so a later release cannot
// change an in-flight campaign or an identical request on retry. Never copy a
// whole board, a previous snapshot or arbitrary keys from the saved payload.
const historySnapshot=`(
  select case when count(*)=0 then '{}'::jsonb else jsonb_build_object('boardHistory',jsonb_agg(recent.habits)) end
  from (
    select jsonb_build_object(${habitFields.map(k=>`'${k}',h.value->'${k}'`).join(",")}) as habits
    from imprint_studio_runs r
    cross join lateral jsonb_array_elements(case when jsonb_typeof(r.payload#>'{state,boards}')='array'
      then r.payload#>'{state,boards}' else '[]'::jsonb end) b
    cross join lateral (select b.value#>'{boardCampaign,habits}' as value) h
    where r.session_id=$1 and (r.identity_digest=$2 or r.parent_digest=$2)
      and not r.stopped and r.worker_id is null and r.payload#>>'{state,stage}'='revealed'
      and r.payload->'files' is not null and r.payload#>>'{deliveryApproval,checkedAt}' is not null
      and b.value->>'id'=r.payload#>>'{state,selectedBoardId}'
      and ${habitFields.map(k=>`(h.value->'${k}')::text ~ '^"[0-9a-f]{64}"$'`).join(" and ")}
    order by r.payload#>>'{deliveryApproval,checkedAt}' desc,r.identity_digest
    limit 6
  ) recent
)`;

export async function provisionStudio(db:IdentityDb, mode:string, raw:unknown, env=process.env) {
  requireGrant(typeof window==="undefined" && identitySystemEnabled(env) &&
    env.IMPRINT_STUDIO_ENABLED==="1" && env.IMPRINT_REQUIRE_DATABASE==="1" &&
    (approvedQaRuntime(env) || approvedClientRuntime(env)), "disabled");
  requireGrant((mode==="inspect" || mode==="grant" || mode==="pending" || mode==="reconcile" || mode==="close-unfulfilled" || mode==="campaign") &&
    raw && typeof raw==="object" && !Array.isArray(raw), "invalid_request");
  const pinned=["sessionId","identityDigest","masterDigest"];
  const campaign=mode==="campaign";
  const operator=mode==="pending"||mode==="close-unfulfilled"||mode==="reconcile";
  const campaignId=(raw as Record<string,unknown>).campaignId;
  if(campaign||(operator&&Object.hasOwn(raw,"campaignId"))){
    requireGrant(validCampaignId(campaignId),"invalid_campaign");
    pinned.push("campaignId");
  }
  const testing=clientTesting(env);
  const fields=mode==="inspect" ? ["sessionId"] : mode==="pending"?pinned:
    mode==="reconcile"?[...pinned,"revision","requestDigest"]:
    campaign?[...pinned,"publicTopic","calls","expiresAt","title","brief"]:
    mode==="close-unfulfilled"?[...pinned,"revision","requestDigest","confirmedNoOutput"]:
    ["sessionId","identityDigest","masterDigest","publicTopic","calls","expiresAt"];
  const exact=(keys:string[])=>Object.keys(raw).length===keys.length&&keys.every(key=>Object.hasOwn(raw,key));
  requireGrant(exact(fields)||(testing&&exact(fields.filter(k=>k!=="calls"&&k!=="expiresAt"))),"invalid_request");
  const input=raw as Record<string,unknown>;
  const {sessionId,identityDigest,masterDigest,publicTopic}=input;
  // Legacy operators may still supply grant limits. During testing the
  // client needs neither, and no paid balance or grant is issued.
  const calls=testing?0:input.calls,expiresAt=testing?null:input.expiresAt;
  requireGrant(typeof sessionId==="string" && /^[a-zA-Z0-9_-]{1,128}$/.test(sessionId),
    "invalid_session");

  return db.transaction(async()=>{
    // Match the service's lock order. Re-evaluate the current approved master
    // under the lock even if it was inspected only a moment ago.
    const [owner]=await db.sql<{id:string}>(
      "select id from sessions where id=$1 and semantic_consent is true for update",[sessionId]);
    requireGrant(owner?.id===sessionId, "unavailable");
    if(!testing&&(mode==="grant"||mode==="campaign"))requireGrant(await hasConfirmedStudioPayment(sessionId,db.sql),"payment_required");
    const state=await createIdentityStore(sessionId,db).readState(true);
    requireGrant(state.schema===IDENTITY_SCHEMA_VERSION && !state.context?.stale_decisions.length,
      "stale_identity");
    await studioBrief(db.sql,sessionId,state);
    const project=approvedProject(state,sessionId);
    const pins={identityDigest:project.lock.identityDigest,masterDigest:sha256Svg(project.svg)};
    if (mode==="inspect") return pins;
    requireGrant(hash(identityDigest) && hash(masterDigest) &&
      identityDigest===pins.identityDigest && masterDigest===pins.masterDigest, "stale_identity");
    const id=validCampaignId(campaignId)?campaignId:undefined;
    const digest=editionDigest(pins.identityDigest,id);
    if(operator){
      const pair=[sessionId,digest];
      const pending=await db.sql<{revision:number;request_digest:string;output_digest?:string|null}>(
        "select d.revision,d.output_digest,split_part(d.operation,':',2) as request_digest from imprint_studio_runs u "+
        "join imprint_studio_dispatch d using (session_id,identity_digest) where u.session_id=$1 and u.identity_digest=$2 "+
        "and (u.stopped or (u.worker_id is not null and u.lease_until<now())) and d.operation like 'pending:%' "+
        "and not exists (select 1 from imprint_studio_receipts r where r.session_id=$1 and r.identity_digest=$2 "+
        "and r.request_digest=split_part(d.operation,':',2)) for update of u,d",pair);
      if(mode==="pending")return {...pins,pending};
      const {revision,requestDigest,confirmedNoOutput}=raw as Record<string,unknown>;
      const entry=pending.find(r=>r.revision===revision&&r.request_digest===requestDigest);
      requireGrant(hash(requestDigest)&&Number.isSafeInteger(revision)&&entry,"unverified_dispatch");
      if(mode==="reconcile"){
        // No operator-supplied output. The worker bound the digest in the same
        // transaction as saving validated bytes, before the receipt was attempted.
        requireGrant(entry.output_digest&&hash(entry.output_digest),"unverified_dispatch");
        const [asset]=await db.sql<{body:Uint8Array}>(
          "select body from imprint_studio_blobs where session_id=$1 and identity_digest=$2 and digest=$3 for update",
          [...pair,entry.output_digest]);
        requireGrant(asset?.body&&createHash("sha256").update(asset.body).digest("hex")===entry.output_digest,
          "unverified_dispatch");
        const result=await db.sql("insert into imprint_studio_receipts(session_id,identity_digest,request_digest,digest) "+
          "values($1,$2,$3,$4) on conflict do nothing returning digest",[...pair,requestDigest,entry.output_digest]);
        requireGrant(result.length===1,"unverified_dispatch");
        return {...pins,reconciled:requestDigest,digest:entry.output_digest};
      }
      requireGrant(!entry.output_digest&&confirmedNoOutput===true,"unverified_dispatch");
      // Operator has confirmed the unresolved attempt produced no output.
      // Restore once under the same locks and retain the provider trace.
      requireGrant(await restoreDispatch(db.sql,pair,entry.revision,entry.request_digest,"unfulfilled"),
        "unverified_dispatch");
      return {...pins,closed:requestDigest};
    }
    const topic=category(publicTopic,project.name);
    if(!testing){
      requireGrant(typeof calls==="number" && Number.isSafeInteger(calls) &&
        calls>0 && calls<=MAX_CALLS, "invalid_calls");
      const now=Date.now();
      requireGrant(typeof expiresAt==="string" &&
        /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(expiresAt) &&
        Date.parse(expiresAt)>now && Date.parse(expiresAt)<=now+DAY_MS, "invalid_expiry");
    }
    const allowance=testing?{unlimited:true}:{calls,expiresAt};

    if(campaign){
      const {title,brief}=raw as Record<string,unknown>;
      // These are reviewed project inputs. Do not include either in public searches.
      const safe=(v:unknown,n:number)=>typeof v==="string"&&v.trim()===v&&v.length>0&&v.length<=n&&!privateStudioText(v)&&
        !/[<>@\p{Cc}]|https?:|www\.|(?:\d[ ().+-]*){7}|\b(?:private|secret|password|bearer|api key|token)\b/iu.test(v);
      requireGrant(safe(title,80)&&safe(brief,400),"invalid_campaign");
      const inserted=await db.sql(
        `insert into imprint_studio_runs
          (session_id,identity_digest,public_topic,remaining_calls,expires_at,parent_digest,campaign_id,campaign_title,campaign_brief,payload)
         select session_id,$3,$4,$5,coalesce($6::timestamptz,now()),identity_digest,$7,$8,$9,${historySnapshot}
         from imprint_studio_runs where session_id=$1 and identity_digest=$2 and parent_digest is null
           and payload#>>'{state,stage}'='revealed' and payload->'files' is not null and not stopped and worker_id is null
           and ($6::timestamptz is null or ($6::timestamptz>clock_timestamp() and $6::timestamptz<=clock_timestamp()+interval '24 hours'))
         on conflict do nothing returning revision`,
        [sessionId,pins.identityDigest,digest,topic,calls,expiresAt,id,title,brief]);
      requireGrant(inserted.length===1,"not_created");
      return {...pins,campaignId:id,version:digest,...allowance};
    }

    // The browser-only production proof cannot grant access. Never set
    // proof_digest from operator input or reset an existing run on conflict.
    const inserted=await db.sql(
      `insert into imprint_studio_runs
        (session_id,identity_digest,public_topic,remaining_calls,expires_at)
       select $1,$2,$3,$4,coalesce($5::timestamptz,now())
       where $5::timestamptz is null or ($5::timestamptz>clock_timestamp()
         and $5::timestamptz<=clock_timestamp()+interval '24 hours')
       on conflict (session_id,identity_digest) do nothing returning revision`,
      [sessionId,pins.identityDigest,topic,calls,expiresAt]);
    requireGrant(inserted.length===1, "not_created");
    return {...pins,...allowance};
  });
}
