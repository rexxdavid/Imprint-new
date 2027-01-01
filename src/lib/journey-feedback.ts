import {bounded,consented,snapshot,Problem} from "./ava-api";
import {clientTesting} from "./client-testing";
import {sql,transaction} from "./db";
import {json,sha256,isSameOriginRequest} from "./http";
import {journal,journeyPrefix,type Rating} from "./journey-log";

const fields=["ava","strategy","naming","logo","identity","studio","delivery"];
const valid=(value:unknown,max:number):value is string=>typeof value==="string"&&!!value.trim()&&value.length<=max&&!/[\p{Cc}\p{Cf}]/u.test(value);
export async function feedback(request:Request,token:string){
  if(!clientTesting())return json({enabled:false});
  if(request.method!=="POST"||!isSameOriginRequest(request)||request.headers.get("content-type")?.split(";")[0]!=="application/json")
    return json({error:"invalid_request"},403);
  try{
    const body=JSON.parse((await bounded(request,8192)).toString("utf8"));
    const {action,stage,item,version,score,comment="",requestId}=body??{};
    if(!fields.includes(stage)||!valid(item,240)||!valid(version,180)||!["read","rate"].includes(action))
      return json({error:"invalid_target"},400);
    if(action==="rate"&&(!Number.isInteger(score)||score<1||score>10||typeof comment!=="string"||comment.length>1000||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(comment)||typeof requestId!=="string"||!(/^[a-f0-9-]{36}$/i.test(requestId))))
      return json({error:"invalid_rating"},400);
    return await transaction(async()=>{
      const {owner,row,ai}=await snapshot(token,action==="rate");
      if(!consented({owner,row,ai}))return json({enabled:false},403);
      const epoch=owner.semantic_consent_revision;
      const key=sha256(JSON.stringify([epoch,stage,item,version]))+":";
      const rating:Rating={stage,item,version,score,comment:comment.trim()};
      if(action==="rate"){
        const nonce=key+requestId;
        if(await journal(owner.id,{kind:"rating",revision:row.revision,rating},nonce,epoch))return json({saved:true});
        const [match]=await sql("select 1 from discovery_assessment_groups where session_id=$1 and group_no=4 and evidence_key=$2 and payload#>'{event,rating}'=$3::jsonb",
          [owner.id,journeyPrefix+"rating:"+nonce,JSON.stringify(rating)]);
        return match?json({saved:true}):json({error:"conflict"},409);
      }
      const [old]=await sql<{score:number;comment:string}>(`select (payload#>>'{event,rating,score}')::int as score,
        payload#>>'{event,rating,comment}' as comment from discovery_assessment_groups
        where session_id=$1 and evidence_key like $2 and group_no=4 and payload->'epoch'=to_jsonb($3::int)
        order by created_at desc,evidence_key desc limit 1`,[owner.id,journeyPrefix+"rating:"+key+"%",epoch]);
      return json({enabled:true,feedback:old??null});
    });
  }catch(error){
    if(error instanceof Problem)return json({error:"unavailable"},error.status);
    return json({error:"feedback_unavailable"},error instanceof SyntaxError?400:503);
  }
}
