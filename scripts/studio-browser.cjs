// Run against the compiled Next application with IMPRINT_ENABLE_IDENTITY_SYSTEM=1.
// Only the document and local Next assets reach the server. No provider, database,
// login, or saved browser profile is involved.
const assert = require("node:assert/strict");
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const trials = require("./journey-traces.cjs");
const origin = "http://127.0.0.1:3000";
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400"><path fill="#25372F" d="M110 310V90h215l110 110-110 110z"/></svg>';
const fonts = [{family:"Newsreader",role:"display"},{family:"Instrument Sans",role:"body"}];
const colours = [
  {name:"Forest",hex:"#25372F",role:"primary"},
  {name:"Paper",hex:"#FFF4CC",role:"background"},
  {name:"Tomato",hex:"#EE6746",role:"accent"}
];
const identity = {
  schema:"identity-customer-workspace/v1",enabled:true,revision:1,
  brand:{approved_name:"Roomlet",positioning:"Toys to share",personality:["Curious"]},
  logo:{present:true,status:"approved",production_ready_claimed:true,needs_review:false,svg_renderable:true,svg},
  typography:{present:true,roles:fonts},colour:{present:true,roles:colours},
  approvals:{identity_system:true,logo_direction:true}
};
const pictures = (prefix,titles) => titles.map((title,i)=>({
  id:prefix+i,image:prefix+i,title,copy:"One wooden train follows the toy box from home to home."
}));
const boards = pictures("board",["Play at home","One small journey","All aboard"]);
boards[0].opening="Your turn to play.";
boards[0].openingImage="opening";
boards[1].opening="From one home to the next.";
const applications = pictures("design",["Delivery box","Return label","Play card"]);
// Distinct artwork makes a swapped moodboard, application or page detectable.
const assets=new Map([["logo",svg]]);
[...boards.map(b=>b.image),...applications.map(a=>a.image),"revision","page1","page2","page3","opening"].forEach((key,i)=>{
  assets.set(key,svg.replace(/<path[^>]*\/>/,'<rect x="'+(45+i*16)+'" y="70" width="295" height="240" fill="#EE6746"/>'));
});
assert.equal(new Set(assets.values()).size,assets.size);
const story = "One family packs the train away. Another opens the box for the first time. Each child has a turn to play, then the train goes home in the same little pouch.\n\nAfter a week, the borrowing card is ready for the next family. The return label tells them where to leave the box and when the train is due back.";
const storyDraft = "Families borrow the wooden train for a week.";
const note = "Make the return instructions larger.";
const expected = [
  {type:"start"},{type:"select",boardId:boards[1].id},
  {type:"keep_note",applicationId:applications[1].id,image:applications[1].image,note},
  {type:"request_change",applicationId:applications[1].id,note},{type:"approve",inspected:true,story}
];

async function exercise(browser,width,height,reducedMotion){
  const name=width===1366?"Àgbáyé Àwọn Ọmọdé àti Ìdílé · Roomlet":"Roomlet";
  const boardsHere=boards.map((b,i)=>width===1366&&i===2?{...b,title:"Àwọn ìtàn ìrìnàjò kékeré láti ilé kan sí òmíràn"}:b);
  const mobile=width<=760;
  const reviewChecks=width===390?["Check the new return date on the label."]:undefined;
  const context=await browser.newContext({viewport:{width,height},hasTouch:mobile,isMobile:mobile,
    reducedMotion,serviceWorkers:"block"});
  const page=await context.newPage();
  page.setDefaultTimeout(15000);
  const errors=[],posts=[];
  await trials.record(page);
  // Inspect the bytes behind each opaque blob URL without issuing another request.
  await page.addInitScript(approved=>{
    const create=URL.createObjectURL.bind(URL),matches=new Map();
    URL.createObjectURL=blob=>{
      const url=create(blob);
      if(blob instanceof Blob&&blob.type.startsWith("image/svg+xml"))
        matches.set(url,blob.text().then(text=>text===approved));
      return url;
    };
    window.__approvedLogo=url=>matches.get(url)??false;
  },identity.logo.svg);
  page.on("pageerror",e=>errors.push(e.message));
  const screen={name,identityRevision:1,version:"f".repeat(64),revision:1,
    stage:"ready",boards:[],applications:[],colours,fonts,
    core:"The train connects the three homes."};
  function advance(stage,fields={}){
    Object.assign(screen,{stage,revision:screen.revision+1},fields);
  }
  // A job only advances on a later status check. The client must never expose
  // the delivery on an approval POST, a motion timer or an unfinished check.
  function poll(){
    switch(screen.stage){
      case "research":return advance("boards",{boards:boardsHere,logo:"logo",coreElements:["graphics","colour","type"],
        core:"A tomato red train leads the eye from one home to the next. The rounded letters follow the shape of its wheels."});
      case "planning":return advance("applications");
      case "applications":return advance("review",{applications,storyDraft,reviewChecks});
      case "changes":return advance("review",{applications:applications.map((a,i)=>
        i===1?{...a,image:"revision",copy:"The return instructions are now larger."}:a)});
      case "building":
        if(screen.buildPhase==="research")return advance("building",{buildPhase:"assembly"});
        return advance("verifying");
      case "verifying":return advance("revealed",{delivery:{
        pages:["page1","page2","page3"],pdf:"pdf",guide:"guide",kit:"kit",story,
        spreads:[{kind:"cover",image:"design0",title:boards[1].title,copy:"A toy library."},
          {kind:"story",copy:story},{kind:"application",image:"revision",title:"Return label",copy:note}]
      }});
    }
  }
  await context.route("**/*",async route=>{
    const req=route.request(),url=new URL(req.url());
    const get=req.method()==="GET",path=url.pathname;
    try{
      assert.equal(url.origin,origin,"Non-loopback request blocked");
      if(get&&(path==="/logo"||path==="/fonts/News.ttf"||path==="/fonts/Instrument.ttf"||path.startsWith("/_next/static/")))return route.continue();
      if(get&&["/favicon.ico","/icon.svg","/apple-icon.png"].includes(path))return route.continue();
      if(get&&path==="/api/identity/logo/client")return route.fulfill({status:409,json:{error:"existing_identity"}});
      if(get&&path==="/api/identity/workspace")return route.fulfill({json:{...identity,brand:{...identity.brand,approved_name:name}}});
      if(get&&path==="/api/studio/status"&&!url.search)return route.fulfill({json:{steps:[
        {key:"access",label:"Studio access",status:"complete",owner:"IMPRINT",detail:"Payment is confirmed and Studio is ready."}
      ]}});
      assert.equal(path,"/api/studio","Unexpected route");
      if(get&&url.searchParams.has("asset")){
        const key=url.searchParams.get("asset");
        const permitted=[screen.logo,screen.boards[0]?.openingImage,...screen.boards.map(b=>b.image),...screen.applications.map(a=>a.image),
          ...(screen.delivery?.pages??[])];
        assert.ok(permitted.includes(key),"Asset unavailable in "+screen.stage+": "+key);
        assert.ok(assets.has(key),"Missing fixture "+key);
        return route.fulfill({contentType:"image/svg+xml",body:assets.get(key)});
      }
      assert.equal(url.search,"");
      if(get)poll();
      else{
        assert.equal(req.method(),"POST");
        const {version,revision,event}=req.postDataJSON();
        assert.equal(version,screen.version);
        assert.equal(revision,screen.revision);
        assert.deepEqual(event,expected[posts.length],"Unexpected or duplicate action");
        assert.equal(screen.stage,["ready","boards","review","review","review"][posts.length]);
        posts.push(event);
        switch(event.type){
          case "start":advance("research");break;
          case "select":advance("planning",{selected:event.boardId});break;
          case "keep_note":advance("review",{notes:{[event.image]:event.note}});break;
          case "request_change":advance("changes",{notes:{}});break;
          case "approve":advance("building",{buildPhase:"research",storyDraft:undefined,reviewChecks:undefined});break;
        }
      }
      return route.fulfill({status:get?200:202,json:screen});
    }catch(e){
      errors.push(e.message);
      return route.abort();
    }
  });
  const studio=page.locator("dialog.imprintStudio[open]");
  const click=(name,root=studio)=>root.getByRole("button",{name,exact:true}).click();
  const wait=selector=>studio.locator(selector).first().waitFor({state:"visible"});
  async function opening(stage,placement,box){
    if(reducedMotion==="reduce")return;
    const frame=page.getByTestId("transition-"+stage);
    await frame.waitFor();
    const actual=await frame.evaluate(async root=>{
      const marks=root.querySelectorAll("svg image"),mark=marks[0];
      if(!mark)return null;
      return {count:marks.length,placement:mark.getAttribute("data-approved-mark"),
        box:["x","y","width","height"].map(attr=>Number(mark.getAttribute(attr))),
        fit:mark.getAttribute("preserveAspectRatio"),name:root.querySelector('[role="status"] bdi')?.textContent,
        approved:await window.__approvedLogo(mark.getAttribute("href"))};
    });
    assert.deepEqual(actual,{count:1,placement,box,fit:"xMidYMid meet",name,approved:true},stage+" approved artwork");
  }
  async function approvedImages(selector,count){
    const marks=studio.locator(selector);
    await marks.nth(count-1).waitFor({state:"attached"});
    const results=await marks.evaluateAll(images=>Promise.all(images.map(img=>window.__approvedLogo(img.src))));
    assert.deepEqual(results,Array(count).fill(true),selector+" approved artwork");
  }
  async function fit(label){
    const faults=await studio.evaluate(async root=>{
      await document.fonts.ready;
      // A newly mounted panel enters from below. Measure its resting geometry.
      await Promise.allSettled(root.getAnimations({subtree:true})
        .filter(a=>a.effect.getComputedTiming().endTime<=1000).map(a=>a.finished));
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const issues=[];
      if(root.scrollWidth>innerWidth+2)issues.push("Dialog wider than viewport");
      for(const el of root.querySelectorAll("header,nav,.studioCanvas,footer")){
        if(el.scrollWidth>el.clientWidth+2)issues.push(el.tagName+" horizontal overflow "+el.scrollWidth+"/"+el.clientWidth);
      }
      const canvas=root.querySelector(".studioCanvas");
      if(root.querySelector(".composition")&&innerWidth>760&&canvas.scrollHeight>canvas.clientHeight+2)
        issues.push("The complete board does not fit");
      if(Math.abs(root.querySelector("header").getBoundingClientRect().top)>2||
         Math.abs(root.querySelector("footer").getBoundingClientRect().bottom-innerHeight)>2)
        issues.push("The controls left the viewport");
      return issues;
    });
    assert.deepEqual(faults,[],label+" at "+width+"px: "+faults.join(", "));
  }
  try{
    const res=await page.goto(origin+"/logo");
    assert.equal(res.status(),200,"Enable the Identity System in the local Next process");
    const entry=page.getByTestId("open-studio");
    await page.getByTestId("saved-identity").getByRole("heading",{name:"Review "+name}).waitFor();
    await entry.waitFor();
    assert.deepEqual(posts,[]);
    // The approved identity opens Core automatically. Its entry button is
    // behind the modal and is used to resume only after closing the journey.
    await studio.waitFor();
    assert.equal(await studio.getAttribute("aria-label"),"Core elements");
    if(reducedMotion==="no-preference")await page.getByTestId("transition-core-elements").waitFor();
    await wait(".coreStart");
    await fit("Core introduction");
    assert.equal(await studio.locator("nav button").count(),0,"No manual Core picker");
    assert.deepEqual(posts,[],"Viewing the approved identity must not start generation");
    await click("Develop core elements",studio.locator("footer"));
    if(reducedMotion==="no-preference"){
      for(let i=0;i<3;i++){
        await studio.getByText("0"+(i+1)+" of 03",{exact:true}).waitFor();
        assert.equal(await studio.getByRole("button",{name:"Skip"}).count(),0);
        await click("Next",studio.locator("footer"));
      }
    }
    await wait(".coreIntro img");
    assert.equal(await studio.locator(".coreIntro h1").innerText(),boardsHere[0].opening);
    assert.equal(await studio.locator(".coreIdea").innerText(),screen.core);
    const detail=await studio.locator(".coreIntro img").getAttribute("src");
    await fit("Three boards ready");
    assert.equal(await studio.getByRole("button",{name:"Replay"}).count(),0);
    await click("See three moodboards");
    assert.deepEqual(posts,expected.slice(0,1),"The opening cannot restart research or select artwork");
    await wait(".composition img");
    await fit("Moodboards");
    assert.equal(await studio.locator("header .brand").textContent(),"i.imprint.");
    const flag=studio.locator("header .studioFlag");
    assert.equal(await flag.locator("bdi").textContent(),name);
    assert.equal(await flag.locator("small").isVisible(),!mobile);
    const back=await flag.getByRole("button",{name:"Back",exact:true}).boundingBox();
    assert.ok(back&&back.width>=44&&back.height>=44,"Usable Back control at each width");
    if(width===1366){
      await studio.locator("nav button").nth(2).click();
      for(const w of [759,760,761]){
        await page.setViewportSize({width:w,height:960});
        await wait(".composition img");
        await fit("Tablet moodboard "+w);
        assert.equal(await studio.locator(".explain h1").innerText(),boardsHere[2].title);
        await trials.tablet(page,studio,w);
      }
      await page.setViewportSize({width,height});
    }
    await studio.locator("nav button").nth(1).click();
    await wait(".composition img");
    assert.equal(await studio.locator(".explain h1").innerText(),boards[1].title);
    const second=await studio.locator(".composition img").getAttribute("src");
    assert.notEqual(second,detail);
    await click("Core element");
    await wait(".element img");
    assert.equal(await studio.locator(".element img").getAttribute("src"),second,"A direction without a close-up must show its own board");
    await click("Close ×");
    await studio.locator("nav button").first().click();
    await click("Core element");
    await wait(".element img");
    assert.equal(await studio.locator(".element img").getAttribute("src"),detail,"The Core close-up must survive tab changes");
    await click("Close ×");
    await studio.locator("nav button").nth(1).click();
    assert.deepEqual(posts,expected.slice(0,1),"Previewing a board cannot select it");
    await click("Use this moodboard");
    await opening("brand-applications","bag",[143,109,126,98]);
    await wait(".cards img");
    await click("Layout sketches");
    await studio.locator(".sketchSheet").nth(2).waitFor();
    await fit("Application layouts");
    assert.equal(await studio.locator(".sketchSheet").count(),3);
    await approvedImages(".sketchSheet img.sketchLogo",3);
    await click("In use");
    await click("Return label");
    await click("Request a change");
    await studio.getByLabel("Change note").fill(note);
    await click("Keep note");
    await click("All three",studio.locator("footer"));
    for(const name of ["Confirm all three","Review your story","Review before approval"])
      assert.equal(await studio.getByRole("button",{name,exact:true}).count(),0);
    await click("Back",studio.locator("header"));
    await entry.click();
    await click("Review changes (1)");
    assert.equal(await studio.getByLabel("Change note").inputValue(),note);
    await click("Apply change");
    await studio.getByText("The return instructions are now larger.",{exact:true}).waitFor();
    const openReview=async()=>{
      if(reviewChecks){
        await click("Review before approval");
        await studio.getByText(reviewChecks[0],{exact:true}).waitFor();
        await click("I checked all three");
      }else await click("Review your story");
    };
    await openReview();
    const editor=studio.locator("dialog[open] .storyReview");
    const field=editor.getByLabel("Case study story");
    const approve=editor.getByRole("button",{name:"Approve and reveal",exact:true});
    assert.equal(await field.inputValue(),storyDraft);
    assert.ok(await field.evaluate(el=>document.activeElement===el));
    assert.ok(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth+2),"Story review overflow");
    await field.fill("");
    await editor.getByText("Add a line about what you offer before approving.",{exact:true}).waitFor();
    assert.ok(await approve.isDisabled());
    await field.fill("Email owner@example.invalid for a return label.");
    await editor.getByText("Remove private details, contact information and links.",{exact:true}).waitFor();
    assert.ok(await approve.isDisabled());
    await click("Restore draft",editor);
    assert.equal(await field.inputValue(),storyDraft);
    await field.fill(story);
    await click("Back to designs",editor);
    await openReview();
    assert.equal(await field.inputValue(),story);
    assert.deepEqual(posts,expected.slice(0,-1),"Draft edits must stay local until approval");
    await approve.click();
    await opening("brand-reveal","reveal",[90,52,300,156]);
    for(const text of ["Studying your moodboard.","Making your PDF.","Checking the PDF."]){
      await studio.getByRole("heading",{name:text,exact:true}).waitFor();
      assert.ok(await page.getByTestId("studio-fingerprint").isVisible());
      assert.equal(await studio.locator(".caseWrap").count(),0);
    }
    if(reducedMotion==="no-preference")await studio.getByLabel("Your case study is ready").waitFor();
    await wait(mobile?".mobileView img":".fullpage img");
    assert.equal(screen.stage,"revealed");
    await fit("Reveal");
    if(mobile){
      assert.equal(await studio.locator(".fullpage").isVisible(),false);
      await click("See PDF page");
      await wait(".zoomScroll img");
      await click("Close ×");
    }
    await click("Next");
    if(mobile)await studio.locator(".mobileView").getByText(story,{exact:true}).waitFor();
    await fit("Story spread");
    if(width===320)await trials.storyCheck(page,studio,story,click,wait);
    await click("Next");
    await click("Your story",studio.locator("footer"));
    await wait(".narrative p");
    assert.equal(await studio.locator(".narrative h1").innerText(),boards[1].opening);
    assert.deepEqual(await studio.locator(".narrative article p").allTextContents(),story.split("\n\n"));
    await click("Guide");
    await approvedImages(".guidePic img",1);
    assert.equal(await studio.locator(".guidePic").evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(255, 244, 204)");
    assert.equal(await studio.locator(".guide .rule h2").textContent(),fonts[0].family+" · "+fonts[0].role);
    await fit("Guide");
    await click("Files");
    await wait(".downloads");
    assert.equal(await studio.locator(".downloads button").count(),3);
    await fit("Files");
    await click("Done");
    await entry.click();
    await wait(".caseWrap");
    assert.deepEqual(posts,expected,"Reopening a delivery must not start a job");
    assert.deepEqual(errors,[]);
    console.log("Studio journey passed",width,height,reducedMotion);
  }catch(e){
    console.error({width,height,stage:screen.stage,errors,posts});
    throw e;
  }finally{try{await trials.summary(page,width)}finally{await context.close();}}
}

(async()=>{
  const browser=await chromium.launch({channel:"chrome",headless:true});
  try{
    await exercise(browser,1366,800,"no-preference");
    await Promise.all([trials.audioTrial(chromium,origin),exercise(browser,1366,768,"no-preference"),exercise(browser,390,844,"no-preference"),
      exercise(browser,320,640,"reduce")]);
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
