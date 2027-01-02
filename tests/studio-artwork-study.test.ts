import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import {printDigest} from "../src/lib/studio-live/artwork-direction";
import {selectedArtwork,studyRequests,makeArtworkStudy,registerArtwork} from "../src/lib/studio-live/artwork-study";
import type {StudioBrief} from "../src/lib/studio-live/studio-director";

const master=Buffer.from("master");
const b:StudioBrief={name:"Near",core:"A quiet navy seam follows the outer edge of the cloth.",
  publicTopic:"Clothing",story:JSON.stringify({offer:"We make overshirts and trousers.",
    audience:"Cyclists who want room to move on the commute.",difference:"A contrasting cotton seam."}),
  lock:{sessionId:"s",projectId:"p",identityDigest:"c".repeat(64),coreDigest:"d".repeat(64)},
  logo:{id:"logo",digest:printDigest(master)},excludedWords:["Glow"],
  identity:JSON.stringify({fonts:[{family:"Fraunces",role:"display",weight:700},{family:"DM Sans",role:"body",weight:400}],
    colours:[{role:"canvas",name:"Paper",hex:"#FFF4D6"},{role:"ink",name:"Ink",hex:"#26211E"}]}),
  photoEvidence:{facts:["channels · Instagram"],range:{heroes:["Overshirts","Trousers"],proposals:[]}}};
const notes={meaning:"Near means close",mark:["Two letters touch.","The ends are open."],headline:"Almost there",
  beats:["From here","to there","together"],campaign:"Space to move",caption:"An open counter.",detail:"Cotton seam"};
const selected={id:"board-3",route:selectedArtwork(b,"board-3").route,source:"a".repeat(64),stock:"b".repeat(64)};

test("A new category follows its own material and campaign through all eleven commissions",()=>{
  const jobs=studyRequests(b,selected,notes);
  assert.equal(jobs.length,11);
  assert.equal(new Set(jobs.map(j=>j.request)).size,11);
  assert.ok(jobs.every(j=>!/(pump|jar|amber|care passing|younger customer|open presentation box)/i.test(j.prompt)));
  assert.match(jobs[9].prompt,/From here to there together/);
  assert.match(jobs[8].prompt,/Space to move/);
  assert.ok(jobs.every(j=>j.prompt.includes("navy seam")));
  for(const key of ["source","stock"]){
    const other=studyRequests(b,{...selected,[key]:"e".repeat(64)},notes);
    assert.ok(jobs.every((j,i)=>j.request!==other[i].request));
  }
});

test("The selected route, approved language and complete social sentence survive import",()=>{
  assert.throws(()=>selectedArtwork(b,"board-4"),/missing_selected_route/);
  assert.throws(()=>studyRequests(b,{...selected,id:"board-1"},notes),/invalid_study_selection/);
  assert.doesNotThrow(()=>studyRequests(b,selected,{...notes,headline:"My family taught me."}));
  assert.doesNotThrow(()=>studyRequests(b,selected,{...notes,headline:"Capture the moment."}));
  for(const beats of [notes.beats.slice(1),[...notes.beats,"later"]])assert.throws(()=>studyRequests(b,selected,{...notes,beats}),/invalid_study_copy/);
  for(const headline of ["Glow","We are launching","Capture the concept store shelf application in real retail context."]){
    assert.throws(()=>studyRequests(b,selected,{...notes,headline}));
  }
  assert.throws(()=>studyRequests(b,selected,{...notes,beats:["Here","here","Here"]}));
});

test("Source substitution, missing approval and a duplicate of the selected moodboard stop the study",async()=>{
  const board=await sharp({create:{width:1536,height:1024,channels:3,background:"white"}}).png().toBuffer();
  const registration={digest:printDigest(board),labels:[]};
  const read=async(job:{request:string})=>({registration,data:board,request:job.request});
  await assert.rejects(registerArtwork(b,master,master,registration),/artwork_source_changed/);
  await assert.rejects(makeArtworkStudy(b,board,selected.id,board,notes,read),/changed_study_master/);
  await assert.rejects(makeArtworkStudy(b,master,selected.id,board,notes,read),/repeated_study_exposure/);
  await assert.rejects(makeArtworkStudy(b,master,selected.id,board,notes,()=>read({request:"stale"})),/stale_study_artwork/);
});
