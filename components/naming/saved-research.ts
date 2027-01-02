import {buildIllustrationBrief, directArt, localIllustration} from "../../src/lib/naming-art-direction";
import {RENDERER_VERSION, reviewPlan, validatePlan, type ApprovedIllustration, type IllustrationPlan} from "../../src/lib/naming-illustration";
import type {NamingBrief} from "../../src/lib/naming-types";

// Research, history and the name ticket must show the same saved scene.
// Never regenerate a different drawing while rendering a saved round.
export function savedResearchPlan(round:NamingBrief, art?:ApprovedIllustration) {
  if (!art?.plan || art.fallback || art.source==="fallback" || art.renderer!==RENDERER_VERSION) return null;
  const brief=buildIllustrationBrief(round);
  if (!brief) return null;
  const direction=directArt(round);
  if (art.key!==direction.key) return null;
  const plan=validatePlan(art.plan,brief.evidenceIds,direction.dna);
  return plan && reviewPlan(plan,direction.dna).ok ? plan : null;
}

// Compare normalized shapes to the renderer’s registered local drawing.
// A changed, custom, or older plan keeps its own canvas.
export function isLocalToyTrain(round:NamingBrief, art:ApprovedIllustration|undefined, plan:IllustrationPlan) {
  if (art?.source!=="local" || art.fallback || plan.subject!=="toy train") return false;
  const local=localIllustration(round);
  return local.key===art.key && JSON.stringify(local.plan)===JSON.stringify(plan);
}
