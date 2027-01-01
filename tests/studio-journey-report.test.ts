import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import sharp from "sharp";
import {resetLocalDbForTests,sql} from "../src/lib/db";
import {studioReport,studioReportImage} from "../src/lib/studio-live/journey-report";

const hash=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
const id="private-journey",other="other-client",version="a".repeat(64),campaign="b".repeat(64);
async function addBlob(kind:string,body:Buffer,owner=id,edition=version,digest=hash(body)){
  await sql("insert into imprint_studio_blobs(session_id,identity_digest,digest,kind,body) values($1,$2,$3,$4,$5)",
    [owner,edition,digest,kind,body]);
  return {id:digest,digest};
}

test("Studio report projects stored evidence, decisions, checks and private images within one session",async()=>{
  await resetLocalDbForTests();
  assert.deepEqual(await studioReport(id),{editions:[]});
  for(const owner of [id,other]){
    await sql("insert into sessions(id,resume_token_hash,semantic_consent) values($1,$2,true)",[owner,"private-token-"+owner]);
    await sql("insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload) values($1,'ava:v1:state',1,$2)",
      [owner,JSON.stringify({consent_revision:0})]);
    for(const [i,edition] of [version,campaign].entries()){
      const revision=i+1,brief={version:1,epoch:0,interview:1,sessionId:owner,revision,foundation:{},studio:{edition}};
      await sql(`insert into imprint_brief_versions(session_id,project_key,revision,epoch,interview,payload)
        values($1,'imprint:v1:brief',$2,0,1,$3)`,[owner,revision,JSON.stringify(brief)]);
    }
    await sql("insert into imprint_studio_runs(session_id,identity_digest,public_topic,expires_at) values($1,$2,$3,now())",
      [owner,version,owner===id?"Local goods":"unrelated record"]);
  }
  await sql(`insert into imprint_studio_runs(session_id,identity_digest,public_topic,expires_at,parent_digest,
    campaign_id,campaign_title,campaign_brief) values($1,$2,'Food',now(),$3,'summer','Summer','A summer picnic')`,[id,campaign,version]);
  const source=sharp({create:{width:12,height:10,channels:3,background:"#acdb11"}});
  const png=await source.png().toBuffer(),jpg=await source.jpeg().toBuffer();
  const board=await addBlob("board",png),page=await addBlob("page",jpg),kit=await addBlob("kit",Buffer.from("not-an-image"));
  const lock={sessionId:id,identityDigest:version};
  const research=await addBlob("research",Buffer.from(JSON.stringify({scope:"boards",lock,
    research:{text:"Printed texture carries the brand.",sources:[{url:"https://studio.example/project?token=never-show#extra",title:"Reference"}],
      findings:[{text:"Paper stock",basis:"written",sources:[0]}]},plan:{concepts:[{title:"Fold",
        presentation:{reason:"Makes opening a ritual",observation:"A folded invitation",providerKey:"never-show"}}]}})));
  await addBlob("research",Buffer.from(JSON.stringify({lock,operation:"boards:1",imageModel:"test-image",output:board,
    prompt:"Use paper stock with block lettering. Bearer never-show data:image/png;base64,never-show",
    headers:{authorization:"never-show"}})));
  await addBlob("research",Buffer.from(JSON.stringify({operation:"boards:1",prompt:"never-show",output:board})));
  await addBlob("research",Buffer.from(JSON.stringify({lock:{...lock,sessionId:other},scope:"case",research:{text:"never-show"}})));
  await addBlob("research",Buffer.from("malformed private JSON"));
  const invalid=await addBlob("board",Buffer.from("wrong MIME")),badDigest=await addBlob("page",png,id,version,"f".repeat(64));
  await addBlob("research",png,other);
  await addBlob("guide",jpg,id,campaign);
  const payload={boardResearch:research,state:{stage:"revealed",boards:[{id:"one",title:"Fold",asset:board}],
      selectedBoardId:"one",approvalRevision:9,pdf:{story:"The case study"}},
    deliveryApproval:{mode:"client-testing",version:"c".repeat(64),verifiedPaths:["Pages/01.jpg"],secret:"never-show"},
    files:{pages:[page],spreads:[{kind:"cover",title:"Into summer"}],kit},neverInclude:"never-show"};
  await sql("update imprint_studio_runs set payload=$3::jsonb where session_id=$1 and identity_digest=$2",[id,version,JSON.stringify(payload)]);
  await sql(`insert into imprint_studio_dispatch(session_id,identity_digest,revision,operation,output_digest,received_at,provider_cost_usd)
    values($1,$2,7,$3,$4,now(),0.17)`,[id,version,"pending:"+"d".repeat(64)+":client-testing:boards:1",board.digest]);
  const {editions}=await studioReport(id);
  assert.equal(editions.length,2);
  const [main,summer]=editions;
  assert.equal(main.choices.selectedBoard,"one");
  assert.equal(main.outputs.boards?.[0].selected,true);
  assert.equal(main.outputs.pages?.[0].image,page.digest);
  assert.equal(main.delivery.status,"client-testing");
  assert.deepEqual(main.delivery.manifest,["Pages/01.jpg"]);
  assert.equal(main.activity[0].stage,"boards:1");
  assert.equal(main.activity[0].costUsd,"0.17");
  assert.equal(summer.campaign?.title,"Summer");assert.equal(summer.images.length,0);
  assert.equal(main.images.find(i=>i.digest===page.digest)?.label,"Case study page 1");
  assert.equal(main.images.find(i=>i.digest===board.digest)?.mime,"image/png");
  const json=JSON.stringify(editions);
  assert.match(json,/A folded invitation/);assert.match(json,/Paper stock/);
  assert.match(json,/Use paper stock/);assert.match(json,/https:\/\/studio.example\/project/);
  assert.doesNotMatch(json,/never-show|unrelated record|private-token|private JSON|data:image|pending:|token=|authorization/i);

  const image=await studioReportImage(id,version,page.digest);
  assert.equal(image?.mime,"image/jpeg");assert.deepEqual(Buffer.from(image!.bytes),jpg);
  assert.equal(await studioReportImage(other,version,page.digest),undefined);
  assert.equal(await studioReportImage(id,campaign,board.digest),undefined);
  assert.equal(await studioReportImage(id,campaign,page.digest),undefined);
  assert.equal(await studioReportImage(other,version,board.digest),undefined);
  for(const value of [invalid,badDigest,kit,research])assert.equal(await studioReportImage(id,version,value.digest),undefined);
  assert.equal(await studioReportImage(id,version,"not-a-digest"),undefined);
  await sql("update sessions set semantic_consent=false where id=$1",[id]);
  assert.equal(await studioReportImage(id,version,page.digest),undefined);
  assert.deepEqual(await studioReport(id),{editions:[]});
  await sql("update sessions set semantic_consent=true,semantic_consent_revision=2 where id=$1",[id]);
  await sql("update discovery_assessment_groups set payload=$2 where session_id=$1",[id,JSON.stringify({consent_revision:2})]);
  assert.equal(await studioReportImage(id,version,page.digest),undefined);
  assert.deepEqual(await studioReport(id),{editions:[]});
});
