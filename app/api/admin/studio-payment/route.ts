import {adminSessionValid,openAdminSession} from "../../../../src/lib/auth";
import {isSameOriginRequest,json,readCookie,sha256} from "../../../../src/lib/http";
import {confirmStudioPayment,readStudioPayment} from "../../../../src/lib/studio-payment";
export const runtime="nodejs";
export const dynamic="force-dynamic";
async function actor(r:Request){const token=openAdminSession(readCookie(r,"imprint_admin"));return token&&await adminSessionValid(token)?"admin-session:"+sha256(token).slice(0,32):null;}
export async function GET(request:Request){
  if(!await actor(request))return json({error:"Sign in required."},401);
  const id=new URL(request.url).searchParams.get("session")??"";if(!/^[-\w]{1,128}$/.test(id))return json({error:"Choose a session."},400);
  return json({payment:await readStudioPayment(id)});
}
export async function POST(request:Request){
  const principal=await actor(request);if(!principal)return json({error:"Sign in required."},401);
  if(!isSameOriginRequest(request))return json({error:"Forbidden"},403);
  try{
    const text=await request.text();if(text.length>1000)throw Error("invalid_payment_confirmation");
    const raw=JSON.parse(text);if(!raw||Object.keys(raw).sort().join(",")!=="confirmed,reference,sessionId"||raw.confirmed!==true)throw Error("invalid_payment_confirmation");
    const payment=await confirmStudioPayment({sessionId:raw.sessionId,reference:raw.reference},principal);
    return json({payment});
  }catch(error){const code=error instanceof Error?error.message:"payment_confirmation_failed";const known=["invalid_payment_confirmation","payment_session_not_found","payment_already_confirmed","payment_reference_already_used"].includes(code);return json({code:known?code:"payment_confirmation_failed",error:known?"Check the session and verified receipt. A receipt can confirm only one session.":"Payment confirmation could not be saved."},known?400:503);}
}
