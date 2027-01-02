import {readAISettings,type AISettings} from "./ai-settings";
export function avaConsentScopes(settings:AISettings){
 const provider=settings.activeProvider,models=settings.models[provider];
 const scope=`ai:${provider}:r${settings.revision}`;
 return {provider,providerLabel:provider==="openai"?"OpenAI":"OpenRouter",models,providerScope:scope,
  audioScope:scope+":audio",streamScope:scope+":continuous",clientStreamScope:scope+":continuous-client",reviewScope:scope+":file"};
}
export async function runtimeAvaConsentScopes(){return avaConsentScopes(await readAISettings());}
