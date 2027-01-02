import {createCipheriv,createDecipheriv,createHmac,randomBytes} from "node:crypto";
import {sql} from "../db";
import {sha256} from "../http";
import {ensure} from "./logo-engine";

// No provider parameters or artwork in request_limits. Use the authenticated
// ticket secret so copying a request id alone cannot reveal another reply.
export function redrawRecovery(session:string,id:string,body:Record<string,unknown>){
  const hold="identity:paid-logo:1:hold:"+sha256(id);
  const binding=sha256(JSON.stringify([hold,body.ticket,body.action,body.index,body.feedback]));
  const key=createHmac("sha256",session).update("imprint/redraw-reply/v1\0"+binding).digest();
  function seal(result:Record<string,unknown>){
    const iv=randomBytes(12);
    const cipher=createCipheriv("aes-256-gcm",key,iv);
    const bytes=Buffer.concat([cipher.update(JSON.stringify(result)),cipher.final()]);
    return Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString("base64");
  }
  function open(sealed:string){
    const bytes=Buffer.from(sealed,"base64");
    const decipher=createDecipheriv("aes-256-gcm",key,bytes.subarray(0,12));
    decipher.setAuthTag(bytes.subarray(12,28));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString()) as Record<string,unknown>;
  }
  async function save(result:Record<string,unknown>){
    const updated=await sql("update imprint_logo_redraw_replies set sealed=$3 where hold_key=$1 and binding=$2 and sealed is null returning hold_key",[hold,binding,seal(result)]);
    ensure(updated.length===1,"The redraw could not be saved.","reply_unavailable",503);
  }
  return {
    async lookup(){
      const [row]=await sql<{hits:number;binding:string|null;sealed:string|null}>(
        "select l.hits,r.binding,r.sealed from request_limits l left join imprint_logo_redraw_replies r "+
        "on r.hold_key=l.bucket and r.expires_at>now() where l.bucket=$1",[hold]);
      if(!row){
        ensure(!body.recoverOnly,"No matching redraw was found. No new request was made.","redraw_not_found",409);
        return;
      }
      ensure(row.binding===binding,"The original request is unavailable. No new request was made.","duplicate_request",409);
      const reply=row.sealed?open(row.sealed):undefined;
      ensure(reply?.failedAttempt!=="retryable","The drawing failed. You can try again.","redraw_retry_available",409);
      ensure(reply?.failedAttempt!=="replaced","A new attempt was already requested.","duplicate_request",409);
      ensure(row.hits<=0,"Your redraw is awaiting a receipt. We won’t request it twice.","redraw_pending",409);
      ensure(reply,"The receipt was settled but the image was not received. Contact support before starting again.","redraw_output_missing",409);
      return reply;
    },
    async reserve(){
      await sql("delete from imprint_logo_redraw_replies where expires_at<=now()");
      await sql("insert into imprint_logo_redraw_replies(hold_key,binding) values($1,$2)",[hold,binding]);
    },
    save,
    markFailed:(attempt:number)=>save({failedAttempt:"retryable",attempt}),
    // Called inside the replacement reservation transaction. An encrypted
    // failure authorizes a single fresh attempt for this exact signed stage.
    async claimRetry(){
      const [row]=await sql<{sealed:string|null}>(
        "select sealed from imprint_logo_redraw_replies where hold_key=$1 and binding=$2 and expires_at>now() for update",
        [hold,binding]);
      const previous=row?.sealed?open(row.sealed):undefined;
      ensure(previous?.failedAttempt==="retryable",
        "No failed drawing is available to retry.","retry_unavailable",409);
      await sql("update imprint_logo_redraw_replies set sealed=$2 where hold_key=$1",[hold,seal({failedAttempt:"replaced"})]);
      return (typeof previous.attempt==="number"?previous.attempt:1)+1;
    },
  };
}
