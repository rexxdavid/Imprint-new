import {clientTesting} from "../client-testing";
import {validMarkUse} from "../studio-live/publication";
import {reviewedBriefDigest} from "./reviewed-brief";
// Phase 7 Studio handoff manifest. Generation is refused unless Gate 4,
// customer final approval, production validation and licence clearance pass.
// Calibration provenance stays unverified or unspecified; original artwork
// is never fabricated.

import {validCulture} from "../naming-culture";
import { hasAdminException, approvalCurrent, unclearedFamilies } from "./approvals";
import { sha256Svg, validateProductionSvg, deriveMonochromeVariant, canPromoteToProductionReady } from "./production-validator";
import { type SmallSizeUse, smallSizeGuidance, compactProofSummary, evaluateRenderProofs, renderProofsPass } from "./render-proofs";
import { contrastMatrix } from "./validators";
import {digestOf} from "./digest";
import {
  type ApprovalLedger,
  type AssetRegistry,
  type IdentityState,
  type IdentityVisualLanguageProfile,
  type VersionRef,
} from "./types";

export const STUDIO_HANDOFF_V1 = "studio-handoff/v1" as const;

export interface StudioHandoffLogoVariant {
  kind: "full_colour" | "mono_black" | "mono_white" | "icon_mark";
  asset_id: string;
  version: number;
  sha256: string;
  status: string;
  svg_validation: ReturnType<typeof validateProductionSvg>;
  render_proofs: ReturnType<typeof compactProofSummary>;
}

export interface StudioHandoffV1 {
  testProof?: true;
  namingCulture?:string;
  contract_version: typeof STUDIO_HANDOFF_V1;
  session_id: string;
  generated_at: string;
  identity_system: VersionRef;
  brand_dna: {
    ref: VersionRef;
    approved_name: string;
    audience: string;
    positioning: string;
    personality: string[];
    industry: string;
  };
  name_intelligence: {
    ref: VersionRef;
    name: string;
    conceptual_territories: string[];
    literal_traps: string[];
  };
  logo_variants: StudioHandoffLogoVariant[];
  // Absent on older v1 snapshots. New manifests always state whether an
  // independently approved favicon-size master was available.
  small_icon_16px?:
    | { status: "unavailable"; reason: "no_approved_icon" }
    | { status: "pass" | "warning"; asset_id: string; version: number; sha256: string; raster_sha256: string };
  small_icon_32px?: StudioHandoffV1["small_icon_16px"];
  small_size_use?: SmallSizeUse;
  markUse?:string;
  typography: {
    families: string[];
    roles: { role: string; family: string; weight?:number; licence: string; availability: string; commercial_clearance_required: boolean }[];
    licences: string[];
    commercial_licence_clearance: boolean;
    silent_font_swaps: false;
    calibration_verification: string;
  };
  colour: {
    roles: { role: string; name: string; hex: string; proportion?:number; rgb: [number, number, number]; cmyk_approx: [number, number, number, number] }[];
    cmyk_disclaimer: string;
    pantone: { status: string; fabricated: false };
    wcag_matrix: { a: string; b: string; ratio: number }[];
    calibration_verification: string;
  };
  visual_language: IdentityVisualLanguageProfile;
  audit: {
    gates: { gate: 1 | 2 | 3 | 4; technical: string; creative: string; decision: string }[];
    customer_approvals: ApprovalLedger["customer"];
    admin_exceptions: ApprovalLedger["exceptions"];
    registry_lineage: AssetRegistry["assets"];
  };
  approvals: {
    customer: { at: string; ref: string };
    technical_gate4: "pass";
    admin_exceptions: { kind: string; by: string; reason: string; at: string }[];
  };
  provenance: {
    original_artwork: "missing_original_artwork" | "supplied";
    notes: string[];
  };
}

export interface HandoffReadiness {
  ok: boolean;
  blockers: string[];
}

const BLOCKED_ASSET = new Set(["sketch", "reconstructed_draft", "vector_draft", "needs_review"]);

function gateSummary(state: IdentityState) {
  return ([1, 2, 3, 4] as const).map((gate) => {
    const report = gate === 1 ? state.gate1 : gate === 2 ? state.gate2 : gate === 3 ? state.gate3 : state.gate4;
    return {
      gate,
      technical: report?.technical.status ?? "pending",
      creative: report?.creative.verdict ?? "pending",
      decision: report?.supervisor.decision ?? "pending",
    };
  });
}

// A tester can approve this exact draft for a test session, without a
// promotion on the production ladder or an invented Track C attestation.
export function validTestDraft(state:IdentityState):boolean {
  const {registration:r,reconstruction:art,context:ctx,name_profile:profile,
    asset_registry:registry,approved_icon:icon,typography,colour}=state;
  if(!clientTesting()||r?.testProof!==true||r.inspected!==false||r.fontsChecked!==false||
    r.lettering!==""||r.studioStyleVersion!==1||!r.selectionDigest||state.production_handoff||
    !art||art.track!=="C"||art.human_inspection||art.status!=="reconstructed_draft"||
    !ctx?.selected_logo||!profile||!registry||!typography||!colour||ctx.session_id!==registry.session_id||
    !art.spelling||art.spelling!==ctx.approved_name.value||profile.name.value!==art.spelling||
    ctx.name_profile.digest!==profile.profile.digest||r.reviewedBriefDigest!==reviewedBriefDigest(ctx,r.sourceRevision)||
    ctx.stale_decisions.length||state.stale_decisions.length||
    ![state.gate2,state.gate3,state.gate4].every(g=>g?.technical.status==="pass"&&
      g.supervisor.decision==="pass"&&g.technical.checks.every(c=>c.passed))||
    !state.gate2?.technical.checks.some(c=>c.id==="test_proof_name"&&c.passed)||
    !state.gate4?.technical.checks.some(c=>c.id==="test_proof_draft"&&c.passed))return false;
  const selected=ctx.selected_logo;
  if(selected.id!=="logo-primary"||selected.version!==1||selected.digest!==digestOf({svg:art.svg})||
    (icon&&(icon.asset_id!=="logo-icon"||icon.version!==1)))return false;
  const expected=[
    {id:"logo-primary",kind:"logo_variant",digest:selected.digest},
    ...(icon?[{id:icon.asset_id,kind:"logo_variant",digest:digestOf({svg:icon.svg})}]:[]),
    {id:"typography",kind:"typography",digest:digestOf(typography.roles)},
    {id:"colour",kind:"colour",digest:digestOf(colour.roles)},
  ];
  return registry.assets.filter(a=>a.kind==="logo_variant").length===(icon?2:1)&&expected.every(({id,kind,digest})=>{
    const a=registry.assets.find(item=>item.asset_id===id);
    return a?.kind===kind&&a.version===1&&a.digest===digest&&a.status==="reconstructed_draft"&&
      !a.disposition&&a.payload_ref==="identity:v1:client-review:"+r.reviewRevision;
  });
}

export function testProofReady(state:IdentityState):boolean {
  return validTestDraft(state)&&(["logo_direction","identity_system"] as const).every(kind=>{
    const vote=state.approvals?.customer.find(v=>v.kind===kind);
    const ids=["logo-primary",...(state.approved_icon?["logo-icon"]:[]),...(kind==="identity_system"?["colour","typography"]:[])];
    return approvalCurrent(state,kind)&&vote?.actor==="customer"&&ids.every(id=>vote.asset_ids.includes(id));
  });
}

export function evaluateStudioHandoffReadiness(state: IdentityState): HandoffReadiness {
  const blockers: string[] = [];
  const testProof = !!state.registration?.testProof && testProofReady(state);
  if (state.registration?.testProof && !testProof) blockers.push("invalid_test_proof");
  const approvals = state.approvals;
  const exceptions = approvals?.exceptions ?? [];
  const rasterKeep = state.context?.asset_locks.some((lock) => lock.asset === "logo" && lock.disposition === "keep" && lock.original_ref?.integrity === "raster_only");
  const rasterException = hasAdminException(approvals, "raster_only_keep_logo");
  const trackCException = hasAdminException(approvals, "track_c_human_inspection");

  if (!state.context) blockers.push("missing_identity_context");
  if (!state.name_profile) blockers.push("missing_name_intelligence");
  if (!state.typography) blockers.push("missing_typography");
  if (!state.colour) blockers.push("missing_colour");
  if (!state.gate4 || state.gate4.technical.status !== "pass" || state.gate4.supervisor.decision !== "pass") {
    blockers.push("gate4_not_passed");
  }
  if (!approvalCurrent(state, "identity_system")) blockers.push("customer_final_approval_missing");
  if (!approvalCurrent(state, "logo_direction")) blockers.push("customer_logo_approval_missing");

  const registry = state.asset_registry;
  const icon=state.approved_icon;
  if(state.registration?.markUse!==undefined&&(!icon||!validMarkUse(state.registration.markUse)))blockers.push("invalid_mark_use");
  if(icon){
    const record=registry?.assets.find(v=>v.asset_id===icon.asset_id);
    if(!state.reconstruction || icon.asset_id!=="logo-icon" || !record ||
      record.kind!=="logo_variant" || record.status!==(testProof?"reconstructed_draft":"approved") || record.version!==icon.version ||
      record.digest!==digestOf({svg:icon.svg}) || icon.svg===state.reconstruction.svg ||
      !["logo_direction","identity_system"].every(kind=>approvals?.customer.some(v=>
        v.kind===kind && v.technical_gate_passed && v.asset_ids.includes(icon.asset_id))) ||
      validateProductionSvg(icon.svg).status!=="pass" || !renderProofsPass(evaluateRenderProofs(icon.svg,state.registration?.paper))){
      blockers.push("independent_icon_required");
    }
  }
  const required = (registry?.assets ?? []).filter((asset) => asset.kind === "logo_variant" || asset.asset_id === "logo-primary");
  if (!required.length && !state.reconstruction) blockers.push("missing_logo_asset");
  for (const asset of required) {
    if (!testProof && BLOCKED_ASSET.has(asset.status)) blockers.push("blocked_asset_status:" + asset.asset_id + ":" + asset.status);
  }
  if (!testProof && state.reconstruction && BLOCKED_ASSET.has(state.reconstruction.status)) {
    blockers.push("blocked_reconstruction_status:" + state.reconstruction.status);
  }
  if (!testProof && state.reconstruction && state.reconstruction.status !== "production_ready" && state.reconstruction.status !== "approved") {
    if (!(rasterKeep && rasterException)) blockers.push("logo_not_production_ready");
  }

  if (state.typography) {
    const silent = state.typography.rendered_verification.some((row) => row.silent_substitution || !row.rendered_matches);
    if (silent) blockers.push("silent_font_swap");
    const missing = unclearedFamilies(state.typography, approvals);
    if (missing.length) blockers.push("commercial_font_uncleared", ...missing.map(family => "commercial_font_uncleared:" + family));
  }

  if (state.reconstruction?.svg && !(rasterKeep && rasterException)) {
    if (testProof) {
      if (validateProductionSvg(state.reconstruction.svg,state.context?.approved_name.value).status!=="pass")
        blockers.push("invalid_test_artwork");
    } else {
      const promotion = canPromoteToProductionReady({
        status: state.reconstruction.status === "approved" ? "approved" : "production_ready",
        svg: state.reconstruction.svg,
        approvedName: state.context?.approved_name.value,
        raster_only_keep: !!rasterKeep,
        track: state.reconstruction.track,
        track_c_inspected: !!state.reconstruction.human_inspection?.approved,
        gate4_passed: state.gate4?.technical.status === "pass" && state.gate4.supervisor.decision === "pass",
        admin_exceptions: exceptions,
      });
      if (!promotion.ok) blockers.push(...promotion.reasons);
    }
    const proofs = evaluateRenderProofs(state.reconstruction.svg,state.registration?.paper,"strict",state.context?.approved_name.value);
    if (!renderProofsPass(proofs)) blockers.push("render_proofs_failed");
  } else if (rasterKeep && !rasterException) {
    blockers.push("raster_only_keep_requires_admin_exception");
  }

  if (!testProof && state.reconstruction?.track === "C" && !state.reconstruction.human_inspection?.approved && !trackCException) {
    blockers.push("track_c_requires_human_inspection");
  }

  return { ok: blockers.length === 0, blockers: [...new Set(blockers)] };
}

function variant(input: {
  paper?: string;
  approvedName?: string;
  include32?: boolean;
  kind: StudioHandoffLogoVariant["kind"];
  asset_id: string;
  version: number;
  status: string;
  svg: string;
}): StudioHandoffLogoVariant {
  return {
    kind: input.kind,
    asset_id: input.asset_id,
    version: input.version,
    sha256: sha256Svg(input.svg),
    status: input.status,
    svg_validation: validateProductionSvg(input.svg, input.approvedName),
    render_proofs: compactProofSummary(evaluateRenderProofs(input.svg,input.paper,
      input.kind === "icon_mark" ? "strict" : "wordmark", input.approvedName), input.include32),
  };
}

// Never synthesize a small mark from an initial, the full logo or a draft.
// Read the actual 16px result, since a 32px warning can be independent.
function smallIconProof(variants: StudioHandoffLogoVariant[], size: "px16" | "px32" = "px16"): NonNullable<StudioHandoffV1["small_icon_16px"]> {
  const icon = variants.find(v => v.kind === "icon_mark");
  if (!icon) return { status: "unavailable", reason: "no_approved_icon" };
  const proof = icon.render_proofs.proofs.find(p => p.kind === size);
  if (!proof?.raster_sha256 || (proof.verdict !== "pass" && proof.verdict !== "warning"))
    throw new Error("independent_icon_required");
  return { status: proof.verdict, asset_id: icon.asset_id, version: icon.version,
    sha256: icon.sha256, raster_sha256: proof.raster_sha256 };
}

function smallSizeUse(variants: StudioHandoffLogoVariant[]): SmallSizeUse {
  return smallSizeGuidance(variants.find(v => v.kind === "full_colour")?.render_proofs,
    variants.find(v => v.kind === "icon_mark")?.render_proofs.status);
}

export function buildStudioHandoffV1(state: IdentityState, at = new Date().toISOString()): StudioHandoffV1 {
  const readiness = evaluateStudioHandoffReadiness(state);
  if (!readiness.ok) {
    const error = new Error("studio_handoff_blocked");
    (error as Error & { blockers: string[] }).blockers = readiness.blockers;
    throw error;
  }
  const context = state.context!;
  const registration=state.registration;
  if (registration?.reviewedBriefDigest!==undefined &&
      registration.reviewedBriefDigest!==reviewedBriefDigest(context,registration.sourceRevision))
    throw Error("approval_changed");
  const profile = state.name_profile!;
  const typography = state.typography!;
  const colour = state.colour!;
  const svg = state.reconstruction?.svg ?? "";
  const rasterKeep = context.asset_locks.some((lock) => lock.asset === "logo" && lock.disposition === "keep" && lock.original_ref?.integrity === "raster_only");
  const logoAsset = state.asset_registry?.assets.find((asset) => asset.asset_id === "logo-primary");
  const version = logoAsset?.version ?? 1;
  const status = registration?.testProof ? "test_proof" : logoAsset?.status ?? state.reconstruction?.status ?? "production_ready";
  const variants: StudioHandoffLogoVariant[] = [];
  // Existing Studio grants bind the full handoff digest. Do not rewrite
  // legacy approvals with proof fields that were not present when issued.
  const include32 = !!state.registration?.smallSizeProofs;
  const precise = registration?.studioStyleVersion === 1;
  if(precise){
    // Registration inspects exactly one cut per role. Re-read the signed
    // payloads before projecting any style values into a new Studio grant.
    for(const asset of ["typography","colour"] as const){
      const record=state.asset_registry?.assets.find(item=>item.asset_id===asset);
      if(!record||record.status!==(registration.testProof?"reconstructed_draft":"approved")||record.digest!==digestOf(state[asset]!.roles))
        throw Error("approval_changed");
    }
    if(typography.roles.some(role=>role.face.weights_used.length!==1))throw Error("approval_changed");
  }
  const approvedName = context.approved_name.value;
  if (svg) {
    const black = deriveMonochromeVariant(svg, "black_on_white");
    const white = deriveMonochromeVariant(svg, "white_on_black");
    variants.push(variant({ approvedName, paper:state.registration?.paper, kind: "full_colour", asset_id: "logo-primary", version, status, svg }));
    variants.push(variant({ approvedName, paper: black.background, kind: "mono_black", asset_id: "logo-mono-black", version, status, svg: black.svg }));
    variants.push(variant({ approvedName, paper: white.background, kind: "mono_white", asset_id: "logo-mono-white", version, status, svg: white.svg }));
    // A primary reconstruction or a local study can never supply a standalone master.
    if(state.approved_icon)variants.push(variant({...state.approved_icon,include32,paper:state.registration?.paper,kind:"icon_mark",status:registration?.testProof?"test_proof":"approved"}));
  } else if (rasterKeep) {
    variants.push({
      kind: "full_colour",
      asset_id: "logo-primary",
      version,
      sha256: logoAsset?.digest ?? "raster_only_keep",
      status,
        svg_validation: {
        schema: "production-svg-validator/v1",
        status: "pass",
        sha256: logoAsset?.digest ?? "",
        viewBox: null,
        aspect_ratio: null,
        checks: [{ id: "raster_only_keep", passed: true, detail: "admin_exception_covers_raster_only_keep" }],
      },
      render_proofs: { schema: "render-proofs/v1", status: "warning", proofs: [] },
    });
  }

  const customer = state.approvals!.customer.find((item) => item.kind === "identity_system")!;
  const language = state.visual_language ?? context.visual_language;
  const notes = [
    "Studio handoff records approved decisions and lineage. It is not a substitute for missing original artwork.",
  ];
  if (colour.calibration_colour_verification === "unverified") notes.push("Early Club HEX values remain unverified against original artwork.");
  if (colour.calibration_colour_verification === "unspecified") notes.push("SIDESTEP fonts and colours remain unspecified; capability proofs do not invent recovered values.");
  notes.push("Original approved artwork remains missing_original_artwork until owner records are linked.");

  return {
    ...(registration?.testProof?{testProof:true as const}:{}),
    contract_version: STUDIO_HANDOFF_V1,
    session_id: context.session_id,
    generated_at: at,
    identity_system: context.context,
    ...(context.namingCulture?{namingCulture:context.namingCulture}:{}),
    brand_dna: {
      ref: context.dna,
      approved_name: context.approved_name.value,
      audience: context.audience.value,
      positioning: context.positioning.value,
      personality: context.personality.value,
      industry: context.industry.value,
    },
    name_intelligence: {
      ref: profile.profile,
      name: profile.name.value,
      conceptual_territories: profile.conceptual_territories.map((item) => item.territory),
      literal_traps: profile.d10_literal_traps_to_avoid.value.map((item) => item.trap),
    },
    logo_variants: variants,
    small_icon_16px: smallIconProof(variants),
    ...(registration?.markUse?{markUse:registration.markUse}:{}),
    ...(include32 ? {small_icon_32px: smallIconProof(variants,"px32"), small_size_use:smallSizeUse(variants)} : {}),
    typography: {
      families: [...new Set(typography.roles.map((role) => role.face.family))],
      roles: typography.roles.map((role) => ({
        role: role.role,
        family: role.face.family,
        ...(precise?{weight:role.face.weights_used[0]}:{}),
        licence: role.face.licence.type,
        availability: role.face.availability,
        commercial_clearance_required: role.face.commercial_clearance_required,
      })),
      licences: [...new Set(typography.roles.map((role) => role.face.licence.type + ":" + role.face.family))],
      commercial_licence_clearance: unclearedFamilies(typography,state.approvals).length === 0,
      silent_font_swaps: false,
      calibration_verification: typography.calibration_typography_verification,
    },
    colour: {
      roles: colour.roles.map((role) => ({
        role: role.role,
        name: role.name,
        hex: role.hex,
        ...(precise?{proportion:role.usage_proportion_pct}:{}),
        rgb: role.rgb,
        cmyk_approx: role.cmyk_approx,
      })),
      cmyk_disclaimer: "CMYK values are approximate conversions from RGB and are not press-ready. They are not Pantone matches.",
      pantone: { status: colour.pantone.status, fabricated: false },
      wcag_matrix: colour.contrast_matrix.length ? colour.contrast_matrix : contrastMatrix(colour.roles.map((role) => role.hex)),
      calibration_verification: colour.calibration_colour_verification,
    },
    visual_language: { ...language, supporting_graphic_devices: { ...language.supporting_graphic_devices, optional: true } },
    audit: {
      gates: gateSummary(state),
      customer_approvals: state.approvals?.customer ?? [],
      admin_exceptions: state.approvals?.exceptions ?? [],
      registry_lineage: state.asset_registry?.assets ?? [],
    },
    approvals: {
      customer: { at: customer.at, ref: customer.ref },
      technical_gate4: "pass",
      admin_exceptions: (state.approvals?.exceptions ?? []).filter((item) => item.approved).map((item) => ({
        kind: item.kind,
        by: item.actor,
        reason: item.reason,
        at: item.at,
      })),
    },
    provenance: {
      original_artwork: "missing_original_artwork",
      notes,
    },
  };
}

// Do not accept a failed proof bundled with an otherwise approved manifest.
// Legacy compact records may contain a strict px16 instead of a preview.
function validVariant(v: StudioHandoffLogoVariant, rasterException: boolean) {
  const svg = v.svg_validation, suite = v.render_proofs;
  if (svg?.status !== "pass" || !svg.checks?.length || !svg.checks.every(c => c.passed) ||
      !suite || !Array.isArray(suite.proofs) || !["pass","warning"].includes(suite.status)) return false;
  if (rasterException && v.kind === "full_colour" && !suite.proofs.length &&
      svg.checks.some(c => c.id === "raster_only_keep")) return true;
  if (!/^[0-9a-f]{64}$/.test(v.sha256) || svg.sha256 !== v.sha256) return false;
  const preview = suite.wordmark_16px;
  if (preview && (v.kind === "icon_mark" || preview.verdict !== "info" ||
      !/^[0-9a-f]{64}$/.test(preview.raster_sha256) || !Array.isArray(preview.information))) return false;
  const required = new Set(["px32","mono_black_on_white","mono_white_on_black"]);
  if (!preview) required.add("px16");
  let warned = false;
  for (const proof of suite.proofs) {
    if (!required.delete(proof.kind) || !["pass","warning"].includes(proof.verdict) ||
        !Array.isArray(proof.defects) || proof.defects.some(d => d.severity !== "warning") ||
        (proof.verdict === "warning") !== (proof.defects.length > 0)) return false;
    if (proof.verdict === "warning") warned = true;
  }
  return !required.size && (suite.status === "warning") === warned;
}

export function validateStudioHandoffV1(manifest: StudioHandoffV1): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (manifest.contract_version !== STUDIO_HANDOFF_V1) errors.push("contract_version");
  if (!manifest.session_id.trim()) errors.push("session_id");
  if(manifest.namingCulture!==undefined&&!validCulture(manifest.namingCulture))errors.push("naming_culture");
  if (!manifest.identity_system?.digest) errors.push("identity_system_ref");
  if (!manifest.approvals.customer.ref) errors.push("customer_approval");
  if (manifest.approvals.technical_gate4 !== "pass") errors.push("technical_gate4");
  if (manifest.visual_language.supporting_graphic_devices.optional !== true) errors.push("supporting_graphics_must_be_optional");
  if (manifest.typography.silent_font_swaps !== false) errors.push("silent_font_swaps");
  const styles=manifest.typography.roles, inks=manifest.colour.roles;
  if(styles.some(f=>f.weight!==undefined)||inks.some(c=>c.proportion!==undefined)){
    if(!styles.length||styles.some(({weight})=>typeof weight!=="number"||!Number.isInteger(weight)||weight<100||weight>1000))
      errors.push("invalid_approved_weight");
    if(inks.some(({proportion})=>typeof proportion!=="number"||!Number.isInteger(proportion)||proportion<0||proportion>100)||
       inks.reduce((sum,c)=>sum+c.proportion!,0)!==100)errors.push("invalid_palette_proportions");
  }
  if (!manifest.colour.cmyk_disclaimer.includes("approximate")) errors.push("cmyk_disclaimer");
  if (manifest.colour.pantone.fabricated !== false) errors.push("fabricated_pantone");
  if (!manifest.logo_variants.length) errors.push("logo_variants");
  if (manifest.testProof
      ? !clientTesting() || manifest.logo_variants.some(v=>v.status!=="test_proof")
      : manifest.logo_variants.some(v=>v.status==="test_proof")) errors.push("invalid_test_proof");
  const rasterException = manifest.audit.admin_exceptions.some(a => a.approved && a.kind === "raster_only_keep_logo");
  if (manifest.logo_variants.filter(v => v.kind === "full_colour").length !== 1 ||
      manifest.logo_variants.some(v => !validVariant(v, rasterException))) errors.push("invalid_logo_proofs");
  if (manifest.small_icon_32px !== undefined || manifest.small_size_use !== undefined) {
    try {
      if (!manifest.small_icon_32px || digestOf(smallIconProof(manifest.logo_variants,"px32")) !== digestOf(manifest.small_icon_32px) ||
          manifest.small_size_use !== smallSizeUse(manifest.logo_variants)) errors.push("small_icon_proof_mismatch");
    } catch { errors.push("small_icon_proof_mismatch"); }
  }
  const icons = manifest.logo_variants.filter(v => v.kind === "icon_mark");
  if(manifest.markUse!==undefined&&(!icons.length||!validMarkUse(manifest.markUse)))errors.push("invalid_mark_use");
  if (icons.length > 1 || icons.some(icon => icon.status !== (manifest.testProof?"test_proof":"approved") || !icon.sha256 ||
    icon.svg_validation?.status !== "pass" || manifest.logo_variants.some(v =>
      v.kind !== "icon_mark" && (v.asset_id === icon.asset_id || v.sha256 === icon.sha256)))) {
    errors.push("independent_icon_required");
  }
  if (manifest.small_icon_16px !== undefined) {
    try {
      const expected = smallIconProof(manifest.logo_variants);
      if (digestOf(expected) !== digestOf(manifest.small_icon_16px) ||
          icons.some(icon => icon.asset_id !== "logo-icon" || icon.svg_validation.sha256 !== icon.sha256 ||
            icon.render_proofs.status === "fail" || icon.render_proofs.proofs.filter(p => p.kind === "px16").length !== 1))
        errors.push("small_icon_proof_mismatch");
    } catch { errors.push("small_icon_proof_mismatch"); }
  }
  if (!manifest.audit.gates.some((gate) => gate.gate === 4 && gate.technical === "pass")) errors.push("gate4_audit");
  return { ok: errors.length === 0, errors };
}

export function handoffBlockedError(error: unknown): string[] | null {
  if (error instanceof Error && error.message === "studio_handoff_blocked") {
    return (error as Error & { blockers?: string[] }).blockers ?? ["studio_handoff_blocked"];
  }
  return null;
}
