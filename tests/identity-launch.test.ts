import test from "node:test";
import assert from "node:assert/strict";
import {initialMemory,validateTopUp,type AvaMemory} from "../src/lib/ava-supervisor";
import {blank,changeNaming,fresh,namingInputs} from "../src/lib/naming-state";
import {buildSharedIdentityContext} from "../src/lib/identity-engine/context";
import {projectLogoBrief} from "../src/lib/identity-engine/logo-project";
import {proofSvg} from "../src/lib/identity-engine/production-formats";
import {prepareRegistration} from "../src/lib/identity-engine/register-submission";
import {reviewSelection} from "../src/lib/identity-engine/review-submission";
import {freshIdentityState} from "../src/lib/identity-engine/store";
import {add} from "./naming-fixtures";

const id="launch-review";
function interview():AvaMemory {
  const memory:AvaMemory={...initialMemory(),done:true,startingFromScratch:true,question:"",focus:""};
  add(memory,"brand","confirmed","We repair garments.");
  add(memory,"audience","confirmed","Tailors with a backlog.");
  add(memory,"offer","confirmed","A sewing service.");
  for(const row of memory.coverage)if(row.status==="missing"&&!["launch","personality"].includes(row.field))
    row.status="not_applicable";
  return memory;
}

function project(answer:string,include:boolean){
  const memory=interview();
  memory.topUp=validateTopUp(memory,[{field:"launch",answer},{field:"personality",answer:"Calm"}]);
  assert.equal(memory.topUp?.length,2);
  const naming=fresh(),inputs=namingInputs(memory);
  const evidence=inputs.evidence.filter((_,i)=>include||!["personality","launch"].includes(inputs.fields[i]));
  naming.rounds.open={mode:"open",language:"",run:"test",scope:{...blank(),subcategory:"Sewing",market:"Canada",character:"Careful"},
    evidence,sources:[],plan:{groups:[],insight:"",crossover:"",hero:{subject:"",title:"",emphasis:"",scenario:"",art:"",palette:"clay"}},
    saved:[],ratings:{},ideas:["Cut","iVe","Trim","Seam","Sew"].map(name=>({
      name,say:name,meaning:"Precision",story:"Needle and thread",why:"Craft",line:"",quote:"",risk:"",
    }))};
  changeNaming(naming,{action:"confirm",mode:"open",index:1},memory,1,1,false);
  const data={owner:{id,semantic_consent:true,semantic_consent_revision:1,link_label:"E441 fictional sewing",
    respondent_name:"Fictional Sewing",respondent_email:"sewing@example.invalid"},
    interview:{memory,revision:1,consent_revision:1,busy:false,lease:null},naming,identity:freshIdentityState(),logoApproved:false};
  const client=projectLogoBrief(id,data,true);
  const review=projectLogoBrief(id,{...data,review:true},true);
  const {context}=buildSharedIdentityContext({session_id:id,memory,naming});
  return {client,review,context};
}

test("Identity uses the selected launch answer independently of the approved public market",()=>{
  for(const answer of ["Lagos","Online only","São Paulo","東京"]) {
    const {client,review,context}=project(answer,true);
    assert.deepEqual(context.launch,{value:answer,provenance:"supplied",evidence:["Founder note 1"]});
    assert.deepEqual(review.launch,context.launch);
    assert.deepEqual(context.character_notes?.personality,{value:"Calm",provenance:"supplied",evidence:["Founder note 2"]});
    assert.deepEqual(review.character_notes,context.character_notes);
    assert.equal(context.missing_information.some(m=>m.field==="launch"),false);
    assert.equal(review.sourceRevision,client.sourceRevision);
    assert.equal(JSON.stringify(client).includes(answer),false);
    assert.equal(client.character_notes,undefined);
    assert.match(client.publicTopic,/Canada/i);
    assert.deepEqual(client.brief,review.brief);
    assert.deepEqual(client.storyFacts,review.storyFacts);
  }
});

test("Identity marks an omitted launch unanswered even if a separate market exists",()=>{
  const {review,context}=project("Lagos",false);
  assert.equal(review.launch,undefined);
  assert.equal(review.character_notes,undefined);
  assert.equal(context.launch,undefined);
  assert.equal(context.character_notes,undefined);
  assert.deepEqual(context.missing_information.find(m=>m.field==="launch"),{field:"launch",blocking:false,reason:"not_answered"});
  assert.ok(!JSON.stringify(context).includes("Lagos"));
});

test("only current, publishable launch evidence follows a direct answer into Identity",()=>{
  const memory=interview();
  add(memory,"launch","confirmed","Lagos");
  add(memory,"launch","corrected","Actually, I meant Nairobi, not Lagos.");
  const context=()=>buildSharedIdentityContext({session_id:id,memory}).context;
  assert.deepEqual(context().launch,{value:"Nairobi",provenance:"supplied",evidence:["Direct · Answer 5"]});
  memory.coverage.find(row=>row.field==="launch")!.status="declined";
  assert.equal(context().launch,undefined);
});

test("registration preserves approved evidence on fresh sessions and clears it if later omitted",()=>{
  const register=(review:ReturnType<typeof project>["review"],state=freshIdentityState())=>{
    const proof="b".repeat(64);
    const draft=reviewSelection(review,{revision:0,proof,sourceRevision:review.sourceRevision,
      logo:proofSvg({width:14,height:14,paths:["M2 2L12 2L7 12Z"]},"#001122"),
      display:"Lora",body:"Figtree",weight:700,bodyWeight:400,paper:"#FFFFFF",
      colours:[{role:"canvas",name:"White",hex:"#FFFFFF",proportion:65},{role:"ink",name:"Navy",hex:"#001122",proportion:35}]});
    const decision={action:"register",revision:0,reviewRevision:1,proof,actor:"Reviewer",lettering:"iVe",
      inspected:true,fontsChecked:true,research:"A seam bends around the V",notes:"Stitch width follows the V in the lettering"};
    return prepareRegistration(review,state,{revision:1,draft},decision,{IMPRINT_ENABLE_IDENTITY_SYSTEM:"1"}).next;
  };
  const {review}=project("Online only",true);
  const ctx=register(review).context!;
  assert.equal(ctx.launch?.value,"Online only");
  assert.equal(ctx.character_notes?.personality?.value,"Calm");
  assert.equal(ctx.missing_information.some(row=>row.field==="launch"),false);
  const previous=buildSharedIdentityContext({session_id:id,supplied_name:"iVe",buying:{},launch:review.launch,
    character_notes:review.character_notes,dna:{audience:"Tailors",industry:"Sewing",personality:["Careful"]}});
  const cleared=register(project("Online only",false).review,{...freshIdentityState(),...previous}).context!;
  assert.equal(cleared.launch,undefined);
  assert.equal(cleared.character_notes,undefined);
  assert.equal(cleared.missing_information.filter(row=>row.field==="launch"&&row.reason==="not_answered").length,1);
});
