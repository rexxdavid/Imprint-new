import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {prepareBoardPress,pressBoard} from "../src/lib/studio-live/board-press";
import type {StudioBrief} from "../src/lib/studio-live/studio-director";
import type {BoardArt} from "../src/lib/studio-live/moodboard";

const colours=[
  {name:"Oat",role:"canvas",hex:"#FFF3D8"},{name:"Bark",role:"ink",hex:"#382113"},
  {name:"Copper",role:"accent",hex:"#D46834"},{name:"Gold",role:"accent",hex:"#FAAD36"}
];
const fonts=[{role:"display",family:"Bricolage Grotesque",weight:800},{role:"body",family:"DM Sans",weight:400}];
const brief:StudioBrief={
  name:"North Room",story:"We tune pianos.",core:"String spacing",publicTopic:"Piano tuning",
  identity:JSON.stringify({colours,fonts}),logo:{id:"l",digest:"d".repeat(64)},
  lock:{projectId:"p",sessionId:"s",coreDigest:"d".repeat(64),identityDigest:"e".repeat(64)}
};
const art:BoardArt={
  evidence:"pianos",light:"Stage light.",signature:"The pitch of the strings.",composition:"Start on the left.",
  headline:"Before the curtain",support:"Piano tuning in the rehearsal room.",moments:[],
  channel:"Music students follow the rehearsals.",posts:[
    {line:"First notes",job:"Hear the piano",visual:"Audience"},
    {line:"Test the pedals",job:"See the detail",visual:"Close view of the pedals"},
    {line:"Encore",job:"Join the class",visual:"Whole ensemble"}
  ]
};
const mark=(colour="#382113")=>sharp(Buffer.from('<svg width="240" height="140"><path fill="'+colour+
  '" d="M10 20h190v30H10zm0 40h150v50H10z"/></svg>')).png().toBuffer();
const negative=()=>sharp(Buffer.from('<svg width="1536" height="1024">'+
  '<rect width="1536" height="1024" fill="#036953"/><path fill="#AA1A65" d="M0 0h22v22H0z"/>'+
  '<path fill="#1957BB" d="M1514 1002h22v22h-22z"/></svg>')).png().toBuffer();

test("The original photograph, approved ink, every chip, and the marked social copy survive composition",async()=>{
  const master=await mark(),photo=await negative();
  await prepareBoardPress(brief,art,master);
  const print=await pressBoard(brief,art,master,photo);
  const {data,info}=await sharp(print).removeAlpha().raw().toBuffer({resolveWithObject:true});
  assert.deepEqual([info.width,info.height],[1536,1024]);
  const pixel=(x:number,y:number)=>data.subarray((1536*y+x)*3,(1536*y+x)*3+3).toString("hex");
  assert.equal(pixel(2,2),"aa1a65");
  let width=0;
  while(width<1536&&pixel(width,100)==="036953")width++;
  assert.ok(width>1086&&width<1280);
  assert.equal(pixel(width-2,width*2/3-2),"1957bb");
  const count=new Map<number,number>();
  for(let i=0;i<data.length;i+=3){
    const c=data.readUIntBE(i,3);
    count.set(c,(count.get(c)??0)+1);
  }
  for(const chip of colours)assert.ok((count.get(parseInt(chip.hex.slice(1),16))??0)>1000);
  const changed=structuredClone(art);
  for(const post of changed.posts)post.line+="!";
  assert.notEqual(Buffer.compare(print,await pressBoard(brief,changed,master,photo)),0);
  assert.notEqual(Buffer.compare(print,await pressBoard(brief,art,await mark("#134568"),photo)),0);
});

test("The same shoot can start from either edge and omit the social work",async()=>{
  const p=await pressBoard(brief,{...art,composition:"Start on the right.",posts:[]},await mark(),await negative());
  const corner=await sharp(p).extract({left:1532,top:0,width:1,height:1}).removeAlpha().raw().toBuffer();
  assert.equal(corner.toString("hex"),"036953");
});

test("Preflight refuses an incomplete profile set, a missing cut, unsupported glyphs and invisible masters",async()=>{
  const master=await mark();
  await prepareBoardPress(brief,{...art,posts:art.posts.slice(1)},master);
  await assert.rejects(prepareBoardPress(brief,{...art,posts:[...art.posts,...art.posts]},master),/invalid_board_copy/);
  const weight=JSON.stringify({colours,fonts:[{...fonts[0],weight:405},fonts[1]]});
  await assert.rejects(prepareBoardPress({...brief,identity:weight},art,master),/missing_board_type/);
  await assert.rejects(prepareBoardPress(brief,{...art,headline:"🎵"},master),/studio_missing_glyph/);
  await assert.rejects(prepareBoardPress(brief,art,await mark(colours[0].hex)),/board_contrast/);
  const blank=await sharp({create:{width:300,height:140,channels:4,background:"#00000000"}}).png().toBuffer();
  await assert.rejects(prepareBoardPress(brief,art,blank),/invalid_board_master/);
});

test("Changing the reading of a single photograph changes the framing without changing the assets",async()=>{
  const photo=await negative(),master=await mark();
  const widths=[];
  for(const composition of ["Follow motion across changing distances.","Hold the quiet interval between people."]){
    const board=await pressBoard(brief,{...art,composition},master,photo);
    const strip=await sharp(board).extract({top:110,left:0,width:1536,height:1}).removeAlpha().raw().toBuffer();
    let width=0;
    while(width<1536&&strip.readUIntBE(width*3,3)===0x036953)width++;
    assert.ok(width>1086&&width<1280);
    widths.push(width);
  }
  assert.notEqual(widths[0],widths[1]);
});

test("A registered reverse master keeps its approved backing and body type keeps its contrast",async()=>{
  const reverse=await mark(colours[0].hex);
  const b={...brief,boardPaper:colours[1].hex};
  const print=await pressBoard(b,art,reverse,await negative());
  assert.equal((await sharp(print).metadata()).width,1536);
  await assert.rejects(prepareBoardPress({...b,boardPaper:"#000001"},art,reverse),/invalid_board_paper/);
  await assert.rejects(prepareBoardPress({...b,boardPaper:colours[0].hex},art,reverse),/board_contrast/);
});

test("A vertical composition can set the three posts in a column alongside the complete photograph",async()=>{
  const source=await negative(),master=await mark();
  const pixels=async(composition:string)=>{
    const png=await pressBoard(brief,{...art,composition},master,source);
    const data=await sharp(png).extract({top:0,left:1532,width:1,height:720}).removeAlpha().raw().toBuffer();
    let green=0;
    for(let i=0;i<data.length;i+=3)if(data.readUIntBE(i,3)===0x036953)green++;
    return green;
  };
  assert.ok(await pixels("Start on the left. A vertical column follows the grain.")>40);
  assert.equal(await pixels("Start on the left. Follow motion across distances."),0);
});
