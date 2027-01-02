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
import AvaConsultation from "./components/AvaConsultation";
createRoot(document.getElementById("app")).render(location.pathname==="/directions"
 ? <Strategy enabled token="synthetic" interview={4} next="requested" waiting={false} unfinished={false}><button>Continue to naming</button></Strategy>
 : location.pathname==="/review"?<AvaConsultation token="synthetic" onExit={()=>{}}/>
 : <Interview avaInvitation/>);
`,loader:"tsx",resolveDir:process.cwd()},bundle:true,jsx:"automatic",write:false,outfile:"app.js",
  define:{"process.env.NODE_ENV":'"production"'},external:["@huggingface/transformers","kokoro-js"],
  loader:{".woff2":"dataurl",".woff":"dataurl"}});
const get=ext=>output.outputFiles.find(f=>f.path.endsWith(ext)).text;
// Match the real document encoding. The bundled regex literals include
// curly apostrophes and must survive the HTTP response byte for byte.
const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><div id="app"></div><script src="/app.js"></script>';
// A completed interview with the language check still open. Only a
// user-initiated save can turn a draft into an additional transcript note.
function reviewFixture(){
  const topUp=[{field:"price",question:"Where do your prices sit?"},{field:"channels",question:"Where do customers buy?"},
    {field:"launch",question:"Where do you serve customers first?"}];
  const state={revision:3,mode:"write",semantic:true,busy:false,voiceAvailable:false,spoken:{},receipts:[],topUp,
    memory:{done:true,question:"",focus:"",dna:null,usage:[],spellings:[{kind:"language",heard:"Yoruba",turn:1}],
      turns:[{id:1,mode:"write",focus:"brand",question:"What do you sell?",answer:"Coffee"}],
      coverage:topUp.map(({field})=>({field,area:8,status:"missing",evidence:[]}))}};
  const writes=[];
  function submit(event){
    assert.equal(event.action,"topup");assert.equal(event.revision,state.revision);
    writes.push(event.answers);
    state.memory.topUp=event.answers.map(row=>({...row,question:topUp.find(q=>q.field===row.field).question}));
    state.topUp=[];state.topUpSaved=true;state.revision++;
  }
  return {state,writes,submit};
}
async function checkReview(page,review,fit,width){
  await page.goto(origin+"/review");
  assert.equal(await page.evaluate(()=>document.characterSet),"UTF-8");
  const form=page.getByTestId("ava-topup"),save=page.getByTestId("ava-save-topup");
  const price=form.locator('textarea[data-field="price"]'),channels=form.locator('textarea[data-field="channels"]');
  const launch=form.locator('input[data-field="launch"]');
  const pick=name=>form.getByRole("button",{name,exact:true});
  await form.waitFor();await page.getByTestId("ava-name-check").waitFor();await fit("closing review");
  assert.equal(await form.getByText("Not answered",{exact:true}).count(),3);
  assert.equal(await save.isDisabled(),true);
  const boxes=await form.locator("button[aria-pressed]").evaluateAll(buttons=>buttons.map(b=>b.getBoundingClientRect().height));
  assert.equal(boxes.length,11);assert.ok(boxes.every(h=>h>=44));
  for(const tier of ["Budget","Affordable","Mid-range","Premium","Luxury"]){
    await pick(tier).click();
    assert.equal(await price.inputValue(),tier);
    assert.equal(await pick(tier).getAttribute("aria-pressed"),"true");
    await pick(tier).click();
    assert.equal(await price.inputValue(),"");
  }
  assert.deepEqual(review.writes,[]);
  assert.ok((await launch.boundingBox()).height>=44);
  const online=pick("Online only");
  assert.equal(await launch.inputValue(),"");
  await online.click();assert.equal(await launch.inputValue(),"Online only");
  await online.click();assert.equal(await launch.inputValue(),"");
  await launch.fill("Port Harcourt");await launch.press("Enter");
  assert.equal(await online.isDisabled(),true);
  assert.equal(await launch.inputValue(),"Port Harcourt");
  if(width<=390)await launch.fill("");
  if(width===390)await online.click();
  const location=width===320?"":width===390?"Online only":"Port Harcourt";
  await pick("Premium").click();await pick("Mid-range").click();
  assert.equal(await price.inputValue(),"Mid-range");
  await channels.fill("Orders at events");
  await pick("Instagram").click();await pick("WhatsApp").click();await pick("Instagram").click();
  assert.equal(await channels.inputValue(),"Orders at events, WhatsApp");
  await page.getByTestId("ava-skip-topup").click();await page.getByTestId("ava-reopen-topup").click();
  assert.equal(await pick("WhatsApp").getAttribute("aria-pressed"),"true");
  assert.equal(await launch.inputValue(),location);
  assert.deepEqual(review.writes,[]);
  await save.click();await page.getByTestId("ava-topup-saved").waitFor();
  assert.deepEqual(review.writes,[[{field:"price",answer:"Mid-range"},{field:"channels",answer:"Orders at events, WhatsApp"},
    ...(location?[{field:"launch",answer:location}]:[])]]);
  await page.reload();await page.getByTestId("ava-topup-saved").waitFor();
  assert.equal(await form.count(),0);
  assert.match(await page.getByTestId("ava-topup-notes").textContent(),/Orders at events, WhatsApp/);
  if(location)assert.ok((await page.getByTestId("ava-topup-notes").textContent()).includes(location));
  else assert.match(await page.getByTestId("ava-topup-saved").textContent(),/Not answered · Where it starts/);
  await page.getByTestId("ava-name-check").waitFor();
  console.log("Ava optional buying details and launch location passed",width,location||"skipped");

  // A separate customer may save a background note without choosing a market.
  Object.assign(review,reviewFixture());
  await page.reload();await form.waitFor();
  const hometown="I grew up in Ibadan.";
  const hint=form.getByTestId("ava-launch-background");
  await launch.fill(hometown);await hint.waitFor();await fit("launch clarification");
  assert.ok((await launch.getAttribute("aria-describedby")).split(" ").includes(await hint.getAttribute("id")));
  assert.equal(await save.isDisabled(),false);
  for(const mixed of ["I grew up in Ibadan but we're launching in Accra.","I grew up in Ibadan but we’re launching in Accra."]){
    await launch.fill(hometown);await hint.waitFor();
    await launch.fill(mixed);await hint.waitFor({state:"detached"});
    assert.equal(await launch.inputValue(),mixed);
  }
  await launch.fill("");await online.click();assert.equal(await launch.inputValue(),"Online only");
  await online.click();await launch.fill(hometown);await hint.waitFor();
  assert.deepEqual(review.writes,[]);
  await save.click();await page.getByTestId("ava-topup-saved").waitFor();
  await page.reload();await page.getByTestId("ava-topup-saved").waitFor();
  assert.deepEqual(review.writes,[[{field:"launch",answer:hometown}]]);
  assert.ok((await page.getByTestId("ava-topup-notes").textContent()).includes(hometown));
  assert.match(await page.getByTestId("ava-topup-saved").textContent(),/Not answered · .*Where it starts/);
  console.log("Launch background note and clarification passed",width);
}
async function exercise(browser,width,height,reducedMotion){
  const page=await browser.newPage({viewport:{width,height},reducedMotion,serviceWorkers:"block"});
  page.setDefaultTimeout(10000);
  const errors=[],posts=[],review=reviewFixture();
  page.on("pageerror",error=>errors.push(error.message));
  const data={status:"ready",interview:4,revision:0,scope:"Toy rental Lagos",facts:["Offer · Toy boxes for families"],canUseAnswers:true,
    directions:[],sources:[]};
  await page.route("**/*",async route=>{
    const request=route.request(),url=new URL(request.url());
    try{
      assert.equal(url.origin,origin);
      const path=url.pathname;
      if(path==="/app.js")return route.fulfill({contentType:"text/javascript; charset=utf-8",body:get(".js")});
      if(path==="/app.css")return route.fulfill({contentType:"text/css; charset=utf-8",body:get(".css")});
      if(path==="/intake"||path==="/directions"||path==="/review")return route.fulfill({contentType:"text/html; charset=utf-8",body:html});
      if(path==="/favicon.ico")return route.fulfill({status:204});
      const inReview=page.url()===origin+"/review";
      if(inReview&&path==="/api/identity/logo/client"&&request.method()==="GET")return route.fulfill({status:404,json:{}});
      if(inReview&&path==="/api/sessions/current/ava"){
        assert.equal(request.headers().authorization,"Bearer synthetic");
        if(request.method()==="POST")review.submit(request.postDataJSON());
        return route.fulfill({json:{state:review.state}});
      }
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
      return [...document.querySelectorAll("html,#imt,#pane,dialog[open],dialog[open]>div,[data-testid=ava-welcome],[data-testid=ava-topup]")]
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
    assert.deepEqual(await page.evaluate(require("./ava-welcome-layout.cjs")),[], "Ava welcome at "+width+"×"+height);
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
    await checkReview(page,review,fit,width);assert.deepEqual(errors,[]);
  }catch(error){console.error({width,height,errors,posts});throw error;}
  finally{await page.close();}
}
async function mobileReturnTarget(page,target,label){
  await target.waitFor();
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  for(const [width,height] of [[390,844],[320,640]]){
    await page.setViewportSize({width,height});
    await target.scrollIntoViewIfNeeded();
    const box=await target.boundingBox();
    assert.ok(box&&box.width>=44&&box.height>=44,label+" tap target under 44px at "+width+"px");
    assert.ok(box.x>=0&&box.x+box.width<=width,label+" clipped at "+width+"px");
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),label+" page overflows at "+width+"px");
    console.log("Mobile return target",label,width,box.width,box.height);
  }
  await target.click();
}
// The CI server supplies the compiled pages. Only local shell and asset
// reads reach it. A fresh context has no interview or admin credentials.
async function signedOutEntry(browser){
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:"block"});
  const api=[];
  page.setDefaultTimeout(12000);
  try{
    await page.route("**/*",route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==origin)return route.abort();
      if(url.pathname.startsWith("/api/")){
        api.push(request.method()+" "+url.pathname);
        return route.fulfill({status:401,json:{error:"sign_in_required"}});
      }
      return request.method()==="GET"?route.continue():route.abort();
    });
    assert.equal((await page.goto(origin+"/admin")).status(),200);
    await page.getByLabel("Studio key").fill("synthetic");
    await page.locator("form button:enabled").waitFor();
    assert.deepEqual(api,[],"Signed-out admin requested private data");
    await mobileReturnTarget(page,page.getByRole("link",{name:"Return to client discovery",exact:true}),"Admin");
    await page.waitForURL(origin+"/");
    const start=page.getByRole("button",{name:"Start using IMPRINT",exact:true});
    await start.click();
    await mobileReturnTarget(page,page.getByRole("button",{name:/Back to welcome/}),"Discovery");
    await start.waitFor();
    assert.deepEqual(api,[],"Returning to welcome should not create an interview");
    assert.equal((await page.goto(origin+"/logo")).status(),200);
    const mark=page.getByRole("group",{name:"How the IMPRINT example takes shape"})
      .getByRole("button",{name:"Mark",exact:true});
    await mark.waitFor();
    assert.deepEqual(api,["GET /api/identity/logo/client"]);
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    for(const width of [390,320]){
      await page.setViewportSize({width,height:844});
      const box=await mark.boundingBox();
      assert.ok(box&&box.width>=44&&box.height>=44,"Mark target smaller than 44px at "+width+"px");
      console.log("Signed-out admin quiet, Mark target",width,box.width,box.height);
    }
    await mark.click();
    assert.equal(await mark.getAttribute("aria-pressed"),"true");
  }finally{await page.close();}
}
(async()=>{
  const browser=await chromium.launch({channel:"chrome",headless:true});
  try{
    await signedOutEntry(browser);
    await require("./naming-motion-browser.cjs")(browser);
    await require("./approved-motion-browser.cjs")(browser);
    await exercise(browser,1366,800,"no-preference");
    await Promise.all([exercise(browser,1366,768,"no-preference"),exercise(browser,390,844,"no-preference"),exercise(browser,320,640,"reduce")]);}
  finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
