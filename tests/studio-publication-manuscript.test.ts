import test from "node:test";
import assert from "node:assert/strict";
import {readManuscript,type DesignNotes} from "../src/lib/studio-live/case-notes";
import {PublicationCopyRejected} from "../src/lib/studio-live/publication";

function manuscript():DesignNotes{
  return {version:2,headline:"Drop.\nDab. Done.",close:"Care, carried on.",
    essays:(["brief","mark","colour","type","core"] as const).map((kind,i)=>({
      kind,index:-1,title:["Daily care","The name","Warmth in use","Three short words","A material detail"][i],
      body:"The identity follows a familiar daily ritual.",details:[]})),
    art:{subject:"Everyday body care",specimen:["Drop.\nDab.\nDone.","One daily ritual."],lenses:[],contour:[]},
    layout:{version:1,pages:["headline","specimen-0","close"].map(source=>({
      kind:"type",title:source,background:0,subject:"",full:false,nodes:[{
        type:"text",source,x:100,y:100,width:800,height:800,font:0,size:80,lineHeight:90,colour:1,align:"left"}]}))}};
}

test("Native manuscripts preserve intended line breaks without accepting hidden controls or private copy",()=>{
  const source=manuscript(),read=readManuscript(source,[]);
  assert.equal(read.headline,source.headline);
  assert.deepEqual(read.art?.specimen,source.art?.specimen);
  for(const invalid of ["Drop.\u200e Dab.","Drop.\tDab.","Drop.\rDab."]){
    assert.throws(()=>readManuscript({...source,headline:invalid},[]),/invalid_design_notes/);
  }
  for(const invalid of ["Ask\nname@example.com","Render a\nphotorealistic image of body care"])
    assert.throws(()=>readManuscript({...source,headline:invalid},[]),PublicationCopyRejected);
});

test("A long line survives publication intact or is refused without silently dropping words",()=>{
  const source=manuscript();
  source.headline="The delicate raw-linen detail ties the dark packaging to its amber bottles.";
  source.essays[0].body="The amber bottle rests on pale paper. ".repeat(10)+"Its warm edge catches the light.";
  assert.deepEqual(readManuscript(source,[]),source);
  assert.throws(()=>readManuscript({...source,headline:"A".repeat(501)},[]),/invalid_design_notes/);
  for(const headline of ["Capture the concept store shelf application in real retail context…","[Founder quote]","[Add logo]"])
    assert.throws(()=>readManuscript({...source,headline},[]),PublicationCopyRejected);
});

test("Legacy manuscript control-character handling stays unchanged",()=>{
  const source=manuscript();
  source.version=1;delete source.layout;
  assert.throws(()=>readManuscript(source,[]),/invalid_design_notes/);
  source.headline="Drop. Dab. Done.";source.art!.specimen=["Drop. Dab. Done.","One daily ritual."];
  assert.equal(readManuscript(source,[]).version,1);
});
