import { bounded, consented, Problem, snapshot } from "../ava-api";
import { sql, transaction } from "../db";
import { clientToken, json, visitorKey } from "../http";
import { digestOf, sha256Hex } from "./digest";
import { ensure, explore, initialBrief, LogoError, object, present, previewDraft, readBrief, revise, type LogoDraft, type Study } from "./logo-engine";
import type { LogoLabView } from "./logo-contract";
import { loadLogoSource, type LogoSource } from "./logo-source";
import { createIdentityStore, IDENTITY_ROW_BUDGET, IDENTITY_STATE_GROUP, IdentityStoreError } from "./store";

const KEY = "identity:v1:logo-review";
type Store = ReturnType<typeof createIdentityStore>;
type Approval = { revision: number; name: string; title: string; digest:string; masterHash:string };
type RecordV1 = { revision:number; fingerprint:string; draft:LogoDraft; approval:Approval|null };
type Payload = Record<string,unknown>;

// The preview is a stateless local vector operation. Keep request work bounded even without a cookie.
const requests = new Map<string,{until:number;count:number}>();
function throttle(request:Request) {
  const now = Date.now(), key = visitorKey(request).id;
  if (requests.size >= 2048) for (const [id,entry] of requests) if (entry.until <= now) requests.delete(id);
  let bucket = requests.get(key);
  if (!bucket || bucket.until <= now) {
    ensure(bucket || requests.size < 2048, "Try again shortly.", "busy",429);
    requests.set(key,bucket = {until:now+60000,count:0});
  }
  ensure(++bucket.count <= 60, "Please wait a moment between drawings.", "rate_limited",429);
}

function viewOf(revision:number, draft:LogoDraft|null, source?:LogoSource, stale=false): LogoLabView {
  return {
    revision, brief:draft?.brief ?? initialBrief(source), lockedName:!!source?.lockedName,
    stale, directions:draft ? present(draft) : [], approvedId:draft?.approvedId ?? null, explored:draft?.explored ?? 0,
    history:[], ...(source ? {sourceRevision:source.fingerprint} : {recipe:draft}),
  };
}

function advance(body:Payload, previous:LogoDraft|null, source?:LogoSource):{draft:LogoDraft;studies?:Study[]} {
  if (body.action === "explore") {
    ensure(body.confirmed === true,"Confirm the spelling and review your brief before exploring.");
    const brief = readBrief(body.brief);
    ensure(!source || source.name === brief.name,"Reopen Naming to change the approved name.","name_locked",409);
    return explore(brief, (previous?.round ?? 0) + 1);
  }
  ensure(previous,"Review your brief and generate directions first.");
  return {draft:revise(previous,body)};
}

function preview(body:Payload|null) {
  if (!body) return json(viewOf(0,null));
  const revision = body.revision;
  ensure(typeof revision === "number" && Number.isSafeInteger(revision) && revision >= 0 && revision < 1000000, "Start a new test.");
  const prior = body.recipe == null ? null : previewDraft(body.recipe);
  return json(viewOf(revision+1,advance(body,prior).draft));
}

async function current(sessionId:string):Promise<RecordV1|null> {
  const [row] = await sql<{payload:RecordV1}>(
    "select payload from discovery_assessment_groups where session_id=$1 and evidence_key=$2 and group_no=$3",
    [sessionId,KEY,IDENTITY_STATE_GROUP]);
  return row?.payload ?? null;
}

async function append(store:Store, kind:string, revision:number, data:unknown) {
  const result = await store.putSnapshot(kind,revision,data);
  if (!result.inserted) throw new IdentityStoreError("stale_revision");
}

// This records a customer direction decision only. Production and whole-identity
// approvals remain subject to their independent checks.
async function save(sessionId:string,store:Store,record:RecordV1,studies?:Study[]) {
  const {revision,draft,approval} = record;
  const encoded = JSON.stringify(record);
  if (Buffer.byteLength(encoded)>IDENTITY_ROW_BUDGET-1024) throw new IdentityStoreError("row_budget_exceeded",413);
  if (studies) await append(store,"logo_studies",revision,{studies,brief:draft.brief,round:draft.round});
  if (approval) {
    const chosen = present(draft).find(x=>x.id === draft.approvedId);
    ensure(chosen && chosen.digest === approval.digest,"Review the drawing again.","stale_artwork",409);
    await append(store,"logo_master",revision,{svg:chosen.svg,hash:approval.masterHash});
    await append(store,"logo_approval",revision,record);
  }
  await sql("insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload) values($1,$2,$3,$4::jsonb) " +
    "on conflict(session_id,evidence_key,group_no) do update set payload=excluded.payload",
    [sessionId,KEY,IDENTITY_STATE_GROUP,encoded]);
}

async function verifyMaster(store:Store, record:RecordV1) {
  const a = record.approval;
  ensure(a,"Choose a saved approval.","missing_approval",409);
  const master = await store.getSnapshot<{svg:string;hash:string}>("logo_master",a.revision);
  const proof = present(record.draft).find(d=>d.id === record.draft.approvedId);
  ensure(master && master.hash === a.masterHash && sha256Hex(master.svg) === a.masterHash &&
    proof && proof.digest === a.digest && proof.svg === master.svg, "Artwork changed. A new review is required.","stale_artwork",409);
  return proof;
}

async function history(sessionId:string, fingerprint:string):Promise<LogoLabView["history"]> {
  const rows = await sql<{approval:Approval}>(
    "select payload->'approval' as approval from discovery_assessment_groups where session_id=$1 and group_no=4 " +
    "and evidence_key like 'identity:v1:snapshot:logo_approval:v%' and payload->>'fingerprint'=$2 " +
    "order by (payload->>'revision')::int desc limit 20",[sessionId,fingerprint]);
  return rows.map(({approval:{revision,name,title}})=>({revision,name,title}));
}

async function signed(token:string, body:Payload|null) {
  ensure(token,"Open your interview link first.","sign_in_required",401);
  return transaction(async()=>{
    // Lock the owning session before reading Naming, including the very first write.
    const session = await snapshot(token,true);
    ensure(consented(session),"Consent is required to use the interview brief.","consent_required",403);
    const {memory,lease,busy} = session.row;
    ensure(memory.done && memory.turns.length && !lease && !busy,"Complete the interview first.","brief_unavailable",409);
    const sessionId = session.owner.id;
    const store = createIdentityStore(sessionId,{sql,transaction});
    const identity = await store.readState(true);
    const kept = [...(memory.materials?.assets ?? []),...(memory.materials?.uploads ?? [])]
      .some(x=>x.kind === "logo" && x.disposition === "keep") ||
      identity.context?.asset_locks.some(x=>x.asset === "logo" && x.disposition === "keep");
    ensure(!kept,"Your existing logo is protected. It will stay unchanged.","logo_kept",409);
    ensure(!identity.reconstruction && !identity.approvals?.customer.length && !identity.production_handoff &&
      !identity.assets.some(a=>a.kind.includes("logo") && (a.status === "approved" || a.status === "production_ready")),
      "Your existing identity is protected. Use its review process to request changes.","existing_identity",409);
    const source = await loadLogoSource(sessionId);
    ensure(source.lockedName,"Confirm a name in Naming before designing the logo.","name_required",409);
    const previous = await current(sessionId);
    const revision = previous?.revision ?? 0;
    let stale = !!previous && previous.fingerprint !== source.fingerprint;
    let draft = stale ? null : previous?.draft ?? null;
    if (body) {
      ensure(body.revision === revision && body.sourceRevision === source.fingerprint && (!stale || body.action === "explore"),
        "Reload the current brief.","stale_revision",409);
      let studies: Study[] | undefined;
      if (body.action === "restore") {
        const version = body.version;
        ensure(typeof version === "number" && Number.isSafeInteger(version) && version > 0 && version <= revision,"Choose a saved version.");
        const old = await store.getSnapshot<RecordV1>("logo_approval",version);
        ensure(old && old.fingerprint === source.fingerprint && old.approval?.revision === version,
          "Choose an approval for this brief.","approval_unavailable",409);
        await verifyMaster(store,old);
        draft = old.draft;
      } else {
        const result = advance(body,draft,source);
        draft = result.draft;
        studies = result.studies;
      }
      const chosen = draft.approvedId ? present(draft).find(d=>d.id === draft?.approvedId) : null;
      const approval = chosen ? {revision:revision+1,name:source.name,title:chosen.title,
        digest:chosen.digest,masterHash:sha256Hex(chosen.svg)} : null;
      await save(sessionId,store,{revision:revision+1,fingerprint:source.fingerprint,draft,approval},studies);
      stale = false;
    } else if (!stale && previous?.approval) {
      try { await verifyMaster(store,previous); }
      catch (error) {
        if (!(error instanceof LogoError)) throw error;
        draft = null; stale = true;
      }
    }
    const view = viewOf(revision+(body ? 1 : 0),draft,source,stale);
    view.history = await history(sessionId,source.fingerprint);
    return json(view);
  });
}

export async function handleLogoRequest(request:Request) {
  try {
    ensure(request.method === "GET" || request.method === "POST", "Use GET or POST.", "method_not_allowed",405);
    const standalone = new URL(request.url).searchParams.get("preview") === "1";
    let body:Payload|null = null;
    if (request.method === "POST") {
      throttle(request);
      const bytes = await bounded(request,32000);
      try { body = object(JSON.parse(bytes.toString("utf8"))); }
      catch { throw new LogoError("invalid_json","Send a valid logo brief."); }
    }
    if (standalone) return preview(body);
    return await signed(clientToken(request),body);
  } catch (e) {
    if (e instanceof LogoError) return json({error:e.code,message:e.message},e.status);
    if (e instanceof Problem || e instanceof IdentityStoreError) return json({error:e.code},e.status);
    throw e;
  }
}
