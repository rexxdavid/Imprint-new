import type {AISelection} from "../src/lib/ai-provider";
export function providerFixture(provider:"openai"|"openrouter",model:string,key:string){
  return async():Promise<AISelection>=>({provider,model,key,settingsRevision:0,
    baseUrl:provider==="openai"?"https://api.openai.com/v1":"https://openrouter.ai/api/v1",
    headers:{authorization:"Bearer "+key,"content-type":"application/json"}});
}

export const priceFixture=async()=>({prompt:2,completion:10,request:0});
