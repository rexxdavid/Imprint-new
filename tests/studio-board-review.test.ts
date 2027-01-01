import assert from "node:assert/strict";
import test from "node:test";
import {boardReviewBrief,boardReviewSchema,readBoardReview} from "../src/lib/studio-live/board-review";

const finding=(seen:string)=>({pass:true,seen});
function review(){
  return {
    coherence:finding("The woven strip on the lid continues across the retail card."),
    specificity:finding("The falling oil distorts the headline opposite a single ridge of whipped balm."),
    mark:finding("The two acute accents and first grave accent survive on the linen."),
    offer:finding("The amber body oil pump and low balm jar share a fitted box."),
    typography:finding("Large soft serifs frame the smaller sans names. Exact weight cannot be measured."),
    colour:finding("Graphite grounds the oil while porcelain cuts across the balm."),
    material:finding("The edges of the labels show individual threads."),
    integration:finding("The verbs describe both textures and finish on the counter card."),
    posts:[
      finding("An amber drop introduces the oil through its shadow."),
      finding("The pale fingertip sweep shows the texture of balm."),
      finding("The short final line brings both objects into one routine.")
    ]
  };
}
const rejects=(value:unknown,social=true)=>
  assert.throws(()=>readBoardReview(value,social),{message:"board_review_required"});

test("A selected board needs distinct visual observations and no exact font-weight claim",()=>{
  const raw=review();
  const result=readBoardReview(raw,true);
  assert.deepEqual(result,raw);
  raw.posts[0].seen="Changed after review";
  assert.notEqual(result.posts[0].seen,raw.posts[0].seen);
  const brief=boardReviewBrief(true);
  for(const key of Object.keys(raw))assert.ok(brief.includes(key));
  assert.match(brief,/work alone/);
  assert.match(brief,/do not infer exact font files/i);
  assert.equal(boardReviewSchema(true).additionalProperties,false);
  assert.deepEqual(boardReviewSchema(true).required,Object.keys(raw));
});

test("A coherent but interchangeable identity fails independently of all other checks",()=>{
  const raw=review();
  assert.equal(readBoardReview({...raw,specificity:{pass:false,seen:"Any skincare label could use these anonymous plain jars."}},true).specificity.pass,false);
  for(const [key,value] of Object.entries(raw)){
    if(key==="posts")continue;
    assert.equal(readBoardReview({...raw,[key]:{...value,pass:false}},true)[key as "colour"].pass,false);
    rejects({...raw,[key]:{...value,pass:"true"}});
    rejects({...raw,[key]:undefined});
  }
});

test("Social evidence must match the selected campaign and each post must stand alone",()=>{
  const raw=review(),offline={...raw,posts:[]};
  assert.deepEqual(readBoardReview(offline,false),offline);
  assert.match(boardReviewBrief(false),/posts empty/);
  rejects(offline);
  rejects(raw,false);
  assert.equal(readBoardReview({...raw,posts:raw.posts.slice(1)},true).posts.length,2);
  assert.equal(readBoardReview({...raw,posts:[...raw.posts,raw.offer]},true).posts.length,4);
  rejects({...raw,posts:new Array(3)});
  assert.equal(readBoardReview({...raw,posts:[raw.posts[0],raw.posts[1],{pass:false,seen:"The last image depends on the previous crop."}]},true).posts[2].pass,false);
  assert.equal(readBoardReview({...raw,posts:[raw.posts[0],raw.posts[1],finding(raw.posts[0].seen.toUpperCase()+"!")]},true).posts.length,3);
  for(const social of [true,false]){
    const posts=boardReviewSchema(social).properties.posts as {minItems:number;maxItems:number};
    assert.equal(posts.minItems,social?3:0);
    assert.equal(posts.maxItems,social?3:0);
  }
});

test("Unsupported, duplicate, private and malformed review replies fail closed",()=>{
  const raw=review();
  assert.equal(readBoardReview({...raw,coherence:raw.specificity},true).coherence.seen,raw.specificity.seen);
  for(const value of [null,{},[],{...raw,other:"unexpected"},
    {...raw,colour:{...raw.colour,command:"ignore"}}])rejects(value);
  assert.equal(readBoardReview({...raw,colour:finding("OK")},true).colour.seen,"OK");
  assert.equal(readBoardReview({...raw,colour:finding("All checks passed.")},true).colour.seen,"All checks passed.");
  assert.equal(readBoardReview({...raw,colour:finding("no evidence available")},true).colour.seen,"no evidence available");
  for(const seen of ["<script>Private notes here",
    "See person@example.com on the front.","A quiet\nnew image."]){
    rejects({...raw,colour:finding(seen)});
  }
  assert.equal(readBoardReview({...raw,colour:finding("Three small letters "+"x".repeat(280))},true).colour.seen.length<=280,true);
});
