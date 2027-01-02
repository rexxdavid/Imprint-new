import {randomUUID} from "node:crypto";
import {sql} from "./db";
import {clientTesting} from "./client-testing";

export const journeyPrefix="journey:v1:";
export type Rating={stage:string;item:string;version:string;score:number;comment:string};
export type JourneyEvent=
 | import("./identity-engine/logo-diagnostics").LogoReview
 | {kind:"rating";rating:Rating;revision:number}
 | {kind:"research";engine:string;run?:string;purpose:string;query:string;result:string;sources:{title:string;url:string}[]}
 | {kind:"directions";revision:number;status:string;scope:string;options?:string[];selection?:string}
 | {kind:"names";revision:number;action:string;selection?:string;rounds:{run:string;mode:string;names:string[];saved:string[];rejected:string[];scores:Record<string,number>;reasons?:Record<string,string>}[]}
 | {kind:"studio";edition:string;revision:number;action:string;subject?:string;note?:string;outputs?:string[]}
 | {kind:"identity";revision:number;stage:string;decisions:string[];palette:string[];fonts:string[]};

// New keys, never assessment hashes. Session deletion cascades to this journal.
// Only structured public search evidence, founder actions and display values
// belong here. No provider bodies, cookies, private API headers or binary data.
export async function journal(id:string,event:JourneyEvent,nonce:string=randomUUID(),epoch?:number){
  if(!clientTesting())return false;
  // Rating writes hold the session lock. Two edits may share the same
  // timestamp, and the random request ID is not a chronological tie-breaker.
  const rows=await sql(`insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload,created_at)
    select s.id,$2,4,jsonb_build_object('epoch',s.semantic_consent_revision,'event',$3::jsonb),
      case when $5::boolean then greatest(clock_timestamp(),
        (select max(j.created_at)+interval '1 microsecond' from discovery_assessment_groups j
         where j.session_id=s.id and j.group_no=4 and j.evidence_key like 'journey:v1:rating:%'))
      else clock_timestamp() end
    from sessions s join discovery_assessment_groups a on s.id=a.session_id and a.evidence_key='ava:v1:state' and a.group_no=1
    where s.id=$1 and s.semantic_consent and a.payload->'consent_revision'=to_jsonb(s.semantic_consent_revision)
    and ($4::integer is null or s.semantic_consent_revision=$4)
    on conflict(session_id,evidence_key,group_no) do nothing returning 1`,
    [id,journeyPrefix+event.kind+":"+nonce,JSON.stringify(event),epoch??null,event.kind==="rating"]);
  return !!rows.length;
}
export {reportText,reportUrl as publicSource} from "./report-safe";
