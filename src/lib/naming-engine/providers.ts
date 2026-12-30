import {createHash} from "node:crypto";
import {avaProviderKey} from "../ava-runtime";
import {AVA_MODEL} from "../ava-supervisor";
import {openaiNamingModel} from "./model";
import {namingPlan} from "./plan";

// Do not include credentials in the consent snapshot. Bind the exact recipients,
// approved research purposes, model and spending policy, even across restarts.
export function namingProviders(){
  const routed=Boolean(avaProviderKey("text"));
  const direct=!!process.env.OPENAI_API_KEY?.trim();
  const router="OpenAI ("+AVA_MODEL+") through OpenRouter";
  const backup="OpenAI directly ("+openaiNamingModel()+")";
  const model=routed?router+(direct?", with "+backup+" as backup":""):direct?backup:"Unavailable";
  const search=process.env.FIRECRAWL_API_KEY?.trim()?"Firecrawl" as const:"OpenRouter and Exa" as const;
  const domains=process.env.IMPRINT_ACCEPTANCE_SYNTHETIC==="1"?"":"IANA and domain registries (RDAP)";
  const grant=createHash("sha256").update(JSON.stringify([
    "foundation-market-and-naming-v2",model,search,domains,namingPlan,
  ])).digest("hex");
  return {model,search,domains,grant};
}
