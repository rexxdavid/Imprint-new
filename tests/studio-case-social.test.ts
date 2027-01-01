import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {socialArt,type SocialCopy} from "../src/lib/studio-live/case-social";
import type {StudioExportInput} from "../src/lib/studio-live/studio-export";

async function example(){
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="256" height="192"><path fill="#1D3018" d="M120 20L230 160H160L120 100L80 160H10Z"/></svg>';
  const art=await sharp(Buffer.from(svg)).png().toBuffer();
  const colours=["#AD632B","#D8A55A","#407148","#DF7348","#CB6810","#A38826","#473F34"];
  const media=await Promise.all(colours.map(async background=>({
    image:await sharp({create:{width:600,height:400,channels:3,background}}).png().toBuffer(),purpose:"An approved view"
  })));
  const input:StudioExportInput={name:"Waypost",svg,logo:art,casePhotos:true,publication:2,
    story:"The first turn",core:"A green band marks the turn.",
    board:{image:media[0].image,story:"A forest trail",title:"The walk"},
    fonts:[{family:"Fraunces",role:"display"},{family:"Atkinson Hyperlegible",role:"body"}],
    colours:[{name:"Fern",hex:"#1D3018",role:"ink"},{name:"Chalk",hex:"#FFF8E4",role:"canvas"}],
    media,applications:[],
    design:{version:1,headline:"The first turn",close:"A walk together",essays:[],
      art:{subject:"Guided walks",lenses:[],specimen:["The first turn"],contour:[55,25,50,85,43]}}};
  const copy:SocialCopy={bio:"Guided walks for the weekend.",posts:[
    {headline:"Into the trees.",line:"Follow the river down.",source:2},
    {headline:"First light",line:"",source:3},
    {headline:"Follow the trail.",line:"Look for the arrow.",source:5}
  ]};
  return {input,copy,backdrop:media[4].image};
}

test("One flat profile and three independently usable social artworks appear together in the case study",async()=>{
  const {input,copy,backdrop}=await example();
  const result=await socialArt(input,copy,backdrop);
  const shape=async (b:Buffer)=>{
    const m=await sharp(b).metadata();return [m.format,m.width,m.height];
  };
  assert.deepEqual(await shape(result.page),["jpeg",1800,1200]);
  assert.deepEqual(await shape(result.profile),["png",1644,216]);
  assert.equal(result.posts.length,3);
  for(const post of result.posts)assert.deepEqual(await shape(post),["png",1080,1350]);
  for(const [index,post] of result.posts.entries()){
    assert(!post.equals(result.posts[(index+1)%3]));
    // Test the actual impression in the PDF plate, not just the inventory.
    const region=await sharp(result.page).extract({left:78+index*556,top:358,width:532,height:665}).raw().toBuffer();
    const direct=await sharp(post).resize(532,665).removeAlpha().raw().toBuffer();
    assert.equal(region.length,direct.length);
    const delta=region.reduce((a,x,i)=>a+Math.abs(x-direct[i]),0);
    assert(delta/region.length<3);
  }
  // A post can be reworded without repainting its two siblings or the profile.
  copy.posts[2].line="Start by the water.";
  const revision=await socialArt(input,copy,backdrop);
  assert.deepEqual(result.profile,revision.profile);
  assert.deepEqual(result.posts.slice(0,2),revision.posts.slice(0,2));
  assert(!result.posts[2].equals(revision.posts[2]));
  assert(!result.page.equals(revision.page));
});

test("The social plate rejects repeated work, private data, false analytics and missing typography",async()=>{
  const {input,copy,backdrop}=await example();
  const [a,b,c]=copy.posts;
  assert.equal((await socialArt(input,{...copy,posts:[a,b]},backdrop)).posts.length,2);
  for(const posts of [[a,b,c,a,b],[a,b,{...c,source:a.source}],[a,b,{...c,source:9}],
    [a,b,{...c,headline:"FIRST LIGHT!"}],[a,b,{...c,line:"20K likes"}],[a,b,{...c,line:"hello@example.org"}]]){
    await assert.rejects(socialArt(input,{...copy,posts},backdrop),/invalid_social_art/);
  }
  await assert.rejects(socialArt(input,{...copy,bio:"2,000 followers"},backdrop),/invalid_social_art/);
  await assert.rejects(socialArt({...input,fonts:[{family:"Missing face",role:"display"}]},copy,backdrop),/invalid_social_art/);
  input.media[3].image=input.media[2].image;
  await assert.rejects(socialArt(input,copy,backdrop),/invalid_social_art/);
});

test("Literal angles survive legacy social rendering while slots and prices return the planner hold",async()=>{
  const {input,copy,backdrop}=await example();
  copy.bio="Walks <3";copy.posts[0].headline="A < B";copy.posts[0].line="B > A";
  const rendered=await socialArt(input,copy,backdrop);
  assert.equal(rendered.posts.length,3);assert.ok(rendered.page.length>0);
  const unavailable={...input,fonts:[{family:"Missing face",role:"display"}]};
  for(const text of ["<tagline>","₦18,000","$25","£40","from ₦…"]){
    const bad=structuredClone(copy);bad.posts[0].line=text;
    await assert.rejects(socialArt(unavailable,bad,backdrop),/publication_copy_rejected/,text);
  }
});
