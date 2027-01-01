// Server-only preflight for newly selected or approved type. These strings
// stay local: coverage is not permission to publish private review evidence.
import {inspectApprovedPublicationFontText} from "../studio-live/publication-render";
import type {PublicationFont} from "../studio-live/publication-document";
import type {LogoProject} from "./logo-contract";
import type {ReviewSelection} from "./review-submission";
import type {IdentityState,SharedIdentityContext} from "./types";
import {IdentityStoreError} from "./store";

type ReviewProject=Pick<LogoProject,"brief"|"buying"|"launch"|"storyFacts"|"namingCulture">;
type SelectedType=Pick<ReviewSelection,"display"|"weight"|"body"|"bodyWeight">;
type Cut=Pick<PublicationFont,"family"|"weight"|"role">;

function contextCopy(context:SharedIdentityContext|undefined){
  return context?[
    context.approved_name.value,context.founder_story?.value,context.narrative?.value,
    context.positioning.value,context.industry.value,context.business_model?.value,
    context.audience.value,...context.applications,context.namingCulture,
    context.buying?.price?.value,context.buying?.channels?.value,context.launch?.value,
  ]:[];
}

async function requireCoverage(cuts:readonly Cut[],copy:readonly (string|undefined)[]){
  // Inspect complete copy, including currency and combined diacritics. A short
  // Latin specimen or a catalogue's language label cannot establish coverage.
  const text=[...new Set(copy.filter((value):value is string=>typeof value==="string"&&!!value.trim()))]
    .join(" ").replace(/\s+/gu," ");
  if(!cuts.length||!text.trim())throw new IdentityStoreError("font_copy_unsupported");
  const seen=new Set<string>();
  for(const cut of cuts){
    const key=cut.family+":"+cut.weight;
    if(seen.has(key))continue;
    seen.add(key);
    try{
      // A primary face need not contain every Nigerian/Yorùbá character when
      // the one approved, matching-class fallback resolves that whole cluster.
      // Use the renderer's exact local bytes and attachment checks, not a second
      // language allowlist or an arbitrary browser/system fallback.
      const result=await inspectApprovedPublicationFontText({id:"selection",...cut},text);
      if(result.unsupported.length)throw Error("unsupported_copy");
    }catch{
      // Missing local cuts, unsupported glyphs and broken shaping all fail
      // closed. Never return the offending private text in a public error.
      throw new IdentityStoreError("font_copy_unsupported");
    }
  }
}

export async function requireReviewFontCoverage(project:ReviewProject,selection:SelectedType,
  context?:SharedIdentityContext){
  const {brief}=project;
  await requireCoverage([
    {family:selection.display,weight:selection.weight,role:"display"},
    {family:selection.body,weight:selection.bodyWeight,role:"body"},
  ],[
    brief.name,brief.business,brief.audience,brief.meaning,brief.positioning,brief.use,
    ...Object.values(project.storyFacts??{}),project.namingCulture,
    project.buying?.price?.value,project.buying?.channels?.value,project.launch?.value,...contextCopy(context),
  ]);
}

export async function requireIdentityFontCoverage(state:IdentityState){
  if(!state.context||!state.typography?.roles.length)throw new IdentityStoreError("font_copy_unsupported");
  const cuts=state.typography.roles.flatMap(({role,face})=>
    face.weights_used.map(weight=>({family:face.family,weight,role})));
  await requireCoverage(cuts,[...contextCopy(state.context),...Object.values(state.registration?.storyFacts??{})]);
}
