import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import sharp from "sharp";
import {checkSequence,fullStudy,inspectRead,pageRoles,plateBrief,readField,
  type Field,type Sequence,type Role} from "../src/lib/studio-live/case-commission";
import {commissionPages,editionBinding,reviewedCollection,type Commission} from "../src/lib/studio-live/case-edition";
import type {DirectorConfig,DirectorIO} from "../src/lib/studio-live/studio-director";
import type {Asset} from "../src/lib/studio-live/studio-flow";
import {checkedArtwork,testProvider} from "./helpers/artwork-inspection";

const config:DirectorConfig={...testProvider("offline-text"),enabled:true,apiKey:"sk-"+"0".repeat(24),quality:"high",
  textModel:"offline-text",imageModel:"gpt-image-2.6-flare"};
const digest=(bytes:Uint8Array|string)=>createHash("sha256").update(bytes).digest("hex");
const ref=(id:string)=>({id,digest:digest(id)});
const field:Field={left:9,top:12,width:60,height:75,ink:"dark"};
const proposal={name:"Calendar",category:"Stationery",priceLevel:"Mid",materials:"Paper",
  reason:"A date for the next entry",story:"A place to plan the next page."};

function fixture():Commission{
  const name="Foldline",heroes=["Notebook","Writing pad"],core="A corner fold marks the next page.";
  const applications=["Spine","Wrapper","Counter print"],photos=["Pair","Corner",...applications,"Reader","Turning"];
  const lock={identityDigest:digest(name),coreDigest:digest(core),projectId:"paper",sessionId:"session"};
  return {board:{id:"second",title:"Noon",story:"The bindery at noon.",asset:ref("board"),lock,pixelDigest:digest("board pixels")},revision:digest("edition"),roles:[...fullStudy],applications:applications.map(ref),photos:photos.map(ref),
    brief:{name,core,lock,identity:"Chalk and ink",story:"Hand-bound books for writers.",logo:ref("master"),
      publicTopic:"Local bookbinders",photoEvidence:{range:{heroes:[...heroes],proposals:[]},facts:["Future reach · Jos later."]}},
    world:{name,heroes,core,colours:["#FFFFFF","#111111"],fonts:["Fraunces","DM Sans"],
      direction:"The bindery at noon",meaning:"The next page",mark:["Folded corner"],avoid:"Rounded corners"},
    editorial:{research:"A paper study at https://example.invalid/binding",evidence:{offer:"Stationery"},
      applications,sources:photos}};
}
function sequence():Sequence{
  const cuts=["paper tooth","inked edge","notch","pencil line","broken rule","cloth seam","binding",
    "open spread","fold","matching edge","spine"];
  return {idea:"The next blank page",world:"Cut paper and side light on the binding bench.",
    pages:fullStudy.slice(0,-1).map((role,i)=>({
      title:["Start here","The workbench","A square cut","Ink on chalk","Words in ink","The turned corner",
        "Wrapped up","Open on the desk","One more page","",""][i],
      body:i<9?"A crease points to the next line.":"",
      scene:"Follow the "+(cuts[i-1]??"page")+" into the "+cuts[i]+".",
      handoff:cuts[i],source:i%7,field:{...field}
    })),
    social:{bio:"Bound paper for writers.",posts:[
      {headline:"One more page",line:"Open the notebook.",source:2},
      {headline:"At the desk",line:"Turn the corner.",source:6},
      {headline:"A pair of books",line:"",source:0}
    ]}};
}
const invalid=/invalid_collection_plan/;

test("Each exposure receives its own job, previous detail, next role and shared direction",()=>{
  const roles=["opening","origin","lettering","colour","typography","elements","packaging","experience","campaign","social","showcase","signature"];
  assert.deepEqual(fullStudy,roles);
  const c=fixture(),plan=checkSequence(sequence(),c.roles,c.photos.length,c.brief);
  const jobs=pageRoles(c.roles);
  assert.deepEqual(jobs.map(j=>j.role),roles.slice(0,-1));
  for(const [i,job] of jobs.entries()){
    const prompt=plateBrief(c.roles,plan,i,c.world,["master"]);
    const data=JSON.parse(prompt.split("\n").at(-1)!);
    assert.equal(data.role,job.role);
    assert.equal(data.following,roles[i+1]);
    assert.equal(data.from,plan.pages[i-1]?.handoff??"Begin the story");
    assert.equal(data.to,plan.pages[i].handoff);
    assert.equal(data.scene,plan.pages[i].scene);
    assert.equal(data.artDirection,plan.world);
    assert.deepEqual(data.identity,c.world);
    assert.doesNotMatch(prompt,/example\.invalid/);
    if(["lettering","colour","typography","social"].includes(job.role))assert.match(prompt,/No lettering/);
    if(!["social","showcase"].includes(job.role))assert.match(prompt,/9% to 69% horizontally and 12% to 87% vertically/);
  }
});

test("An omitted page or a fabricated role cannot shift the rest of a commission",()=>{
  const c=fixture();
  for(const roles of [c.roles.slice(1),c.roles.slice(0,-1),[...c.roles,"signature"],
    ["opening","unknown","signature"],["opening","signature"]] as Role[][])
    assert.throws(()=>pageRoles(roles),/invalid_collection_order/);
  // Smaller studies are explicit briefs, not incomplete results for the full brief.
  assert.deepEqual(pageRoles(["opening","lettering","signature"]).map(j=>j.role),["opening","lettering"]);
  const p=sequence();
  p.pages.splice(4,1);
  assert.throws(()=>checkSequence(p,c.roles,7,c.brief),invalid);
});

test("Every reserved print surface and reviewed placement stays inside the photograph",()=>{
  const notes={continuity:"Same stock",pages:[{sound:false,note:"The seam crosses the title.",field}]};
  assert.equal(inspectRead(notes,1,true).pages[0].sound,false);
  assert.throws(()=>inspectRead(notes,2,true),invalid);
  const review={continuity:"One set",pages:[{sound:true,note:"The fold is clear."}]};
  assert.throws(()=>inspectRead(review,1,true),invalid);
  assert.equal(inspectRead(review,1,false).pages[0].sound,true);
  for(const patch of [{top:-1},{width:15},{height:14},{left:41},{top:26},{left:1.2},{ink:"red"}]){
    const bad={...field,...patch} as Field;
    assert.throws(()=>readField(bad),invalid);
    assert.throws(()=>inspectRead({...notes,pages:[{...notes.pages[0],field:bad}]},1,true),invalid);
  }
});

test("Duplicate scenes, social repeats, private direction and offer drift fail before exposure",()=>{
  const c=fixture();
  c.brief.photoEvidence!.range.proposals.push(proposal);
  const edits:((p:Sequence)=>void)[]=[
    p=>p.pages[2].scene=" "+p.pages[0].scene.toUpperCase()+" ",
    p=>p.pages[1].handoff="",
    p=>p.pages[1].title="",
    p=>p.pages[1].source=7,
    p=>p.pages[1].field.left=99,
    p=>p.social.posts.pop(),
    p=>p.social.posts[1].source=p.social.posts[0].source,
    p=>p.social.posts[0].source=-1,
    p=>p.social.posts[2].headline=p.social.posts[1].headline.toUpperCase(),
    p=>p.social.bio="Launching in Jos.",
    p=>p.social.posts[0].line="Calendar",
    p=>p.pages[1].title="Calendar",
    p=>p.pages[8].body="We are launching in October.",
    p=>p.pages[7].body="Available now in Jos.",
    p=>p.pages[0].body="Find our stockists tomorrow.",
    p=>p.pages[4].scene="Contact someone@example.invalid",
    p=>p.pages[1].handoff="https://example.invalid/hidden",
    p=>p.world="Call 08012345678 for the address."
  ];
  for(const edit of edits){
    const p=sequence();edit(p);
    assert.throws(()=>checkSequence(p,c.roles,c.photos.length,c.brief),invalid,String(edit));
  }
});

test("Legacy public copy permits literal angles and returns a planner hold for slots and case-study prices",()=>{
  const c=fixture();
  const plan=sequence();plan.pages[0].title="<3";plan.pages[0].body="A < B";plan.social.posts[0].line="B > A";
  const read=checkSequence(plan,c.roles,c.photos.length,c.brief);
  assert.equal(read.pages[0].title,"<3");assert.equal(read.pages[0].body,"A < B");
  assert.equal(read.social.posts[0].line,"B > A");
  for(const text of ["<tagline>","Generate a photorealistic image of paper.","₦18,000","$25","£40","from ₦…"]){
    const bad=sequence();bad.pages[0].body=text;
    assert.throws(()=>checkSequence(bad,c.roles,c.photos.length,c.brief),/publication_copy_rejected/,text);
  }
  const privatePlan=sequence();privatePlan.pages[0].scene="<insert scene>";
  assert.throws(()=>checkSequence(privatePlan,c.roles,c.photos.length,c.brief),invalid);
});

test("Revisions, models, identity, photograph order and application sources bind each edition",()=>{
  const original=editionBinding(fixture(),config);
  const changes:((c:Commission)=>void)[]=[c=>c.photos.reverse(),c=>c.applications.reverse(),
    c=>c.world.direction="Late sun",c=>c.revision=digest("revised"),c=>c.brief={...c.brief,logo:ref("other")},
    c=>c.board={...c.board,asset:ref("evening-board")}];
  for(const change of changes){
    const c=fixture();change(c);
    assert.notEqual(editionBinding(c,config),original);
  }
  assert.notEqual(editionBinding(fixture(),{...config,quality:"low"}),original);
  const invalidInputs:((c:Commission)=>void)[]=[c=>c.world.name="Somebody else",c=>c.world.heroes.reverse(),
    c=>c.photos[0]=c.photos[1],c=>c.applications.pop(),c=>c.editorial.sources.pop(),c=>c.revision="",
    c=>c.brief.photoEvidence!.range.proposals.push(proposal,proposal,proposal),
    c=>c.editorial.evidence={private:"founder@example.invalid"},c=>c.world.meaning="Use the supplied logo"];
  for(const change of invalidInputs){
    const c=fixture();change(c);
    assert.throws(()=>editionBinding(c,config),/invalid_page_sources/,String(change));
  }
});

// Fake transport only. Every image, including the master, is generated in memory.
async function worker(repeat=false){
  const c=fixture(),plan=sequence(),saved=new Map<string,Uint8Array>(),operations:string[]=[];
  Object.assign(plan,{route:{alternative:"Paper mill",reason:"The board follows the reader.",signature:"Turned corner",exclusions:"No metallic trim"}});
  for(const [i,page] of plan.pages.entries()){
    page.purpose="Show "+fullStudy[i];
    page.composition={edge:"left",emphasis:40,focusX:75,focusY:45,tone:"paper",echo:"none"};
  }
  plan.social.posts.forEach((post,i)=>post.job=["Introduce","Demonstrate","Follow up"][i]);
  const dispatches:{images:{image_url:string}[];prompt:string}[]=[];
  function asset(bytes:Uint8Array):Asset{
    const id=digest(bytes);saved.set(id,bytes);return {digest:id,id};
  }
  const source=async(n:number)=>asset(await sharp({create:{width:60,height:40,channels:3,
    background:{r:n,g:n,b:n}}}).png().toBuffer());
  c.brief={...c.brief,logo:await source(1)};
  c.board={...c.board,asset:await source(11)};
  c.photos=await Promise.all(c.photos.map((_,i)=>source(30+i*10)));
  c.applications=await Promise.all(c.applications.map((_,i)=>source(130+i*10)));
  const plans:string[][]=[];
  const io:DirectorIO={...checkedArtwork,
    read:async a=>saved.get(a.id)!,
    save:async (_,b)=>asset(b),
    reserve:async op=>{operations.push(op);return true;},
    fetch:async(_,init)=>{
      const request=JSON.parse(String(init!.body));
      if(request.images){
        dispatches.push(request);
        const left=repeat?100:100+dispatches.length*20;
        const bytes=await sharp({create:{width:1536,height:1024,channels:3,background:"#eee"}})
          .composite([{input:{create:{width:540,height:340,channels:3,background:"#222"}},left,top:120}])
          .png().toBuffer();
        return Response.json({data:[{b64_json:bytes.toString("base64")}]});
      }
      plans.push(request.input[0].content.slice(1).map((v:{image_url:string})=>v.image_url));
      const payload=request.text.format.name==="studio_pages_plan"?plan:
        {continuity:"Same paper",pages:plan.pages.map(()=>({sound:true,note:"Clear",field}))};
      return Response.json({status:"completed",output:[{type:"message",role:"assistant",
        content:[{type:"output_text",text:JSON.stringify(payload)}]}]});
    }
  };
  return {c,io,operations,dispatches,plan,plans};
}

test("A full study sends the master, three signed uses, chosen photo, opener and immediate predecessor in order",async()=>{
  const {c,io,operations,dispatches,plan}=await worker();
  const stages:string[]=[];
  const result=await commissionPages(c,config,io,11,async stage=>{stages.push(stage);});
  const numbers=plan.pages.map((_,i)=>String(i+1).padStart(2,"0"));
  assert.deepEqual(stages,["plan",...numbers.map(n=>"plate-"+n),"proof"]);
  assert.deepEqual(operations,["plan",...numbers,"proof"].map(op=>"case:pages:"+op));
  assert.equal(result.proof?.pages.length,11);
  assert.equal(dispatches.length,11);
  assert.equal(result.plates.length,11);
  assert.equal(result.binding,editionBinding(c,config));
  for(const [i,request] of dispatches.entries()){
    assert.doesNotMatch(request.prompt,/example\.invalid/);
    const refs=[c.board.asset,...c.applications,c.photos[plan.pages[i].source]];
    if(i>0)refs.push(result.plates[0]);
    if(i>1)refs.push(result.plates[i-1]);
    assert.equal(request.images.length,refs.length+1);
    const bytes=(j:number)=>Buffer.from(request.images[j].image_url.split(",")[1],"base64");
    assert.equal(digest(bytes(0)),c.brief.logo.digest);
    for(const [k,ref] of refs.entries()){
      const expected=await sharp(await io.read(ref)).resize({width:1000,withoutEnlargement:true})
        .flatten({background:"#fff"}).jpeg({quality:90,chromaSubsampling:"4:4:4"}).toBuffer();
      assert.equal(digest(bytes(k+1)),digest(expected));
    }
  }
});

test("An invalid count or altered input stops before reservation, and a repeated exposure stops before proof",async()=>{
  const {c,io,operations}=await worker(true);
  for(const count of [-1,1.5,c.roles.length])await assert.rejects(commissionPages(c,config,io,count),/invalid_page_count/);
  const tampered={...io,read:(a:Asset)=>io.read(a===c.photos[0]?c.photos[1]:a)};
  await assert.rejects(commissionPages(c,config,tampered,1),/studio_asset_changed/);
  assert.deepEqual(operations,[]);
  await assert.rejects(commissionPages(c,config,io,3),/reused_page/);
  assert.deepEqual(operations,["case:pages:plan","case:pages:01","case:pages:02"]);
});

test("The actual selected moodboard reaches planning and inspection. A changed file blocks all dispatches",async()=>{
  const {c,io,plans,operations}=await worker();
  const tampered={...io,read:(a:Asset)=>io.read(a===c.board.asset?c.photos[1]:a)};
  await assert.rejects(commissionPages(c,config,tampered,0),/studio_asset_changed/);
  assert.deepEqual(operations,[]);
  await commissionPages(c,config,io,11);
  assert.equal(plans.length,2);
  for(const [i,inputs] of plans.entries()){
    const expected=await sharp(await io.read(c.board.asset)).resize({width:i===0?760:1080,withoutEnlargement:true})
      .flatten({background:"#fff"}).jpeg({quality:90,chromaSubsampling:"4:4:4"}).toBuffer();
    assert.equal(digest(Buffer.from(inputs[1].split(",")[1],"base64")),digest(expected));
  }
  const other={...c.board,lock:{...c.board.lock,identityDigest:digest("unrelated")}};
  assert.throws(()=>editionBinding({...c,board:other},config),/invalid_page_sources/);
});

test("One confirmed offer may coexist with a separate proposed extension",()=>{
  const c=fixture();
  c.world.heroes=["Notebook"];
  c.brief.photoEvidence!.range={heroes:["Notebook"],proposals:[proposal]};
  assert.doesNotThrow(()=>editionBinding(c,config));
  const p=sequence();p.pages[0].scene="Calendar on a desk";
  assert.throws(()=>checkSequence(p,c.roles,7,c.brief),invalid);
});

test("The final check follows the exact designed pages, not just the source photography",()=>{
  const c=fixture(),plan=sequence(),binding=editionBinding(c,config);
  const review={continuity:"Same folded edge.",pages:c.roles.map(()=>({sound:true,note:"Clear."}))};
  const pages=c.roles.map(ref),pdf=digest("proof");
  const saved=reviewedCollection(binding,plan,pages,pdf,review);
  assert.equal(saved.release,false);
  assert.notEqual(saved.edition,reviewedCollection(binding,plan,[...pages].reverse(),pdf,review).edition);
  assert.notEqual(saved.edition,reviewedCollection(binding,plan,pages,digest("reprinted"),review).edition);
  plan.pages[0].title="Another heading";
  assert.notEqual(saved.edition,reviewedCollection(binding,plan,pages,pdf,review).edition);
  assert.throws(()=>reviewedCollection(binding,plan,pages,pdf,{...review,pages:review.pages.map(p=>({...p,field}))}));
});
