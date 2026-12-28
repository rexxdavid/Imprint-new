import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { LogoBrief, SketchConcept } from "../src/lib/identity-engine/logo-contract";
import { renderLogoSketch, validSketchBrief, checkLogoImageRoute, ADMIN_SUNBURST } from "../src/lib/identity-engine/logo-image";

const brief:LogoBrief={
  name:"Àmì Press", meaning:"A mark left by hand.", business:"Hand-bound poetry books",
  audience:"Readers of small editions", personality:"Quiet and deliberate", positioning:"Sewn by hand",
  use:"On a linen spine",research:"Bibliographic marks and thread tension",avoid:"Open book clichés",
  preference:"open",format:"horizontal",secondary:"symbol",
};
type Strategy = NonNullable<SketchConcept["strategy"]>;
function concept(form:Strategy["form"],technique:Strategy["technique"]):SketchConcept {
  return {
    title:"Drawn taut",idea:"The thread pulls two folded sections together.",
    rationale:"A narrow, bold joint fits the spine.",construction:"Two edges bow inward at the single stitch.",
    process:{source:"Look at the binding.",extraction:"Isolate its pinch.",application:"Deepen the joint."},
    notes:{origin:"Unverified caption",revision:"Not supplied",meaning:"Private claim",test:"Try on cloth"},
    strategy:{form,technique,feature:"A pinched seam",why:"Keep the join distinct on a narrow spine."},
  };
}

// Intercept the transport before inspecting the prompt. A simulated refusal
// is enough to exercise the exact drawing request without generating artwork.
function capture(t:TestContext,models:string[]=[]) {
  const env:Record<string,string|undefined>={
    IMPRINT_AVA_QA:"1",IMPRINT_AVA_CLIENT:undefined,IMPRINT_AVA_CLIENT_KEY:undefined,
    OPENAI_API_KEY:"sk-synthetic-credential-for-test",IMPRINT_ENABLE_IDENTITY_SYSTEM:"1",
    IMPRINT_ENABLE_CLIENT_AI:"1",IMPRINT_SEMANTIC_PROVIDER_CLEARED:"1",IMPRINT_OPENROUTER_RETENTION:"approved_safety_retention",
  };
  const undo=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  function apply(values:Record<string,string|undefined>){
    for(const [key,value] of Object.entries(values)){
      if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
  }
  t.after(()=>apply(undo));
  const prompts:string[]=[];
  t.mock.method(globalThis,"fetch",async(_url:unknown,init:RequestInit)=>{
    if(init.method==="GET"){
      const model=String(_url).split("/").pop();
      models.push(String(model));
      return Response.json({object:"model",id:model});
    }
    const request=JSON.parse(String(init.body));
    models.push(request.model);
    assert.equal(request.quality,"high");
    prompts.push(request.prompt);
    return new Response(null,{status:403});
  });
  apply(env);
  return prompts;
}

test("the selected form guides construction even with a separately requested companion",async t=>{
  const prompts=capture(t);
  const forms={
    wordmark:"adjacent spaces",lettermark:"initials individually",monogram:"interlock",
    abstract:"forms interact",pictorial:"distinguishing contour",emblem:"coherent badge",
    mascot:"character",combination:"relative scale","typographic-symbol":"glyph",
  } satisfies Record<Strategy["form"],string>;
  for(const form of Object.keys(forms) as Strategy["form"][]){
    const plan=concept(form,"direct");
    assert.ok(validSketchBrief(brief,plan,""));
    await assert.rejects(renderLogoSketch(brief,plan),/sketch_provider_403/);
    const prompt=prompts.at(-1)!;
    for(const expected of [forms[form],"Requested format: "+form,"A pinched seam","distinct on a narrow spine",
      "Àmì Press","full brand name","INSIDE the image","exact feature it names","lower half for ONE complete primary logo",
      ...Object.values(plan.process!)])assert.ok(prompt.includes(expected),expected);
    assert.doesNotMatch(prompt,/primary wordmark only|Work backwards|omit brand lettering|only the chosen initials|Unverified caption/);
    assert.ok(Buffer.byteLength(prompt)<=10_000);
  }
  assert.equal(prompts.length,Object.keys(forms).length);
});

test("execution, monogram tracing and refinement coexist with an adaptive primary",async t=>{
  const prompts=capture(t);
  const examples=[["negative-space","unfilled gap"],["illustrated","hand-drawn gesture"],["dynamic","static version"]] as const;
  for(const [technique,cue] of examples){
    const plan=concept("combination",technique);
    const strategy={...plan.strategy!,basis:"protected reference",extra:"private field",why:"Tension in cloth https://example.invalid/foo"};
    await assert.rejects(renderLogoSketch({...brief,secondary:"monogram",initials:"ÀP"},{...plan,strategy},"Widen the joint."),/sketch_provider_403/);
    const prompt=prompts.at(-1)!;
    assert.ok(prompt.includes(cue));
    assert.match(prompt,/clear letter boundaries/);
    assert.match(prompt,/Widen the joint/);
    assert.match(prompt,/preserve all unmentioned/);
    assert.doesNotMatch(prompt,/private field|protected reference|example\.invalid|wordmark only/);
  }
  assert.equal(prompts.length,examples.length);
});

test("unknown, malformed, oversized and credential-bearing directions fail before drawing",async t=>{
  const prompts=capture(t);
  const plan=concept("abstract","negative-space");
  for(const patch of [{form:"constructor"},{technique:"invented"},{feature:""},{why:"sk-proj-key"}]){
    const bad={...plan,strategy:{...plan.strategy,...patch} as Strategy};
    assert.equal(validSketchBrief(brief,bad,""),false);
    await assert.rejects(renderLogoSketch(brief,bad),/invalid_sketch_brief/);
  }
  const wide="編".repeat(320);
  const verbose={...brief,positioning:wide,research:wide,meaning:wide,avoid:wide,business:wide,audience:wide,use:wide,personality:wide};
  const longPlan={...plan,idea:wide,construction:wide,rationale:wide};
  assert.equal(validSketchBrief(verbose,longPlan,wide),false);
  assert.equal(prompts.length,0);
});

test("PD03 sends the chosen construction without unrelated motifs and preserves prior drawings",async t=>{
  const prompts=capture(t);
  const brand={...brief,name:"Rini",format:"open" as const,secondary:"none" as const,
    meaning:"An optional decorative petal",research:"Consider a reference vine."};
  const plan=concept("wordmark","direct");
  await assert.rejects(renderLogoSketch(brand,plan,"","PD03"),/sketch_provider_403/);
  await assert.rejects(renderLogoSketch(brand,plan),/sketch_provider_403/);
  assert.equal(prompts.length,2);
  assert.match(prompts[0],/Draw only the planned idea/);
  assert.doesNotMatch(prompts[0],/decorative petal|reference vine|lowercase i dot/);
  for(const text of [brand.name,brand.avoid,plan.construction,brand.personality])assert.ok(prompts[0].includes(text));
  assert.match(prompts[1],/decorative petal/);
  assert.match(prompts[1],/reference vine/);
  assert.doesNotMatch(prompts[1],/Draw only the planned idea/);
});

test("PD04 starts from a whole design and leaves earlier commissions intact",async t=>{
  const prompts=capture(t);
  const brand={...brief,format:"open" as const,secondary:"none" as const};
  const plan=concept("combination","direct");
  for (const revision of ["PD03","PD04"] as const) {
    await assert.rejects(renderLogoSketch(brand,plan,"",revision),/sketch_provider_403/);
  }
  assert.equal(prompts.length,2);
  assert.match(prompts[0],/deliberate gap/);
  assert.doesNotMatch(prompts[0],/whole planned composition/);
  assert.match(prompts[1],/whole planned composition/);
  assert.match(prompts[1],/intertwined or separate/);
  assert.doesNotMatch(prompts[1],/intended detail bold enough|deliberate gap/);
  assert.ok(prompts[1].includes(plan.construction));
});

test("Sunburst checks and draws the same PD04 instructions with no Flare fallback",async t=>{
  const models:string[]=[];
  const prompts=capture(t,models);
  const brand={...brief,format:"open" as const,secondary:"none" as const};
  const plan=concept("emblem","direct");
  assert.equal(await checkLogoImageRoute(ADMIN_SUNBURST),"");
  await assert.rejects(renderLogoSketch(brand,plan,"","PD03",ADMIN_SUNBURST),/invalid_sketch_brief/);
  await assert.rejects(renderLogoSketch(brand,plan,"","PD04",ADMIN_SUNBURST),/sketch_provider_403/);
  await assert.rejects(renderLogoSketch(brand,plan,"","PD04"),/sketch_provider_403/);
  assert.deepEqual(models,[ADMIN_SUNBURST,ADMIN_SUNBURST,"gpt-image-2.6-flare"]);
  assert.equal(prompts.length,2);
  assert.equal(prompts[0],prompts[1]);
});
