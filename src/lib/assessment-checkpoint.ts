import {sql} from "./db";
import {sha256} from "./http";
import type {Evidence,Gap} from "./followup";
const VERSION="E342-v1";
export function assessmentCheckpoint(id:string,scope:string,revision:string,evidence:Evidence[]){
 const key=sha256(JSON.stringify([VERSION,scope,revision,evidence]));
 return {
  async load(group:number):Promise<unknown>{
   const [row]=await sql<{payload:unknown}>("select payload from discovery_assessment_groups where session_id=$1 and evidence_key=$2 and group_no=$3",[id,key,group]);
   return row?.payload??null;
  },
  async save(group:number,gaps:Gap[],provider:string){
   await sql("insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload) select id,$2,$3,$4::jsonb from sessions where id=$1 and phase='review' on conflict(session_id,evidence_key,group_no) do nothing",[id,key,group,JSON.stringify({gaps,provider})]);
  }
 };
}
