import type { IdentityCostLedger } from "./types";

export function freshCostLedger(): IdentityCostLedger {
  return { schema: "identity-cost-ledger/v1", cap_usd: 5, reserved_usd: 0, spent_usd: 0, entries: [] };
}

export function reserveCost(ledger: IdentityCostLedger, stage: string, amount: number): IdentityCostLedger {
  if (!(amount > 0) || !Number.isFinite(amount)) throw new Error("invalid_reservation");
  if (ledger.reserved_usd + ledger.spent_usd + amount > ledger.cap_usd) throw new Error("budget_exhausted");
  return {
    ...ledger,
    reserved_usd: Number((ledger.reserved_usd + amount).toFixed(4)),
    entries: [...ledger.entries, { stage, reserved_usd: amount, spent_usd: 0, status: "reserved" }],
  };
}
