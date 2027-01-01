import {clientTesting} from "../client-testing";
import {IdentityStoreError,type IdentityDb} from "../identity-engine/store";
import {editionDigest} from "./campaign";

type Sql=IdentityDb["sql"];
export type Adjustment={kind:"invalid"|"unfulfilled"|"topup";amount:number;balance:number;revision:number};
export type AllowanceRun={
  version:string;revision:number;title:string|null;unlimited?:boolean;balance:number;eligible:boolean;
  latest:Adjustment|null;
  stages:{stage:string;attempts:number;unpriced:number;reportedUsd:string|null}[];
};
const where="session_id=$1 and identity_digest=$2";

// The marker travels with the reservation, so late reconciliation cannot
// manufacture a paid credit for a request made during testing.
export const dispatchStageSql="regexp_replace(operation,'^(closed-(invalid|unfulfilled):)?pending:[0-9a-f]{64}:(client-testing:)?','')";

// Caller already holds session and edition locks. An old callback must not
// restore a later reservation with the same request digest, or a saved result.
export async function restoreDispatch(sql:Sql,pair:string[],revision:number,key:string,kind:"invalid"|"unfulfilled"){
  const args=[...pair,revision,key];
  const rows=await sql("update imprint_studio_dispatch d set operation='closed-"+kind+":'||operation "+
    "where "+where+" and revision=$3 and operation like 'pending:%' and split_part(operation,':',2)=$4 "+
    "and output_digest is null "+(kind==="invalid"?"and received_at is not null ":"")+
    "and not exists (select 1 from imprint_studio_receipts r where r.session_id=d.session_id "+
    "and r.identity_digest=d.identity_digest and r.request_digest=$4) returning split_part(operation,':',4)='client-testing' as testing",args);
  if(!rows.length)return false;
  if(rows.length!==1)throw Error("ambiguous_dispatch");
  if(rows[0].testing)return true;
  const [credit]=await sql<{balance:number}>(`with restored as (
    update imprint_studio_runs set remaining_calls=remaining_calls+1 where ${where}
    returning session_id,identity_digest,remaining_calls
  ) insert into imprint_studio_adjustments(session_id,identity_digest,revision,request_id,kind,amount,balance,actor)
    select session_id,identity_digest,$3,$4,$5,1,remaining_calls,$6 from restored returning balance`,
    [...pair,revision,"dispatch:"+revision+":"+key,kind,kind==="invalid"?"worker":"operator"]);
  if(!credit)throw Error("uncredited_dispatch");
  return true;
}

// Use in the existing authenticated admin transaction, after the current
// consent, approved master and shared brief have been locked and verified.
// Top-ups only extend a depleted, active edition. They never trigger work.
export async function studioAllowance(sql:Sql,sessionId:string,parent:string,
  post?:{actor:string;body:Record<string,unknown>|null}){
  const runs=await sql<AllowanceRun&{campaign_id:string|null}>(`select identity_digest as version,revision,
    campaign_id,campaign_title as title,remaining_calls as balance,
    (remaining_calls=0 and worker_id is null and expires_at>clock_timestamp()
      and coalesce(payload#>>'{state,stage}','') not in ('revealed','verifying')
      and coalesce(payload#>>'{state,failure,reason}','') not in ('delivery_hold','delivery_review','pdf_verification_failed','photo_review_required')
      and not exists (select 1 from imprint_studio_dispatch d where d.session_id=u.session_id
        and d.identity_digest=u.identity_digest and d.operation like 'pending:%'
        and not exists (select 1 from imprint_studio_receipts r where r.session_id=d.session_id
          and r.identity_digest=d.identity_digest and r.request_digest=split_part(d.operation,':',2)))) as eligible,
    (select jsonb_build_object('kind',kind,'amount',amount,'balance',balance,'revision',a.revision)
      from imprint_studio_adjustments a where a.session_id=u.session_id and a.identity_digest=u.identity_digest
      order by a.created_at desc limit 1) as latest,
    coalesce((select jsonb_agg(jsonb_build_object('stage',stage,'attempts',attempts,'unpriced',unpriced,
      'reportedUsd',cost::text) order by stage) from (
      select ${dispatchStageSql} as stage,
        count(*) as attempts,count(*)-count(provider_cost_usd) as unpriced,sum(provider_cost_usd) as cost
      from imprint_studio_dispatch d where d.session_id=u.session_id and d.identity_digest=u.identity_digest group by 1
    ) breakdown),'[]'::jsonb) as stages
    from imprint_studio_runs u where session_id=$1 and (identity_digest=$2 or parent_digest=$2)
    order by campaign_id nulls first for update of u`,[sessionId,parent]);
  if(clientTesting()){
    if(post)throw new IdentityStoreError("allowance_changed");
    for(const run of runs){run.unlimited=true;run.eligible=false;run.latest=null;}
  }
  if(!post)return {runs};
  const {version,revision,requestId,amount}=post.body??{};
  if(!post.body||Object.keys(post.body).length!==4||typeof amount!=="number"||!Number.isSafeInteger(amount)||
    amount<1||amount>20||!Number.isSafeInteger(revision)||typeof requestId!=="string"||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId))
    throw new IdentityStoreError("invalid_topup",400);
  const run=runs.find(r=>r.version===version);
  if(!run||run.version!==editionDigest(parent,run.campaign_id??undefined))throw new IdentityStoreError("edition_changed");
  const pair=[sessionId,version];
  const [prior]=await sql<Adjustment>("select revision,kind,amount,balance from imprint_studio_adjustments where "+
    where+" and request_id=$3",[...pair,requestId]);
  if(prior){
    if(prior.amount!==amount||prior.revision!==revision)throw new IdentityStoreError("topup_changed");
    return {receipt:prior,balance:run.balance};
  }
  if(!run.eligible||revision!==run.revision)throw new IdentityStoreError("allowance_changed");
  const [receipt]=await sql<Adjustment>(`with increased as (
    update imprint_studio_runs set remaining_calls=$4 where ${where} and revision=$3 and remaining_calls=0
      and worker_id is null and expires_at>clock_timestamp() returning session_id,identity_digest,remaining_calls
  ) insert into imprint_studio_adjustments(session_id,identity_digest,revision,amount,balance,kind,request_id,actor)
    select session_id,identity_digest,$3,remaining_calls,remaining_calls,'topup',$5,$6 from increased
    returning revision,kind,amount,balance`,[...pair,revision,amount,requestId,post.actor]);
  if(!receipt)throw new IdentityStoreError("allowance_changed");
  return {receipt,balance:receipt.balance};
}
