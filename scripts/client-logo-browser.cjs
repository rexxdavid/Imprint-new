// Only the application shell and its static assets reach loopback. Every
// authenticated response is fictional. No cookies, model keys or paid calls.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const origin="http://127.0.0.1:3037";
const api=origin+"/api/identity/logo/client";
const archiveScope="c1".repeat(32), key="a2".repeat(32);
const project={
  sourceRevision:"bd".repeat(32),nameSource:"naming",
  sources:["Ava interview","Selected name","Name Intelligence"],
  publicTopic:"London bookbinding",designEvidence:["Product — Each edition is hand sewn."],
  styleEvidence:{typeLock:"open",colourLock:"open",typeSignals:["editorial"],colourSignals:["warm"],
    research:["An edition can be identified by its stitching."]},
  brief:{name:"Folio Press",meaning:"A folio starts with one folded sheet. · Each Folio Press edition starts at the bindery. · A clipped excer",
    business:"A London bindery for small photographic editions.",audience:"First-time publishers.",
    positioning:"We sew every book by hand.",personality:"Quiet and tactile.",use:"",
    avoid:"Stock book symbols.",research:"Consider the way a sheet bends around the spine.",
    preference:"open",format:"open"},
};
const study={sources:[{title:"Bookbinding",url:"https://example.org/binding"}],
  findings:["A folded page forms the spine."],explored:3,costUSD:0.06,
  directions:[
    ["Turned corner","The first fold becomes the top of the F.","Lift the top corner of the F."],
    ["Drawn taut","A stitch pulls the two initials together.","Join the F and P with a single loop."],
    ["Between leaves","The space between pages opens up the type.","Give the letters a wider gap."],
  ].map(([title,idea,construction],index)=>({title,idea,construction,source:1,
    strategy:{form:["typographic-symbol","monogram","wordmark"][index],
      technique:index===2?"negative-space":"direct",basis:project.designEvidence[0],feature:construction,
      why:"The signature stays legible along a narrow spine."},
    rationale:"The lettering echoes a hand-bound edition.",
    process:{source:"Sketch a folded sheet.",extraction:"Trace its edge.",application:construction}}))};

// The study ZIP uses stored entries. Check the actual current choices rather
// than matching strings in an older event, a sketch or the case narrative.
function exportedStudy(zip){
  let offset=0;
  while(offset+30<=zip.length&&zip.readUInt32LE(offset)===0x04034b50){
    assert.equal(zip.readUInt16LE(offset+8),0);
    const size=zip.readUInt32LE(offset+18),nameLength=zip.readUInt16LE(offset+26);
    const data=offset+30+nameLength+zip.readUInt16LE(offset+28);
    const end=data+size;
    assert.ok(end<=zip.length);
    if(zip.toString("utf8",offset+30,offset+30+nameLength)==="process.json")
      return JSON.parse(zip.toString("utf8",data,end));
    offset=end;
  }
  assert.fail("Missing process.json in the case study");
}

async function exercise(browser,width){
  const page=await browser.newPage({viewport:{width,height:width===828?737:width===320?640:width===390?844:900},serviceWorkers:"block"});
  page.setDefaultTimeout(15000);
  const reduced=width===320||width===828;
  const setMotion=()=>page.emulateMedia({reducedMotion:reduced?"reduce":"no-preference"});
  // Observe even a transient flash, including on a direct navigation.
  await page.addInitScript(()=>{
    const seen=window.__studyTransitions=[];
    const selector='[data-testid^="transition-"], [data-testid="logo-to-type"]';
    // React can insert the shell and a descendant in one mutation batch.
    // Count each mounted screen once, even if the ancestor query also sees it.
    const mounted=new WeakSet();
    function recordScreen(element){
      if(mounted.has(element))return;
      mounted.add(element);
      seen.push(element.dataset.testid);
    }
    new MutationObserver(records=>{
      for(const record of records)for(const node of record.addedNodes){
        if(!(node instanceof Element))continue;
        if(node.matches(selector))recordScreen(node);
        for(const child of node.querySelectorAll(selector))recordScreen(child);
      }
    }).observe(document,{childList:true,subtree:true});
  });
  const appearances=id=>page.evaluate(id=>window.__studyTransitions.filter(value=>value===id).length,id);
  const advance=async(button,id,target,skip=false)=>{
    const before=await appearances(id);
    await button.click();
    if(!reduced){
      const screen=page.getByTestId(id);
      await screen.waitFor();
      const action=screen.getByRole("button",{name:"Skip"});
      assert.ok(await action.isVisible());
      if(skip)await action.click();
    }
    await target.waitFor();
    assert.equal(await appearances(id),before+Number(!reduced),id+" count");
    assert.equal(await page.getByTestId(id).count(),0);
  };
  const find=id=>page.getByTestId("paid-"+id);
  const calls=[],symbolCalls=[],unexpected=[],errors=[];
  let unveilSymbols;const symbolPending=new Promise(resolve=>{unveilSymbols=resolve;});
  let finishResearch;
  const held=new Promise(resolve=>{finishResearch=resolve});
  const checkHeader=async (tab,header)=>{
    await tab.evaluate(()=>scrollTo(0,document.body.scrollHeight));
    await tab.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
    assert.ok(Math.abs((await header.boundingBox()).y)<2,"Header moved at "+width+"px");
    await tab.evaluate(()=>scrollTo(0,0));
  };
  let signedIn=false,images=[],unlocks=0,holdSave;
  page.on("pageerror",e=>errors.push(e.message));
  const capture=async stage=>{
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,stage);
    assert.equal(await page.locator('a[href*="/admin"]').count(),0);
    assert.doesNotMatch(await page.locator("body").innerText(),/\badmin\b|paid test|test allowance/i);
    if(process.env.LOGO_SCREENSHOTS)await page.screenshot({
      path:"/tmp/client-logo-"+stage+"-"+width+".jpg",type:"jpeg",quality:75,fullPage:true,animations:"disabled",
    });
  };
  try{
    await page.route("**/*",async route=>{
      const req=route.request(),url=new URL(req.url());
      if(req.url()===api&&req.method()==="GET"){
        if(!signedIn)return route.fulfill({status:401,json:{error:"sign_in_required",message:"Open your interview to continue."}});
        return route.fulfill({json:{project,ready:true,message:"",archiveScope}});
      }
      if(signedIn&&req.url()===api+"?archive=unlock"&&req.method()==="GET"){
        unlocks++;
        if(holdSave)await holdSave;
        return route.fulfill({json:{archiveScope,key}});
      }
      if(signedIn&&req.url()===api&&req.method()==="POST"){
        const request=req.postDataJSON();
        if(request.action==="symbolBrief"){
          assert.equal(request.confirmed,undefined);
          assert.equal(request.wordmark.title,"Drawn taut");
          assert.equal(request.wordmark.primary.form,"monogram");
          assert.ok(!JSON.stringify(request).includes("data:image/"));
          assert.equal(request.sourceRevision,project.sourceRevision);
          const input={brief:request.brief,wordmark:request.wordmark,topic:request.publicTopic,
            facts:[project.brief.positioning,project.brief.audience]};
          return route.fulfill({json:{input,ready:true,preview:"mock-preview"}});
        }
        if(request.action==="symbol"){
          symbolCalls.push(request);
          assert.equal(request.confirmed,true);
          assert.equal(request.preview,"mock-preview");
          assert.equal(request.wordmark.index,1);
          assert.equal(request.wordmark.version,0);
          await symbolPending;
          const directions=["Sewn together","Tension","The hinge"].map((title,i)=>({
            title,source:1,anchors:[project.brief.positioning,project.brief.audience],
            construction:"Tie both edges at the narrowest point.",distinction:"Check the gap at small sizes.",
            story:"The stitch pulls two halves of the edition together.",
            art:{paths:[["M12 12L88 45V55L12 88Z","M12 12L50 39L88 12V88L50 61L12 88Z","M12 12H88V45H12ZM20 55H80V88H20Z"][i]]}
          }));
          return route.fulfill({json:{study:{...study,directions}}});
        }
        calls.push(request);
        if(request.action==="research"){
          await held;
          return route.fulfill({json:{ticket:"fixture-ticket",study}});
        }
        if(request.action==="draw"&&images[request.index])
          return route.fulfill({json:{model:"fixture",image:images[request.index],costUSD:.05}});
      }
      if(url.origin===origin&&req.method()==="GET"&&!/^\/(?:api|admin)(?:\/|$)/.test(url.pathname))
        return route.continue();
      unexpected.push(req.method()+" "+url.pathname);
      return route.abort();
    });
    const [denied,response]=await Promise.all([
      page.waitForResponse(r=>r.url()===api&&r.request().method()==="GET"),page.goto(origin+"/logo"),
    ]);
    assert.equal(response.status(),200);
    assert.equal(denied.status(),401);
    await page.getByTestId("client-logo").locator("h1").waitFor();
    assert.equal(await page.getByRole("link",{name:/Start with Ava/}).getAttribute("href"),"/");
    assert.match(await page.locator("body").innerText(),/imprint/i);
    assert.equal(await find("consent").count(),0);
    assert.equal(await find("start").count(),0);
    assert.equal(await appearances("transition-logo"),0);
    await capture("intro");
    const naming=await browser.newPage({viewport:{width,height:width===828?737:width===320?640:width===390?844:900},serviceWorkers:"block"});
    try{
      await naming.route("**/*",route=>{
        const url=new URL(route.request().url());
        return url.origin===origin && !url.pathname.startsWith("/api/") && route.request().method()==="GET"?route.continue():route.abort();
      });
      await naming.goto(origin+"/naming-preview?screen=brief&industry=bakery&shot=1");
      await naming.getByTestId("naming-brief").waitFor({timeout:10000});
      assert.equal(await naming.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      if(process.env.LOGO_SCREENSHOTS)await naming.screenshot({path:"/tmp/client-logo-naming-"+width+".jpg",quality:80,type:"jpeg",animations:"disabled"});
      await checkHeader(naming,naming.getByTestId("naming-nav"));
      await naming.getByTestId("naming-mode-cultural").click();
      await naming.getByTestId("naming-language").waitFor();
      assert.equal(await naming.getByTestId("naming-start").isEnabled(),false);
    }finally{await naming.close();}
    images=await page.evaluate(({titles,square})=>titles.map((title,i)=>{
      const c=document.createElement("canvas");c.width=720;c.height=square?720:540;
      const ctx=c.getContext("2d");
      ctx.fillStyle="#f8f6ed";ctx.fillRect(0,0,c.width,c.height);
      ctx.textAlign="center";ctx.fillStyle="#24271d";
      ctx.font="20px sans-serif";ctx.fillText("0"+(i+1)+"  /  "+title,360,116);
      ctx.font=["bold 84px serif","italic 86px Georgia","63px sans-serif"][i];
      ctx.fillText(i===2?"F O L I O   P R E S S":"Folio Press",360,square?426:286,618);
      ctx.font="16px sans-serif";ctx.fillText("SYNTHETIC BROWSER FIXTURE",360,square?640:452);
      return c.toDataURL();
    }),{titles:study.directions.map(d=>d.title),square:width===828||width===1360});
    signedIn=true;
    const scope={subcategory:"Bookbinding",businessModel:"Bespoke",market:"London",job:"Bind one edition",price:"",
      balance:"balanced",audience:"Publishers",channels:"Direct",character:"Thoughtful",marksRequired:false,avoid:""};
    const round={mode:"open",language:"",run:"book-review",scope,evidence:["Business — Hand-bound books"],sources:[],
      plan:{groups:["The bindery"],insight:"One sheet",crossover:"",hero:{subject:"",title:"",emphasis:"",scenario:"",art:"",palette:"clay"}},
      saved:[0],ratings:{},ideas:[project.brief.name,"Fold","Margin","Leaf","Spread"].map(name=>({
        name,say:"FOH-lee-oh Press",meaning:"Folded paper",story:project.brief.meaning,why:"Hand binding",line:"",
        idea:"A folded sheet becomes the start of a book.",quote:"Who bound this edition for "+name+"?",risk:"",
      }))};
    let namingReads=0,finalistReady=false;
    await page.route(origin+"/api/sessions/current/ava/naming",route=>{
      assert.equal(route.request().method(),"GET");
      if(!finalistReady)return route.fulfill({json:{revision:1,canGenerate:true,fields:[],conflicts:[],suggested:scope,
        evidence:round.evidence,language:"",rounds:{},finalist:null,progress:null}});
      namingReads++;
      return route.fulfill({json:{revision:2,canGenerate:false,fields:[],conflicts:[],suggested:scope,evidence:round.evidence,
        language:"",rounds:{open:round},finalist:{mode:"open",index:0},progress:null}});
    });
    await page.route(origin+"/api/identity/workspace",route=>route.fulfill({json:{
      schema:"identity-customer-workspace/v1",logo:{present:false},approvals:{},typography:{present:false},colour:{present:false},
    }}));
    await setMotion();
    await page.goto(origin+"/naming");
    if(!reduced){
      const opening=page.getByTestId("transition-naming");
      await opening.waitFor();
      await opening.getByRole("button",{name:"Skip"}).click();
    }
    await page.getByTestId("naming-brief").waitFor();
    assert.equal(await appearances("transition-naming"),Number(!reduced));
    await page.reload();
    await page.getByTestId("naming-brief").waitFor();
    assert.equal(await appearances("transition-naming"),0);
    finalistReady=true;
    await page.goto(origin+"/naming");
    await page.getByTestId("naming-open-logo").waitFor();
    assert.equal(namingReads,1);
    assert.equal(await appearances("transition-naming"),0);
    assert.equal(await page.getByTestId("naming-complete").locator("h1").textContent(),project.brief.name);
    assert.equal(await page.getByTestId("naming-export").count(),1);
    assert.equal(((await page.locator("body").innerText()).match(/Congratulations/gi)||[]).length,1);
    const next=await page.getByTestId("naming-open-logo").boundingBox();
    assert.ok(next.y+next.height<=page.viewportSize().height,"Next step off screen at "+width);
    assert.ok(next.height<=60,"Logo button label wrapped at "+width);
    await capture("winner");
    await checkHeader(page,page.getByTestId("naming-nav"));
    const name=page.locator('input[name="name"]'),use=page.locator('input[name="use"]');
    await advance(page.getByTestId("naming-open-logo"),"transition-logo",use);
    await page.emulateMedia({reducedMotion:"no-preference"});
    await name.waitFor({state:"attached"});
    assert.equal(await name.inputValue(),project.brief.name);
    assert.equal(await name.evaluate(el=>el.readOnly),true);
    assert.equal(await use.inputValue(),"");
    assert.equal(await find("consent").isChecked(),false);
    assert.equal(await find("start").isEnabled(),false);
    await capture("brief");
    await checkHeader(page,page.locator(".imprint-brand-lockup").locator(".."));
    const symbol=page.getByTestId("client-mark-symbol");
    assert.match(await symbol.innerText(),/Logo \+ icon/);
    await symbol.click();
    assert.equal(await symbol.getAttribute("aria-pressed"),"true");
    assert.equal(await find("initials").count(),0);
    assert.equal(await page.getByText(/Choose a logo first\..*downloadable icon/).count(),1);
    await page.getByTestId("client-mark-monogram").click();
    assert.equal(await find("initials").inputValue(),"FP");
    const companion=width===828?"monogram":(width===1360||width===390)?"symbol":"none";
    await page.getByTestId("client-mark-"+companion).click();
    const placement="An imprint on the title page";
    await use.fill(placement);
    await find("consent").check();
    assert.equal(calls.length,0);
    await find("start").click();
    try{
      const animation=page.getByTestId("logo-fingerprint");
      await animation.waitFor();
      assert.ok((await page.getByTestId("logo-research").locator("h1").innerText()).includes(project.brief.name));
      await page.getByTestId("logo-stop-research").waitFor();
      const pause=page.getByTestId("logo-pause-motion");
      await pause.click();
      assert.equal(await animation.getAttribute("data-paused"),"true");
      await pause.click();
      await page.emulateMedia({reducedMotion:"reduce"});
      assert.equal(await pause.isVisible(),false);
      await capture("research");
      await page.emulateMedia({reducedMotion:"no-preference"});
    }finally{finishResearch();}
    await find("sketch").nth(2).waitFor();
    assert.equal(await page.getByTestId("logo-research").count(),0);
    await find("saved").first().waitFor();
    assert.deepEqual(calls.map(c=>c.action),["research","draw","draw","draw"]);
    assert.equal(calls[0].sourceRevision,project.sourceRevision);
    assert.equal(calls[0].brief.name,project.brief.name);
    assert.equal(calls[0].brief.use,placement);
    assert.equal(calls[0].brief.secondary,companion);
    assert.deepEqual(calls[0].designEvidence,project.designEvidence);
    assert.equal(calls[0].publicTopic,project.publicTopic);
    assert.deepEqual(calls.slice(1).map(c=>c.index),[0,1,2]);
    assert.ok(calls.slice(1).every(c=>c.ticket==="fixture-ticket"));
    for(const c of calls){
      assert.equal(c.confirmed,true);
      for(const field of ["enableForTest","project","sessionId","archiveScope","key","styleEvidence"])assert.ok(!(field in c),field);
    }
    for(const id of ["direction","sketch","choose"])assert.equal(await find(id).count(),3);
    for(const [i,d] of study.directions.entries()){
      assert.ok((await find("direction").nth(i).innerText()).includes(d.title));
      assert.equal(await find("sketch").nth(i).getAttribute("src"),images[i]);
    }
    await page.getByRole("button",{name:"Hide stories",exact:true}).click();
    assert.equal(await find("story").count(),0);
    await page.getByRole("button",{name:"64 px reverse",exact:true}).click();
    await page.getByRole("button",{name:"As drawn",exact:true}).click();
    await page.getByRole("button",{name:"Show stories",exact:true}).click();
    assert.ok((await find("direction").nth(1).innerText()).toLowerCase().includes("monogram"));
    assert.equal(await find("mark").count(),0);
    assert.equal(await page.getByTestId("client-mark").count(),0);
    const transition=page.getByTestId("logo-to-type");
    const typography=page.getByTestId("client-typography");
    const pairs=page.getByTestId("type-choice");
    const selected=page.getByTestId("type-selected");
    const continueType=page.getByTestId("continue-typography");
    await setMotion();
    // Every encrypted save needs its own unlock before the IndexedDB write.
    // A click alone must not send the client to the next stage.
    const beforePreview=unlocks;
    await find("choose").nth(1).click();
    assert.equal(await find("choose").nth(1).getAttribute("aria-pressed"),"true");
    assert.equal(await transition.count(),0);
    assert.equal(unlocks,beforePreview);
    await capture("wordmarks");
    let releaseSave;
    holdSave=new Promise(resolve=>{releaseSave=resolve});
    try{
      await Promise.all([
        page.waitForRequest(r=>r.method()==="GET"&&r.url()===api+"?archive=unlock"),
        page.getByTestId("use-wordmark").click(),
      ]);
      assert.equal(await transition.count(),0);
      assert.equal(await typography.count(),0);
      assert.equal(await find("sketch").count(),3);
    }finally{releaseSave();holdSave=undefined;}
    if(companion!=="none"){
      const studio=page.getByTestId("client-mark");
      await studio.waitFor();
      assert.equal(await typography.count(),0);
      assert.equal(await appearances("logo-to-type"),0);
      await capture("mark");
      if(companion==="symbol"){
        assert.equal(symbolCalls.length,0);
        await page.getByTestId("research-symbol").click();
        try{await page.getByTestId("mark-fingerprint").waitFor();}finally{unveilSymbols();}
        const symbols=page.getByTestId("symbol-option");
        await symbols.nth(2).waitFor();
        assert.equal(symbolCalls.length,1);
        await symbols.nth(1).click();
        assert.equal(await symbols.nth(1).getAttribute("aria-pressed"),"true");
        const downloads=await studio.getByRole("button",{name:/^(SVG|PNG|PDF|All files) ↓$/}).evaluateAll(buttons=>buttons.map(b=>b.getBoundingClientRect().top));
        assert.equal(downloads.length,4);
        assert.ok(Math.max(...downloads)-Math.min(...downloads)<2,"Symbol exports must fit on one line");
        await studio.getByRole("button",{name:/Reverse/}).click();
        assert.equal(await studio.getByRole("button",{name:/Reverse/}).getAttribute("aria-pressed"),"true");
        await capture("symbol");
      }
      const accept=page.getByTestId("select-mark");
      await accept.waitFor();
      assert.equal(await accept.isEnabled(),false);
      await page.getByTestId("mark-check").check();
      await accept.click();
      await page.getByTestId("mark-saved").waitFor();
      assert.equal(calls.length,4);
      await page.getByTestId("mark-to-type").click();
    }
    if(!reduced){
      await transition.waitFor();
      await page.waitForFunction(()=>{
        const letter=document.querySelector('[data-testid="logo-to-type"] svg g:last-child path:last-child');
        return letter && Number(getComputedStyle(letter).opacity)>.8;
      });
      if(process.env.LOGO_SCREENSHOTS)await page.screenshot({
        path:"/tmp/client-logo-type-animation-"+width+".jpg",type:"jpeg",quality:80,animations:"allow",
      });
    }
    await typography.waitFor();
    assert.equal(await appearances("logo-to-type"),Number(!reduced));
    assert.equal(await transition.isVisible(),false);
    for(const role of ["Primary","Supporting","Additional roles"])
      await typography.getByText(role,{exact:true}).first().waitFor();
    await pairs.nth(1).waitFor();
    assert.equal(await pairs.count(),3);
    await page.waitForFunction(()=>document.querySelectorAll('[data-testid="type-choice"]:enabled').length===3);
    assert.equal(await typography.getByText("Drawn taut · v1",{exact:true}).count(),1);
    assert.equal(await typography.locator("img").getAttribute("src"),images[1]);
    const catalogue=["Atkinson Hyperlegible","Bricolage Grotesque","DM Sans","Figtree","Fraunces",
      "IBM Plex Sans","IBM Plex Serif","Instrument Sans","Inter","Karla","Libre Franklin","Literata",
      "Lora","Manrope","Merriweather","Newsreader","Noto Sans","Noto Serif","Nunito Sans","Outfit",
      "Playfair Display","Plus Jakarta Sans","Recursive","Roboto","Source Sans 3","Source Serif 4",
      "Space Grotesk","Work Sans"];
    const loaded=await page.evaluate(async()=>{
      await document.fonts.ready;
      return Array.from(document.fonts).filter(f=>f.status==="loaded").map(f=>f.family.replace(/['"]/g,""));
    });
    const missing=catalogue.filter(name=>!loaded.includes(name));
    assert.ok(catalogue.length-missing.length>=26,"Missing Latin study fonts: "+missing.join(", "));
    for(const family of ["Nunito Sans","Figtree","Instrument Sans","Playfair Display","Libre Franklin","Source Sans 3"])
      assert.ok(loaded.includes(family),"Missing font "+family);
    assert.equal(await selected.isVisible(),false);
    await pairs.nth(1).click();
    assert.equal(await selected.isVisible(),false);
    await page.getByTestId("apply-type").click();
    await selected.waitFor();
    const confirmation=(await selected.innerText()).trim();
    assert.ok(confirmation.length>0);
    assert.ok((await typography.innerText()).includes("Each Folio Press edition starts at the bindery."));
    assert.doesNotMatch(await typography.innerText(),/clipped excer/);
    await checkHeader(page,page.locator(".imprint-brand-lockup").locator(".."));
    assert.equal(await pairs.nth(1).getAttribute("aria-pressed"),"true");
    const roles=await typography.locator("dl dd").evaluateAll(elements=>elements.map(el=>{
      const css=getComputedStyle(el);
      return {family:css.fontFamily.replace(/['"]/g,""),weight:css.fontWeight};
    }));
    assert.equal(roles.length,3);
    assert.deepEqual(roles.map(r=>r.weight),["700","400","400"]);
    assert.ok(roles.every(r=>r.family===roles[0].family && confirmation.includes(r.family)));
    await capture("typography");
    const palette=page.getByTestId("client-palette");
    const swatches=palette.getByTestId("palette-choice");
    const paletteSaved=palette.getByTestId("palette-selected");
    const review=page.getByTestId("identity-review");
    const confirmed=page.getByTestId("study-confirmed");
    await advance(page.getByTestId("continue-colour"),"transition-colour",palette);
    assert.equal(await swatches.count(),3);
    assert.equal(await paletteSaved.count(),0);
    await swatches.nth(1).click();
    assert.equal(await paletteSaved.isVisible(),false);
    await page.getByTestId("apply-palette").click();
    await paletteSaved.waitFor();
    assert.equal(await swatches.nth(1).getAttribute("aria-pressed"),"true");
    const colourChoice=(await paletteSaved.innerText()).trim();
    const colours=await palette.locator("code").allTextContents();
    assert.ok(colours.length>=2&&colours.every(c=>/^#[a-f0-9]{6}$/i.test(c)));
    await checkHeader(page,page.locator(".imprint-brand-lockup").locator(".."));
    await capture("palette");
    await advance(page.getByTestId("continue-review"),"transition-review",review);
    assert.equal(await confirmed.count(),0);
    await checkHeader(page,page.locator(".imprint-brand-lockup").locator(".."));
    await capture("identity");
    await page.getByTestId("confirm-study").click();
    await confirmed.waitFor();
    await page.getByTestId("review-back").click();
    await paletteSaved.waitFor();
    assert.equal((await paletteSaved.innerText()).trim(),colourChoice);
    assert.deepEqual(await palette.locator("code").allTextContents(),colours);
    await page.getByTestId("palette-back").click();
    await selected.waitFor();
    assert.equal((await selected.innerText()).trim(),confirmation);
    await page.getByTestId("type-back").click();
    await find("sketch").nth(2).waitFor();
    assert.equal(await find("choose").nth(1).getAttribute("aria-pressed"),"true");
    assert.equal(await typography.isVisible(),false);
    assert.equal(calls.length,4);
    await find("saved").first().waitFor();
    await capture("results");
    const [file]=await Promise.all([page.waitForEvent("download"),find("case-zip").first().click()]);
    const zip=readFileSync(await file.path());
    assert.ok(zip.includes("process.json")&&zip.includes(placement));
    const saved=exportedStudy(zip);
    assert.deepEqual(saved.study.directions.map(d=>d.strategy.form),["typographic-symbol","monogram","wordmark"]);
    assert.ok(zip.includes("Why this form"));
    assert.deepEqual(saved.choice,{index:1,version:0});
    for(const preference of [saved.typography,saved.palette,saved.review])
      assert.deepEqual(preference.logo,saved.choice);
    if(companion!=="none"){
      assert.deepEqual(Object.keys(saved.marks),["1"]);
      assert.equal(saved.core.index,1);
      const mark=saved.marks[1][saved.core.mark];
      assert.equal(mark.kind,companion);
      if(companion==="symbol"){
        assert.equal(mark.trace,undefined);
        assert.deepEqual(mark.origin,{logo:saved.choice,study:0,direction:1});
        assert.equal(saved.symbolStudies[0].directions.length,3);
        assert.equal(saved.symbolStudies[0].input.facts[0],project.brief.positioning);
        assert.ok(zip.includes("symbols/study-1/direction-3.svg"));
        assert.ok(!zip.includes("mock-preview"));
      }else{
        assert.deepEqual(mark.trace.logo,saved.choice);
        assert.equal(mark.trace.boxes.length,2);
        assert.equal(mark.art.paths.length,2);
        assert.equal(mark.art.paths[1].match(/M/g)?.length,2,"P must retain its enclosed counter");
      }
      assert.ok(zip.includes("core/mark/colour.svg")&&zip.includes("core/mark/colour.png")&&zip.includes("core/mark/colour.pdf"));
    }
    assert.equal(saved.typography.optics.sampled,width===828||width===1360,"Only the square sheet has a suitable logo crop.");
    assert.equal(saved.palette.typeAt,saved.typography.at);
    assert.equal(saved.review.typeAt,saved.typography.at);
    assert.equal(saved.review.paletteAt,saved.palette.at);
    assert.ok(colourChoice.includes(saved.palette.title));
    assert.deepEqual(saved.palette.roles.map(r=>r.hex),colours);
    assert.ok(!zip.includes("fixture-ticket")&&!zip.includes(key)&&!zip.includes(archiveScope));
    assert.doesNotMatch(zip.toString("latin1"),/imprint_admin|requestId|sessionId/);
    const before=unlocks;
    assert.ok(before>0);
    await page.goto(origin+"/logo");
    await find("open-case").first().click();
    assert.equal(await appearances("transition-logo"),0);
    await find("sketch").nth(2).waitFor();
    assert.ok(unlocks>before);
    assert.equal(await find("choose").nth(1).getAttribute("aria-pressed"),"true");
    assert.equal(await find("sketch").count(),3);
    assert.equal(await typography.isVisible(),false);
    if(companion==="symbol"){
      await page.getByTestId("open-mark").click();
      await page.getByTestId("mark-saved").waitFor();
      assert.equal(await page.getByTestId("research-symbol").count(),0);
      assert.equal(symbolCalls.length,1);
      await page.getByTestId("identity-nav-logos").click();
      await find("sketch").nth(2).waitFor();
    }
    await continueType.click();
    await typography.waitFor();
    await selected.waitFor();
    assert.equal((await selected.innerText()).trim(),confirmation);
    assert.equal(await pairs.nth(1).getAttribute("aria-pressed"),"true");
    await advance(page.getByTestId("continue-colour"),"transition-colour",palette,true);
    await paletteSaved.waitFor();
    assert.equal(await swatches.nth(1).getAttribute("aria-pressed"),"true");
    assert.equal((await paletteSaved.innerText()).trim(),colourChoice);
    assert.deepEqual(await palette.locator("code").allTextContents(),colours);
    await advance(page.getByTestId("continue-review"),"transition-review",review,true);
    await confirmed.waitFor();
    // Changing the colours and then choosing the original palette again
    // must not revive a review made against an earlier saved version.
    if(width===828){
      await page.getByTestId("review-back").click();
      await paletteSaved.waitFor();
      for(const index of [0,1]){
        await swatches.nth(index).click();
        await page.getByTestId("palette-impact").waitFor();
        await page.getByTestId("apply-palette").click();
        await paletteSaved.waitFor();
        await page.waitForFunction(i=>{
          const option=document.querySelectorAll('[data-testid="palette-choice"]')[i];
          return option?.getAttribute("aria-pressed")==="true"&&!option.disabled;
        },index);
      }
      assert.deepEqual(await palette.locator("code").allTextContents(),colours);
      await advance(page.getByTestId("continue-review"),"transition-review",review);
      await page.getByTestId("confirm-study").waitFor();
      assert.equal(await confirmed.count(),0,"Stale review was restored");
    }
    assert.equal(new URL(page.url()).pathname,"/logo");
    assert.equal(calls.length,4);
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
    assert.equal(symbolCalls.length,companion==="symbol"?1:0);
    console.log("Client logo journey passed at",width,"px including signed-out entry, three sketches, typography, colour, identity review, export and recovery.");
  }finally{await page.close();}
}

async function run(){
  const browser=await chromium.launch({headless:true});
  try{for(const width of [390,828,1360,320])await exercise(browser,width);}
  finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
