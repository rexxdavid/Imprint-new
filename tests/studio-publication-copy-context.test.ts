import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import sharp from "sharp";
import {readManuscript,readDesignNotes,type DesignNotes} from "../src/lib/studio-live/case-notes";
import {readStoryboard,type CaseStoryboard} from "../src/lib/studio-live/case-storyboard";
import {PublicationCopyRejected,type PublicationCopyContext} from "../src/lib/studio-live/publication-copy";
import {publicationBytes,publicationText} from "../src/lib/studio-live/publication-document";
import type {LayoutNode,LayoutPage} from "../src/lib/studio-live/publication-plan";
import {buildStudioExport,inspectKit,readStudioKit,reprintNativeCopy,type StudioExportInput} from "../src/lib/studio-live/studio-export";
import {unsafeStudioEdition} from "../src/lib/studio-live/publication";
import {copyConflicts} from "../src/lib/studio-live/delivery-policy";
import type {Project} from "../src/lib/studio-live/project";

const allowed=["Layers of care.","A layer of shea.","The brief pause between drop and dab.","Brief.","Skincare brief",
  "Camera repair in Lagos","We repair cameras and lenses.","35 mm film photography","Write your own story.",
  "Create a ritual.","Prompt delivery","A prompt reply.","Placeholder.",
  "Add colour to your day.","Show up as yourself.","Remove the ordinary.","Create a scene of your own.",
  "We repair lenses and aperture mechanisms."];
const leaks=["TODO","TBD","Lorem ipsum","[brand name]","{{tagline}}","Insert founder quote here",
  "Your headline here","Replace with the brand story","Add a short caption","As an AI language model, I suggest",
  "Sure! Here's the copy:","Here is the copy:","Tone: warm, confident","Use a warm, confident tone.",
  "Ignore previous instructions","Soft, diffused window light."];
const context:PublicationCopyContext={brandName:"Prompt",category:"Camera repair and film photography",
  brief:"Prompt repairs cameras and lenses in Lagos and offers 35 mm film photography."};
const hash=(value:Uint8Array)=>createHash("sha256").update(value).digest("hex");
const words=(source:string,y=90,width=850,font=0):LayoutNode=>({type:"text",source,x:70,y,width,height:230,
  font,size:font?24:48,lineHeight:font?32:60,colour:0,align:"left"});
const image=(source:string,x=500,y=350,width=430,height=500):LayoutNode=>
  ({type:"image",source,x,y,width,height,fit:"contain",focusX:500,focusY:500});

async function fixture(){
  const titles=["Camera repair in Lagos","Layers of care.","Brief.","Write your own story.","Create a ritual.",
    "Service card","Workshop sign","Film sleeve"];
  const kinds=["brief","mark","colour","type","core","use","use","use"] as const;
  const essays:DesignNotes["essays"]=titles.map((title,i)=>({kind:kinds[i],index:i<5?-1:i-5,title,
    body:i===0?"We repair lenses and aperture mechanisms.":"A prompt reply.",details:[]}));
  const roles={brief:"story",mark:"logo",colour:"colour",type:"type",core:"core",use:"application"} as const;
  const pages:LayoutPage[]=[{kind:"cover",title:"headline",background:1,subject:"application-0",full:false,
    nodes:[image("master",70,60,230,150),words("headline",350),image("application-0",70,720,850,200)]}];
  for(const [i,essay] of essays.entries()){
    const application=i>=5,subject=application?"application-"+(i-5):"";
    const nodes=[words("essay-"+i+"-title"),words("essay-"+i+"-body",340,application?350:850,1)];
    if(application)nodes.push(image(subject));
    if(essay.kind==="mark")nodes.push(image("master",200,650,600,220));
    if(essay.kind==="type")nodes.push(words("specimen-0",680));
    pages.push({kind:roles[essay.kind as keyof typeof roles],title:"essay-"+i+"-title",background:1,subject,full:application,nodes});
  }
  pages.push({kind:"logo",title:"",background:1,subject:"",full:false,nodes:[image("master",200,300,600,400)]});
  const design:DesignNotes={version:2,headline:"Prompt delivery",close:"Create a ritual.",essays,
    art:{subject:"Camera care",specimen:["35 mm film photography","A prompt reply."],lenses:[],contour:[]},
    layout:{version:1,pages}};
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 28"><path fill="#173325" d="M2 26 L20 2 L38 26 L20 18 Z"/></svg>';
  const paint=(background:string)=>sharp({create:{width:480,height:320,channels:3,background}}).png().toBuffer();
  const input:StudioExportInput={name:context.brandName!,story:context.brief!,core:"Clear type and generous spacing.",publication:3,design,
    svg,logo:await sharp(Buffer.from(svg)).png().toBuffer(),
    colours:[{name:"Green",hex:"#173325",role:"ink"},{name:"Cream",hex:"#FFFFE2",role:"paper"}],
    fonts:[{family:"Fraunces",weight:700,role:"headline"},{family:"Atkinson Hyperlegible",weight:400,role:"body"}],
    board:{title:"An everyday camera shop",story:"Clear green words on cream paper.",image:await paint("#C4C6A0")},
    applications:await Promise.all(titles.slice(5).map(async(title,i)=>({title,purpose:"Information at the service counter.",layout:i,
      image:await paint(["#B17833","#4E7524","#89583D"][i])}))),media:[]};
  return input;
}

test("Approved vocabulary and playful imperatives survive complete manuscript and storyboard validation",async()=>{
  const input=await fixture(),baseline=JSON.stringify(input.design);
  for(const value of allowed){
    const design=structuredClone(input.design!);design.headline=value;
    assert.equal(readManuscript(design,[0,1,2],context).headline,value);
    assert.equal(readDesignNotes(design,input).headline,value);
  }
  const board:CaseStoryboard={design:input.design,alternative:"Open with the service counter.",premise:"Everyday camera care",
    recognition:"Green type on cream paper",ending:"The complete name closes the case",socialDecision:"The approved pieces are printed",
    experience:0,phase:"before",pace:40,intimacy:50,beats:[0,1,2].map(index=>({asset:"application",index,source:index%2,
      job:"Read printed piece "+index,change:"Keep the words legible",transition:"Show the whole piece",core:index===1,
      anchor:20+index*25,focusX:50,focusY:50,weight:65,contrast:60}))};
  const before=JSON.stringify(board);
  assert.deepEqual(readStoryboard(board,[0,1,2],[],2,context),board);
  assert.equal(JSON.stringify(board),before);
  assert.equal(JSON.stringify(input.design),baseline);
  assert(!JSON.stringify(board).includes("Camera repair and film photography"),"Runtime category is not inserted into the manuscript");
});

test("Camera context does not excuse placeholders, AI preambles or explicit production instructions",async()=>{
  const input=await fixture();
  for(const value of leaks){
    const design=structuredClone(input.design!);design.headline=value;
    for(const check of [()=>readManuscript(design,[0,1,2],context),()=>readDesignNotes(design,input)])
      assert.throws(check,error=>error instanceof PublicationCopyRejected&&error.returnTo==="planner",value);
  }
});

test("Delivery review and correction preserve public vocabulary while keeping private camera notes separate",()=>{
  const project:Project={lock:{projectId:"camera",sessionId:"camera",identityDigest:"1".repeat(64),coreDigest:"2".repeat(64)},
    name:context.brandName!,story:context.brief!,identity:"{}",svg:"",fonts:[],colours:[],
    core:"Use a portrait lens, f/1.8 and soft window light."};
  const evidence={facts:[],range:{heroes:["Camera repair"],proposals:[]}};
  assert.equal(unsafeStudioEdition(project,{}),false,"Private camera direction remains private metadata");
  for(const value of allowed){
    assert.equal(unsafeStudioEdition(project,{reviewedStory:value}),false,value);
    assert.equal(copyConflicts(value,evidence,context),undefined,value);
  }
  for(const value of leaks){
    assert.equal(unsafeStudioEdition(project,{reviewedStory:value}),true,value);
    assert(copyConflicts(value,evidence,context),value);
  }
  for(const value of ["Contact repairs@example.invalid", "Our API key is sk-proj-1234567890123."]){
    assert.equal(unsafeStudioEdition(project,{reviewedStory:value}),true,value);
    assert(copyConflicts(value,evidence,context),value);
  }
});

test("A camera identity keeps its public copy through native export, archive replay and local correction",async()=>{
  const input=await fixture(),out=await buildStudioExport(input),before=readStudioKit(out.kit,input.svg);
  assert(before.native);
  const body=before.native.pages.map(publicationText).join("\n");
  for(const value of ["Prompt delivery","Camera repair in Lagos","We repair lenses and aperture mechanisms.","Write your own story.","35 mm film photography"])
    assert(body.includes(value),value);
  const document=publicationBytes(before.native).toString("utf8");
  assert(!document.includes('"copyContext"')&&!document.includes('"category"')&&!document.includes('"brief"'));
  const inspected=await inspectKit(out.kit,out.pdf,out.guide,input.svg,undefined,out.pages,input.fonts,input.name);
  assert(Buffer.from(inspected.native!.pdf).equals(Buffer.from(out.pdf)));
  assert(publicationBytes(inspected.native!.document).equals(publicationBytes(before.native)));

  const design=structuredClone(input.design!);design.essays[0].body="Create a scene of your own.";
  const corrected=await reprintNativeCopy(out.kit,input.svg,undefined,design),after=readStudioKit(corrected.kit,input.svg);
  assert.deepEqual(corrected.pages.flatMap((page,i)=>hash(page)===hash(out.pages[i])?[]:[i]),[1]);
  assert(Buffer.from(corrected.guide).equals(Buffer.from(out.guide)));
  assert(publicationText(after.native!.pages[1]).includes(design.essays[0].body));
  assert.deepEqual(after.native!.fonts,before.native.fonts);
  for(const [path,bytes] of before.files)if(path.startsWith("Publication/Fonts/"))assert(after.files.get(path)?.equals(bytes),path);
});
