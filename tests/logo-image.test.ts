import {withLogoScope} from "../src/lib/identity-engine/logo-meter";
import {before} from "node:test";
import {mockProviderSettings} from "./provider-fixture";
before(()=>mockProviderSettings("openai",false));
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { drawRough, validDevelopmentBrief, checkLogoImageRoute, LOGO_IMAGE_MODEL, LOGO_IMAGE_RESERVATION_USD, renderLogoSketch } from "../src/lib/identity-engine/logo-image";
import type { LogoBrief } from "../src/lib/identity-engine/logo-contract";
import {withUsageSink,withUsageContext,listUsageEvents,savePriceRule,priceRules,estimateUsage,type UsageEvent} from "../src/lib/ai-usage";
import {sql} from "../src/lib/db";

const key="sk-"+"synthetic-sketch-test-credential";
const brief:LogoBrief={
  name:"Àmì",meaning:"A mark",business:"Small press",audience:"Poets",personality:"Quiet confidence",
  positioning:"Hand-bound volumes",research:"Old presses https://example.invalid/ref or private@example.invalid",
  avoid:"Books",use:"On a spine",preference:"open",format:"open",
};
const concept={title:"Pressure",idea:"Impression",construction:"Pinch the inside of the m like a press.",rationale:"Hints at a craftsman's grip."};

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
  header.writeUInt32BE(1024,4);
  header[8]=8;
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",header),
    chunk("IDAT",deflateSync(Buffer.alloc(1025*1024))),chunk("IEND",Buffer.alloc(0)),
  ]).toString("base64");
}
function inspectionReply(){return Response.json({model:"gpt-4.1",usage:{prompt_tokens:100,completion_tokens:20},choices:[{finish_reason:"stop",message:{content:JSON.stringify({inspected:true,devices:{phone:false,laptop:false,tablet:false,screen_frame:false},visibleText:["Àmì"]})}}]});}
const original=fixture();
const receipt={data:[{b64_json:original,media_type:"image/png"}],usage:{input_tokens:800,output_tokens:1756,total_tokens:2556,
  input_tokens_details:{text_tokens:800,image_tokens:0},output_tokens_details:{image_tokens:1756,text_tokens:0}}};

test("one direction uses approved OpenAI routing, bounded raster output, exact name and review notes",async t=>{
  cleared(t);
  const send=t.mock.method(globalThis,"fetch",async(url:unknown,init:RequestInit)=>{
    if(String(url).endsWith("/chat/completions"))return inspectionReply();
    assert.equal(url,"https://api.openai.com/v1/images/generations");
    assert.equal(init.redirect,"error");
    assert.equal(init.cache,"no-store");
    assert.ok(init.signal);
    assert.equal(new Headers(init.headers).get("authorization"),"Bearer "+key);
    const body=JSON.parse(String(init.body));
    assert.equal(body.model,LOGO_IMAGE_MODEL);
    assert.equal(body.n,1);
    assert.equal(body.quality,"high");
    assert.equal(body.size,"1024x1024");
    assert.equal(body.output_format,"png");
    assert.equal(body.response_format,undefined);
    assert.equal(body.provider,undefined);
    assert.equal(body.background,"opaque");
    assert.equal(body.stream,false);
    assert.equal(body.model,"gpt-image-2.6-flare");
    assert.match(body.prompt,/Àmì/);
    assert.match(body.prompt,/Pinch the inside/);
    assert.match(body.prompt,/Widen the joins/);
    assert.doesNotMatch(body.prompt,/example\.invalid|synthetic-sketch|secret field/);
    return Response.json(receipt,{headers:{"x-provider-name":"OpenAI"}});
  });
  const input={...brief,secret:"secret field"};
  assert.deepEqual(await renderLogoSketch(input,concept,"Widen the joins"),{
    image:"data:image/png;base64,"+original,model:LOGO_IMAGE_MODEL,costUSD:0.05704,
  });
  assert.equal(send.mock.callCount(),2);
});

test("logo image usage uses the requested size and quality and the matching admin rate without double billing tokens",async t=>{
  cleared(t);
  const variants=["1024x1024:high","1024x1024:low"];
  t.after(async()=>{await sql("delete from imprint_usage_prices where provider='openai' and model=$1 and unit='images' and variant=any($2::text[])",[LOGO_IMAGE_MODEL,variants]);});
  await savePriceRule({provider:"openai",model:LOGO_IMAGE_MODEL,unit:"images",variant:variants[0],per:1,usd:0.12},"admin-test");
  await savePriceRule({provider:"openai",model:LOGO_IMAGE_MODEL,unit:"images",variant:variants[1],per:1,usd:0.04},"admin-test");
  let requestedVariant="";
  const events:UsageEvent[]=[];
  t.mock.method(globalThis,"fetch",async(url:unknown,init:RequestInit)=>{
    if(String(url).endsWith("/chat/completions"))return inspectionReply();
    const body=JSON.parse(String(init.body));
    requestedVariant=body.size+":"+body.quality;
    return Response.json(receipt);
  });
  const drawing=await withUsageSink(async event=>{events.push(event);},()=>renderLogoSketch(brief,concept));
  const imageEvent=events.find(event=>event.step==="logo_generation"&&event.status==="succeeded");
  assert.ok(imageEvent);
  assert.equal(imageEvent.imageSize,requestedVariant);
  assert.equal(imageEvent.imageSize,"1024x1024:high");
  assert.equal(imageEvent.units.images,1);
  assert.equal(imageEvent.units.outputImageTokens,1756);
  assert.equal(estimateUsage(imageEvent,await priceRules()).usd,0.12);
  // The separate vision check is charged once; the image's tokens remain
  // visible metadata but are not added to its configured per-image price.
  assert.equal(drawing.costUSD,0.12036);
});

test("sketch transport remains off for missing provider clearance, missing key or unbounded input",async t=>{
  cleared(t);
  const send=t.mock.method(globalThis,"fetch",async()=>{throw Error("network disabled")});
  for(const flag of ["IMPRINT_ENABLE_IDENTITY_SYSTEM","IMPRINT_ENABLE_CLIENT_AI",
    "IMPRINT_SEMANTIC_PROVIDER_CLEARED"]) {
    const previous=process.env[flag];
    delete process.env[flag];
    await assert.rejects(renderLogoSketch(brief,concept),/sketch_provider_disabled/);
    process.env[flag]=previous;
  }
  const oldKey=process.env.OPENAI_API_KEY;delete process.env.OPENAI_API_KEY;
  await assert.rejects(renderLogoSketch(brief,concept),/ai_provider_key_missing/);
  process.env.OPENAI_API_KEY=oldKey;
  await assert.rejects(renderLogoSketch(brief,concept,"include "+key),/invalid_sketch_brief/);
  await assert.rejects(renderLogoSketch({...brief,name:"n".repeat(50)},concept),/invalid_sketch_brief/);
  assert.equal(send.mock.callCount(),0);
});

test("a redirect, URL, bad PNG, wrong model, unverified or excess charge never returns artwork or triggers a retry",async t=>{
  cleared(t);
  const bad=Buffer.from(original,"base64");bad[46]^=7;
  const responses=[
    new Response("secret diagnostics",{status:403}),
    new Response(null,{status:302,headers:{location:"https://example.invalid/"}}),
    Response.json(receipt,{headers:{"x-provider-name":"other"}}),
    Response.json(receipt,{headers:{"content-length":"999999999"}}),
    Response.json({...receipt,data:[{url:"https://example.invalid/other"}]}),
    Response.json({...receipt,data:[{b64_json:bad.toString("base64")}]}),
    Response.json({...receipt,data:[{b64_json:fixture(512)}]}),
    Response.json({...receipt,data:[{b64_json:original,media_type:"image/svg+xml"}]}),
    Response.json({...receipt,data:[...receipt.data,...receipt.data]}),
    Response.json({...receipt,model:"different"}),
    Response.json({...receipt,usage:{}}),
    Response.json({...receipt,usage:{cost:0.01}}),
    Response.json({...receipt,usage:{...receipt.usage,total_tokens:0}}),
    Response.json({...receipt,usage:{...receipt.usage,input_tokens_details:{text_tokens:799,image_tokens:1}}}),
    Response.json({...receipt,usage:{...receipt.usage,output_tokens_details:{image_tokens:100,text_tokens:5}}}),
    Response.json({...receipt,usage:{...receipt.usage,output_tokens:10000,total_tokens:10800,output_tokens_details:undefined}}),
    Response.json({...receipt,size:"512x512"}),
    Response.json({...receipt,output_format:"jpeg"}),
  ];
  const total=responses.length;
  const send=t.mock.method(globalThis,"fetch",async()=>responses.shift()!);
  for(let i=0;i<total;i++) {
    await assert.rejects(renderLogoSketch(brief,concept),/^(Error: )?(sketch_provider_\d+|invalid_sketch_\w+|unverified_sketch_cost|sketch_spend_limit)$/);
    assert.equal(send.mock.callCount(),i+1);
  }
});

test("model readiness checks the selected configuration without provider discovery or generation",async t=>{
  cleared(t);
  const send=t.mock.method(globalThis,"fetch",async()=>{throw Error("no network");});
  assert.equal(await checkLogoImageRoute(),"");
  delete process.env.OPENAI_API_KEY;
  const message=await checkLogoImageRoute();
  assert.match(message,/OpenAI.*key/i);
  assert.doesNotMatch(message,/synthetic-sketch/);
  await assert.rejects(renderLogoSketch(brief,concept),/ai_provider_key_missing/);
  assert.equal(send.mock.callCount(),0);
});

test("dated direct model with standard token counts stays under the allowance",async t=>{
  cleared(t);
  t.mock.method(globalThis,"fetch",async(url:unknown)=>String(url).endsWith("/chat/completions")?inspectionReply():Response.json({...receipt,model:LOGO_IMAGE_MODEL+"-2026-11-04",
    usage:{input_tokens:12000,output_tokens:9000,total_tokens:21000,input_tokens_details:{text_tokens:12000,image_tokens:0}}}));
  const sketch=await renderLogoSketch(brief,concept);
  assert.equal(sketch.costUSD,0.33036);
  assert.ok(sketch.costUSD<=LOGO_IMAGE_RESERVATION_USD);
});

test("Logo uses the returned image snapshot rate for the sketch and its spending limit",async t=>{
  cleared(t);
  const model=LOGO_IMAGE_MODEL+"-2026-11-04";
  const rule={provider:"openai",model,unit:"outputImageTokens" as const,variant:"",per:1_000_000};
  t.after(async()=>{await sql("delete from imprint_usage_prices where model=$1",[model]);});
  await savePriceRule({...rule,usd:60},"admin-test");
  t.mock.method(globalThis,"fetch",async()=>Response.json({...receipt,model}));
  const rough=()=>drawRough(brief,{...concept,strategy:{form:"wordmark",technique:"direct",
    basis:"Hand-bound volumes",feature:"An inked edge",why:"Echo the pressure of the press."}},"");
  const drawing=await withUsageContext({engine:"logo",runId:"dated-image"},rough);
  const [event]=(await listUsageEvents({engine:"logo"})).filter(e=>e.runId==="dated-image");
  assert.equal(event.model,model);
  assert.equal(estimateUsage(event,await priceRules()).usd,0.10936);
  assert.equal(drawing.costUSD,0.10936);
  await savePriceRule({...rule,usd:200},"admin-test");
  await assert.rejects(rough(),/sketch_spend_limit/);
});

test("one page traces a visible feature without dictating captions or inventing a rejection",async t=>{
  cleared(t);
  const process={source:"A folded sheet seen on edge.",extraction:"Trace the angle of the crease.",application:"Place the crease inside the m."};
  const notes={origin:"Two folded leaves",revision:"Tight gap reads as a block",
    meaning:"Twin stems echo the leaves",test:"Test the counter on cloth"};
  const send=t.mock.method(globalThis,"fetch",async(_url:unknown,init:RequestInit)=>{
    if(String(_url).endsWith("/chat/completions"))return inspectionReply();
    const body=JSON.parse(String(init.body));
    assert.equal(body.n,1);
    assert.equal(body.size,"1024x1024");
    assert.match(body.prompt,/annotated logo development sheet/);
    assert.match(body.prompt,/Make the idea legible with the words covered/);
    assert.match(body.prompt,/exact feature it names/);
    assert.match(body.prompt,/lower half for ONE complete primary logo/);
    assert.doesNotMatch(body.prompt,/weaker variation|verbatim|strike it|crossed-out variation|Handwrite FOUR/);
    for(const part of Object.values(process))assert.ok(body.prompt.includes(part));
    assert.match(body.prompt,/INSIDE the image/);
    assert.match(body.prompt,/Requested format: monogram/);
    assert.doesNotMatch(body.prompt,/pencils, captions, labels|Folio Press|8 mm|unrelated secret/);
    for(const note of Object.values(notes))assert.equal(body.prompt.split(note).length,1);
    assert.ok(Buffer.byteLength(body.prompt)<10000);
    return Response.json(receipt);
  });
  await renderLogoSketch({...brief,format:"monogram"},{...concept,process:{...process,...{raw:"unrelated secret"}},notes:{...notes,...{raw:"unrelated secret"}}});
  assert.equal(send.mock.callCount(),2);
});

test("unexpired directions from before notes can still produce a study",async t=>{
  cleared(t);
  const send=t.mock.method(globalThis,"fetch",async(_url:unknown,init:RequestInit)=>{
    if(String(_url).endsWith("/chat/completions"))return inspectionReply();
    const {prompt}=JSON.parse(String(init.body));
    assert.match(prompt,/Derive the three working drawings/);
    assert.match(prompt,/symbol-only/);
    assert.doesNotMatch(prompt,/undefined/);
    return Response.json(receipt);
  });
  await renderLogoSketch({...brief,format:"symbol"},concept);
  assert.equal(send.mock.callCount(),2);
});

test("only the primary is commissioned, never a second interpretation of the vector",async t=>{
  cleared(t);
  const mark={kind:"monogram" as const,initials:"Àm",story:"Two stems repeat the fold in the name.",
    construction:"Keep the diagonal open between the stems.",art:{paths:["M10 90L43 10H57L90 90H71L50 30L29 90Z"]},
    raw:"unrelated secret"};
  const send=t.mock.method(globalThis,"fetch",async(_url:unknown,init:RequestInit)=>{
    if(String(_url).endsWith("/chat/completions"))return inspectionReply();
    const {prompt,n}=JSON.parse(String(init.body));
    assert.equal(n,1);
    assert.match(prompt,/Do not draw a separate symbol/);
    assert.match(prompt,/combined lockup/);
    assert.match(prompt,/full primary wordmark/);
    assert.doesNotMatch(prompt,/Secondary silhouette|M10 90L43|initials":/);
    assert.match(prompt,/Keep the diagonal open between the stems/);
    assert.match(prompt,/Related geometry for reference only/);
    assert.match(prompt,/INSIDE the image/);
    assert.doesNotMatch(prompt,/unrelated secret|exactly once in the developed mark/);
    assert.ok(Buffer.byteLength(prompt)<=10000);
    return Response.json(receipt);
  });
  await renderLogoSketch({...brief,secondary:"monogram",initials:"Àm"},{...concept,mark});
  assert.equal(send.mock.callCount(),2);
});

test("a missing optional vector permits a primary study without fabricating a companion",async t=>{
  cleared(t);
  t.mock.method(globalThis,"fetch",async(_url:unknown,init:RequestInit)=>{
    if(String(_url).endsWith("/chat/completions"))return inspectionReply();
    const {prompt}=JSON.parse(String(init.body));
    assert.match(prompt,/combined lockup/);
    assert.match(prompt,/full primary wordmark only/);
    assert.match(prompt,/distinctive geometry of the letters/);
    assert.doesNotMatch(prompt,/Secondary silhouette|undefined|editable master|Related geometry for reference|shared geometry/);
    return Response.json(receipt);
  });
  await renderLogoSketch({...brief,secondary:"symbol"},concept);
});

test("the chosen drawing keeps its own identity and the illustration is separable without a second commission",async t=>{
  cleared(t);
  const prompts:string[]=[];
  t.mock.method(globalThis,"fetch",async(_url:unknown,init:RequestInit)=>{
    if(String(_url).endsWith("/chat/completions"))return inspectionReply();
    prompts.push(JSON.parse(String(init.body)).prompt);
    return Response.json(receipt);
  });
  const studies={left:"Turn the head to watch the page.",right:"Open one wing to follow the line."};
  const input={...brief,secondary:"symbol" as const};
  const strategy={form:"mascot" as const,presentation:"lockup" as const,technique:"direct" as const,studies,
    basis:"Customer — Poets",feature:"A folded wing echoes a page",why:"Follow the line of the poem."};
  await drawRough(input,{...concept,strategy},"");
  const p=prompts[0];
  assert.ok(p.includes(studies.left)&&p.includes(studies.right));
  assert.match(p,/Customer — Poets/);
  assert.match(p,/Include the exact name "Àmì"/);
  assert.match(p,/uninterrupted white channel/);
  assert.match(p,/Never draw a second copy/);
  assert.doesNotMatch(p,/example\.invalid/);
  await drawRough(input,{...concept,strategy:{...strategy,studies:undefined}},"");
  assert.match(prompts[1],/two purposeful gestures or expressions/);
  await drawRough(input,{...concept,strategy:{...strategy,form:"wordmark",presentation:"name",studies:undefined}},"");
  assert.match(prompts[2],/No extra symbol or decoration/);
  assert.doesNotMatch(prompts[2],/uninterrupted white channel/);
  assert.equal(prompts.length,3);
});

test("multibyte brief and drawing studies respect the prompt limit without losing feedback or exclusions",async t=>{
  cleared(t);
  const input={...brief,positioning:"夜".repeat(280),research:"星".repeat(400),business:"店".repeat(200),
    meaning:"名".repeat(260),audience:"人".repeat(150),personality:"家".repeat(160),avoid:"避".repeat(220)};
  const plan={...concept,idea:"意".repeat(330),construction:"画".repeat(310),rationale:"風".repeat(290),
    strategy:{form:"pictorial" as const,presentation:"lockup" as const,technique:"direct" as const,
      why:"原".repeat(210),feature:"重".repeat(150),basis:"場".repeat(210),insight:"心".repeat(260),
      studies:{left:"天".repeat(50),right:"山".repeat(50)}}};
  const feedback="音".repeat(210);
  assert.equal(validDevelopmentBrief(input,plan,feedback),true);
  let prompt="";
  t.mock.method(globalThis,"fetch",async(_url:unknown,init:RequestInit)=>{
    if(String(_url).endsWith("/chat/completions"))return inspectionReply();
    prompt=JSON.parse(String(init.body)).prompt;
    return Response.json(receipt);
  });
  await drawRough(input,plan,feedback);
  assert.ok(Buffer.byteLength(prompt)<=10_000+512);
  for(const value of [input.name,input.avoid,plan.construction,feedback,plan.strategy.studies.left,plan.strategy.studies.right])
    assert.ok(prompt.includes(value));
});

test("Client image and visual checks keep the full price and still require valid usage",async t=>{
  cleared(t);
  const variant="1024x1024:high";
  t.after(async()=>{await sql("delete from imprint_usage_prices where provider='openai' and model=$1 and unit='images' and variant=$2",[LOGO_IMAGE_MODEL,variant]);});
  await savePriceRule({provider:"openai",model:LOGO_IMAGE_MODEL,unit:"images",variant,per:1,usd:0.85},"admin-test");
  let inspectionCount=0,invalid=false;
  t.mock.method(globalThis,"fetch",async(url:unknown)=>{
    if(String(url).endsWith("/chat/completions")){
      inspectionCount++;
      const reviewed=await inspectionReply().json();reviewed.usage.cost=.2;
      return Response.json(reviewed);
    }
    return Response.json(invalid?{...receipt,usage:undefined}:receipt);
  });
  await assert.rejects(renderLogoSketch(brief,concept),/sketch_spend_limit/);
  const drawing=await withLogoScope(true,()=>renderLogoSketch(brief,concept));
  assert.equal(drawing.costUSD,1.05);
  invalid=true;
  await assert.rejects(withLogoScope(true,()=>renderLogoSketch(brief,concept)),/unverified_sketch_cost/);
  assert.equal(inspectionCount,1);
});
