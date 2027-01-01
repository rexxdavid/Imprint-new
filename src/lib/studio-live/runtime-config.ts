import {clientTesting} from "../client-testing";
import {resolveAIProvider} from "../ai-provider";
import type {DirectorConfig} from "./studio-director";

/** Shared by authenticated workers and operator commands; never uses legacy Studio keys. */
export async function runtimeDirectorConfig(env:NodeJS.ProcessEnv=process.env):Promise<DirectorConfig>{
  const planner=await resolveAIProvider("studioPlanner"),image=await resolveAIProvider("image");
  return {enabled:true,apiKey:planner.key,textModel:planner.model,imageModel:image.model,quality:"high",
    providerSelection:planner,resolveProvider:resolveAIProvider,firecrawlKey:env.FIRECRAWL_API_KEY,
    photography:env.IMPRINT_STUDIO_PHOTOGRAPHY==="protected"?"protected":"editorial",
    storyPhotos:env.IMPRINT_STUDIO_STORY_PHOTOS==="1"||(clientTesting(env)&&env.IMPRINT_STUDIO_STORY_PHOTOS===undefined)};
}
