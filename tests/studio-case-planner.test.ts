import {test} from "node:test";
import assert from "node:assert/strict";
import {compose} from "../src/lib/studio-live/case-book";
import {parallelOffers,planCase,publicLine,validateDirection,type Plate,type Survey} from "../src/lib/studio-live/case-sequence";
import type {StudioExportInput} from "../src/lib/studio-live/studio-export";

// Geometry and planning don't need a provider, a name classifier, or any of
// the private founder images. Archive tests exercise actual rendering.
function brief():StudioExportInput{
  const image=new Uint8Array();
  const applications=[
    ["Drip bags","A larger Drip bags label makes the box easier to spot."],
    ["Morning roast","A tall pouch of whole beans carries the sunrise stripe across its front."],
    ["Café counter card","Whole beans and drip bags sit beside the menu at the Abuja counter."]
  ].map(([title,purpose])=>({title,purpose,image}));
  const media=Array.from({length:7},(_,i)=>({image,purpose:"Approved view "+i}));
  return {name:"Dawnfold",publication:2,casePhotos:true,logo:image,svg:"",
    board:{image,title:"First light",story:"A sunrise stripe cuts across the coffee packs."},
    story:"I grew up in Enugu. I brewed coffee before the first bus with my sister.\n\n"+
      "We roast coffee and sell whole beans and drip bags. A sunrise stripe marks each roast level. "+
      "Our drip bags let commuters brew a cup without a machine.\n\n"+
      "We are launching in Abuja. We plan to add stockists in Jos later.",
    core:"A sunrise stripe marks each roast level. The same rising curve frames the product name on the pouch, the filter box and the café card.",
    colours:[{name:"Ink",role:"ink",hex:"#160F00"},{name:"Cream",role:"canvas",hex:"#FFEEDD"}],
    fonts:[{family:"Fraunces",role:"display"},{family:"DM Sans",role:"body"}],applications,media,
    direction:{pace:70,intimacy:60,connections:[1,2,0],social:[],
      frames:media.map((_,i)=>({focusX:50,focusY:50,weight:60,related:i===6?0:-1,contrast:60}))}};
}
function survey(near=false):Survey{
  const art=new Map<number,Plate>();
  for(let i=-3;i<8;i++)art.set(i,{aspect:1.5,energy:.4,centreX:.4,centreY:.55,
    luma:Array(48*32).fill(i===0?10:near&&i===2?12:190)});
  return {art,markAspect:3};
}
const pages=(input:StudioExportInput,s=survey())=>planCase(input,s,x=>[x]);
const copy=(input:StudioExportInput,s=survey())=>pages(input,s).flatMap(p=>[p.title,p.copy]).join("\n");

test("Parallel offers can carry the type hierarchy without a repeated title or invented words",()=>{
  const x=brief();
  const line="Drip bags for coffee without a machine, and whole beans to brew at home.";
  x.board.story=line;
  x.media[0].purpose=line;
  const sample=pages(x).find(s=>s.kind==="type")!;
  assert.equal(sample.title,"");
  assert.deepEqual(sample.comparisons?.map(r=>r.label),["Drip bags","and whole beans"]);
  assert.equal(sample.comparisons?.flatMap(r=>[r.label,r.description]).join(" "),line);
  assert.equal(parallelOffers(line,"Just a bag of beans."),undefined);
  const modes=parallelOffers("Lessons in person, rehearsals at school, or concerts on tour.",
    "Attend lessons, rehearsals and concerts.");
  assert.equal(modes?.length,3);
});

test("Use the specific service benefit with its application even when an earlier sentence also names it",()=>{
  const x=brief(),p=pages(x),text=copy(x);
  assert.match(p.find(s=>s.application===0)!.copy,/without a machine/);
  assert.match(p.find(s=>s.application===1)!.copy,/sell whole beans/);
  assert.match(p.find(s=>s.application===2)!.title,/launching in Abuja/);
  assert.match(p.find(s=>s.application===2)!.copy,/in Jos later/);
  assert.equal(text.match(/marks each roast level/g)?.length,1);
  assert.doesNotMatch(text,/easier to spot|In use|Application\s*\/|The form in use|Approved view/);
  assert.equal(p.at(-1)?.mark,true);
  const hidden=pages({...x,name:"Renamed customer"});
  assert.deepEqual(p,hidden);
});

test("When a product image echoes the hero, pair its gesture with that use without another preview",()=>{
  const x=brief();
  x.name="Ìlérí";
  x.story="I grew up in Lagos. My family’s Yorùbá tradition of caring for skin inspired this business.\n\n"+
    "We make lightweight body oils and shea-baobab balms for young urban professionals in humid coastal weather. We wrap amber apothecary glass in raw linen.\n\n"+
    "We are launching in Port Harcourt. We plan to add stockists in Calabar later.";
  x.applications=["The daily pair","Counter card","Linen wrap"].map((title,i)=>({title,image:x.logo,
    purpose:["The tall body oil and low jar of shea-baobab balm are easy to tell apart.",
      "A larger balm name is easier to read across the counter.","The bottle and jar sit side by side in a linen-lined box."][i]}));
  x.core="A strip of raw linen wraps the amber glass. The same pale band crosses the box and counter card.";
  x.board={image:x.logo,title:"A quiet ritual",story:"Raw linen in the morning light."};
  const s=survey(true);
  const plan=pages(x,s);
  const pair=plan.find(p=>p.application===0)!;
  assert.equal(pair.companion,6);
  const layout=compose(pair,s,[],.5);
  assert.ok(layout.reserve&&layout.reserve.w>0&&layout.reserve.h>0);
  assert.equal(plan.length,pages(x).length-1);
  assert.deepEqual(plan.flatMap(p=>[p.source,p.companion].filter(n=>n!==undefined)).sort(),[0,1,2,3,4,5,6]);
  assert.equal(plan.at(-1)?.title,"We are launching in Port Harcourt.");
  assert.match(plan.at(-1)!.copy,/Calabar later/);
  assert.match(copy(x,s),/My family’s Yorùbá tradition/);
  assert.doesNotMatch(copy(x,s),/easier to read/);
});

test("An unrelated service can tell a longer story with fewer images and no product commission",()=>{
  const x=brief();
  x.name="Coda";x.board={title:"A seat in the circle",story:"An invitation to listen.",image:x.logo};
  x.story="The doors open at dusk.\n\nPiano students meet the players.";
  x.applications=["Programme","Ticket","Rehearsal"].map(title=>({title,purpose:"Two ways to join the orchestra.",image:x.logo}));
  x.casePhotos=undefined;x.media=[];x.core="A broken circle frames the invitation.";
  const applications=[30,10,80].map((anchor,related)=>({related,anchor,weight:50,contrast:70,focusX:38,focusY:55}));
  x.direction={applications,frames:[],connections:[1],intimacy:80,pace:48,social:[]};
  const plan=pages(x);
  assert.equal(plan[0].source,-2);
  assert.deepEqual(plan.flatMap(p=>p.application===undefined?[]:[p.application]),[1,0,2]);
  assert(!plan.some(p=>p.kind==="feature"));
  assert.deepEqual(validateDirection(x)?.applications,applications);
  const expanded={...x,colours:[...x.colours,...x.colours,...x.colours]};
  assert.ok(pages(expanded).length>plan.length);
  const many={...x,story:["Our first class.",...Array(300).fill("Sing. Rest. Play.")].join("\n\n")};
  const long=pages(many);
  assert.ok(long.length<28);
  assert.equal(copy(many).match(/Sing\./g)?.length,300);
});

test("Different photographs and copy budgets change the composition; complete views stay within trim",()=>{
  const x=brief(),s=survey(),use=pages(x).find(p=>p.application===1)!;
  const choose=()=>compose(use,s,[],.4);
  const first=choose();
  s.art.get(use.source!)!.aspect=.56;
  const second=choose();
  assert.notDeepEqual(first.image,second.image);
  for(const fit of [first,second]){
    for(const b of [fit.image,fit.type]){
      assert.ok(b.x>=0&&b.y>=0&&b.w>0&&b.h>0&&b.x+b.w<=1800&&b.y+b.h<=1200);
    }
    const a=fit.image,b=fit.type;
    assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y);
  }
});

test("Remove review language from the book and reject private control text in the plan",()=>{
  for(const line of ["07 / THE FORM IN USE","Application / 01","A larger label makes the box easier to read.",
    "Show the approved packaging.","Use the attached logo."])assert.equal(publicLine(line),"");
  assert.equal(publicLine("Before the first bus."),"Before the first bus.");
  const x=brief();
  assert.throws(()=>validateDirection({...x,direction:{...x.direction!,anchor:[0]}}),/invalid_case_direction/);
  assert.throws(()=>validateDirection({...x,direction:Object.assign({},x.direction,{notes:"research"})}),/invalid_case_direction/);
});
