import {saveDirection} from "./shared-brief";
import {sql} from "./db";
import {approvedClientRuntime,approvedQaRuntime} from "./ava-runtime";
import {chosen,ensure,strategyReady,type StrategySource,type Study} from "./strategy";

const key="strategy:v1:direction";
// The interview-only path uses saved Ava evidence and has no provider access.
export function strategyEnabled(){
  return !process.env.IMPRINT_ACCEPTANCE_SYNTHETIC && (approvedClientRuntime()||approvedQaRuntime());
}
export function strategyConfig(){
  const {IMPRINT_STRATEGY_ENABLED,IMPRINT_STRATEGY_OPENAI_KEY:apiKey,IMPRINT_STRATEGY_MODEL:model,
    IMPRINT_STRATEGY_SESSION_ID:id}=process.env;
  if(IMPRINT_STRATEGY_ENABLED!=="1"||!id||!strategyEnabled())return;
  // Legacy per-session grant controls authorisation only. Runtime provider
  // settings control the actual credential and model at dispatch.
  return {apiKey:"",model:"runtime-selected",id};
}
// Every caller holds the session lock. One pilot grant per session. Neither
// updating Ava answers nor withdrawing/regranting consent buys a second study.
export async function readStrategy(id:string){
  const [row]=await sql<{payload:Study}>("select payload from discovery_assessment_groups where session_id=$1 and evidence_key=$2 and group_no=3 for update",[id,key]);
  return row?.payload;
}
export async function saveStrategy(id:string,study:Study){
  const payload=JSON.stringify(study);
  await saveDirection(sql,id,study);
  ensure(Buffer.byteLength(payload)<48_000);
  await sql("insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload) values($1,$2,3,$3::jsonb) on conflict(session_id,evidence_key,group_no) do update set payload=excluded.payload",[id,key,payload]);
}
export async function selectionFor(id:string,source:StrategySource) {
  if(!strategyEnabled())return;
  const s=await readStrategy(id);
  return s&&strategyReady(s,source)?{choice:chosen(s),status:s.status,revision:s.revision}:undefined;
}
