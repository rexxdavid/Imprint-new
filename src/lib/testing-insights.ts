import {sql} from "./db";
import {json} from "./http";

const stages={ava:"Ava",strategy:"Brand direction",naming:"Naming",logo:"Logo",
  identity:"Core elements",studio:"Studio",delivery:"Delivery"};
const engines={ava:"Ava",foundation:"Brand direction",naming:"Naming",logo:"Logo",core:"Core elements",studio:"Studio"};
const minimum=3;
const below=7;
export type TestingInsights={
  minimum:number; below:number;
  ratings:{stage:string;sessions:number;average:number;review:boolean}[];
  searches:{engine:string;sessions:number}[];
};
type Result =
  | {kind:"ratings";name:keyof typeof stages;sessions:number;average:number;review:boolean}
  | {kind:"searches";name:keyof typeof engines;sessions:number};

// Called only behind admin authentication. A single snapshot checks both the
// current grant and event epoch. Deduplicate at database timestamp precision,
// then give each interview one vote per stage, however many items it rated.
// Only grouped values leave the database. Comments, queries and item names
// stay in the individual journey, and this endpoint never writes or trains.
export async function testingInsights():Promise<Response> {
  try {
    const rows=await sql<Result>(`
      with consented as (
        select s.id,to_jsonb(s.semantic_consent_revision) as epoch
        from sessions s join discovery_assessment_groups a on a.session_id=s.id
          and a.group_no=1 and a.evidence_key='ava:v1:state'
        where s.semantic_consent and a.payload->'consent_revision'=to_jsonb(s.semantic_consent_revision)
      ), ratings as (
        select s.id,j.created_at,j.evidence_key,j.payload#>>'{event,rating,stage}' as stage,
          j.payload#>>'{event,rating,item}' as item,j.payload#>>'{event,rating,version}' as version,
          j.payload#>'{event,rating,score}' as score
        from consented s join discovery_assessment_groups j on j.session_id=s.id
          and j.payload->'epoch'=s.epoch and j.group_no=4
        where j.evidence_key like 'journey:v1:rating:%' and j.payload#>>'{event,kind}'='rating'
      ), latest as (
        select distinct on(id,stage,item,version) id,stage,score from ratings
        where stage=any($1::text[]) and btrim(item)<>'' and btrim(version)<>''
        order by id,stage,item,version,created_at desc,evidence_key desc
      ), by_interview as (
        select id,stage,avg(score::numeric) as score from latest
        where jsonb_typeof(score)='number' and score::text ~ '^([1-9]|10)$'
        group by id,stage
      )
      select 'ratings' as kind,stage as name,count(*)::int as sessions,
        round(avg(score),1)::float8 as average,count(*) filter(where score<$4::int)>=$3::int as review
      from by_interview group by stage having count(*)>=$3::int
      union all
      select 'searches',j.payload#>>'{event,engine}',count(distinct s.id)::int,null,null
      from consented s join discovery_assessment_groups j on j.session_id=s.id
        and j.payload->'epoch'=s.epoch and j.group_no=4
      where j.evidence_key like 'journey:v1:research:%' and j.payload#>>'{event,kind}'='research'
        and j.payload#>>'{event,engine}'=any($2::text[])
        and j.payload#>>'{event,result}' in ('failed','unavailable')
      group by j.payload#>>'{event,engine}' having count(distinct s.id)>=$3::int
      order by kind,review desc,average,name`,[Object.keys(stages),Object.keys(engines),minimum,below]);
    const report:TestingInsights={minimum,below,ratings:[],searches:[]};
    for (const row of rows) {
      if(row.kind==="ratings") report.ratings.push({stage:stages[row.name],sessions:row.sessions,average:row.average,review:row.review});
      else report.searches.push({engine:engines[row.name],sessions:row.sessions});
    }
    return json(report);
  } catch {
    return json({error:"testing_insights_unavailable"},503);
  }
}
