import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import sharp from "sharp";
import {directFromBrief,boardContext,socialDecision} from "../src/lib/studio-live/board-strategy";
import {boardCopy,checkRoutes,readBoardArt} from "../src/lib/studio-live/moodboard";
import {autonomousBoards,boardCommissions,createStudioDirector,type StudioBrief} from "../src/lib/studio-live/studio-director";
import {openStudio,type Asset} from "../src/lib/studio-live/studio-flow";
import type {SharedBrief} from "../src/lib/shared-brief-store";

const sha=(b:Uint8Array)=>createHash("sha256").update(b).digest("hex");
const logo=()=>sharp(Buffer.from('<svg width="270" height="140"><path fill="#212121" d="M30 30H230V60H30ZM30 70H150V103H30Z"/></svg>')).png().toBuffer();
const photo=(i:number,level=6)=>sharp(Buffer.from('<svg width="1536" height="1024"><rect width="1536" height="1024" fill="#d8ac74"/><rect x="'+(80+i*37)+'" width="920" height="760" fill="#44444f"/></svg>')).png({compressionLevel:level}).toBuffer();
const colours=[{name:"Milk",role:"canvas",hex:"#fff8ee"},{name:"Black",role:"ink",hex:"#212121"}];
const fonts=[{family:"Fraunces",role:"display",weight:700},{family:"DM Sans",role:"body",weight:400}];
function brief(master:Uint8Array):StudioBrief{
  return {name:"Parallel",logo:{id:"mark",digest:sha(master)},publicTopic:"Tailoring",
    core:"Use the approved identity on its own. Let the subject, scale and crop carry recognition.",
    story:JSON.stringify({offer:"We make overshirts and trousers.",audience:"Cyclists who want room to move on the commute.",
      difference:"A contrasting cotton seam."}),
    identity:JSON.stringify({colours,fonts,decision:{heroes:["Overshirts","Trousers"],conceptsOnly:["Duffel bag"]}}),
    lock:{projectId:"registered",sessionId:"s",identityDigest:"a".repeat(64),coreDigest:"b".repeat(64)},
    excludedWords:["Glow"],photoEvidence:{facts:["channels · Instagram","Future reach · Manchester"],
      range:{heroes:["Overshirts","Trousers"],proposals:[{name:"Duffel bag",category:"Travel",priceLevel:"Mid",
        reason:"Matching set",materials:"Cotton",story:"Carry the set"}]}}};
}

test("Ranked directions change with the facts, without client plans or borrowed motifs",async()=>{
  const b=brief(await logo());
  const fashion=directFromBrief(b);
  const signatures=(p:typeof fashion)=>p.concepts.map(c=>[c.title,c.art.signature,c.art.composition,c.art.light]);
  assert.deepEqual(signatures(fashion),signatures(directFromBrief({...b,name:"Another house"})));
  assert.equal(fashion.concepts[0].title,"On the commute");
  assert.equal(new Set(fashion.concepts.map(c=>c.art.composition)).size,3);
  assert.ok(fashion.concepts.every(c=>c.art.posts.length===3));
  assert.doesNotMatch(JSON.stringify(fashion),/Duffel|Manchester|checker|bakery|amber|device|Glow|approved identity/i);
  const service=directFromBrief({...b,story:"We tune pianos in rehearsal rooms.",identity:JSON.stringify({colours,fonts}),
    photoEvidence:undefined,core:"No graphic additions."});
  assert.ok(service.concepts.every(c=>c.art.posts.length===0));
  assert.doesNotMatch(JSON.stringify(service),/overshirt|trouser|packaging|product range/i);
  const bakery=directFromBrief({...b,story:JSON.stringify({offer:"Bread and buns.",difference:"A paper band seals each bag.",
    audience:"Neighbours who want fresh bread before school."}),photoEvidence:undefined,
    core:"A check on the closure and a six-petal flower.",identity:JSON.stringify({colours,fonts})});
  assert.equal(bakery.concepts[0].title,"Before school");
  assert.notDeepEqual(fashion.concepts.map(c=>c.art.signature),bakery.concepts.map(c=>c.art.signature));
});

test("A single hero can supply three posts without publishing internal core instructions",async()=>{
  const source=brief(await logo());
  for(const name of ["Coffee","Notebooks","Wool socks"]){
    const b={...source,story:JSON.stringify({audience:"Students"}),identity:JSON.stringify({colours,fonts}),
      photoEvidence:{facts:["channels · Instagram"],range:{heroes:[name],proposals:[]}}};
    const {concepts}=directFromBrief(b);
    for(const c of concepts){
      readBoardArt(c.art,b);
      assert.equal(new Set(c.art.posts.map(p=>p.line)).size,3);
      assert.doesNotMatch(JSON.stringify(c),/approved identity|carry recognition/);
    }
    checkRoutes(concepts,b);
  }
});

test("Only selected public evidence and reviewed channels can affect the local direction",async()=>{
  const b=brief(await logo());
  const values=["My neighbours taught me to sew","Instagram","TikTok","A launch party"];
  const fields=["origin","channels","channels","origin"];
  const selection=[0,1,2];
  const shared:SharedBrief={version:1,sessionId:"s",epoch:1,revision:1,interview:1,
    foundation:{evidence:values.map(v=>"Item · Direct · "+v),fields,language:"",unanswered:[],refs:[]},
    naming:{name:b.name,route:"kept",culture:null,review:{},selection},
    provenance:values.map((value,i)=>({field:fields[i],original:"private longer source",value,status:i===2?"planned":"confirmed"}))};
  assert.deepEqual(boardContext(shared)?.channels,["Instagram"]);
  assert.equal(boardContext(shared)?.origin,values[0]);
  selection.splice(0,2);
  const withheld=boardContext(shared);
  assert.equal(withheld?.origin,undefined);
  assert.equal(socialDecision({...b,boardContext:withheld}),undefined);
  assert.equal(socialDecision({...b,boardContext:{channels:["No social media"]}}),false);
  assert.throws(()=>boardCopy("Get the GLOW!",b),/excluded_board_word/);
  assert.doesNotThrow(()=>boardCopy("A glowing review",b));
  assert.throws(()=>boardCopy("Now in Manchester",b),/unsafe_board_copy/);
});

test("The standalone director keeps three complete artworks byte for byte with no second render",async()=>{
  const master=await logo(),b=brief(master);
  const files=new Map<string,Uint8Array>();
  const io={async read(){return master;},async save(_:string,bytes:Uint8Array){
    const digest=sha(bytes);files.set(digest,bytes);return {id:digest,digest};}};
  const commissions=await boardCommissions(b,io);
  let n=0;
  const {boards}=await autonomousBoards(b,io,async request=>{
    assert.deepEqual(request,commissions[n]);
    assert.match(request.prompt,/Overshirts/);
    assert.match(request.prompt,/finished landscape/);
    assert.match(request.prompt,/triptych/);
    assert.doesNotMatch(request.prompt,/Manchester|Duffel|Glow|secret/i);
    assert.equal(request.references.length,1);
    assert.equal(request.continuityFrom,undefined);
    assert.equal(sha(request.references[0]),b.logo.digest);
    return photo(++n);
  });
  assert.equal(n,3);
  assert.equal(openStudio(b.lock,boards).stage,"boards");
  for(const [i,row] of boards.entries()){
    assert.equal(row.asset.digest,sha(await photo(i+1)));
    assert.equal(sha(files.get(row.asset.digest)!),row.asset.digest);
  }
  let requests=0;
  await assert.rejects(autonomousBoards(b,io,async()=>photo(1,++requests)),/duplicate_board_pixels/);
  assert.equal(requests,2);
  await assert.rejects(boardCommissions(b,{read:async()=>photo(2)}),/studio_asset_changed/);
  await assert.rejects(boardCommissions({...b,story:"Please keep it private."},io),/unsafe_studio_request/);
});

test("Only an explicit press replay commissions photography and sets artwork separately",async()=>{
  const master=await logo(),b={...brief(master),boardRendering:"press" as const};
  let n=0;
  const {boards}=await autonomousBoards(b,{async read(){return master;},async save(_,bytes){
    const digest=sha(bytes);return {id:digest,digest};
  }},async request=>{
    assert.match(request.prompt,/IMPRINT sets those separately/);
    assert.equal(request.references.length,1);
    return photo(++n);
  });
  assert.equal(n,3);
  for(const [i,row] of boards.entries())assert.notEqual(row.asset.digest,sha(await photo(i+1)));
});

test("Integrated preflight checks the real logo, approved cut and glyphs without fitting a layout",async()=>{
  const master=await logo(),b=brief(master),io={read:async()=>master};
  const badWeight=JSON.stringify({colours,fonts:[{...fonts[0],weight:405},fonts[1]]});
  await assert.rejects(boardCommissions({...b,identity:badWeight},io),/missing_board_type/);
  const unsupported=JSON.stringify({colours:[colours[0],{...colours[1],name:"🎵"}],fonts});
  await assert.rejects(boardCommissions({...b,identity:unsupported},io),/studio_missing_glyph/);
  const blank=await sharp({create:{width:300,height:140,channels:4,background:"#00000000"}}).png().toBuffer();
  await assert.rejects(boardCommissions(brief(blank),{read:async()=>blank}),/invalid_board_master/);
});

test("Physical packs carry only the first exposure as a construction reference on subsequent routes",async()=>{
  const master=await logo(),b={...brief(master),core:"A paper band on a sealed pouch."};
  const io={async read(){return master;},async save(_:string,bytes:Uint8Array){
    const digest=sha(bytes);return {id:digest,digest};
  }};
  const planned=await boardCommissions(b,io);
  assert.deepEqual(planned.map(r=>r.continuityFrom),[undefined,"board-1","board-1"]);
  let n=0;
  await autonomousBoards(b,io,async request=>{
    assert.equal(request.prompt,planned[n].prompt);
    assert.equal(request.references.length,n===0?1:2);
    if(n){
      assert.match(request.prompt,/construction reference ONLY/);
      assert.equal(sha(request.references[1]),sha(await photo(1)));
      request.references[1].fill(0); // A renderer cannot alter the next request.
    }
    return photo(++n);
  });
  assert.equal(n,3);
  const no=await boardCommissions({...b,core:"No packaging or pouches."},io);
  assert.ok(no.every(r=>!r.continuityFrom));
});

test("Studio rejects duplicates before success and rechecks decoded pixels on receipt replay",async()=>{
  const master=await logo(),b={...brief(master),core:"A paper band on a sealed pouch."};
  const files=new Map<string,Uint8Array>([["mark",master]]);
  const saved=new Map<string,Asset>(),calls:string[]=[],outcomes:string[]=[],writes:string[]=[];
  let repeat=true;
  const director=createStudioDirector({enabled:true,apiKey:"sk-"+"0".repeat(24),textModel:"test",imageModel:"gpt-image-2.6-flare",quality:"high"},{
    read:async a=>files.get(a.id)!,save:async(kind,bytes)=>{
      const digest=sha(bytes);
      if(kind==="board")writes.push(digest);
      files.set(digest,bytes);return {id:digest,digest};
    },
    reserve:async name=>{calls.push(name);return true;},
    receipts:{recall:async key=>saved.get(key),remember:async(key,ref)=>{saved.set(key,ref);}},
    received:async(_,result)=>{outcomes.push(result);},
    fetch:async(_,init)=>{
      const req=JSON.parse(String(init?.body));
      if(req.images){
        const i=Number(calls.at(-1)!.at(-1));
        assert.match(req.prompt,/finished landscape/);
        assert.equal(req.n,1);
        assert.equal(req.images.length,i===1?1:2);
        if(i>1){
          assert.match(req.prompt,/construction reference ONLY/);
          assert.equal(req.images[1].image_url,"data:image/png;base64,"+(await photo(1)).toString("base64"));
        }
        return Response.json({data:[{b64_json:(await photo(repeat?1:i)).toString("base64")}]});
      }
      let text="Tailoring",annotations:unknown[]=[];
      if(req.tools){
        assert.doesNotMatch(req.input,/Parallel|Glow/);
        annotations=["first","second"].map(host=>({type:"url_citation",url:"https://"+host+".example/tailoring",title:"Tailoring"}));
      }else{
        const data=JSON.parse(req.input[0].content[0].text);
        assert.deepEqual(data.direction,directFromBrief(b));
        text=JSON.stringify(data.direction);
      }
      return Response.json({status:"completed",output:[{type:"web_search_call",status:"completed"},
        {type:"message",role:"assistant",content:[{type:"output_text",text,annotations}]}]});
    }
  });
  await assert.rejects(director.boards(b),/duplicate_board_pixels/);
  assert.equal(outcomes.at(-1),"invalid");
  repeat=false;
  const {boards}=await director.boards(b);
  assert.equal(boards.length,3);
  const hashes=await Promise.all([1,2,3].map(async i=>sha(await photo(i))));
  assert.deepEqual(boards.map(row=>row.asset.digest),hashes);
  assert.deepEqual(writes,hashes);
  assert.deepEqual((await director.boards(b)).boards,boards);
  const duplicate=await photo(1,1),digest=sha(duplicate);
  assert.notEqual(digest,hashes[0]);
  files.set(digest,duplicate);
  const cached=[...saved].find(([,a])=>a.digest===hashes[2])!;
  saved.set(cached[0],{id:digest,digest});
  await assert.rejects(director.boards(b),/duplicate_board_pixels/);
  assert.deepEqual(writes,hashes);
  assert.deepEqual(calls,["boards:search","boards:direction","board-1","board-2","board-2","board-3"]);
});

test("Public material and origin copy uses whole founder sentences and respects a withdrawal",async()=>{
  const b=brief(await logo());
  const origin="My family tradition of working together inspired this shop.";
  const from={...b,boardContext:{origin},story:JSON.stringify({offer:"We make overshirts and trousers.",
    audience:"Cyclists who want room to move on the commute.",difference:"We reinforce the cotton seam with silk."})};
  const {concepts}=directFromBrief(from);
  assert.ok(concepts.some(c=>c.art.support===origin));
  assert.ok(concepts.some(c=>c.art.support==="We reinforce the cotton seam with silk."));
  assert.ok(!JSON.stringify(directFromBrief({...from,boardContext:{}})).includes("My family"));
});
