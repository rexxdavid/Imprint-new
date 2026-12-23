// Shared research-stage copy for the reusable IMPRINT fingerprint animation.
// Labels follow the N06 handoff. Step indexes follow real worker checkpoints.
export const RESEARCH_STAGES = [
  {title:"Reading your Brand DNA", detail:"Looking at your customers and what matters to them."},
  {title:"Exploring the market", detail:"Looking for patterns in your industry and ideas from other fields."},
  {title:"Trying different directions", detail:"Playing with meanings, sounds and everyday expressions."},
  {title:"Checking for overlaps", detail:"Looking for similar names, confusing spellings and local meanings."},
  {title:"Saying the names aloud", detail:"Checking how each name sounds in conversation, without its story."},
  {title:"Writing the stories", detail:"Bringing the strongest ideas together in groups of five."},
] as const;

export const RESEARCH_STAGE_COUNT = RESEARCH_STAGES.length;

export const RESEARCH_EVENT_MAP = {
  start: 0,
  research: 1,
  pool: 2,
  gates: 3,
  preliminary: 3,
  critic: 4,
  stories: 5,
} as const;

export function researchStage(step:number) {
  const index = Number.isInteger(step) ? Math.min(Math.max(step, 0), RESEARCH_STAGES.length - 1) : 0;
  return {index, ...RESEARCH_STAGES[index], label:String(index + 1).padStart(2, "0")};
}
