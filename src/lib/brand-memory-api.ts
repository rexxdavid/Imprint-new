import {bounded,consented,snapshot,Problem} from "./ava-api";
import {sql,transaction} from "./db";
import {isSameOriginRequest,json} from "./http";
import {readSharedBrief,studioBrief,BriefChanged} from "./shared-brief-store";
import {createIdentityStore} from "./identity-engine/store";
import {recallBrandMemory,type MemoryItem,matchMemory} from "./brand-memory";
import {sharedInputs} from "./shared-brief";
import {privateAvaText} from "./ava-privacy";
import {restrictedUse} from "./ava-publication";
import {digestOf} from "./identity-engine/digest";
import type {RunData} from "./studio-live/project";

// Never accept a project, version, user id, or email from the caller. Keep
// the lookup out of URL logs, the journey journal and provider requests.
export async function readBrandMemory(request:Request,token:string){
  if(request.method!=="POST"||!isSameOriginRequest(request))return json({error:"forbidden"},403);
  if(request.headers.get("content-type")?.split(";")[0]!=="application/json")return json({error:"invalid_request"},400);
  try{
    const body=JSON.parse((await bounded(request,2048)).toString("utf8"));
    if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>k!=="query")||
        (body.query!==undefined&&(typeof body.query!=="string"||body.query.length>180||/[\p{Cc}\p{Cf}]/u.test(body.query))))
      return json({error:"invalid_request"},400);
    return await transaction(async()=>{
      const s=await snapshot(token,true);
      if(!consented(s))return json({error:"consent_required"},403);
      if(!s.row.memory.done||s.row.lease||s.row.busy)return json({error:"review_pending"},409);
      const id=s.owner.id,b=await readSharedBrief(sql,id);
      if(!b?.memory)return json({error:"no_current_memory"},404);
      sharedInputs(b,s.row.memory,s.owner.semantic_consent_revision,s.row.revision);
      const items=recallBrandMemory(b);
      // Return approved display values only. Admin reports and private
      // production documents are deliberately not used as a lookup source.
      const decision=(field:string,text:string,source:string,status="approved")=>{
        if(text&&text.length<=240&&!privateAvaText(text)&&!restrictedUse(text)&&
          !/[\p{Cc}\p{Cf}@<>]|https?:|www\.|(?:data|javascript):/iu.test(text))
          items.push({kind:"decision",field,status,text,source} satisfies MemoryItem);
      };
      if(b.identity&&["approved","handoff"].includes(b.identity.stage)){
        const state=await createIdentityStore(id,{sql,transaction}).readState();
        const verified=await studioBrief(sql,id,state);
        if(!verified||verified.revision!==b.revision||state.context?.session_id!==id)
          return json({error:"review_pending"},409);
        const src="Identity revision "+b.identity.revision;
        for(const f of state.typography?.roles??[])decision("type",f.role+" — "+f.face.family+" "+f.face.weights_used.join(", "),src);
        for(const c of state.colour?.roles??[])decision("colour",c.role+" — "+c.name+" "+c.hex,src);
        if(b.studio){
          const [run]=await sql<{payload:RunData}>("select payload from imprint_studio_runs where session_id=$1 and identity_digest=$2 and revision=$3 and stopped=false",
            [id,b.studio.edition,b.studio.revision]);
          const d=run?.payload,st=d?.state;
          if(st&&st.stage===b.studio.stage&&st.lock.sessionId===id&&st.lock.identityDigest===b.studio.edition){
            const version="Studio revision "+b.studio.revision;
            if(d.coreApproval?.by==="founder"&&d.coreApproval.identityDigest===b.studio.edition&&d.developedCore&&
                d.coreApproval.designDigest===digestOf(d.developedCore))decision("core",d.developedCore.idea,version);
            const board=st.boards.find(x=>x.id===st.selectedBoardId);
            if(board)decision("moodboard",board.title,version,"selected");
            if(st.approvalRevision&&!st.changes.length)for(const app of st.applications??[])decision("application",app.title,version);
          }
        }
      }
      return json({revision:b.revision,items:matchMemory(items,body.query)});
    });
  }catch(e){
    const status=e instanceof Problem?e.status:e instanceof BriefChanged?409:e instanceof SyntaxError?400:503;
    return json({error:"memory_unavailable"},status);
  }
}
