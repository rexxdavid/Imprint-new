import type {BoardIssue} from "./board-review";
// Server domain logic. Resolve the authenticated project and current approval on
// every write and download. Persist with a revision compare-and-swap in the same
// transaction as any job enqueue. Never accept a snapshot or worker event over HTTP.
export type Asset = Readonly<{ id: string; digest: string }>;
export type StudioLock = Readonly<{
  projectId: string; sessionId: string; identityDigest: string; coreDigest: string;
}>;
export type Moodboard = Readonly<{
  /** Private direction for the accepted composition. Never sent to the reading UI. */
  direction?: string;
  /** Private marker for new integrated campaigns. Old signed decisions remain readable. */
  boardCampaign?:{social:boolean;habits:import("./board-presentation").BoardHabits;overlaps?:string[];memoryDigest?:string};
  opening?: string; feeling?:string;
  id: string; title: string; story: string; asset: Asset; lock: StudioLock;
  /** Fingerprint of the decoded RGB proof, independent of PNG encoding. */
  pixelDigest: string;
}>;
type Source = Readonly<{ lock: StudioLock; boardId: string; boardDigest: string }>;
export type MediaPlan = Source & Readonly<{
  research: Asset;
  // Existing images can be sufficient. Do not manufacture a shot count.
  media: readonly Readonly<{ medium: string; purpose: string; existing?: Asset }>[];
}>;
export type Application = Source & Readonly<{
  id: string; title: string; purpose: string; asset: Asset;
  // Computed by the worker for the exact image. A revision must replace these
  // observations, never inherit a confirmation from an earlier proof.
  reviewCheck?: string; reviewConflict?: string;
}>;
export type CasePdf = Source & Readonly<{
  asset: Asset; approvalRevision: number; pages: number; story: string;
}>;
export type StudioClientEvent =
  | { type: "select"; boardId: string }
  | { type: "request_change"; applicationId: string; note: string }
  | { type: "approve"; inspected?: true };
export type StudioEvent = StudioClientEvent
  | { type: "review_board"; issues?:BoardIssue[] }
  | { type: "plan"; plan: MediaPlan }
  | { type: "applications"; applications: readonly Application[] }
  | { type: "revise"; application: Application }
  | { type: "pdf_created"; pdf: CasePdf }
  | { type: "pdf_checked"; digest: string; pages: number; verified: boolean }
  | { type: "fail"; reason: string }
  | { type: "retry" };
type WorkStage = "planning" | "applications" | "building" | "verifying";
export type StudioState = Readonly<{
  lock: StudioLock;
  revision: number;
  stage: "boards" | WorkStage | "review" | "changes" | "revealed" | "failed";
  boards: readonly Moodboard[];
  selectedBoardId?: string;
  heldBoardId?:string;
  /** Last failed checks for each artwork, within this edition only. */
  boardFeedback?:readonly {boardId:string;issues:BoardIssue[]}[];
  plan?: MediaPlan;
  applications?: readonly Application[];
  changes: readonly Readonly<{ applicationId: string; note: string }>[];
  approvalRevision?: number;
  pdf?: CasePdf;
  failure?: Readonly<{ reason: string; resume: WorkStage }>;
}>;

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error(reason);
}
const text = (s: string) => typeof s === "string" && Boolean(s.trim());
const digest = (s: string) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
const asset = (a: Asset) => !!a && text(a.id) && digest(a.digest);
const matches = (a: StudioLock, b: StudioLock) =>
  !!a && !!b && a.projectId === b.projectId && a.sessionId === b.sessionId &&
  a.identityDigest === b.identityDigest && a.coreDigest === b.coreDigest;

function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
}
function trio(items: readonly {id: string; asset: Asset}[]) {
  check(Array.isArray(items) && items.length === 3, "three_required");
  const ids = new Set<string>(), digests = new Set<string>();
  for (const item of items) {
    check(item && text(item.id) && asset(item.asset), "invalid_asset");
    ids.add(item.id);
    digests.add(item.asset.digest);
  }
  check(ids.size === 3 && digests.size === 3, "duplicate_proof");
}

// Catch repeated uses at planning and on the final review boundary. Do not
// assume a different title, file or scene represents a different customer need.
export function distinctUses(items:readonly {purpose:string}[]) {
  const uses=items.map(({purpose})=>purpose.normalize("NFKC").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu," ").trim());
  check(uses.every(Boolean)&&new Set(uses).size===items.length,"duplicate_application_purpose");
}

export function openStudio(lock: StudioLock, boards: readonly Moodboard[]): StudioState {
  check(text(lock.projectId) && text(lock.sessionId) &&
    digest(lock.identityDigest) && digest(lock.coreDigest), "invalid_lock");
  trio(boards);
  for (const board of boards) {
    check(matches(lock, board.lock), "different_identity_or_core");
    check(text(board.title) && text(board.story), "incomplete_board");
  }
  check(boards.every(b=>digest(b.pixelDigest)),"missing_board_pixels");
  check(new Set(boards.map(b=>b.pixelDigest)).size===3,"duplicate_board_pixels");
  return freeze({lock: structuredClone(lock), boards: structuredClone(boards),
    revision: 1, stage: "boards", changes: []});
}

export function advanceStudio(
  state: StudioState, currentLock: StudioLock, expectedRevision: number, event: StudioEvent,
): StudioState {
  check(matches(state.lock, currentLock), "stale_identity_or_core");
  check(state.revision === expectedRevision, "stale_revision");
  const {stage, boards, lock} = state;
  const next = (patch: Partial<StudioState>): StudioState =>
    freeze(structuredClone({...state, ...patch, revision: state.revision + 1}));
  function source(item: Source) {
    const board = boards.find(b => b.id === state.selectedBoardId);
    check(board && matches(lock, item.lock) && board.id === item.boardId &&
      board.asset.digest === item.boardDigest, "stale_board");
  }
  function application(item: Application) {
    source(item);
    check(text(item.title) && text(item.purpose), "incomplete_application");
  }
  switch (event.type) {
    case "select":
      check(stage === "boards" || stage === "review", "selection_unavailable");
      check(boards.some(b => b.id === event.boardId), "unknown_board");
      check(state.selectedBoardId !== event.boardId, "already_selected");
      // A different board invalidates the treatment and all downstream work.
      return next({stage: "planning", heldBoardId:undefined, selectedBoardId: event.boardId, plan: undefined,
        applications: undefined, changes: [], approvalRevision: undefined, pdf: undefined});
    case "review_board": {
      check(stage==="planning"&&state.selectedBoardId&&boards.some(b=>b.id===state.selectedBoardId&&b.boardCampaign),"selection_required");
      const prior=state.boardFeedback?.filter(b=>b.boardId!==state.selectedBoardId)??[];
      return next({stage:"boards",heldBoardId:state.selectedBoardId,selectedBoardId:undefined,plan:undefined,
        ...(event.issues?.length?{boardFeedback:[...prior,{boardId:state.selectedBoardId,issues:event.issues}]}:{})});
    }
    case "plan":
      check(stage === "planning", "selection_required");
      source(event.plan);
      check(asset(event.plan.research) && Array.isArray(event.plan.media) &&
        event.plan.media.every(item => text(item.medium) && text(item.purpose) &&
          (item.existing === undefined || asset(item.existing))), "incomplete_plan");
      return next({stage: "applications", plan: event.plan});
    case "applications":
      check(stage === "applications" && state.plan, "plan_required");
      trio(event.applications);
      event.applications.forEach(application);
      distinctUses(event.applications);
      return next({stage: "review", applications: event.applications});
    case "request_change": {
      const id = event.applicationId;
      check((stage === "review" || stage === "changes") &&
        state.applications?.some(a => a.id === id), "unknown_application");
      check(text(event.note) && event.note.length <= 2000, "invalid_note");
      const others = state.changes.filter(c => c.applicationId !== id);
      return next({stage: "changes", changes: [...others, {applicationId: id, note: event.note}]});
    }
    case "revise": {
      const revised = event.application;
      check(stage === "changes" && state.applications &&
        state.changes.some(c => c.applicationId === revised.id), "unrequested_revision");
      application(revised);
      const before = state.applications.find(a => a.id === revised.id);
      check(before && before.asset.digest !== revised.asset.digest, "unchanged_proof");
      const applications = state.applications.map(a => a.id === revised.id ? revised : a);
      trio(applications);
      distinctUses(applications);
      const changes = state.changes.filter(c => c.applicationId !== revised.id);
      return next({stage: changes.length ? "changes" : "review", changes, applications});
    }
    case "approve":
      check(stage === "review" && state.applications && !state.changes.length, "review_required");
      check(!state.applications.some(a=>a.reviewConflict),"proof_conflict");
      check(event.inspected===true || !state.applications.some(a=>a.reviewCheck),"proof_inspection_required");
      distinctUses(state.applications);
      return next({stage: "building", approvalRevision: state.revision});
    case "pdf_created":
      check(stage === "building" && state.approvalRevision &&
        state.approvalRevision === event.pdf.approvalRevision, "unapproved_set");
      source(event.pdf);
      check(asset(event.pdf.asset) && Number.isSafeInteger(event.pdf.pages) &&
        event.pdf.pages > 0 && text(event.pdf.story), "invalid_pdf");
      return next({stage: "verifying", pdf: event.pdf});
    case "pdf_checked":
      // Only the trusted verifier can supply the digest/count of the actual parsed file.
      check(stage === "verifying" && state.pdf && event.digest === state.pdf.asset.digest,
        "unexpected_pdf");
      if (event.verified !== true || event.pages !== state.pdf.pages) {
        return next({stage: "failed", pdf: undefined,
          failure: {reason: "pdf_verification_failed", resume: "building"}});
      }
      return next({stage: "revealed"});
    case "fail":
      check(["planning","applications","building","verifying"].includes(stage) &&
        text(event.reason), "no_active_job");
      return next({stage: "failed", failure: {reason: event.reason, resume: stage as WorkStage}});
    case "retry":
      check(stage === "failed" && state.failure, "nothing_to_retry");
      return next({stage: state.failure.resume, failure: undefined});
    default:
      throw new Error("unknown_studio_event");
  }
}

// Only the verified delivery reference is eligible for an authorized download.
export function revealedPdf(state: StudioState, currentLock: StudioLock): CasePdf {
  check(matches(currentLock, state.lock) && state.stage === "revealed" && state.pdf,
    "reveal_unavailable");
  return state.pdf;
}
