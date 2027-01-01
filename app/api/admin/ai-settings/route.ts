import {adminSessionValid,openAdminSession} from "../../../../src/lib/auth";
import {isSameOriginRequest,json,readCookie,sha256} from "../../../../src/lib/http";
import {readAISettings,readAISettingsAudit,saveAISettings} from "../../../../src/lib/ai-settings";
export const runtime="nodejs";
export const dynamic="force-dynamic";
async function actor(request:Request){const token=openAdminSession(readCookie(request,"imprint_admin"));return token&&await adminSessionValid(token)?"admin-session:"+sha256(token).slice(0,32):null;}
function keyStatus(){return {openai:!!process.env.OPENAI_API_KEY?.trim(),openrouter:!!(process.env.IMPRINT_AVA_CLIENT_KEY||process.env.IMPRINT_OPENROUTER_API_KEY)?.trim()};}
export async function GET(request:Request){
 if(!await actor(request))return json({error:"Sign in required."},401);
 try{return json({settings:await readAISettings(),audit:await readAISettingsAudit(),keyConfigured:keyStatus()});}
 catch{return json({code:"ai_settings_unavailable",error:"AI provider settings could not be read."},503);}
}
export async function POST(request:Request){
 const principal=await actor(request);if(!principal)return json({error:"Sign in required."},401);
 if(!isSameOriginRequest(request))return json({error:"Forbidden"},403);
 try{
  const text=await request.text();if(text.length>16000)return json({code:"invalid_ai_settings",error:"Settings are too large."},400);
  const raw=JSON.parse(text);if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).sort().join(",")!=="activeProvider,models,revision")throw Error("invalid_ai_settings");
  const settings=await saveAISettings(principal,raw.revision,{activeProvider:raw.activeProvider,models:raw.models});
  return json({settings,audit:await readAISettingsAudit(),keyConfigured:keyStatus()});
 }catch(error){const code=error instanceof Error?error.message:"ai_settings_unavailable";
  return code==="ai_settings_changed"?json({code,error:"Settings changed in another session. Reload before saving."},409)
   :code==="invalid_ai_settings"||error instanceof SyntaxError?json({code:"invalid_ai_settings",error:"Choose a supported provider and valid model names for every role."},400)
   :json({code:"ai_settings_unavailable",error:"AI provider settings could not be saved."},503);
 }
}
