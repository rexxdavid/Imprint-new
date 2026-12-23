import type { NamingBrief } from "./naming-types";
import type { Model } from "./naming-engine/editor";
import { acceptDirectedArt, artDirectorJob, localIllustration } from "./naming-art-direction";
import type { ApprovedIllustration } from "./naming-illustration";

// Default path uses a local validated plan. At most one repair may use a
// leftover model slot. No extra paid call is made by default.
export async function approveIllustration(opts:{
  brief:NamingBrief;
  cached?:ApprovedIllustration|null;
  reserve?:(kind:"model"|"search"|"domain", units:number)=>Promise<boolean>;
  model?:Model;
  signal?:AbortSignal;
  repair?:boolean;
}): Promise<ApprovedIllustration> {
  const local = localIllustration(opts.brief, opts.cached);
  if (opts.cached?.key===local.key) return local;
  if (!local.fallback || !opts.repair || !opts.reserve || !opts.model || !opts.signal) return local;
  try {
    if (!await opts.reserve("model", 10)) return local;
    const directed = await opts.model(artDirectorJob(opts.brief), opts.signal);
    return acceptDirectedArt(directed.value, opts.brief) ?? local;
  } catch {
    return local;
  }
}
