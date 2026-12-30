// Exercise the invitation and strategy components without provisioning an invitation,
// touching the session database or asking for microphone access.
const assert=require("node:assert/strict");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const {buildSync}=require("esbuild");
const origin="http://127.0.0.1:3000";
const output=buildSync({stdin:{contents:`
import {createRoot} from "react-dom/client";
import "@fontsource/instrument-sans/400.css";
import "@fontsource/instrument-sans/700.css";
import "@fontsource/newsreader/400.css";
import "./app/globals.css";
import {Interview} from "./components/Interview";
import {Strategy} from "./components/Strategy";
createRoot(document.getElementById("app")).render(location.pathname==="/directions"
 ? <Strategy enabled token="synthetic" interview={4} next="requested" waiting={false} unfinished={false}><button>Continue to naming</button></Strategy>
 : <Interview avaInvitation/>);
`,loader:"tsx",resolveDir:process.cwd()},bundle:true,jsx:"automatic",write:false,outfile:"app.js",
  define:{"process.env.NODE_ENV":'"production"'},external:["@huggingface/transformers","kokoro-js"],
  loader:{".woff2":"dataurl",".woff":"dataurl"}});
const get=ext=>output.outputFiles.find(f=>f.path.endsWith(ext)).text;
const html='<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><div id="app"></div><script src="/app.js"></script>';
async function exercise(browser,width,height,reducedMotion){
  const page=await browser.newPage({viewport:{width,height},reducedMotion,serviceWorkers:"block"});
  page.setDefaultTimeout(10000);
  const errors=[],posts=[];
  page.on("pageerror",error=>errors.push(error.message));
  const data={status:"ready",interview:4,revision:0,scope:"Toy rental Lagos",facts:["Offer · Toy boxes for families"],canUseAnswers:true,
    directions:[],sources:[]};
  await page.route("**/*",async route=>{
    const request=route.request(),url=new URL(request.url());
    try{
      assert.equal(url.origin,origin);
      const path=url.pathname;
      if(path==="/app.js")return route.fulfill({contentType:"text/javascript",body:get(".js")});
      if(path==="/app.css")return route.fulfill({contentType:"text/css",body:get(".css")});
      if(path==="/intake"||path==="/directions")return route.fulfill({contentType:"text/html",body:html});
      if(path==="/favicon.ico")return route.fulfill({status:204});
      assert.equal(path,"/api/strategy");
      assert.equal(request.headers().authorization,"Bearer synthetic");
      if(request.method()==="POST"){
        const event=request.postDataJSON();
        assert.equal(event.revision,data.revision++);
        posts.push(event.action);
        if(event.action==="answers"){
          data.status="review";
          data.directions=["The first try","Room to play","Another doorstep"].map(title=>({title,idea:"Start with how children play.",difference:"Choose by age and space."}));
        }else{
          assert.equal(event.action,"choose");assert.equal(event.index,1);
          data.status="selected";data.index=event.index;
        }
      }
      return route.fulfill({json:data});
    }catch(e){errors.push(e.message);return route.abort();}
  });
  const click=name=>page.getByRole("button",{name,exact:true}).click();
  const fit=async label=>{
    const overflow=await page.evaluate(async()=>{
      await document.fonts.ready;
      return [...document.querySelectorAll("html,#imt,#pane,dialog[open],dialog[open]>div,[data-testid=ava-welcome]")]
        .filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>[e.tagName,e.className,e.scrollWidth,e.clientWidth]);
    });
    assert.deepEqual(overflow,[],label+" overflow at "+width+"px "+JSON.stringify(overflow));
  };
  try{
    await page.goto(origin+"/intake");
    if(reducedMotion==="no-preference"){
      await page.locator(".imOrbit canvas").waitFor();
      assert.equal(await page.locator(".finger .trace").count(),9);
      await page.locator('[data-intro-phase="dissolving"]').waitFor();
    }
    await page.locator('[data-intro-phase="ready"]').waitFor();
    await click("Start using IMPRINT");
    await page.getByTestId("ava-intake").waitFor();
    await fit("intake");
    await click("Add Logo");
    await page.locator("dialog input[type=file]").setInputFiles({name:"brand.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-1.4")});
    await click("Save logo");
    await page.getByText("Describe the file so Ava knows what matters. Your file is still here.",{exact:true}).waitFor();
    await page.getByRole("button",{name:"Remove brand.pdf"}).waitFor();
    await click("Cancel");
    await click("Add Brand name");
    await page.getByPlaceholder("Your brand name").fill("Àmì");
    await click("Save name");await click("Review details");await fit("summary");
    await click("Edit Brand name");assert.equal(await page.getByPlaceholder("Your brand name").inputValue(),"Àmì");
    await click("Close");await click("Meet Ava");
    await page.getByTestId("ava-start").waitFor();await fit("welcome");
    assert.deepEqual(errors,[]);assert.deepEqual(posts,[]);
    await page.goto(origin+"/directions");
    await click("Use my answers");
    await page.getByRole("tab",{name:"02 Room to play"}).click();
    await fit("directions");assert.deepEqual(posts,["answers"]);
    await click("Choose 02");
    await page.getByText("Your direction is set.",{exact:true}).waitFor();
    await fit("selection");await page.reload();
    await page.getByRole("button",{name:"Continue to naming"}).waitFor();
    assert.deepEqual(posts,["answers","choose"]);assert.deepEqual(errors,[]);
    console.log("Intake, Ava welcome and directions passed",width,height,reducedMotion);
  }catch(error){console.error({width,height,errors,posts});throw error;}
  finally{await page.close();}
}
(async()=>{
  const browser=await chromium.launch({channel:"chrome",headless:true});
  try{await Promise.all([exercise(browser,1366,768,"no-preference"),exercise(browser,390,844,"no-preference"),exercise(browser,320,640,"reduce")]);}
  finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
