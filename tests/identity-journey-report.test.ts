import {test} from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {resetLocalDbForTests,sql,transaction} from "../src/lib/db";
import {digestOf} from "../src/lib/identity-engine/digest";
import {identityReport,identityReportImage} from "../src/lib/identity-engine/journey-report";
import {proofSvg} from "../src/lib/identity-engine/production-formats";
import {createIdentityStore,freshIdentityState} from "../src/lib/identity-engine/store";
import type {IdentityState} from "../src/lib/identity-engine/types";

test("Identity journey reports trace saved artwork, choices and evidence without credentials or inline images",async t=>{
  await resetLocalDbForTests();t.after(resetLocalDbForTests);
  const id="journey-client",other="other-client",at="2026-12-30T10:00:00.000Z";
  for(const client of [id,other]){
    await sql("insert into sessions(id,resume_token_hash,semantic_consent,semantic_consent_revision) values($1,$2,true,2)",[client,"owner-"+client]);
    await sql("insert into discovery_assessment_groups(session_id,evidence_key,group_no,payload) values($1,'ava:v1:state',1,$2)",[client,JSON.stringify({consent_revision:2})]);
  }
  const png=await sharp({create:{width:96,height:36,channels:3,background:"#336633"}}).png().toBuffer();
  const image="data:image/png;base64,"+png.toString("base64");
  const insert=async(study:string,revision:number,epoch:number,content:string)=>{
    const source="1".repeat(64);
    const record={schema:"imprint-logo-study/1",id:study,revision,clientStudy:true,
      source:{sourceRevision:source,secret:"private-credential"},brief:{name:content},
      study:{queries:["bookbinding studios"],findings:["A single line links the covers.","Authorization: Bearer secret"],
        sources:[{title:"Book covers",url:"https://press.example/books?token=private#fragment"},
          {title:"private",url:"https://admin:secret@example.org/"},{title:"unsafe",url:"javascript:alert(1)"}],
        references:[{source:1,observation:"The binding leaves the spine visible."}],
        directions:[{title:"Open book",idea:"Facing pages",construction:"Offset folds",rationale:"The signature lies flat.",
          process:{source:"Bound books",extraction:"Centre spread",application:"Two strokes"}}]},
      events:[{at,action:"Selected a direction",detail:"Open book"},{at,action:"Retry",detail:"password=private-credential"}],
      choice:{index:0,version:0},book:{0:[{image,model:"sk-secret",development:{rough:image,master:image,critique:"Visible at small sizes."}},
        {image:"data:image/png;base64,"+Buffer.from("<svg onload='a'/>").toString("base64")}]},
      core:{index:0,version:0,mark:0},marks:{0:[{ink:"#345678",art:{paths:["M10 10 L90 10 L50 90 Z"]},
        story:"An open leaf."},{component:{png:image}},{art:{paths:["<script>"]}}]},
      evidence:[{file:image}],privateNotes:"Undisclosed"};
    await sql(`insert into imprint_logo_studies(session_id,study_id,revision,source_revision,consent_revision,digest,payload)
      values($1,$2,$3,$4,$5,$6,$7::jsonb)`,[id,study,revision,source,epoch,digestOf(record),JSON.stringify(record)]);
  };
  await insert("old-epoch",1,1,"Old name");
  await insert("client-study",1,2,"Early name");
  await insert("client-study",2,2,"Noma");
  const store=createIdentityStore(id,{sql,transaction});
  const svg=proofSvg({width:40,height:24,paths:["M1 1L39 1L20 23Z"]},"#010101");
  await store.putSnapshot("research",1,{research_truthfulness:{sources:[{title:"Studio",url:"https://studio.example/"}]}});
  await store.putSnapshot("svg-"+"a".repeat(36),1,{data:"Private artwork block"});
  await store.writeState(0,{...freshIdentityState(),context:{session_id:id,research:{version:1},approved_name:{value:"Noma"},
    approved_decisions:[{stage:"typography",decision:"Use a wide reading face."}]},
    reconstruction:{svg,status:"reconstructed_draft"},
    typography:{roles:[{role:"display",face:{family:"Lora",weights_used:[700]}}]},
    colour:{roles:[{role:"ink",name:"Forest",hex:"#336633"}]},registration:{testProof:true,by:"Undisclosed",notes:"private-credential"}
  } as IdentityState);
  const report=await identityReport(id),study=report.studies[0];
  assert.equal(report.status,"test_proof");
  assert.equal(report.name,"Noma");
  assert.equal(report.studies.length,1);
  assert.equal(report.versions.length,3);
  assert.equal(report.decisions[0].stage,"typography");
  assert.equal(report.typography[0].weight,700);
  assert.equal(report.colours[0].hex,"#336633");
  assert.equal(report.sources[0].url,"https://studio.example/");
  assert.equal(study.revision,2);
  assert.equal(study.selected,"Open book · Version 1");
  assert.equal(study.directions[0].selected,true);
  assert.ok(study.directions[0].process.includes("Visible at small sizes."));
  assert.deepEqual(study.sources,[{title:"Book covers",url:"https://press.example/books",observation:"The binding leaves the spine visible."}]);
  assert.deepEqual(study.findings,["A single line links the covers."]);
  assert.doesNotMatch(JSON.stringify(report),/password|token=|private-credential|Old name|Early name|Undisclosed|base64|<svg|Bearer|Private artwork|sk-secret/i);
  const previews=study.directions[0].images;
  assert.equal(previews.length,6);
  assert.equal(previews[4].label,"Standalone mark 1 · Selected");
  for(const ref of [report.images[0],...previews.slice(0,3),...previews.slice(4)]){
    const bytes=await identityReportImage(id,ref.id);
    assert.ok(bytes);
    assert.equal((await sharp(bytes).metadata()).format,"png");
    assert.equal(await identityReportImage(other,ref.id),undefined);
  }
  assert.equal(await identityReportImage(id,previews[3].id),undefined,"a mislabeled SVG cannot be loaded as a PNG");
  assert.equal(await identityReportImage(id,"https://studio.example/file"),undefined);
  await sql("update imprint_logo_studies set payload=jsonb_set(payload,'{choice,index}','1') where revision=2");
  assert.equal(await identityReportImage(id,previews[0].id),undefined,"digest mismatch");
  assert.equal((await identityReport(id)).studies.length,0,"the previous selection cannot replace a changed selection");
  await sql("update sessions set semantic_consent_revision=3 where id=$1",[id]);
  await assert.rejects(identityReport(id),/consent_required/);
  await sql("update sessions set semantic_consent=false,semantic_consent_revision=2 where id=$1",[id]);
  await assert.rejects(identityReportImage(id,report.images[0].id),/consent_required/);
});
