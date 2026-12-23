import type { NamingBrief } from "./naming-types";
import type { Model } from "./naming-engine/editor";
import { acceptDirectedArt, artDirectorJob, localIllustration, visualReviewJob } from "./naming-art-direction";
import type { ApprovedIllustration } from "./naming-illustration";

// Art Director and visual review use leftover naming-model slots only.
// Existing caps stay at 6 × $0.10. A full refill run keeps the local fallback.
export async function approveIllustration(opts:{
  brief:NamingBrief;
  cached?:ApprovedIllustration|null;
  reserve?:(kind:"model"|"search"|"domain", units:number)=>Promise<boolean>;
  model?:Model;
  signal?:AbortSignal;
}): Promise<ApprovedIllustration> {
  const local = localIllustration(opts.brief, opts.cached);
  if (opts.cached?.key===local.key) return local;
  if (!opts.reserve || !opts.model || !opts.signal) return local;
  try {
    if (!await opts.reserve("model", 10)) return local;
    const directed = await opts.model(artDirectorJob(opts.brief), opts.signal);
    const accepted = acceptDirectedArt(directed.value, opts.brief, "local");
    if (!accepted) return local;
    if (!await opts.reserve("model", 10)) return accepted;
    const reviewed = await opts.model(visualReviewJob(accepted.composition, opts.brief), opts.signal);
    const pass = !!reviewed.value && typeof reviewed.value==="object" && (reviewed.value as {pass?:unknown}).pass===true;
    return pass ? {...accepted, review:"gpt"} : local;
  } catch {
    return local;
  }
}
