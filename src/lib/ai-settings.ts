import {sql,transaction} from "./db";

export type AIProvider="openai"|"openrouter";
export const AI_ROLES=["ava","summary","naming","critic","studioPlanner","copy","vision","image","transcription","speech","realtime"] as const;
export type AIRole=typeof AI_ROLES[number];
export type AIModels=Record<AIProvider,Record<AIRole,string>>;
export type AISettings={revision:number;activeProvider:AIProvider;models:AIModels;changedAt:string|null;changedBy:string};
export type AISettingsSql=<T=Record<string,unknown>>(text:string,params?:unknown[])=>Promise<T[]>;
type Row={revision:number;active_provider:AIProvider;models:AIModels;changed_at:string|Date;changed_by:string};

export function defaultAISettings():AISettings{
  return {revision:0,activeProvider:"openai",changedAt:null,changedBy:"default",models:{
    openai:{ava:"gpt-4.1",summary:"gpt-5.4",naming:"gpt-4.1",critic:"gpt-5.4",studioPlanner:"gpt-5.4",copy:"gpt-4.1",vision:"gpt-4.1",image:"gpt-image-2.6-flare",transcription:"gpt-4o-transcribe",speech:"gpt-4o-mini-tts",realtime:"gpt-realtime"},
    openrouter:{ava:"openai/gpt-4.1",summary:"openai/gpt-5.4",naming:"openai/gpt-4.1",critic:"openai/gpt-5.4",studioPlanner:"openai/gpt-5.4",copy:"openai/gpt-4.1",vision:"openai/gpt-4.1",image:"openai/gpt-image-2.6-flare",transcription:"microsoft/mai-transcribe-2.5",speech:"openai/gpt-4o-mini-tts",realtime:"openai/gpt-realtime-2.1"}
  }};
}
function validModels(v:unknown):v is AIModels{
  if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).sort().join(",")!=="openai,openrouter")return false;
  return (["openai","openrouter"] as const).every(provider=>{
    const map=(v as AIModels)[provider];
    return map&&typeof map==="object"&&!Array.isArray(map)&&Object.keys(map).sort().join(",")===[...AI_ROLES].sort().join(",")&&
      AI_ROLES.every(role=>typeof map[role]==="string"&&map[role].length<=120&&
        (provider==="openai"?/^[a-zA-Z0-9][a-zA-Z0-9_.:-]+$/:/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.:/-]+$/).test(map[role])&&
        !/^sk-|secret|password|bearer/i.test(map[role]));
  });
}
function fromRow(row:Row):AISettings{
  if(!["openai","openrouter"].includes(row.active_provider)||!validModels(row.models)||!Number.isSafeInteger(row.revision))throw Error("invalid_ai_settings");
  return {revision:row.revision,activeProvider:row.active_provider,models:row.models,changedAt:new Date(row.changed_at).toISOString(),changedBy:row.changed_by};
}
// Read on every operation: an admin change takes effect without process restart.
export async function readAISettings(query:AISettingsSql=sql):Promise<AISettings>{
  const [row]=await query<Row>("select revision,active_provider,models,changed_at,changed_by from imprint_ai_settings where id=1");
  return row?fromRow(row):defaultAISettings();
}
export async function saveAISettings(actor:string,revision:number,raw:unknown):Promise<AISettings>{
  if(!/^admin-session:[a-f0-9]{32}$/.test(actor))throw Error("invalid_admin_actor");
  if(!raw||typeof raw!=="object"||Object.keys(raw).sort().join(",")!=="activeProvider,models")throw Error("invalid_ai_settings");
  const input=raw as Pick<AISettings,"activeProvider"|"models">;
  if(!["openai","openrouter"].includes(input.activeProvider)||!validModels(input.models)||!Number.isSafeInteger(revision)||revision<0)throw Error("invalid_ai_settings");
  return transaction(async()=>{
    const initial=defaultAISettings();
    await sql("insert into imprint_ai_settings(id,revision,active_provider,models,changed_by) values(1,0,'openai',$1::jsonb,'default') on conflict(id) do nothing",[JSON.stringify(initial.models)]);
    const [row]=await sql<Row>("select revision,active_provider,models,changed_at,changed_by from imprint_ai_settings where id=1 for update");
    const before=fromRow(row);
    if(before.revision!==revision)throw Error("ai_settings_changed");
    const [saved]=await sql<Row>("update imprint_ai_settings set revision=revision+1,active_provider=$1,models=$2::jsonb,changed_at=now(),changed_by=$3 where id=1 returning revision,active_provider,models,changed_at,changed_by",[input.activeProvider,JSON.stringify(input.models),actor]);
    const after=fromRow(saved);
    await sql("insert into imprint_ai_settings_audit(revision,actor,before_settings,after_settings) values($1,$2,$3::jsonb,$4::jsonb)",[after.revision,actor,JSON.stringify(before),JSON.stringify(after)]);
    return after;
  });
}
export async function readAISettingsAudit(query:AISettingsSql=sql){
  const rows=await query<{revision:number;actor:string;changed_at:string|Date;before_settings:AISettings;after_settings:AISettings}>("select revision,actor,changed_at,before_settings,after_settings from imprint_ai_settings_audit order by revision desc limit 100");
  return rows.map(r=>({revision:r.revision,actor:r.actor,changedAt:new Date(r.changed_at).toISOString(),before:r.before_settings,after:r.after_settings}));
}
