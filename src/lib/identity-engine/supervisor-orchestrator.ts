// Continuous Identity Supervisor. Invoked at Gate 1 → Gate 2 → Gate 3 → Gate 4
// and on every targeted refinement. Technical invariants override creative
// opinions at every gate. A weak earlier gate blocks later spend.

import { requireIdentitySystem } from "./flag";
import { runSupervisorGate1, type Gate1Input } from "./supervisor-gate1";
import { runSupervisorGate2, type Gate2Input } from "./supervisor-gate2";
import { runSupervisorGate3, type Gate3Input } from "./supervisor-gate3";
import { runSupervisorGate4, type Gate4Input } from "./supervisor-gate4";
import {
  SUPERVISOR_ORCHESTRATOR_VERSION,
  type SupervisorDecision,
  type SupervisorOrchestratorReport,
  type TargetedRefinementScope,
} from "./types";

export interface ContinuousSupervisorInput {
  gate1?: Gate1Input;
  gate2?: Gate2Input;
  gate3?: Gate3Input;
  gate4?: Gate4Input;
  env?: Record<string, string | undefined>;
}

function withEnv<T extends { env?: Record<string, string | undefined> }>(input: T, env?: Record<string, string | undefined>): T {
  return { ...input, env: input.env ?? env };
}

export function runContinuousSupervisor(input: ContinuousSupervisorInput): SupervisorOrchestratorReport {
  requireIdentitySystem(input.env);
  const gates: SupervisorOrchestratorReport["gates"] = [];
  const reasons: string[] = ["technical_invariants_override"];
  let decision: SupervisorDecision = "pass";
  let refinement: TargetedRefinementScope | undefined;
  let blocked = false;

  const gate1 = input.gate1 ? runSupervisorGate1(withEnv(input.gate1, input.env)) : undefined;
  if (gate1) {
    gates.push({ gate: 1, decision: gate1.supervisor.decision, technical: gate1.technical.status, creative: gate1.creative.verdict });
    if (gate1.technical.status === "fail" || gate1.supervisor.decision !== "pass") {
      decision = gate1.supervisor.decision;
      reasons.push("gate1:" + gate1.supervisor.decision, ...gate1.supervisor.reasons);
      blocked = true;
    }
  }

  const gate2 = input.gate2 && !blocked ? runSupervisorGate2(withEnv(input.gate2, input.env)) : undefined;
  if (gate2) {
    gates.push({ gate: 2, decision: gate2.supervisor.decision, technical: gate2.technical.status, creative: gate2.creative.verdict });
    if (gate2.technical.status === "fail" || gate2.supervisor.decision !== "pass") {
      decision = gate2.supervisor.decision;
      reasons.push("gate2:" + gate2.supervisor.decision, ...gate2.supervisor.reasons);
      blocked = true;
    }
  } else if (input.gate2 && blocked) {
    reasons.push("gate2_skipped_after_prior_block");
  }

  const gate3 = input.gate3 && !blocked ? runSupervisorGate3(withEnv(input.gate3, input.env)) : undefined;
  if (gate3) {
    gates.push({ gate: 3, decision: gate3.supervisor.decision, technical: gate3.technical.status, creative: gate3.creative.verdict });
    if (gate3.technical.status === "fail" || gate3.supervisor.decision !== "pass") {
      decision = gate3.supervisor.decision === "pass" ? "targeted_refinement" : gate3.supervisor.decision;
      reasons.push("gate3:" + decision, ...gate3.supervisor.reasons);
      refinement = gate3.supervisor.refinement;
      blocked = true;
    }
  } else if (input.gate3 && blocked) {
    reasons.push("gate3_skipped_after_prior_block");
  }

  const gate4 = input.gate4 && !blocked ? runSupervisorGate4(withEnv(input.gate4, input.env)) : undefined;
  if (gate4) {
    gates.push({ gate: 4, decision: gate4.supervisor.decision, technical: gate4.technical.status, creative: gate4.creative.verdict });
    if (gate4.technical.status === "fail") {
      decision = gate4.supervisor.decision === "blocked_missing_info" ? "blocked_missing_info" : "targeted_refinement";
      reasons.push("gate4_technical_override", ...gate4.supervisor.reasons);
      refinement = gate4.supervisor.refinement;
    } else if (gate4.supervisor.decision !== "pass") {
      decision = gate4.supervisor.decision;
      reasons.push("gate4:" + gate4.supervisor.decision, ...gate4.supervisor.reasons);
      refinement = gate4.supervisor.refinement;
    }
  } else if (input.gate4 && blocked) {
    reasons.push("gate4_skipped_after_prior_block");
  }

  if (!gates.length) {
    decision = "blocked_missing_info";
    reasons.push("no_gate_inputs");
  }

  return {
    schema: SUPERVISOR_ORCHESTRATOR_VERSION,
    gates,
    technical_invariants_override: true,
    decision,
    reasons,
    refinement,
    gate1,
    gate2,
    gate3,
    gate4,
  };
}

export function orchestratorHonoursTechnicalOverride(report: SupervisorOrchestratorReport): boolean {
  if (!report.technical_invariants_override) return false;
  return report.gates.every((gate) => gate.technical === "pass" || report.decision !== "pass");
}
