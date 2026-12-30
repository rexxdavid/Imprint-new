import assert from "node:assert/strict";
import test from "node:test";
import {projectLogoBrief} from "../src/lib/identity-engine/logo-project";
import {freshIdentityState} from "../src/lib/identity-engine/store";
import {blank,changeNaming,fresh,namingInputs} from "../src/lib/naming-state";
import {readChoice} from "../src/lib/studio-live/contract";
import {projectScreen} from "../src/lib/studio-live/project";
import {unsafeStudioEdition} from "../src/lib/studio-live/publication";
import {apply} from "../src/lib/studio-live/service";
import {checkedFacts,draftStory,storyIssue,storyLimit,storyText} from "../src/lib/studio-live/story";
import {fixture} from "./naming-fixtures";

test("a story uses only selected, direct business evidence, never personal history or a proposed detail",()=>{
  const id="07fae7f9-9f59-4d26-ba77-0573d878d984";
  const {memory}=fixture();
  const naming=fresh();
  memory.coverage.find(row=>row.field==="offer")!.status="confirmed";
  const inputs=namingInputs(memory);
  const scope={...blank(),subcategory:"Instant coffee",market:"Ilorin",audience:"Night workers."};
  const round=naming.rounds.open={mode:"open",language:"",run:"coffee-review",scope,
    evidence:inputs.evidence.slice(),sources:[],
    plan:{groups:[],insight:"Look for quiet forms",crossover:"",
      hero:{subject:"",title:"",emphasis:"",scenario:"",art:"",palette:"clay"}},
    saved:[],ratings:{},ideas:["Counter","Lantern","Lamp","Hook","Shift"].map(name=>({
      name,say:"",meaning:"A mark",story:"An invented origin",why:"A short pause at work",line:"",quote:"",risk:"",
    }))};
  changeNaming(naming,{action:"confirm",mode:"open",index:1},memory,1,1,false);
  const read=()=>projectLogoBrief(id,{
    owner:{id,semantic_consent:true,semantic_consent_revision:1,link_label:"Test coffee",
      respondent_name:"Private Respondent",respondent_email:"coffee@example.invalid"},
    interview:{memory,revision:4,consent_revision:1,busy:false,lease:null},
    naming,identity:freshIdentityState(),logoApproved:false});
  const first=read();
  assert.deepEqual(first.storyFacts,{business:"We blend coffee for people working late shifts.",
    offer:"A small sachet that mixes in a mug.",audience:"Night workers."});
  round.evidence=round.evidence.filter(t=>t!==inputs.evidence[inputs.fields.indexOf("offer")]);
  const next=read();
  assert.equal(next.storyFacts?.offer,undefined);
  assert.notEqual(first.sourceRevision,next.sourceRevision);
  assert.doesNotMatch(JSON.stringify(next.storyFacts),/prototype|sachet|portion|invented|@/i);
});

test("draft preserves approved details and does not invent a history when the source is thin",()=>{
  const draft=draftStory({business:"I sell hot akara.",offer:"Hot akara packs.",audience:"Early commuters.",difference:"Open by five."});
  assert.match(draft,/I sell hot akara/);
  assert.match(draft,/hot akara packs/i);
  assert.match(draft,/early commuters/i);
  assert.match(draft,/Open by five/);
  assert.equal(draftStory({audience:"Early commuters.",difference:"Open by five."}),"");
  assert.equal(draftStory({business:"We sell chocolate.",offer:"Chocolate."}),"We sell chocolate.");
  assert.equal(storyIssue(draftStory({offer:"A 25 g tasting bar and an 80 g bar for sharing."})),"");
});

test("withheld facts, interview corrections and undecided prices cannot become default copy",()=>{
  assert.deepEqual(checkedFacts({business:"We bake bread.",offer:"Do not share our recipe.",
    audience:"Actually, I meant the vendors, not restaurant chains.",difference:"I have not decided on a price yet."}),
    {business:"We bake bread."});
  assert.deepEqual(checkedFacts({offer:"We sell tea for ₦450.",business:"Tea · Market · Friday"}),{});
  for(const text of ["", "   ", "not sure", "Keep this between us.", "A personal detail. Do not publish it.",
    "Contact owner@example.invalid", "See example.org", "080 123 456 78", "<i>Hey</i>",
    "a".repeat(90),"A ".repeat(storyLimit)])assert.ok(storyIssue(text),text);
  assert.equal(storyText("  Tea  growers.\r\n\r\n We  blend leaves.  "),"Tea growers.\n\nWe blend leaves.");
});

function review():Parameters<typeof apply>[0]{
  const lock={projectId:"p",sessionId:"s",identityDigest:"d".repeat(64),coreDigest:"c".repeat(64)};
  const applications=[1,2,3].map(id=>({lock,id:String(id),title:"View "+id,purpose:"Show "+id,
    boardId:"B",boardDigest:"b".repeat(64),asset:{id:String(id),digest:String(id).repeat(64)},reviewCheck:"Check the weights."}));
  return {identityRevision:3,
    project:{lock,name:"Heat",core:"Warm",svg:"",identity:"{}",fonts:[],colours:[],story:"{}",storyDraft:"We sell tea."},
    run:{revision:5,expired:false,stopped:false,worker_id:null,proof_digest:null,public_topic:"Tea",
      payload:{state:{lock,stage:"review",revision:5,boards:[],changes:[],applications}}}};
}

test("only explicit review of safe final copy and all three proofs approves the set",()=>{
  const ctx=review();
  const view=projectScreen(ctx.project,ctx.run);
  assert.equal(view.storyDraft,"We sell tea.");
  const parse=(story:unknown)=>readChoice({revision:view.revision,version:view.version,event:{type:"approve",story,inspected:true}});
  assert.equal(parse(["not text"]),null);
  assert.throws(()=>apply(ctx,{type:"approve",story:"We blend tea."}));
  for(const bad of [undefined," ","Call us at 080 123 456 78.","Never publish this."]){
    assert.throws(()=>apply(ctx,parse(bad)!.event));
  }
  const next=apply(ctx,parse("We blend tea.\n\n  Our  tea is local.")!.event);
  assert.equal(next.reviewedStory,"We blend tea.\n\nOur tea is local.");
  assert.equal(next.state?.stage,"building");
  assert.equal(projectScreen(ctx.project,{...ctx.run,payload:next}).storyDraft,undefined);
  assert.equal(ctx.run.payload.reviewedStory,undefined);
  ctx.run.payload.notes={example:"A review is still pending."};
  assert.throws(()=>apply(ctx,parse("We blend tea.")!.event));
});

test("a physical meal or return token is allowed only as an offer ending without an attached value",()=>{
  for(const offer of ["A bowl of stew, rice and a return token.","A sandwich and a meal token!"]){
    assert.deepEqual(checkedFacts({offer,business:offer,audience:offer,difference:offer}),{offer});
    const text=draftStory({business:"We deliver hot lunches in reusable bowls.",offer,
      audience:"Nurses on day shifts.",difference:"We deliver to the ward entrance."});
    assert.ok(text.toLowerCase().endsWith(offer.toLowerCase()));
    assert.equal(storyIssue(text),"");
  }
  for(const offer of ["A return token XYZ","A return token. abc123","A return token: abc",
    "An access token.","A meal token=abc","My refresh token is a meal token.",
    "My access key is a return token.","A secret and a meal token.","A token and a return token."]){
    assert.deepEqual(checkedFacts({offer}),{},offer);
    assert.ok(storyIssue(offer),offer);
  }
});

test("the Studio editor, approval and note paths apply the same contact policy",()=>{
  const ctx=review();
  const app=ctx.run.payload.state!.applications![0];
  for(const text of ["We repair shoes. Book with us via kip at demo dot invalid.",
    "We repair shoes. Call +٢٠ ٠٠٠٠٠٠٠٠٠٠.","Contact priya(at)example(dot)co.uk",
    "Call us on ९८७६५ ४३२१०","Our API key is sk-proj-1234567890123."]){
    assert.ok(storyIssue(text),text);
    assert.deepEqual(checkedFacts({offer:text}),{});
    assert.throws(()=>apply(ctx,{type:"approve",inspected:true,story:text}));
    assert.throws(()=>apply(ctx,{type:"keep_note",applicationId:app.id,image:app.asset.digest,note:text}));
    assert.throws(()=>apply(ctx,{type:"request_change",applicationId:app.id,note:text}));
  }
  assert.equal(storyIssue("Phone repairs in Cape Town."),"");
  assert.equal(storyIssue("丁寧に直します。".repeat(15)),"");
});

test("legacy deliveries recheck the actual PDF story, old spreads and generated copy independently",()=>{
  const {project,run:{payload}}=review();
  const state=payload.state!;
  const app=state.applications![0],asset=app.asset;
  const text="We repair shoes. Book with us via kip at demo dot invalid.";
  const pdf={asset,approvalRevision:1,pages:1,story:text,lock:project.lock,boardId:"B",boardDigest:app.boardDigest};
  assert.equal(unsafeStudioEdition(project,payload),false);
  assert.ok(unsafeStudioEdition(project,{state:{...state,stage:"revealed",pdf}}));
  assert.ok(unsafeStudioEdition(project,{...payload,reviewedStory:text}));
  assert.ok(unsafeStudioEdition(project,{...payload,files:{guide:asset,kit:asset,pages:[asset],spreads:[{kind:"story",copy:text}]}}));
  assert.ok(unsafeStudioEdition(project,{state:{...state,applications:[{...app,purpose:text}]}}));
  assert.ok(unsafeStudioEdition({...project,identity:JSON.stringify({title:text})},payload));
});
