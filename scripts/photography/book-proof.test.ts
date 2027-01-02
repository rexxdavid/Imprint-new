import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {test,type TestContext} from "node:test";
import sharp from "sharp";
import {canonicalJson} from "../../src/lib/identity-engine/digest";
import {storyDirection,storyReview,storySchema} from "../../src/lib/studio-live/story-shoot";
import {checkScenes,receipts} from "./book-proof";
import {sha} from "./live-store";

const context:Parameters<typeof storyDirection>[0]={facts:["launch · City"],heroes:["Coffee"],occasion:"Café",
  feeling:undefined,palette:[],principles:["First light"]};
const binding=sha("approved");
const testImage=(background:string)=>sharp({create:{width:90,height:60,channels:3,background}}).png().toBuffer();

async function fixture(t:TestContext,mode:"interrupted"|"disputed"|"unsafe"|"checked"|"wrong-pair"){
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.exec("CREATE TABLE requests(digest TEXT PRIMARY KEY,operation TEXT,output TEXT,status TEXT,usage TEXT);"+
    "CREATE TABLE blobs(digest TEXT PRIMARY KEY,body BLOB)");
  function asset(bytes:Uint8Array){
    const digest=sha(bytes);
    db.prepare("INSERT INTO blobs VALUES (?,?)").run(digest,bytes);
    return {id:digest,digest};
  }
  function record(operation:string,request:string,model:string,output?:string){
    const usage={requestId:"req-"+operation,model,outputTokens:100};
    db.prepare("INSERT INTO requests VALUES(?,?,?,?,?)").run(request,operation,output??null,
      output?"saved":"reserved",output?JSON.stringify(usage):null);
  }
  record("case:print-review",sha("print"),"text",sha("hold"));
  db.prepare("INSERT INTO requests VALUES(?, 'case:edit',NULL,'spent-unknown',NULL)").run(sha("lost"));
  record("case:edit",sha("decision"),"text",sha("saved plan"));
  const board=await testImage("#474443");
  const tone=await sharp(board).flatten({background:"#fff"}).resize(8,6,{fit:"fill"}).png().toBuffer();
  const grade=await sharp(tone).resize(384,256,{fit:"fill"}).blur(24).png().toBuffer();
  const photos:ReturnType<typeof asset>[]=[],views=[];
  for(const i of [0,1] as const){
    const image=await testImage(i?"#ffe376":"#1178d8");
    const body={model:"camera",images:[{image_url:"data:image/png;base64,"+grade.toString("base64")}],
      prompt:storyDirection(context,i),quality:"high",background:"opaque",size:"1536x1024",n:1,
      output_format:"png",stream:false,store:false};
    const ref=asset(image),op="case:story:"+i;
    record(op,sha(JSON.stringify(["studio-v1",op,"images/edits",body])),"camera",ref.digest);
    photos.push(ref);
    const jpeg=await sharp(image).flatten({background:"#ffffff"}).jpeg({quality:92,chromaSubsampling:"4:4:4"}).toBuffer();
    views.push({type:"input_image",image_url:"data:image/jpeg;base64,"+jpeg.toString("base64"),detail:"high"});
  }
  const outputs=photos.map(a=>a.digest),op="case:story-review";
  assert.equal(receipts(db).one("case:edit").output,sha("saved plan"));
  db.exec("SAVEPOINT duplicate");
  record("case:edit",sha("another decision"),"text",sha("other plan"));
  assert.throws(()=>receipts(db).one("case:edit"),/studio_unbound_receipt/);
  db.exec("ROLLBACK TO duplicate; RELEASE duplicate");
  const text=canonicalJson({binding,outputs,context});
  const instructions=storyReview.replace(/Compare image 0 .*?(?=For each, check photographic quality)/,"");
  const request={model:"text",store:false,max_output_tokens:1200,instructions,
    input:[{role:"user",content:[{type:"input_text",text},...views]}],
    text:{format:{type:"json_schema",name:"studio_story_review",strict:true,schema:storySchema}}};
  const digest=sha(JSON.stringify(["studio-v1",op,"responses",request]));
  if(mode==="interrupted"||mode==="wrong-pair"){
    record(op,mode==="wrong-pair"?sha("another pair"):digest,"text");
  }else{
    const frames=[0,1].map(index=>({index,photographic:true,fitsOccasion:mode==="checked"||index===1,
      natural:mode!=="unsafe",unbranded:true,noLettering:true,noMerchandise:true,composition:true}));
    const report=asset(Buffer.from(JSON.stringify({binding,outputs,report:{distinct:true,frames}})));
    record(op,digest,"text",report.digest);
  }
  db.exec("PRAGMA query_only=ON");
  const ledger=receipts(db);
  return {run:(refs=photos)=>checkScenes(ledger,context,binding,board,{photos:refs}),photos};
}

test("Only the exact interrupted request can show its pair for inspection, with no invented result",async t=>{
  const {run,photos}=await fixture(t,"interrupted");
  const {images,audit}=await run();
  assert.deepEqual(images.map(sha),photos.map(a=>a.digest));
  assert.equal(audit.status,"reserved_no_result");
  assert.equal(audit.output,null);
  assert.equal(audit.inspection,null);
  await assert.rejects(run([...photos].reverse()),/studio_wrong_photo_receipt/);
  await assert.rejects((await fixture(t,"wrong-pair")).run(),/studio_story_request_changed/);
});

test("A scene dispute stays unresolved, with no fallback for other failures or unbound passes",async t=>{
  const {audit}=await (await fixture(t,"disputed")).run();
  assert.equal(audit.status,"occasion_disputed");
  assert(audit.output&&!audit.inspection);
  for(const mode of ["unsafe","checked"] as const)
    await assert.rejects((await fixture(t,mode)).run(),/invalid_story_shoot/);
});
