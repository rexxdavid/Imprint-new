import {resolveLaunch} from "../ava-current";
import {digestOf} from "./digest";
import type {PrivateReviewEvidence} from "./types";

type ApprovedFields=PrivateReviewEvidence & {namingCulture?:string};

// One private projection of the selected Ava answers. sourceRevision pins the
// consent revision, approved Naming scope and interview revision. Permission
// is always checked separately against the current session. Pass an opaque
// reference downstream, never the price, channels or verbatim founder notes.
export function reviewedBrief(fields:ApprovedFields,sourceRevision:string) {
  const launch=fields.launch;
  return {
    version:1,sourceRevision,
    launch:launch?{source:launch,place:resolveLaunch(launch.value)?.place||null}:null,
    namingCulture:fields.namingCulture??null,
    price:fields.buying?.price??null,channels:fields.buying?.channels??null
  };
}
export function reviewedBriefDigest(fields:ApprovedFields,sourceRevision:string){
  return digestOf(reviewedBrief(fields,sourceRevision));
}
