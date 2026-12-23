// Shared research-stage copy for the reusable IMPRINT fingerprint animation.
// Step indexes follow the naming worker: 0 starts immediately, then each
// backend checkpoint advances the same six-stage sequence.
export const RESEARCH_STAGES = [
  {title:"Understanding Brand DNA.", detail:"Looking at your customers and what matters to them."},
  {title:"Researching the market and other industries.", detail:"Looking for patterns in your industry and ideas from other fields."},
  {title:"Exploring creative territories.", detail:"Playing with meanings, sounds and everyday expressions."},
  {title:"Screening potential names.", detail:"Looking for similar names, confusing spellings and local meanings."},
  {title:"Conducting independent creative review.", detail:"Judging each name on its own, including how it sounds in conversation."},
  {title:"Preparing the stories and presentation.", detail:"Bringing the strongest ideas together in groups of five."},
] as const;

export const RESEARCH_STAGE_COUNT = RESEARCH_STAGES.length;

export function researchStage(step:number) {
  const index = Number.isInteger(step) ? Math.min(Math.max(step, 0), RESEARCH_STAGES.length - 1) : 0;
  return {index, ...RESEARCH_STAGES[index], label:String(index + 1).padStart(2, "0")};
}
