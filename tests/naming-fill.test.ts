import test from "node:test";
import assert from "node:assert/strict";
import { initialMemory, type AvaMemory } from "../src/lib/ava-supervisor";
import { fillMissingNamingFields, suggestNamingField, type NamingFillSource } from "../src/lib/naming-fill";
import { blank, namingInputs } from "../src/lib/naming-state";
import { add, fixture } from "./naming-fixtures";

function coffee():AvaMemory {
  const {memory}=fixture();
  memory.dna={
    approved:false,facts:[],plans:[],assumptions:[],unresolved:[],research:[],
    proposals:[{
      title:"Keep the late shift warm",
      proposal:"Offer a premium coffee pause for professionals working late.",
      fields:["audience","offer"],
      evidence:[
        {turn:memory.coverage.find(r=>r.field==="audience")!.evidence[0].turn, quote:memory.coverage.find(r=>r.field==="audience")!.evidence[0].quote},
        {turn:memory.coverage.find(r=>r.field==="offer")!.evidence[0].turn, quote:memory.coverage.find(r=>r.field==="offer")!.evidence[0].quote},
      ],
    }],
  };
  return memory;
}
function source(memory:AvaMemory, include?:number[]):NamingFillSource {
  const inputs=namingInputs(memory);
  return {evidence:inputs.evidence,fields:inputs.fields,include:include??inputs.evidence.map((_,i)=>i),proposals:inputs.fill.proposals};
}

test("Fill with AI uses selected interview evidence for a premium coffee brief",()=>{
  const memory=coffee();
  const before=structuredClone(memory);
  const src=source(memory);
  assert.deepEqual(memory,before);
  assert.match(suggestNamingField("audience",src),/Night workers|staff room/i);
  assert.equal(suggestNamingField("businessModel",src),"");
  assert.equal(suggestNamingField("businessModel",{fields:["offer"],include:[0],
    evidence:["Offer · Direct · We sell coffee by the carton."]}),"We sell coffee by the carton.");
  assert.match(suggestNamingField("job",src),/expensive|second cup|canteen/i);
  assert.match(suggestNamingField("character",src),/Warm, steady/i);
  assert.match(suggestNamingField("channels",src),/canteen/i);
  assert.equal(suggestNamingField("market",src),"Ilorin");
  assert.equal(suggestNamingField("subcategory",src),"coffee");
  assert.doesNotMatch(JSON.stringify(src),/founder@example|Private Respondent/);
});

test("Fill never overwrites an existing answer and leaves unsupported fields empty",()=>{
  const src=source(coffee());
  const filled=fillMissingNamingFields({...blank(),audience:"Keep my own audience"}, "Keep my notes", src,
    ["audience","job","price","notes","avoid"]);
  assert.equal(filled.scope.audience,"Keep my own audience");
  assert.ok(filled.scope.job);
  assert.equal(filled.notes,"Keep my notes");
  assert.ok(!filled.filled.includes("audience"));
  assert.ok(!filled.filled.includes("notes"));
  const empty=fillMissingNamingFields(blank(),"",{evidence:[],fields:[],include:[]},["audience","job","character"]);
  assert.deepEqual(empty.filled,[]);
  assert.equal(empty.scope.audience,"");
});

test("Deselected evidence and unsupported proposals cannot supply a fill",()=>{
  const memory=coffee();
  const inputs=namingInputs(memory);
  const withoutAudience=inputs.fields.flatMap((field,i)=>field==="audience"?[]:[i]);
  const src=source(memory,withoutAudience);
  assert.equal(suggestNamingField("audience",src),"");
  assert.equal(suggestNamingField("character",src).includes("professionals working late"),false);
  const cultural=initialMemory();
  cultural.done=true;
  add(cultural,"brand","confirmed","We run a bakery by the ferry pier.");
  add(cultural,"roots","confirmed","Please use Yoruba greetings in the name.");
  const roots=source(cultural);
  assert.equal(suggestNamingField("notes",roots),"");
  assert.equal(suggestNamingField("character",roots),"");
});

test("Fill all missing fields keeps a client answer and never starts research",()=>{
  const src=source(coffee());
  const filled=fillMissingNamingFields({...blank(),market:"Keep Ilorin"}, "", src,
    ["market","job","audience","character"]);
  assert.equal(filled.scope.market,"Keep Ilorin");
  assert.ok(filled.filled.includes("job"));
  assert.ok(!filled.filled.includes("market"));
});

test("Unsafe or private lines never become naming suggestions",()=>{
  const src:NamingFillSource={
    evidence:["Customers · Direct · Write to buyer@example.org","Price position · Direct · See https://example.org"],
    fields:["audience","price"],
    include:[0,1],
  };
  assert.equal(suggestNamingField("audience",src),"");
  assert.equal(suggestNamingField("price",src),"");
});
