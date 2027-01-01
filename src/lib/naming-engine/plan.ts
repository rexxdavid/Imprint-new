// Public policy shared by the UI, preflight, screening, writer and ledger.
// A provider hold is a ceiling, never a statement of the account balance.
export const namingPlan={
  target:10,collectionSize:5,budgetCents:216,searchCents:3,modelCents:10,
  // One allowance for market research and all candidate checks together.
  // Leave room for generation, an independent critic and both story groups.
  maxSearches:56,
  checks:["name-category","name-market","name-brand","meaning"],
  modelRates:{prompt:2,completion:10,request:0},
} as const;

export function namingEstimate(names:number=namingPlan.target,cap:number=namingPlan.budgetCents) {
  const checks=namingPlan.checks.length;
  const requiredCents=names*checks*namingPlan.searchCents;
  const fits=Number.isSafeInteger(names)&&names>0&&Number.isSafeInteger(requiredCents)&&
    Number.isSafeInteger(cap)&&cap>=requiredCents;
  return {names,checks,requiredCents,cap,fits};
}
