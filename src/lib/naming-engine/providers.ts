import {createHash} from "node:crypto";
import {defaultAISettings,type AISettings} from "../ai-settings";
import {namingPlan} from "./plan";

// The async request loads server settings once for its consent snapshot. Keys
// and key presence never select a recipient or create an undisclosed fallback.
export function namingProviders(settings:AISettings=defaultAISettings()){
  const provider=settings.activeProvider;
  const models=settings.models[provider];
  const name=provider==="openai"?"OpenAI directly":"OpenRouter";
  const model=name+" (names: "+models.naming+"; critic: "+models.critic+"; copy: "+models.copy+")";
  const search="Firecrawl" as const;
  const domains=process.env.IMPRINT_ACCEPTANCE_SYNTHETIC==="1"?"":"IANA and domain registries (RDAP)";
  const grant=createHash("sha256").update(JSON.stringify([
    "foundation-market-and-naming-v3",settings.revision,provider,models.naming,models.critic,models.copy,model,search,domains,namingPlan,
  ])).digest("hex");
  return {provider,model,search,domains,grant};
}
