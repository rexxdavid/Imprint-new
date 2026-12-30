import {buildIllustrationBrief, directArt} from "../../src/lib/naming-art-direction";
import {RENDERER_VERSION, reviewPlan, validatePlan, type ApprovedIllustration} from "../../src/lib/naming-illustration";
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
