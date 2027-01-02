import {before} from "node:test";
import {mockProviderSettings} from "./provider-fixture";
before(()=>mockProviderSettings("openai",false));
import sharp from "sharp";
import { clientSheetCopy } from "../src/lib/identity-engine/logo-development-sheet";
import { studyRoughs, finishStudy, ReviewError } from "../src/lib/identity-engine/logo-review";
import { artworkInspectionSchema } from "../src/lib/artwork-guards";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { drawRough, developRough, validDevelopmentBrief, LOGO_IMAGE_MODEL } from "../src/lib/identity-engine/logo-image";
import type { LogoBrief, SketchConcept } from "../src/lib/identity-engine/logo-contract";

const key="sk-"+"synthetic-sketch-test-credential";
const brief:LogoBrief={
  name:"Àmì",meaning:"A mark",business:"Small press",audience:"Poets",personality:"Quiet confidence",
  positioning:"Hand-bound volumes",research:"Old presses https://example.invalid/ref or private@example.invalid",
  avoid:"Books",use:"On a spine",preference:"open",format:"open",
};
const concept:SketchConcept={
  title:"Pressure",idea:"A stitch bends two leaves toward one another.",
  construction:"A small gap becomes a single pinched seam.",rationale:"A clear seam reads at the size of a stamp.",
  strategy:{form:"abstract",presentation:"symbol",technique:"negative-space",why:"A binding is the press's signature.",
    feature:"One central pinched counter",insight:"Keep the silhouette open on the spine."},
};

function cleared(t:TestContext) {
  const env:Record<string,string|undefined>={
    IMPRINT_AVA_QA:"1",IMPRINT_AVA_CLIENT:undefined,IMPRINT_AVA_CLIENT_KEY:undefined,
    OPENAI_API_KEY:key,IMPRINT_OPENROUTER_API_KEY:"sk-or-fixture-do-not-use",IMPRINT_ENABLE_IDENTITY_SYSTEM:"1",
    IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",IMPRINT_REALTIME_SEMANTIC:"1",
    IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention",
  };
  function apply(values:Record<string,string|undefined>){
    for(const [k,v] of Object.entries(values)) {
      if(v===undefined)delete process.env[k];else process.env[k]=v;
    }
  }
  const saved=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  t.after(()=>apply(saved));
  apply(env);
}

function chunk(name:string,payload:Buffer) {
  const buf=Buffer.alloc(12+payload.length);
  buf.writeUInt32BE(payload.length,0);
  buf.write(name,4);
  payload.copy(buf,8);
  buf.writeUInt32BE(crc32(buf.subarray(4,-4)),buf.length-4);
  return buf;
}

function fixture(width=1024){
  const header=Buffer.alloc(13);
  header.writeUInt32BE(width,0);
  header.writeUInt32BE(width,4);
  header[8]=8;
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",header),
    chunk("IDAT",deflateSync(Buffer.alloc((width+1)*width))),chunk("IEND",Buffer.alloc(0)),
  ]).toString("base64");
}
const original=fixture();
async function roughSheet(){
  return (await sharp({create:{width:1024,height:1024,channels:3,background:"white"}})
    .composite([{input:Buffer.from('<svg width="1024" height="1024"><path d="M55 370H410V680Z M622 370V670H958Z"/></svg>')}]).png().toBuffer()).toString("base64");
}
const receipt={data:[{b64_json:original,media_type:"image/png"}],usage:{input_tokens:800,output_tokens:1756,total_tokens:2556,
  input_tokens_details:{text_tokens:800,image_tokens:0},output_tokens_details:{image_tokens:1756,text_tokens:0}}};

const crop="data:image/png;base64,"+fixture(512);
const edited={...receipt,usage:{...receipt.usage,input_tokens_details:{text_tokens:500,image_tokens:300}}};

test("a single page of two real roughs precedes a one-image edit with the selected crop and critique",async t=>{
  cleared(t);
  const requests:{url:string;body:Record<string,unknown>;init:RequestInit}[]=[];
  t.mock.method(globalThis,"fetch",async(url:unknown,init:RequestInit)=>{
    requests.push({url:String(url),body:JSON.parse(String(init.body)),init});
    return Response.json(requests.length===1?receipt:edited);
  });
  const input={...brief,raw:"private unrelated information"};
  const sketch=await drawRough(input,concept,"Widen the joins.");
  assert.equal(sketch.costUSD,0.05668);
  assert.equal(requests.length,1);
  const result=await developRough(input,concept,"Widen the joins.",crop,"Retain the angle. Open the right aperture.");
  assert.deepEqual(result,{model:LOGO_IMAGE_MODEL,image:"data:image/png;base64,"+original,costUSD:0.05758});
  assert.equal(requests.length,2);
  const [rough,ink]=requests;
  assert.equal(rough.url,"https://api.openai.com/v1/images/generations");
  assert.equal(rough.body.images,undefined);
  assert.match(String(rough.body.prompt),/TWO .*graphite alternatives/);
  assert.match(String(rough.body.prompt),/LEFT .* RIGHT/);
  assert.equal(ink.url,"https://api.openai.com/v1/images/edits");
  assert.deepEqual(ink.body.images,[{image_url:crop}]);
  assert.equal(ink.body.store,false);
  assert.equal(ink.body.previous_request_id,undefined);
  assert.match(String(ink.body.prompt),/Open the right aperture/);
  assert.match(String(ink.body.prompt),/ONE original, finished ink study/);
  for(const {init,body} of requests){
    assert.equal(init.redirect,"error");
    assert.equal(init.cache,"no-store");
    assert.equal(new Headers(init.headers).get("authorization"),"Bearer "+key);
    assert.equal(body.n,1);
    assert.equal(body.model,LOGO_IMAGE_MODEL);
    assert.equal(body.output_format,"png");
    assert.match(String(body.prompt),/No words, letters/);
    assert.match(String(body.prompt),/One central pinched counter/);
    assert.match(String(body.prompt),/Widen the joins/);
    assert.match(String(body.prompt),/Keep the silhouette open/);
    assert.doesNotMatch(String(body.prompt),/Àmì|example\.invalid|synthetic-sketch|private unrelated|Pair with|annotated logo/);
  }
});

test("only the intended presentation determines the inscription",async t=>{
  cleared(t);
  const prompts:string[]=[];
  t.mock.method(globalThis,"fetch",async(_url:unknown,init:RequestInit)=>{
    prompts.push(JSON.parse(String(init.body)).prompt);
    return Response.json(receipt);
  });
  const s=concept.strategy!;
  for(const [form,presentation] of [["wordmark","name"],["combination","lockup"],["typographic-symbol","symbol"],
    ["mascot","symbol"],["pictorial","symbol"],["abstract","symbol"],["emblem","symbol"]] as const) {
    const plan={...concept,strategy:{...s,form,presentation}};
    assert.ok(validDevelopmentBrief(brief,plan,""));
    await drawRough(brief,plan,"");
    const p=prompts.at(-1)!;
    if(presentation!=="symbol")assert.match(p,/Include the exact name "Àmì"/);
    else if(form==="typographic-symbol")assert.match(p,/only the intended initials or glyph/);
    else assert.doesNotMatch(p,/Àmì|Include the exact name/);
  }
  assert.equal(prompts.length,7);
});

test("bad crops, missing corrections, keys and disabled image access fail before dispatch",async t=>{
  cleared(t);
  const send=t.mock.method(globalThis,"fetch",async()=>{throw Error("network disabled")});
  for(const invalid of ["https://example.invalid/remote.png",crop.slice(0,-10),"data:image/png;base64,"+original]){
    await assert.rejects(developRough(brief,concept,"",invalid,"Widen."),/invalid_sketch_image/);
  }
  for(const invalid of ["","   ",key])await assert.rejects(developRough(brief,concept,"",crop,invalid),/invalid_sketch_brief/);
  assert.equal(validDevelopmentBrief(brief,concept,key),false);
  assert.equal(validDevelopmentBrief(brief,{...concept,strategy:undefined},""),false);
  assert.equal(validDevelopmentBrief(brief,{...concept,strategy:{...concept.strategy!,form:"wordmark"}},""),false);
  delete process.env.IMPRINT_ENABLE_CLIENT_AI;
  await assert.rejects(drawRough(brief,concept,""),/sketch_provider_disabled/);
  await assert.rejects(developRough(brief,concept,"",crop,"Widen."),/sketch_provider_disabled/);
  assert.equal(send.mock.callCount(),0);
});

test("image-edit usage must include the input pixels and stay within its own allowance",async t=>{
  cleared(t);
  const responses=[
    receipt, {...edited,usage:{...edited.usage,input_tokens_details:{text_tokens:500,image_tokens:15}}},
    {...edited,usage:{input_tokens:12000,output_tokens:9000,total_tokens:21000,
      input_tokens_details:{text_tokens:1000,image_tokens:11000}}},
  ];
  const send=t.mock.method(globalThis,"fetch",async()=>Response.json(responses.shift()));
  for(const error of [/unverified_sketch_cost/,/unverified_sketch_cost/,/sketch_spend_limit/]) {
    await assert.rejects(developRough(brief,concept,"",crop,"Change the aperture."),error);
  }
  assert.equal(send.mock.callCount(),3);
});

test("two independent visual reviews use actual pencil and ink pixels and catch a flipped feature",async t=>{
  cleared(t);
  const model="gpt-4.1";
  const before=process.env.IMPRINT_OPENROUTER_MODELS;
  t.after(()=>{
    if(before)process.env.IMPRINT_OPENROUTER_MODELS=before;else delete process.env.IMPRINT_OPENROUTER_MODELS;
  });
  process.env.IMPRINT_OPENROUTER_MODELS=model;
  const rough=await roughSheet();
  const calls:string[]=[];
  t.mock.method(globalThis,"fetch",async(url:string,init:RequestInit)=>{
    calls.push(url);
    const body=JSON.parse(String(init.body));
    if(url.endsWith("generations"))return Response.json({...receipt,data:[{b64_json:rough}]});
    if(url.endsWith("edits")){
      assert.match(body.prompt,/Widen the opening/);
      assert.equal(body.images.length,1);
      return Response.json(edited);
    }
    assert.equal(url,"https://api.openai.com/v1/chat/completions");
    const visual=body.messages[1].content;
    assert.equal(visual.length,calls.length===4||calls.length===8?4:3);
    assert.ok(visual.slice(1).every((x:{image_url:{url:string}})=>x.image_url.url.startsWith("data:image/jpeg;base64,")));
    assert.ok(!JSON.stringify(visual[0]).includes(concept.idea));
    assert.equal(body.provider,undefined);
    const value=calls.length===8?{creative:"rework",fidelity:"pass",critique:"This feels like software.",feature:"A single cut opens at the base."}:
      calls.length===6?{chosen:"neither",observation:"Both are generic instructions for opening a lid.",revision:"Explore the silhouette of the join."}:
      calls.length===2?{chosen:"right",observation:"The right study is more open.",revision:"Widen the opening."}:
      {creative:"pass",fidelity:"rework",critique:"The post changed sides.",feature:"The closing stroke is now on the other side."};
    return Response.json({model,provider:"OpenAI",usage:{prompt_tokens:1100,completion_tokens:152},
      choices:[{finish_reason:"stop",message:{content:JSON.stringify({...value,artworkInspection:{inspected:true,devices:{phone:false,laptop:false,tablet:false,screen_frame:false},visibleText:[]}})}}]});
  });
  const clean={...brief,research:""};
  const draft=await studyRoughs(clean,concept,"");
  assert.equal(draft.chosen,"right");
  assert.equal(draft.costUSD,.060096);
  assert.ok(draft.sample.length<30000);
  const finished=await finishStudy(clean,concept,{sample:draft.sample,feedback:"",revision:draft.revision});
  assert.equal(finished.verdict,"rework");
  assert.equal(finished.costUSD,.060996);
  assert.equal(calls.length,4);
  const rejected=await studyRoughs(clean,concept,"");
  assert.equal(rejected.chosen,"neither");
  assert.equal(rejected.sample,"");
  assert.ok(rejected.rough.endsWith(rough));
  assert.equal(rejected.costUSD,.060096);
  assert.equal(calls.length,6);
  assert.equal(calls.filter(url=>url.endsWith("edits")).length,1);
  const other=await finishStudy(clean,concept,{sample:draft.sample,feedback:"",revision:draft.revision});
  assert.equal(other.creative,"rework");
  assert.equal(other.verdict,"rework");
  assert.equal(other.fidelity,"pass");
  assert.equal(other.critique,"This feels like software.");
  assert.equal(calls.length,8);
});

test("rough and ink reviewers receive the complete inspection contract and account for rejected artwork",async t=>{
  cleared(t);
  const clean={...brief,research:""};
  const image=await roughSheet();
  const sample=(await sharp(Buffer.from(image,"base64")).resize(512,512).jpeg().toBuffer()).toString("base64");
  const devices={phone:false,laptop:false,tablet:false,screen_frame:false};
  const good={inspected:true,devices,visibleText:[]};
  const cases=[
    {report:{...good,devices:{phone:false,laptop:false,tablet:false}},reason:"studio_visual_check_unavailable"},
    {report:{...good,devices:{...devices,laptop:true}},reason:"studio_device_detected"},
    {report:{...good,visibleText:["Books"]},reason:"studio_avoid_word_detected"},
    {report:undefined,reason:"studio_visual_check_unavailable"},
  ];
  const prompts:string[]=[];
  let n=0;
  const send=t.mock.method(globalThis,"fetch",async(url:string,init:RequestInit)=>{
    if(url.endsWith("generations"))return Response.json({...receipt,data:[{b64_json:image}]});
    if(url.endsWith("edits"))return Response.json(edited);
    const body=JSON.parse(String(init.body));
    prompts.push(body.messages[0].content);
    const result=n%2===0?{chosen:"left",observation:"The cut is clear.",revision:"Retain the cut."}:
      {fidelity:"pass",creative:"pass",critique:"The edge reads clearly.",feature:"The seam narrows."};
    const artworkInspection=cases[n++]?.report;
    return Response.json({model:"gpt-4.1",usage:n<=cases.length?{prompt_tokens:1100,completion_tokens:152}:undefined,
      choices:[{finish_reason:"stop",message:{content:JSON.stringify({...result,artworkInspection})}}]});
  });
  for(const [index,{reason}] of cases.entries()){
    const rough=index%2===0;
    await assert.rejects(rough?studyRoughs(clean,concept,""):finishStudy(clean,concept,{sample,feedback:"",revision:"Retain the cut."}),
      (e:unknown)=>{
        assert.ok(e instanceof ReviewError);
        assert.equal(e.message,"invalid_visual_review");
        assert.equal(e.inspectionCode,reason);
        assert.equal(e.settledUSD,rough ? 0.060096 : 0.060996);
        return true;
      });
    assert.equal(send.mock.callCount(),2*(index+1),"a held review never buys a replacement");
    const schema=JSON.parse(prompts[index].split("Review schema: ").pop()!);
    assert.deepEqual(schema.properties.artworkInspection,artworkInspectionSchema);
    assert.deepEqual(schema.required,rough?["chosen","observation","revision","artworkInspection"]:
      ["fidelity","creative","critique","feature","artworkInspection"]);
  }
  // An unverified charge must stay on hold even if the report is also missing.
  await assert.rejects(studyRoughs(clean,concept,""),/unverified_usage/);
  assert.equal(send.mock.callCount(),10);
});

test("client presentation removes only the reserved stamp on old sheets and leaves clean PNGs byte-identical",async t=>{
  const source="data:image/png;base64,"+fixture(1536);
  const copy="data:image/png;base64,AAAA";
  const fills:number[][]=[];
  let stamped=false;
  class SheetImage {
    naturalWidth=1536; naturalHeight=1536;
    async decode(){}
  }
  const ctx={
    fillRect:(...box:number[])=>fills.push(box),
    drawImage:()=>{},
    getImageData:(...box:number[])=>{
      assert.deepEqual(box,[768,668,768,70]);
      return {data:new Uint8ClampedArray([255,255,255,stamped?0:255])};
    },
    canvas:{toDataURL:()=>copy},
  };
  for(const [key,value] of Object.entries({Image:SheetImage,document:{createElement:()=>({getContext:()=>ctx})}})){
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else Reflect.deleteProperty(globalThis,key);});
    Object.defineProperty(globalThis,key,{value,configurable:true});
  }
  assert.equal(await clientSheetCopy(source),source);
  assert.deepEqual(fills,[[0,0,1536,1536]]);
  stamped=true;
  assert.equal(await clientSheetCopy(source),copy);
  assert.deepEqual(fills.slice(1),[[0,0,1536,1536],[768,668,768,70]]);
  await assert.rejects(clientSheetCopy("https://example.invalid/sketch.png"),/original PNG/);
});
