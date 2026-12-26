import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyApprovalLedger,
  recordAdminException,
  recordCustomerApproval,
  hasAdminException,
  hasCustomerApproval,
} from "../src/lib/identity-engine/approvals";
import { gate4TechnicalWithoutApprovals, runSupervisorGate4 } from "../src/lib/identity-engine/supervisor-gate4";
import { reconstructLogo } from "../src/lib/identity-engine/reconstruction";
import { officialCalibrationFixtures } from "../src/lib/identity-engine/calibration-fixtures";
import { ON, phase5System } from "./identity-phase5-helpers";

test("Customer approval cannot proceed with blocking technical defects", async () => {
  const ready = await phase5System({ kind: "early", session_id: "phase5-approve-block", approve: false });
  assert.throws(() => recordCustomerApproval(emptyApprovalLedger(), {
    kind: "logo_direction",
    actor: "customer",
    ref: "logo",
    asset_ids: ["logo-primary"],
    technical_status: "fail",
    blocking_defects: ["svg_allowlist_hygiene"],
    env: ON,
  }), /cannot_approve_blocking_technical_defects/);

  let ledger = recordCustomerApproval(emptyApprovalLedger(), {
    kind: "logo_direction",
    actor: "customer",
    ref: "logo:" + ready.context.session_id,
    asset_ids: ["logo-primary"],
    technical_status: "pass",
    env: ON,
  });
  assert.equal(hasCustomerApproval(ledger, "logo_direction"), true);
  assert.throws(() => recordCustomerApproval(emptyApprovalLedger(), {
    kind: "identity_system",
    actor: "customer",
    ref: "system",
    asset_ids: ["logo-primary"],
    technical_status: "pass",
    env: ON,
  }), /logo_direction_approval_required/);
  ledger = recordCustomerApproval(ledger, {
    kind: "identity_system",
    actor: "customer",
    ref: "system:" + ready.context.session_id,
    asset_ids: ["logo-primary"],
    technical_status: "pass",
    env: ON,
  });
  assert.equal(hasCustomerApproval(ledger, "identity_system"), true);
});

test("Admin exceptions clear raster-only Keep logos, Track C inspection, and commercial licences with an audit trail", async () => {
  const early = await phase5System({ kind: "early", session_id: "phase5-admin-exc", approve: false });
  let ledger = emptyApprovalLedger();
  ledger = recordAdminException(ledger, {
    kind: "raster_only_keep_logo",
    actor: "admin",
    reason: "Customer supplied a raster-only Keep logo; original vector is unavailable.",
    asset_id: "kept-logo",
    at: "2026-12-24T20:00:00.000Z",
    env: ON,
  });
  ledger = recordAdminException(ledger, {
    kind: "track_c_human_inspection",
    actor: "admin",
    reason: "Track C nodes inspected and approved.",
    asset_id: "organic-draft",
    at: "2026-12-24T20:01:00.000Z",
    env: ON,
  });
  ledger = recordAdminException(ledger, {
    kind: "commercial_font_licence",
    actor: "admin",
    reason: "Commercial licence confirmed for Helvetica Neue.",
    family: "Helvetica Neue",
    at: "2026-12-24T20:02:00.000Z",
    env: ON,
  });
  assert.equal(ledger.exceptions.length, 3);
  assert.equal(ledger.exceptions[0].actor, "admin");
  assert.ok(ledger.exceptions.every((item) => item.reason && item.at));
  assert.equal(hasAdminException(ledger, "raster_only_keep_logo"), true);
  assert.equal(hasAdminException(ledger, "track_c_human_inspection"), true);
  assert.equal(hasAdminException(ledger, "commercial_font_licence", { family: "Helvetica Neue" }), true);

  const organic = reconstructLogo({
    approved_name: early.profile.name.value,
    track: "C",
    source: { kind: "vector_blueprint" },
    env: ON,
  });
  const blocked = gate4TechnicalWithoutApprovals({
    context: early.context,
    profile: early.profile,
    production_logos: [{ track: "C", svg: organic.svg, status: "production_ready" }],
    typography: early.typography,
    colour: early.colour,
    visual_language: early.visual_language,
    influence_traces: early.influence_traces,
    env: ON,
  });
  assert.equal(blocked.checks.find((item) => item.id === "track_c_human_inspection")?.passed, false);

  const cleared = gate4TechnicalWithoutApprovals({
    context: early.context,
    profile: early.profile,
    production_logos: [{ track: "C", svg: organic.svg, status: "production_ready" }],
    typography: early.typography,
    colour: early.colour,
    visual_language: early.visual_language,
    influence_traces: early.influence_traces,
    approvals: ledger,
    env: ON,
  });
  assert.equal(cleared.checks.find((item) => item.id === "track_c_human_inspection")?.passed, true);

  const keepContext = {
    ...early.context,
    asset_locks: [{
      asset: "logo" as const,
      disposition: "keep" as const,
      original_ref: { source_format: "png" as const, integrity: "raster_only" as const },
      keep_invariants: ["exact geometry", "no redraw"],
      admin_flags: ["keep_logo_raster_only_requires_admin"],
    }],
  };
  const rasterBlocked = runSupervisorGate4({
    context: keepContext,
    profile: early.profile,
    reconstruction: early.reconstruction,
    typography: early.typography,
    colour: early.colour,
    visual_language: early.visual_language,
    influence_traces: early.influence_traces,
    calibration: officialCalibrationFixtures(),
    require_customer_approval: false,
    env: ON,
  });
  assert.equal(rasterBlocked.technical.checks.find((item) => item.id === "keep_invariants")?.passed, false);

  const rasterCleared = runSupervisorGate4({
    context: keepContext,
    profile: early.profile,
    reconstruction: early.reconstruction,
    typography: early.typography,
    colour: early.colour,
    visual_language: early.visual_language,
    influence_traces: early.influence_traces,
    approvals: ledger,
    calibration: officialCalibrationFixtures(),
    require_customer_approval: false,
    env: ON,
  });
  assert.equal(rasterCleared.technical.checks.find((item) => item.id === "keep_invariants")?.passed, true);
});
