import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { LOGO_IMAGE_MODEL, LOGO_IMAGE_RESERVATION_USD, renderLogoSketch } from "../src/lib/identity-engine/logo-image";
import type { LogoBrief } from "../src/lib/identity-engine/logo-contract";

const key="synthetic-sketch-test-credential";
const brief:LogoBrief={
  name:"Àmì",meaning:"A mark",business:"Small press",audience:"Poets",personality:"Quiet confidence",
  positioning:"Hand-bound volumes",research:"Old presses https://example.invalid/ref or private@example.invalid",
  avoid:"Books",use:"On a spine",preference:"open",format:"open",
};
const concept={title:"Pressure",idea:"Impression",construction:"Pinch the inside of the m like a press.",rationale:"Hints at a craftsman's grip."};

function cleared(t:TestContext) {
  const env:Record<string,string|undefined>={
    IMPRINT_AVA_QA:"1",IMPRINT_AVA_CLIENT:undefined,IMPRINT_AVA_CLIENT_KEY:undefined,
    IMPRINT_OPENROUTER_API_KEY:key,IMPRINT_ENABLE_IDENTITY_SYSTEM:"1",
    IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",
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
const original=fixture();
const receipt={data:[{b64_json:original,media_type:"image/png"}],usage:{prompt_tokens:800,completion_tokens:1756,cost:0.05668}};

test("one direction uses approved OpenAI routing, bounded raster output, exact name and review notes",async t=>{
  cleared(t);
  const send=t.mock.method(globalThis,"fetch",async(url:unknown,init:RequestInit)=>{
    assert.equal(url,"https://openrouter.ai/api/v1/images");
    assert.equal(init.redirect,"error");
    assert.equal(init.cache,"no-store");
    assert.ok(init.signal);
    assert.equal(new Headers(init.headers).get("authorization"),"Bearer "+key);
    const body=JSON.parse(String(init.body));
    assert.equal(body.model,LOGO_IMAGE_MODEL);
    assert.equal(body.n,1);
    assert.equal(body.quality,"high");
    assert.equal(body.size,"1024x1024");
    assert.equal(body.response_format,"b64_json");
    assert.deepEqual(body.provider,{only:["openai"],allow_fallbacks:false,data_collection:"deny",zdr:false});
    assert.match(body.prompt,/Àmì/);
    assert.match(body.prompt,/Pinch the inside/);
    assert.match(body.prompt,/Widen the joins/);
    assert.doesNotMatch(body.prompt,/example\.invalid|synthetic-sketch|secret field/);
    return Response.json(receipt,{headers:{"x-provider-name":"OpenAI"}});
  });
  const input={...brief,secret:"secret field"};
  assert.deepEqual(await renderLogoSketch(input,concept,"Widen the joins"),{
    image:"data:image/png;base64,"+original,model:LOGO_IMAGE_MODEL,costUSD:receipt.usage.cost,
  });
  assert.equal(send.mock.callCount(),1);
});

test("sketch transport remains off for missing provider clearance, missing key or unbounded input",async t=>{
  cleared(t);
  const send=t.mock.method(globalThis,"fetch",async()=>{throw Error("network disabled")});
  for(const flag of ["IMPRINT_ENABLE_IDENTITY_SYSTEM","IMPRINT_ENABLE_CLIENT_AI","IMPRINT_OPENROUTER_API_KEY",
    "IMPRINT_SEMANTIC_PROVIDER_CLEARED","IMPRINT_OPENROUTER_RETENTION"]) {
    const previous=process.env[flag];
    delete process.env[flag];
    await assert.rejects(renderLogoSketch(brief,concept),/sketch_provider_disabled/);
    process.env[flag]=previous;
  }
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
    Response.json({...receipt,usage:{cost:-1}}),
    Response.json({...receipt,usage:{cost:LOGO_IMAGE_RESERVATION_USD+0.01}}),
    Response.json({...receipt,usage:{cost:0.1,completion_tokens:99999}}),
  ];
  const total=responses.length;
  const send=t.mock.method(globalThis,"fetch",async()=>responses.shift()!);
  for(let i=0;i<total;i++) {
    await assert.rejects(renderLogoSketch(brief,concept),/^(Error: )?(sketch_provider_\d+|invalid_sketch_\w+|unverified_sketch_cost|sketch_spend_limit)$/);
    assert.equal(send.mock.callCount(),i+1);
  }
});
