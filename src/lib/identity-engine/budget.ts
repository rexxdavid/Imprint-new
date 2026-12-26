import type { IdentityCostLedger } from "./types";

export function freshCostLedger(): IdentityCostLedger {
  return { schema: "identity-cost-ledger/v1", cap_usd: 5, reserved_usd: 0, spent_usd: 0, entries: [] };
}

export function remainingBudget(ledger: IdentityCostLedger): number {
  return Number((ledger.cap_usd - ledger.reserved_usd - ledger.spent_usd).toFixed(4));
}

export function assertBudgetAvailable(ledger: IdentityCostLedger, amount: number): void {
  if (!(amount >= 0) || !Number.isFinite(amount)) throw new Error("invalid_reservation");
  if (ledger.reserved_usd + ledger.spent_usd + amount > ledger.cap_usd + 1e-9) {
    throw new Error("budget_exhausted");
  }
}

export function reserveCost(ledger: IdentityCostLedger, stage: string, amount: number): IdentityCostLedger {
  if (!(amount > 0) || !Number.isFinite(amount)) throw new Error("invalid_reservation");
  assertBudgetAvailable(ledger, amount);
  return {
    ...ledger,
    reserved_usd: Number((ledger.reserved_usd + amount).toFixed(4)),
    entries: [...ledger.entries, { stage, reserved_usd: amount, spent_usd: 0, status: "reserved" }],
  };
}

export function recordSpend(ledger: IdentityCostLedger, stage: string, amount: number): IdentityCostLedger {
  if (!(amount >= 0) || !Number.isFinite(amount)) throw new Error("invalid_spend");
  const reserved = ledger.entries.find((entry) => entry.stage === stage && entry.status === "reserved");
  const nextReserved = reserved ? Math.max(0, ledger.reserved_usd - reserved.reserved_usd) : ledger.reserved_usd;
  if (nextReserved + ledger.spent_usd + amount > ledger.cap_usd + 1e-9) throw new Error("budget_exhausted");
  return {
    ...ledger,
    reserved_usd: Number(nextReserved.toFixed(4)),
    spent_usd: Number((ledger.spent_usd + amount).toFixed(4)),
    entries: [
      ...ledger.entries.map((entry) => entry === reserved ? { ...entry, status: "released" } : entry),
      { stage, reserved_usd: 0, spent_usd: amount, status: "spent" },
    ],
  };
}
