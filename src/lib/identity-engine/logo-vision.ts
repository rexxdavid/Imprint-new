import {testingLogo} from "./logo-meter";
// Attach bounded, normalised pixels to exactly one existing, metered OpenAI
// request. Public sites and the browser never supply provider URLs or credentials.
import { namingModel } from "../naming-engine/model";
import {avaRouteEnabled} from "../ava-runtime";
import {resolveAIProvider} from "../ai-provider";

const endpoint="https://openrouter.ai/api/v1/chat/completions";

export async function inspectPixels(system:string,data:unknown,images:string[],signal:AbortSignal,send:typeof fetch=fetch) {
  const selected=await resolveAIProvider("vision");
  const key=selected.key;
  const endpoint=selected.baseUrl+"/chat/completions";
  if(!avaRouteEnabled("text") || !key || typeof window!=="undefined" || images.length<1 || images.length>4 ||
    images.some(img=>img.length>350_000 || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(img)) ||
    Buffer.byteLength(system)+Buffer.byteLength(JSON.stringify(data))>12500)throw Error("invalid_visual_input");
  let used=false;
  const attach:typeof fetch=async (url,init)=>{
    if(used || String(url)!==endpoint || init?.method!=="POST" || typeof init.body!=="string" ||
      signal.aborted || new Headers(init.headers).get("authorization")!=="Bearer "+key)throw Error("vision_disabled");
    const body=JSON.parse(init.body);
    const user=body.messages[1];
    if(user.role!=="user" || typeof user.content!=="string" || body.tools)throw Error("invalid_visual_input");
    // The normal input checks, provider policy, response bounds and
    // receipt parser still apply. Never give the model a remote image URL.
    user.content=[{type:"text",text:user.content},...images.map(url=>({type:"image_url",image_url:{url}}))];
    if(body.max_completion_tokens!==undefined)body.max_completion_tokens=1500;else body.max_tokens=1500;
    used=true;
    const response=await send(url,{...init,body:JSON.stringify(body)});
    if(response.redirected)throw Error("invalid_visual_response");
    return response;
  };
  const model=namingModel({key,testing:testingLogo(),send:attach,resolve:async()=>selected});
  return model({role:"visualReview",system,data},signal);
}
