import {AsyncLocalStorage} from "node:async_hooks";
import {readAISettings,type AIProvider,type AIRole,type AISettings,type AISettingsSql} from "./ai-settings";
export type {AIProvider,AIRole,AISettings} from "./ai-settings";
const selectionContext=new AsyncLocalStorage<AISettings>();
// Pin an already approved recipient and model map for one in-flight operation.
// The next operation re-reads server settings and requires the new scope.
export const withAISettings=<T>(settings:AISettings,work:()=>Promise<T>)=>selectionContext.run(settings,work);
export type AISelection={provider:AIProvider;model:string;key:string;baseUrl:string;headers:Record<string,string>;settingsRevision:number};
export class AIProviderError extends Error{
  constructor(readonly code:"ai_provider_key_missing"|"ai_provider_http_error"|"ai_provider_unavailable"|"ai_provider_unsupported"|"ai_settings_unavailable",readonly provider?:AIProvider,readonly status?:number){super(code);this.name="AIProviderError";}
}
export async function resolveAIProvider(role:AIRole,options:{settings?:AISettings;env?:Partial<NodeJS.ProcessEnv>;sql?:AISettingsSql}={}):Promise<AISelection>{
  if(typeof window!=="undefined")throw new AIProviderError("ai_settings_unavailable");
  let settings:AISettings;
  try{settings=options.settings??selectionContext.getStore()??await readAISettings(options.sql);}catch{throw new AIProviderError("ai_settings_unavailable");}
  const provider=settings.activeProvider,env=options.env??process.env;
  const key=(provider==="openai"?env.OPENAI_API_KEY:(env.IMPRINT_AVA_CLIENT_KEY||env.IMPRINT_OPENROUTER_API_KEY))?.trim()??"";
  if(!key||/[^\x21-\x7e]/.test(key))throw new AIProviderError("ai_provider_key_missing",provider);
  const model=settings.models[provider][role];
  if(!model)throw new AIProviderError("ai_provider_unsupported",provider);
  return {provider,model,key,baseUrl:provider==="openai"?"https://api.openai.com/v1":"https://openrouter.ai/api/v1",settingsRevision:settings.revision,
    headers:{authorization:"Bearer "+key,"content-type":"application/json",...(provider==="openrouter"?{"HTTP-Referer":"https://imprint.studio","X-Title":"IMPRINT"}:{})}};
}
export function providerChatBody(selection:AISelection,input:Record<string,unknown>):Record<string,unknown>{
  const body:Record<string,unknown>={...input,model:selection.model};
  if(selection.provider==="openrouter")return {...body,provider:{...(body.provider&&typeof body.provider==="object"?body.provider:{}),allow_fallbacks:false},usage:{include:true}};
  delete body.provider;delete body.usage;delete body.plugins;delete body.prompt_cache_options;
  if(/^gpt-5(?:[.-]|$)/.test(selection.model)){
    if(body.max_tokens!==undefined){body.max_completion_tokens=body.max_tokens;delete body.max_tokens;}
    delete body.temperature;
  }
  return {...body,store:false};
}
export function providerFailureMessage(error:unknown){
  if(!(error instanceof AIProviderError))return "The selected AI provider could not complete this request. No alternative provider was used.";
  const name=error.provider==="openrouter"?"OpenRouter":error.provider==="openai"?"OpenAI":"AI provider";
  if(error.code==="ai_provider_key_missing")return name+" is selected, but its server key is missing. Configure that key or choose another provider in admin settings.";
  if(error.code==="ai_provider_http_error")return name+" rejected the request"+(error.status?" (HTTP "+error.status+")":"")+". No alternative provider was used.";
  if(error.code==="ai_settings_unavailable")return "AI provider settings could not be read. Try again when server settings are available.";
  return name+" could not complete this request. No alternative provider was used.";
}

// Original generated artwork is requested from the chosen gateway only. Both
// transports return inline pixels; remote image URLs are never fetched here.
// https://openrouter.ai/docs/guides/overview/multimodal/image-generation
export function providerImageRequest(selection:AISelection,input:{prompt:string;size:string;quality?:string;images?:string[];background?:"opaque"|"transparent"}):{url:string;init:RequestInit}{
  const images=input.images??[];
  if(images.some(image=>!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(image)))throw new AIProviderError("ai_provider_unsupported",selection.provider);
  const common={model:selection.model,prompt:input.prompt,n:1,size:input.size,quality:input.quality??"high",output_format:"png",background:input.background??"opaque",stream:false};
  const body=selection.provider==="openai"?{...common,...(images.length?{images:images.map(image_url=>({image_url})),store:false}:{})}
    :{...common,response_format:"b64_json",provider:{allow_fallbacks:false,data_collection:"deny",zdr:false},...(images.length?{input_references:images.map(url=>({type:"image_url",image_url:{url}}))}:{})};
  return {url:selection.baseUrl+(selection.provider==="openrouter"?"/images":images.length?"/images/edits":"/images/generations"),init:{method:"POST",cache:"no-store",redirect:"error",headers:selection.headers,body:JSON.stringify(body)}};
}
export function parseProviderImageReply(selection:AISelection,raw:unknown){
  if(!raw||typeof raw!=="object")throw new AIProviderError("ai_provider_unavailable",selection.provider);
  const value=raw as {error?:unknown;data?:Array<{b64_json?:unknown;media_type?:unknown;url?:unknown}>;model?:unknown;usage?:Record<string,unknown>;size?:unknown;output_format?:unknown};
  if(value.error||!Array.isArray(value.data)||value.data.length!==1||typeof value.data[0]?.b64_json!=="string"||value.data[0]?.url)throw new AIProviderError("ai_provider_unavailable",selection.provider);
  return value;
}
