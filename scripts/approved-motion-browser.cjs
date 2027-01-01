// Local silhouettes include a translucent edge. Compare every opacity value
// with the source artwork as well as with the recoloured proof.
const assert=require("node:assert/strict");
const {buildSync}=require("esbuild");

const cases=[
  {name:"Àmì",width:144,height:36,ink:"#142133",paper:"#FFF4DD",extras:["#E94022","#388725"],
    bars:[[0,0,25,36],[48,10,24,26],[88,0,56,12],[132,12,12,24]]},
  {name:"Sora",width:48,height:108,ink:"#381837",paper:"#F1FAFF",extras:["#0081A1","#BC8724"],
    bars:[[0,0,48,16],[0,16,10,92],[19,30,9,64],[36,44,12,64]]}
];
function bundle(){
  const result=buildSync({stdin:{contents:`
import {createRoot} from "react-dom/client";
import {colourCanvas} from "./components/identity/LogoColourArt";
import LogoSelected from "./components/identity/LogoSelected";
import SectionTransition from "./components/identity/SectionTransition";
import {StudioOpening} from "./components/motion/StudioMotion";
import LogoTypeTransition from "./components/identity/LogoTypeTransition";
import {StudioInkOpening,useApprovedLogoMotion} from "./components/motion/StudioInk";
const fixtures=${JSON.stringify(cases)}.map(({name,width,height,ink,paper,extras,bars},i)=>{
  const canvas=document.createElement("canvas");
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext("2d");
  bars.forEach(bar=>ctx.fillRect(...bar));
  const edge=ctx.createImageData(1,1);
  edge.data[3]=193;
  ctx.putImageData(edge,0,0);
  const choice={index:0,version:0};
  const development={master:canvas.toDataURL(),fidelity:"pass",creative:"pass",verdict:"ready"};
  const palette={at:"p",typeAt:"t",logo:choice,roles:[paper,ink,...extras].map((hex,j)=>({hex,role:["canvas","ink","accent","support"][j]}))};
  // Deliberately choose the reverse treatment for print so using the first
  // palette option instead of the approved one fails the check.
  const logoColour={at:"c",paletteAt:"p",logo:choice,ink:paper,paper:ink,
    id:(paper.slice(1)+"-"+ink.slice(1)).toLowerCase()};
  return {name,id:"fixture-"+i,choice,book:{0:[{development}]},typography:{at:"t",logo:choice},palette,logoColour};
});
const root=createRoot(document.getElementById("app"));
window.swatch=async name=>{
  const record=fixtures.find(f=>f.name===name);
  const c=await colourCanvas(record,record.choice,"#FFFFFF","logo",1440);
  return c.getContext("2d").getImageData(0,0,c.width,c.height).data;
};
window.completed=[];
function Trial({i,stage}){
  const record=fixtures[i];
  const motion=useApprovedLogoMotion(record,record.choice,true);
  const done=()=>{window.completed.push([i,stage]);root.render(<Trial i={i} stage=""/>)};
  if(!stage)return null;
  if(stage==="receipt")return <LogoSelected record={{...record,brief:{name:record.name},
    study:{directions:[{title:"Saved drawing"}]}}} choice={record.choice} disabled={false} back={done} proceed={done}/>;
  if(stage==="review"||stage==="core-elements")return <StudioOpening stage={stage} brandName={record.name} colours={record.palette.roles} onComplete={done}/>;
  if(stage==="logo"||stage==="colour")return <SectionTransition to={stage} name={record.name} colours={stage==="colour"?record.palette.roles.map(r=>r.hex):undefined} onComplete={done}/>;
  return stage==="type"?<LogoTypeTransition name={record.name} onComplete={done}/>:
    <StudioInkOpening stage={stage} brandName={record.name} {...motion} onComplete={done}/>;
}
window.playFixture=(i,stage)=>root.render(<Trial i={i} stage={stage}/>);
`,loader:"tsx",resolveDir:process.cwd()},bundle:true,jsx:"automatic",write:false,
    outfile:"motion.js",define:{"process.env.NODE_ENV":'"production"'}});
  const get=ext=>result.outputFiles.find(f=>f.path.endsWith(ext)).text;
  return {css:get(".css"),js:get(".js")};
}

async function inspect(frame,fixture){
  return frame.evaluate(async (root,f)=>{
    const art=root.querySelector("svg"),images=[...art.querySelectorAll("mask image")];
    const master=images[0]?.getAttribute("href");
    const results={name:root.querySelector("bdi").textContent,
      duration:root.style.getPropertyValue("--sequence"),focused:root.querySelector("h1")===document.activeElement,
      animated:art.getAnimations({subtree:true}).length>0,
      sizes:images.map(el=>[Number(el.getAttribute("width")),Number(el.getAttribute("height"))]),
      uniform:images.every(el=>el.getAttribute("href")===master&&el.getAttribute("preserveAspectRatio")==="xMidYMid meet"),
      colours:[...art.querySelectorAll("rect[clip-path]")].map(el=>el.getAttribute("fill")),
      inks:images.map(el=>el.closest("g").getAttribute("fill")),
      paper:art.querySelector('rect[x="60"]')?.getAttribute("fill"),
      labels:[...art.querySelectorAll("text")].map(el=>el.textContent)};
    if(master){
      const image=new Image();image.src=master;await image.decode();
      const canvas=document.createElement("canvas");
      canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
      const ctx=canvas.getContext("2d");ctx.drawImage(image,0,0);
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
      const approved=await window.swatch(f.name);
      results.dimensions=[canvas.width,canvas.height];results.mismatches=0;
      for(let y=0;y<f.height;y++)for(let x=0;x<f.width;x++){
        const ink=f.bars.some(([a,b,w,h])=>x>=a&&x<a+w&&y>=b&&y<b+h);
        const a=4*(y*f.width+x)+3;
        const expected=x===0&&y===0?193:ink?255:0;
        if(pixels[a]!==expected||approved[a]!==expected)results.mismatches++;
      }
    }
    return results;
  },fixture);
}

async function exercise(browser,source,width,height,reducedMotion){
  const page=await browser.newPage({viewport:{width,height},reducedMotion,serviceWorkers:"block",
    isMobile:width<760,hasTouch:width<760});
  const errors=[],expected=[];
  try{
    page.setDefaultTimeout(6000);
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",route=>{errors.push("Unexpected request: "+route.request().url());return route.abort();});
    await page.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div>');
    await page.addStyleTag({content:source.css});
    await page.addScriptTag({content:source.js});
    // Keep the same React hook mounted across two customers reusing sketch 0.
    for(const [i,f] of cases.entries())for(const stage of ["logo","type","colour","logo-colour","production","review","core-elements"]){
      expected.push([i,stage]);
      await page.evaluate(([index,step])=>window.playFixture(index,step),[i,stage]);
      const frame=page.getByTestId(stage==="type"?"logo-to-type":"transition-"+stage);
      if(reducedMotion!=="reduce"){
        const actual=await inspect(frame,f);
        assert.equal(actual.name,f.name);
        const studio=stage==="review"||stage==="core-elements";
        if(!studio)assert.equal(actual.duration,"1650ms");
        assert.ok(actual.focused&&actual.animated,"Expected an animated opening with heading focus");
        if(studio){
          assert.equal(await frame.locator("svg rect").first().getAttribute("fill"),f.paper);
        }
        if(stage==="colour")assert.deepEqual(await frame.locator('svg rect[x="200"]').evaluateAll(
          list=>list.map(el=>el.getAttribute("fill"))),[f.paper,f.ink,...f.extras]);
        if(stage==="logo-colour"||stage==="production"){
          assert.deepEqual(actual.dimensions,[f.width,f.height]);
          assert.equal(actual.mismatches,0,"Mask changed the approved logo");
          assert.ok(actual.uniform);
          const proof=stage==="production",sizes=proof?[1,.6,.3]:[1];
          const scale=Math.min((proof?260:440)/f.width,(proof?68:146)/f.height);
          assert.equal(actual.sizes.length,sizes.length);
          actual.sizes.forEach(([w,h],j)=>{
            assert.ok(Math.abs(w-f.width*scale*sizes[j])<.001&&Math.abs(h-f.height*scale*sizes[j])<.001);
          });
          if(proof){
            assert.deepEqual(actual.inks,[f.paper,f.paper,f.paper]);
            assert.equal(actual.paper,f.ink);
            assert.deepEqual(actual.labels,["100%","60%","30%"]);
          }else assert.deepEqual(actual.colours,[f.ink,...f.extras]);
        }
        assert.equal(await frame.getByRole("button").count(),0,"Openings have no visible playback controls");
        // Cover both the automatic ending and the keyboard shortcut.
        if(i!==0)await page.keyboard.press("Escape");
      }
      await page.waitForFunction(n=>window.completed.length>=n,expected.length);
      await frame.waitFor({state:"detached"});
      assert.deepEqual(await page.evaluate(()=>window.completed),expected);
    }
    for(const [i,f] of cases.entries()){
      await page.evaluate(index=>window.playFixture(index,"receipt"),i);
      const receipt=page.getByTestId("logo-confirmed");
      await receipt.waitFor();
      assert.equal(await receipt.locator("bdi").textContent(),f.name);
      assert.equal(await receipt.locator("h1").innerText(),"Your logo is set.");
      const dimensions=await receipt.locator("img").evaluate(async img=>{
        await img.decode();return [img.naturalWidth,img.naturalHeight];
      });
      assert.deepEqual(dimensions,[f.width,f.height]);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await receipt.getByTestId("logo-confirmed-next").click();
      await receipt.waitFor({state:"detached"});
      expected.push([i,"receipt"]);
      assert.deepEqual(await page.evaluate(()=>window.completed),expected);
    }
    assert.deepEqual(errors,[]);
    console.log("Approved logo motion passed",width,reducedMotion);
  }finally{await page.close();}
}
module.exports=async function(browser){
  const source=bundle();
  await exercise(browser,source,1366,800,"no-preference");
  await Promise.all([exercise(browser,source,1366,768,"no-preference"),
    exercise(browser,source,390,844,"no-preference"),exercise(browser,source,320,640,"reduce")]);
};
