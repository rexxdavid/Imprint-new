import assert from "node:assert/strict";
import test from "node:test";
import {suggestMarkFocus} from "../src/lib/identity-engine/mark-focus";
import type {LogoBrief,SketchConcept} from "../src/lib/identity-engine/logo-contract";

const brief:LogoBrief={name:"Ravesso",business:"",audience:"",personality:"",meaning:"",positioning:"",
  research:"",avoid:"",use:"",preference:"open",format:"open",secondary:"symbol"};
const concept:SketchConcept={title:"Twin crests",idea:"",construction:"Shape the double S into two crests.",rationale:""};
function fixture(widths=[24,9,13,8,15,18,9]){
  const width=widths.reduce((n,w)=>n+w+6,4),height=48;
  const data=new Uint8ClampedArray(width*height*4);
  const rect=(x:number,y:number,w:number,h:number)=>{
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)data.set([26,28,22,255],4*(j*width+i));
  };
  let x=4;
  const regions=widths.map(w=>{
    const start=x;
    rect(start,12,3,30);rect(start,12,w,4);rect(start,25,w,3);
    x+=w+6;
    return {left:start,right:start+w};
  });
  return {data,width,height,regions,rect,run:(b:Partial<LogoBrief>={},c:Partial<SketchConcept>={})=>
    suggestMarkFocus(data,width,height,{...brief,...b},{...concept,...c})};
}

test("double S uses measured unequal columns and one contiguous box, without touching the artwork",()=>{
  const {run,regions,data}=fixture();
  const before=data.slice();
  const {boxes,detail,confident}=run();
  assert.equal(confident,true);
  assert.equal(boxes.length,1);
  const [box]=boxes;
  assert.ok(box.x>regions[3].right&&box.x<=regions[4].left);
  assert.ok(box.x+box.width>=regions[5].right&&box.x+box.width<regions[6].left);
  assert.match(detail,/ss/i);
  assert.deepEqual(before,data);
});
test("prefers an explicit R notch over the implied pair, including construction process notes",()=>{
  const {run,regions}=fixture();
  const choice=run({secondary:"surprise"},{construction:"",process:{source:"",extraction:"",application:"The R notch echoes a folded page."}});
  assert.equal(choice.confident,true);
  assert.match(choice.detail,/R.*notch/);
  assert.ok(choice.boxes[0].x+choice.boxes[0].width<regions[1].left);
});
test("the article in a notch on the R does not select the a",()=>{
  const {run}=fixture();
  assert.match(run({},{construction:"A notch on the R carries the design."}).detail,/R.*notch/);
});
test("a joint between two adjacent letters is a single editable crop",()=>{
  const {run,regions}=fixture();
  const {boxes,detail}=run({},{construction:"Join the V and E with one long stroke."});
  assert.match(detail,/ve.*junction/);
  assert.equal(boxes.length,1);
  assert.ok(boxes[0].x<=regions[2].left&&boxes[0].x+boxes[0].width>=regions[3].right);
});
test("Two Measures keeps the inner openings of a and o in separate frames in word order",()=>{
  const {run,regions}=fixture();
  for(const phrase of ["Compare the counters of a and o.","Take the openings inside ‘o’ and ‘a’.",
    "Match the a’s counter with the o’s counter.","Use the counter of the a and the counter of the o."]){
    const {boxes,detail,confident}=run({},{title:"Two Measures",construction:phrase});
    assert.equal(confident,true);
    assert.match(detail,/a \+ o.*inner openings/);
    assert.equal(boxes.length,2);
    for(const [i,j] of [1,6].entries()){
      assert.ok(boxes[i].x>regions[j-1].right&&boxes[i].x<=regions[j].left);
      assert.ok(boxes[i].x+boxes[i].width>=regions[j].right);
    }
  }
  assert.equal(run({},{title:"Two Measures",construction:"The two counters carry equal weight."}).boxes.length,1);
});
test("initials favour word starts, preserve requested order, and retain detached accents",()=>{
  const {run,regions,rect}=fixture([12,23,11,12,19]);
  rect(8,3,4,4);
  const choice=run({name:"A\u0300mì Ma",secondary:"monogram",initials:"MA"});
  assert.equal(choice.confident,true);
  assert.match(choice.detail,/M \+ À/);
  assert.equal(choice.boxes.length,2);
  assert.ok(choice.boxes[0].x>regions[2].right);
  assert.ok(choice.boxes[1].y<=3);
});
test("an implied pair, generic idea, missing initials and connected lettering require manual review",()=>{
  const {run,rect,width}=fixture();
  const implied=run({},{construction:""});
  assert.match(implied.detail,/ss/i);
  assert.equal(implied.confident,false);
  assert.equal(run({},{construction:"",title:"In motion"}).confident,false);
  const partial=run({secondary:"monogram",initials:"RX"});
  assert.equal(partial.confident,false);
  assert.equal(partial.boxes.length,1);
  assert.match(partial.detail,/Only R.*Check X/);
  assert.doesNotMatch(run({secondary:"monogram",initials:"XZ"}).detail,/near R/);
  rect(4,27,width-10,4);
  const merged=run();
  assert.equal(merged.confident,false);
  assert.ok(merged.boxes[0].width>0&&merged.boxes[0].width<width);
});
test("empty and malformed input never claims a detected mark",()=>{
  const {data,width,height,run}=fixture();
  data.fill(0);
  assert.deepEqual(run().boxes,[{x:0,y:0,width,height}]);
  assert.equal(run().confident,false);
  assert.deepEqual(suggestMarkFocus(data,NaN,height,brief,concept).boxes,[]);
});

test("a sloping P keeps its complete bowl when its projection overlaps the next letter",()=>{
  const {width,height,data,rect,run}=fixture([12,24,12]);
  data.fill(0);
  rect(3,8,4,30);rect(3,8,14,4);
  rect(21,7,5,32);rect(21,7,25,4);rect(41,7,5,13);rect(21,17,25,4);
  rect(36,25,4,14);rect(36,25,16,4);
  const target=run({name:"F Pr",initials:"FP",secondary:"monogram"}).boxes[1];
  assert.ok(target.x<=21&&target.x+target.width>=46&&target.height>=32);
  assert.equal(data.length,width*height*4);
});
