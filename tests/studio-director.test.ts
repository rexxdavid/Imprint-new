import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { openStudio, advanceStudio, type Asset } from "../src/lib/studio-live/studio-flow";
import { createStudioDirector, type DirectorIO, type StudioBrief, type DirectorConfig } from "../src/lib/studio-live/studio-director";

const config: DirectorConfig={enabled:true,apiKey:"sk-"+"0".repeat(24),textModel:"test-model",
  imageModel:"gpt-image-2.6-flare",quality:"high"};
const digest=(b:Uint8Array)=>createHash("sha256").update(b).digest("hex");
const image=(n:number)=>sharp({create:{width:1536,height:1024,channels:3,
  background:{r:n,g:20,b:30}}}).png().toBuffer();
const research=(cited=true)=>({status:"completed",output:[
  {type:"web_search_call",status:"completed"},
  {type:"message",role:"assistant",content:[{type:"output_text",text:"Material study",
    annotations:(cited?["one","two"]:["one","www.one"]).map(site=>
      ({type:"url_citation",title:site,url:"https://"+site+".example/art"}))}]}]});
const plan={concepts:[1,2,3].map(n=>({title:"Study "+n,purpose:"Purpose "+n,scene:"Moment "+n})),
  media:[{medium:"3D illustration",purpose:"Explain how parts fit"}]};
async function fixture() {
  const files=new Map<string,Uint8Array>();
  const calls:{url:string;body:Record<string,unknown>}[]=[];
  const reserved:string[]=[];
  const io:DirectorIO={
    async read(a){return files.get(a.id)!;},
    async save(kind,bytes){const id=kind+"-"+files.size;files.set(id,bytes);return {id,digest:digest(bytes)};},
    async reserve(op){reserved.push(op);return true;},
    async fetch(url,init){
      const body=JSON.parse(String(init?.body));
      calls.push({url:String(url),body});
      assert.equal(init?.redirect,"error");
      assert.equal(body.store,false);
      if (body.tools) return Response.json(research());
      if (body.input) return Response.json({status:"completed",output:[
        {type:"message",role:"assistant",content:[{type:"output_text",text:JSON.stringify(plan)}]}]});
      return Response.json({data:[{b64_json:(await image(calls.length)).toString("base64")}]});
    }
  };
  const logo:Asset=await io.save("board",await image(0));
  const b:StudioBrief={logo,lock:{projectId:"p",sessionId:"s",identityDigest:"a".repeat(64),
    coreDigest:"b".repeat(64)},name:"Private Brand",story:"Private brief",identity:"Approved identity",
    core:"Approved core",publicTopic:"Retail identity in West Africa"};
  return {b,io,calls,reserved,files,d:createStudioDirector(config,io)};
}

test("explicit activation, approved logo bytes and budget are required before sending",async()=>{
  const {b,io,calls,reserved,d}=await fixture();
  await assert.rejects(createStudioDirector({...config,enabled:false},io).boards(b),/director_disabled/);
  await assert.rejects(d.boards({...b,logo:{...b.logo,digest:"d".repeat(64)}}),/asset_changed/);
  await assert.rejects(d.boards({...b,publicTopic:"user@example.org"}),/invalid_studio_brief/);
  assert.deepEqual(reserved,[]);
  io.reserve=async()=>false;
  await assert.rejects(d.boards(b),/budget_denied/);
  assert.equal(calls.length,0);
});

test("no visual generation follows uncited or failed research, no automatic retry",async()=>{
  const {b,io,reserved,d}=await fixture();
  io.fetch=async()=>Response.json(research(false));
  await assert.rejects(d.boards(b),/search_uncited/);
  assert.deepEqual(reserved,["boards:search"]);
  io.fetch=async()=>Response.json({message:"do not share"},{status:429});
  await assert.rejects(d.boards(b),{message:"studio_http_429"});
  assert.deepEqual(reserved,["boards:search","boards:search"]);
});

test("the authorized selection drives private planning, complete scenes, one revision and optional media",async()=>{
  const {b,io,calls,reserved,d}=await fixture();
  const result=await d.boards(b);
  const evidence=JSON.parse(Buffer.from(await io.read(result.research)).toString());
  assert.deepEqual(evidence.research.sources.map((s:{url:string})=>s.url),
    ["https://one.example/art","https://two.example/art"]);
  const initial=openStudio(b.lock,result.boards);
  await assert.rejects(d.plan(b,initial),/stale_studio_job/);
  assert.equal(reserved.length,5);
  const board=initial.boards[1];
  const chosen=advanceStudio(initial,b.lock,1,{type:"select",boardId:board.id});
  const planned=advanceStudio(chosen,b.lock,2,{type:"plan",plan:await d.plan(b,chosen)});
  const apps=await d.applications(b,planned);
  assert.ok(apps.every(a=>a.boardDigest===board.asset.digest));
  const review=advanceStudio(planned,b.lock,3,{type:"applications",applications:apps});
  const requested=advanceStudio(review,b.lock,4,{type:"request_change",applicationId:apps[1].id,
    note:"Change a label."});
  await assert.rejects(d.revise(b,requested,apps[0].id),/revision_unrequested/);
  const revision=await d.revise(b,requested,apps[1].id);
  const amended=advanceStudio(requested,b.lock,5,{type:"revise",application:revision});
  const building=advanceStudio(amended,b.lock,6,{type:"approve"});
  await assert.rejects(d.media(b,building,5),/media_unplanned/);
  await d.media(b,building,0);

  assert.equal(calls.length,12);
  assert.equal(reserved.length,calls.length);
  assert.equal(calls.filter(c=>c.body.tools).length,2);
  for(const c of calls.filter(c=>c.body.tools)){
    assert.equal(c.url,"https://api.openai.com/v1/responses");
    assert.ok(JSON.stringify(c.body).includes(b.publicTopic));
    assert.ok(!JSON.stringify(c.body).includes("Private"));
    assert.equal(c.body.max_tool_calls,2);
  }
  const url=async(a:Asset)=>"data:image/png;base64,"+Buffer.from(await io.read(a)).toString("base64");
  const selected=await url(board.asset),logo=await url(b.logo);
  assert.ok(JSON.stringify(calls[6].body.input).includes(selected));
  for (const [i,c] of calls.entries()){
    if(c.body.input) continue;
    assert.equal(c.url,"https://api.openai.com/v1/images/edits");
    const refs=(c.body.images as {image_url:string}[]).map(v=>v.image_url);
    assert.equal(refs[0],logo);
    assert.ok(String(c.body.prompt).includes(b.core));
    if(i>6) assert.equal(refs[1],selected);
    if(i===10){
      assert.equal(refs[2],await url(apps[1].asset));
      assert.match(String(c.body.prompt),/Change a label/);
    }
    if(i===11)assert.match(String(c.body.prompt),/3D illustration/);
  }
});
