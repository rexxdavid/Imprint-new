import type {Dossier} from "./brief-research";
import type {Direction} from "./strategy";
import type {ProductRange} from "./product-range";
// Private, server-side checkpoint. All authors use their existing transaction
// and session lock. Neither a client payload nor a provider can set this row.
import {digestOf} from "./identity-engine/digest";
import type {IdentityDb} from "./identity-engine/store";
import type {IdentityState,PrivateReviewEvidence} from "./identity-engine/types";
import type {namingInputs} from "./naming-state";

export type BriefSql=IdentityDb["sql"];
type Inputs=ReturnType<typeof namingInputs>;
export type Foundation=Pick<Inputs,"evidence"|"fields"|"refs"|"language"|"unanswered"> & {
  market?:NonNullable<Inputs["fill"]["market"]>;
};
export type NameDecision={
  strategyApproved?:true;
  narrowed?:true;
  name:string; route:"open"|"cultural"|"kept"; culture:string|null;
  selection:number[]; review:PrivateReviewEvidence;
  search?:{market:string;price:string|null;category:string;job:string};
  excludedWords?:string[];
  scopeDigest?:string;
};
export type BriefPointer={source:string;epoch:number;interview:number};
export type SharedBrief={
  version:1;sessionId:string;revision:number;epoch:number;interview:number;
  memory?:import("./brand-memory").BrandIndex;
  provenance?:{field:string;turn?:number;note?:number;original:string;value:string;status:string}[];
  range?:ProductRange;
  research?:Dossier[];
  foundation:Foundation;direction?:{revision:number;status:string;choice?:string;selected?:Direction};
  naming?:NameDecision;
  identity?:{revision:number;context:string;receipt:string;stage:string};
  studio?:{revision:number;edition:string;stage:string};
};
export const briefKey="imprint:v1:brief";
export class BriefChanged extends Error {
  constructor(){super("shared_brief_changed");}
}
export function sameBrief(ok:unknown):asserts ok {if(!ok)throw new BriefChanged();}
export function briefPointer(b:SharedBrief):BriefPointer{
  const {sessionId,epoch,interview,foundation,direction,naming}=b;
  return {epoch,interview,source:digestOf({sessionId,epoch,interview,foundation,direction,naming,
    ...(b.memory?{memory:b.memory}:{}),...(b.range?{range:b.range}:{}),...(b.research?{research:b.research}:{}),...(b.provenance?{provenance:b.provenance}:{})})};
}
// Session deletion removes every version. All client reads are routed through authenticated session handlers.
export async function readSharedBrief(sql:BriefSql,id:string,lock=false){
  const [row]=await sql<{payload:SharedBrief}>("select payload from imprint_brief_versions where session_id=$1 and project_key=$2 order by revision desc limit 1"+(lock?" for update":""),[id,briefKey]);
  const b:SharedBrief|undefined=row?.payload;
  if(b)sameBrief(b.sessionId===id&&b.version===1&&Number.isSafeInteger(b.revision)&&b.revision>0&&b.foundation);
  return b;
}
export async function commitBrief(sql:BriefSql,next:SharedBrief){
  const {sessionId,revision}=next;
  sameBrief(Number.isSafeInteger(revision)&&revision>=0);
  const stored={...next,revision:revision+1};
  const body=JSON.stringify(stored);
  sameBrief(Buffer.byteLength(body)<48_000);
  // Never update a historical row. Two writers using the same parent
  // revision race for the same primary key, only one can succeed.
  const rows=await sql(`insert into imprint_brief_versions(session_id,project_key,payload,revision,epoch,interview)
    select $1,$2,$3::jsonb,$4::int+1,$5,$6
    where coalesce((select max(revision) from imprint_brief_versions where session_id=$1 and project_key=$2),0)=$4
    and exists (select 1 from sessions where id=$1 and semantic_consent and semantic_consent_revision=$5)
    on conflict (session_id,project_key,revision) do nothing returning 1`,
    [sessionId,briefKey,body,revision,next.epoch,next.interview]);
  sameBrief(rows.length===1);
  return stored;
}
// Bind an Identity write to its selected source. Existing records without
// a pointer keep their original approvals and digest formats.
function verifyIdentity(b:SharedBrief|undefined,state:IdentityState) {
  const receipt=state.registration,ctx=state.context;
  sameBrief(b && receipt?.brief && ctx && digestOf(receipt.brief)===digestOf(briefPointer(b)));
  sameBrief(b.naming && b.naming.name===ctx.approved_name.value &&
    b.naming.culture===(ctx.namingCulture??null) && b.naming.culture===(receipt.namingCulture??null));
  const active={launch:ctx.launch,buying:ctx.buying,character_notes:ctx.character_notes};
  sameBrief(digestOf(active)===digestOf(b.naming.review));
  return b;
}
function identityStep(state:IdentityState){
  return {revision:state.revision,context:state.context!.context.digest,
    receipt:digestOf(state.registration),
    stage:state.stale_decisions.length||state.context!.stale_decisions.length?"needs_review":
      state.production_handoff?"handoff":state.approvals?.customer.some(a=>a.kind==="identity_system")?"approved":"review"};
}
export async function advanceIdentity(sql:BriefSql,id:string,state:IdentityState,previous:IdentityState){
  if(!state.registration?.brief&&!previous.registration?.brief)return;
  const b=verifyIdentity(await readSharedBrief(sql,id,true),state);
  if(previous.registration?.brief)sameBrief(b.identity&&digestOf(b.identity)===digestOf(identityStep(previous)));
  else sameBrief(!b.identity);
  const {studio:prior,...base}=b;
  const identity=identityStep(state);
  // A revised identity needs a fresh Studio approval. The existing edition
  // and its files remain in their own versioned store.
  await commitBrief(sql,{...base,identity});
}
export async function studioBrief(sql:BriefSql,id:string,state:IdentityState){
  if(!state.registration?.brief)return;
  const b=verifyIdentity(await readSharedBrief(sql,id),state);
  sameBrief(b.identity&&digestOf(b.identity)===digestOf(identityStep(state)));
  // Permission must still be current. Regranting never revives an old epoch.
  const [grant]=await sql<{epoch:number}>("select semantic_consent_revision as epoch from sessions where id=$1 and semantic_consent is true",[id]);
  sameBrief(grant?.epoch===b.epoch);
  return b;
}
export async function advanceStudio(sql:BriefSql,id:string,pointer:BriefPointer,identityRevision:number,
  studio:NonNullable<SharedBrief["studio"]>){
  const b=await readSharedBrief(sql,id,true);
  sameBrief(b&&b.identity?.revision===identityRevision&&digestOf(pointer)===digestOf(briefPointer(b)));
  sameBrief(b.studio?.edition!==studio.edition||b.studio.revision<studio.revision);
  await commitBrief(sql,{...b,studio});
}
