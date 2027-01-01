import {sql,transaction} from "./db";
type Query=<T=Record<string,unknown>>(text:string,params?:unknown[])=>Promise<T[]>;
export type StudioPayment={sessionId:string;status:"confirmed";reference:string;confirmedAt:string;confirmedBy:string};

// FUTURE FOUNDER POLICY: lifetime top-up/refund caps belong here once the
// founder sets them. No lifetime cap or refund limit is currently enforced.
export async function hasConfirmedStudioPayment(sessionId:string,query:Query=sql):Promise<boolean>{
  const [row]=await query<{confirmed:boolean}>("select true as confirmed from imprint_studio_payments where session_id=$1 and status='confirmed'",[sessionId]);
  return row?.confirmed===true;
}
export async function readStudioPayment(sessionId:string,query:Query=sql):Promise<StudioPayment|null>{
  const [row]=await query<StudioPayment>(`select session_id as "sessionId",status,reference,confirmed_at as "confirmedAt",confirmed_by as "confirmedBy" from imprint_studio_payments where session_id=$1`,[sessionId]);
  return row?{...row,confirmedAt:new Date(row.confirmedAt).toISOString()}:null;
}
export async function confirmStudioPayment(input:{sessionId:string;reference:string},actor:string){
  if(!/^admin-session:[a-f0-9]{32}$/.test(actor))throw Error("payment_admin_required");
  if(!input||Object.keys(input).sort().join(",")!=="reference,sessionId"||!/^[-\w]{1,128}$/.test(input.sessionId)||
    typeof input.reference!=="string"||!/^[-\w.:/]{3,160}$/.test(input.reference))throw Error("invalid_payment_confirmation");
  return transaction(async()=>{
    const [owner]=await sql<{id:string}>("select id from sessions where id=$1 for update",[input.sessionId]);
    if(!owner)throw Error("payment_session_not_found");
    const previous=await readStudioPayment(input.sessionId);
    if(previous){if(previous.reference!==input.reference)throw Error("payment_already_confirmed");return previous;}
    const [duplicate]=await sql("select session_id from imprint_studio_payments where reference=$1",[input.reference]);
    if(duplicate)throw Error("payment_reference_already_used");
    await sql("insert into imprint_studio_payments(session_id,status,reference,confirmed_by) values($1,'confirmed',$2,$3)",[input.sessionId,input.reference,actor]);
    await sql("insert into imprint_studio_payment_audit(session_id,actor,event,reference) values($1,$2,'payment_confirmed',$3)",[input.sessionId,actor,input.reference]);
    return readStudioPayment(input.sessionId);
  });
}
