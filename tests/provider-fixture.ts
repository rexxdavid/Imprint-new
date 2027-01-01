// Explicit fixture configuration, never inferred from the presence of a key.
// Transport tests pre-dating runtime settings exercise their chosen gateway.
import {defaultAISettings,type AIProvider} from "../src/lib/ai-settings";
import {sql} from "../src/lib/db";
export async function mockProviderSettings(provider:AIProvider="openrouter",legacyText=true){
 const settings=defaultAISettings();settings.activeProvider=provider;
 if(legacyText&&provider==="openrouter")for(const role of ["ava","summary","naming","critic","studioPlanner","copy","vision"] as const)settings.models.openrouter[role]="openai/gpt-6.2-sol";
 await sql("insert into imprint_ai_settings(id,revision,active_provider,models,changed_by) values(1,0,$1,$2::jsonb,'test-fixture') on conflict(id) do update set revision=0,active_provider=excluded.active_provider,models=excluded.models",[provider,JSON.stringify(settings.models)]);
 if(legacyText&&provider==="openrouter"){
   // Deliberate historical fixture prices. Production never inherits these.
   await sql("insert into imprint_usage_prices(provider,model,unit,per,usd,updated_by) values('openrouter','openai/gpt-6.2-sol','inputTokens',1000000,2,'test-fixture'),('openrouter','openai/gpt-6.2-sol','outputTokens',1000000,10,'test-fixture') on conflict(provider,model,unit,variant) do update set per=excluded.per,usd=excluded.usd");
 }
 return settings;
}
