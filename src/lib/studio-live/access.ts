import {clientTesting} from "../client-testing";
import {testProofReady} from "../identity-engine/studio-handoff";
import {selectedRange} from "../product-range";
import type {BriefSql} from "../shared-brief-store";
import {briefPointer} from "../shared-brief-store";
import {digestOf} from "../identity-engine/digest";
import type {IdentityState} from "../identity-engine/types";
import {topic,publicQuery} from "../strategy-topic";
import {privateStudioText} from "./publication";
import type {Project} from "./project";
import {hasConfirmedStudioPayment} from "../studio-payment";

export function studioPublicTopic(project:Pick<Project,"shared"|"name">){
  const shared=project.shared;
  if(!shared)return "";
  const scope=shared.naming?.search;
  const approved=shared.research?.find(d=>d.stage==="foundation"&&d.status==="completed");
  const key=(s:string)=>s.normalize("NFD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu,"");
  const safe=(query:string)=>!!query&&!privateStudioText(query)&&!key(query).includes(key(project.name));
  const original=scope?publicQuery(scope.category,scope.market):topic(approved?.scope??"");
  if(safe(original))return original;
  if(shared.naming?.route!=="kept")return "";
  // A retained name does not need a Naming run. Use only its selected, reviewed
  // product range and verified public market; never lift private interview text.
  const range=selectedRange(shared),market=shared.foundation.market?.place??"";
  for(const hero of range?.heroes??[]){
    const query=publicQuery(hero,market);
    if(safe(query))return query;
  }
  const general=topic("Brand identity "+market);
  return safe(general)?general:["Brand identity design","Visual communication","Independent creative studios"].find(safe)??"";
}

// Run only after the authenticated session lock, current consent, approved
// handoff and master have all been checked. No browser-supplied allowance,
// search phrase, proof or time limit. This does not schedule a job.
export async function ensureStudioAccess(sql:BriefSql,project:Project,state:IdentityState,
  initialCalls=process.env.IMPRINT_STUDIO_INITIAL_CALLS){
  const {shared,lock}=project,reg=state.registration;
  const testing=clientTesting();
  const inspected=reg?.inspected&&reg.fontsChecked&&reg.lettering===project.name&&state.reconstruction?.human_inspection?.approved;
  const proof=testing&&state.context?.approved_name.value===project.name&&testProofReady(state);
  if(!shared||!selectedRange(shared)||shared.sessionId!==lock.sessionId||shared.identity?.revision!==state.revision||
    !["approved","handoff"].includes(shared.identity.stage)||!reg?.brief||
    digestOf(reg.brief)!==digestOf(briefPointer(shared))||state.reconstruction?.track!=="C"||
    (!inspected&&!proof)||
    !["logo_direction","identity_system"].every(k=>state.approvals?.customer.some(a=>a.kind===k))||
    (!testing&&(!initialCalls||!/^([1-9]|1\d|20)$/.test(initialCalls))))return false;
  const query=studioPublicTopic(project);
  if(!query||(!testing&&!await hasConfirmedStudioPayment(lock.sessionId,sql)))return false;
  // Test access belongs to the server policy, never to a stored paid grant.
  // Switching it off must not leave any calls or a grant window behind.
  const rows=await sql(`insert into imprint_studio_runs
    (session_id,identity_digest,proof_digest,public_topic,remaining_calls,expires_at)
    select s.id,$2,$3,$4,$5,case when $5::integer=0 then now() else now()+interval '24 hours' end from sessions s
      join imprint_brief_versions b on b.session_id=s.id
    where s.id=$1 and s.semantic_consent and s.semantic_consent_revision=$6
      and b.project_key='imprint:v1:brief' and b.revision=$7 and b.epoch=$6
      and not exists(select 1 from imprint_brief_versions n where n.session_id=b.session_id
        and n.project_key=b.project_key and n.revision>b.revision)
    on conflict(session_id,identity_digest) do nothing returning revision`,
    [lock.sessionId,lock.identityDigest,reg.proof,query,testing?0:Number(initialCalls),shared.epoch,shared.revision]);
  return rows.length===1;
}
