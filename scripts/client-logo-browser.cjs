// Only the application shell and its static assets reach loopback. Every
// authenticated response is fictional. No cookies, model keys or paid calls.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {createHash}=require("node:crypto");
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
function logoStudy(width) {
  // Keep a full name for the test that traces the two initials locally.
  // All the other second directions are true standalone monograms.
  const trace=width===828;
  return {references:[{source:1,digest:"a".repeat(64),observation:"A slim spine leaves little room for ornament.",
    avoid:"Do not borrow the reference's folded bird."}],sources:[{title:"Bookbinding",url:"https://example.org/binding"}],
  findings:["A folded page forms the spine."],explored:3,costUSD:0.06,
  directions:[
    ["Turned corner","The first fold becomes the top of the F.","Lift the top corner of the F."],
    ["Drawn taut",trace?"A stitch tensions the name along its baseline.":"A stitch pulls the two initials together.",
      trace?"Pull the complete name onto a taut line.":"Join the F and P with a single loop."],
    ["Between leaves","The space between pages opens up the type.","Give the letters a wider gap."],
  ].map(([title,idea,construction],index)=>({title,idea,construction,source:1,
    strategy:{form:["typographic-symbol",trace?"wordmark":"monogram","wordmark"][index],
      presentation:index===2 || (index===1 && trace)?"name":"symbol",insight:"Keep the binding edge visible on a narrow spine.",
      technique:index===2?"negative-space":"direct",basis:project.designEvidence[0],feature:construction,
      why:"The signature stays legible along a narrow spine."},
    rationale:"The lettering echoes a hand-bound edition.",
    process:{source:"Sketch a folded sheet.",extraction:"Trace its edge.",application:construction}}))};
}

// The study ZIP uses stored entries. Check the actual current choices rather
// than matching strings in an older event, a sketch or the case narrative.
function exportedFiles(zip){
  const files=new Map();
  let offset=0;
  while(offset+30<=zip.length&&zip.readUInt32LE(offset)===0x04034b50){
    assert.equal(zip.readUInt16LE(offset+8),0);
    const size=zip.readUInt32LE(offset+18),nameLength=zip.readUInt16LE(offset+26);
    const data=offset+30+nameLength+zip.readUInt16LE(offset+28);
    const end=data+size;
    assert.ok(end<=zip.length);
    const name=zip.toString("utf8",offset+30,offset+30+nameLength);
    assert.ok(!files.has(name),"Repeated archive path "+name);
    files.set(name,zip.subarray(data,end));
    offset=end;
  }
  assert.ok(files.has("process.json"));
  return files;
}

async function exercise(browser,width){
  const study=logoStudy(width);
  const reuse=width===390, rejected=width===375;
  let icon;
  if(reuse)Object.assign(study.directions[1].strategy,{form:"combination",presentation:"lockup"});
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
      assert.equal(await screen.getByRole("button").count(),0);
      if(skip)await page.keyboard.press("Escape");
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
  async function checkOptionTabs(options){
    const count=await options.count();
    assert.ok(count>=2);
    assert.ok(await options.evaluateAll((tabs)=>tabs.every(tab=>{
      const panel=document.getElementById(tab.getAttribute("aria-controls"));
      const box=tab.getBoundingClientRect(),n=tab.querySelector("small");
      return tab.getAttribute("role")==="tab"&&panel?.getAttribute("role")==="tabpanel"&&
        box.width>=44&&box.height>=44&&box.x>=-1&&box.right<=window.innerWidth+1&&
        (!n||n.getBoundingClientRect().height<=Math.ceil(parseFloat(getComputedStyle(n).lineHeight))+1);
    })),"Tabs must fit, preserve the two-digit numbers and control a preview");
    const first=options.first(),last=options.last();
    await first.press("End");
    assert.equal(await last.getAttribute("aria-selected"),"true");
    await last.press("Home");
    assert.equal(await first.getAttribute("aria-selected"),"true");
  }
  let signedIn=false,images=[],saves=0,loads=0,holdSave;
  const studies=new Map(),studyApi=origin+"/api/identity/logo/studies";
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
      if(url.origin===origin&&url.pathname==="/api/identity/submission"&&req.method()==="GET"&&!url.search)
        return route.fulfill({json:{revision:0}});
      if(url.origin===origin&&url.pathname==="/api/studio"&&req.method()==="GET"&&!url.search)
        return route.fulfill({status:404,json:{error:"not_available"}});
      if(req.url()===api&&req.method()==="GET"){
        if(!signedIn)return route.fulfill({status:401,json:{error:"sign_in_required",message:"Open your interview to continue."}});
        return route.fulfill({json:{project,ready:true,message:"",archiveScope}});
      }
      if(signedIn&&req.url()===api+"?archive=unlock"&&req.method()==="GET"){
        return route.fulfill({json:{archiveScope,key}});
      }
      if(signedIn&&url.origin+url.pathname===studyApi){
        assert.equal(req.headers()["x-imprint-archive"],archiveScope);
        if(req.method()==="POST"){
          saves++;
          if(holdSave)await holdSave;
          const {record,expected}=req.postDataJSON();
          const {id,revision,brief:{name}}=record;
          assert.equal(expected,studies.get(id)?.record.revision??0);
          const saved={id,revision,name,updated:new Date().toISOString()};
          studies.set(id,{record,saved});
          return route.fulfill({json:{archiveScope,saved}});
        }
        const id=url.searchParams.get("id");
        if(id){
          loads++;
          return route.fulfill({json:{archiveScope,...studies.get(id)}});
        }
        return route.fulfill({json:{archiveScope,list:[...studies.values()].reverse().map(s=>s.saved)}});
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
        const art=images[request.index];
        if(request.action==="draw"&&art){
          assert.equal(request.ticket,"fixture-ticket");
          if(rejected&&request.index===0)return route.fulfill({json:{rough:art.rough,chosen:"neither",
            observation:"Both pairs are generic folds.",revision:"Start from the hand-sewn binding.",costUSD:.05}});
          return route.fulfill({json:{rough:art.rough,chosen:"left",observation:"The left outline holds its shape at small sizes.",
            revision:"Enlarge the white gap at the join.",costUSD:.05,continuation:"fixture-continuation-"+request.index}});
        }
        if(request.action==="develop"&&art){
          assert.equal(request.ticket,"fixture-continuation-"+request.index);
          const rework=request.index===0;
          return route.fulfill({json:{model:"fixture",image:art.master,costUSD:.06,verdict:rework?"rework":"ready",
            fidelity:"pass",creative:rework?"rework":"pass",critique:rework?"This fold could identify any printer.":"The ink holds together at spine size.",
            feature:"The fold has a clean, open edge."}});
        }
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
    const tabs=page.getByRole("group",{name:"How the IMPRINT example takes shape"});
    for(const name of ["Sketch","Construction","Mark"]){
      const button=tabs.getByRole("button",{name,exact:true});
      const box=await button.boundingBox();
      assert.ok(box&&box.width>=44&&box.height>=44,name+" target smaller than 44px at "+width+"px");
    }
    await tabs.getByRole("button",{name:"Mark",exact:true}).click();
    assert.equal(await tabs.getByRole("button",{name:"Mark",exact:true}).getAttribute("aria-pressed"),"true");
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
    // Supply two alternative roughs and a separately rendered ink mark.
    // No precomposed annotations or assets from a real client are used.
    images=await page.evaluate(directions=>directions.map(({strategy},i)=>{
      const c=document.createElement("canvas");c.width=c.height=1024;
      const ctx=c.getContext("2d");
      const white=()=>{ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);};
      const text=i===0?"F":strategy.presentation==="symbol"?"FP":i===2?"F O L I O  P R E S S":"Folio Press";
      function print(x,font,colour,maxWidth){
        ctx.fillStyle=colour;ctx.textAlign="center";ctx.textBaseline="middle";
        ctx.font=font;ctx.fillText(text,x,512,maxWidth);
      }
      white();
      const size=strategy.presentation==="symbol"?244:76;
      print(256,"italic "+size+"px Georgia","#555",440);
      print(768,"bold "+size+"px sans-serif","#777",433);
      const rough=c.toDataURL("image/png");
      white();
      const font=i===0?"bold 594px serif":i===2?"bold 90px sans-serif":
        strategy.presentation==="symbol"?"italic 430px Georgia":"italic 140px Georgia";
      if(strategy.presentation==="lockup"){
        for(const [radius,colour] of [[180,"#111"],[95,"#fff"]]){
          ctx.fillStyle=colour;ctx.beginPath();ctx.arc(512,340,radius,0,2*Math.PI);ctx.fill();
        }
        ctx.translate(0,256);
      }
      print(512,font,"#101010",888);
      return {rough,master:c.toDataURL("image/png")};
    }),study.directions);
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
      assert.equal(await opening.getByRole("button").count(),0);
      await page.keyboard.press("Escape");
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
    await advance(page.getByTestId("naming-open-logo"),"transition-logo",page.getByTestId("explore-logo-types"));
    await capture("brief-start");
    assert.equal(await find("consent").count(),0);
    await page.getByTestId("explore-logo-types").click();
    await page.getByTestId("logo-styles").waitFor();
    assert.equal(await page.getByRole("group",{name:"Logo types",exact:true}).getByRole("button").count(),9);
    assert.equal(calls.length,0);
    await capture("logo-styles");
    await page.getByRole("button",{name:/Review my choices/}).click();
    await page.getByRole("dialog",{name:"Before we draw"}).waitFor();
    await use.waitFor();
    await page.emulateMedia({reducedMotion:"no-preference"});
    await name.waitFor({state:"attached"});
    assert.equal(await name.inputValue(),project.brief.name);
    assert.equal(await name.evaluate(el=>el.readOnly),true);
    assert.equal(await use.inputValue(),"");
    assert.equal(await find("consent").isChecked(),false);
    assert.equal(await find("start").isEnabled(),false);
    await capture("brief");
    await checkHeader(page,page.getByTestId("identity-header"));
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
      assert.equal(await page.getByTestId("logo-pause-motion").count(),0);
      await page.emulateMedia({reducedMotion:"reduce"});
      assert.ok(await animation.locator("path").first().evaluate(node=>getComputedStyle(node).animationName==="none"));
      await capture("research");
      await page.emulateMedia({reducedMotion:"no-preference"});
    }finally{finishResearch();}
    if(rejected){
      await find("sketch").nth(1).waitFor({state:"attached"});
      await page.getByTestId("rough-rework").waitFor();
      assert.equal(await page.getByTestId("rough-rework-image").getAttribute("src"),images[0].rough);
      assert.equal(await find("choose").count(),3);
      assert.deepEqual(calls.map(c=>c.action),["research","draw","draw","develop","draw","develop"]);
      assert.equal(await page.getByTestId("use-wordmark").count(),0);
      await find("refine").first().waitFor();
      await find("choose").nth(1).click();
      await page.getByTestId("use-wordmark").waitFor();
      assert.equal(await page.getByTestId("use-wordmark").isEnabled(),false);
      assert.match(await page.getByTestId("review-count").innerText(),/2 of 3 logos ready/);
      assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
      console.log("Two finished logos cannot unlock selection while the third needs new sketches.");
      return;
    }
    await find("sketch").nth(2).waitFor({state:"attached"});
    assert.equal(await page.getByTestId("logo-research").count(),0);
    await find("saved").first().waitFor();
    assert.deepEqual(calls.map(c=>c.action),["research","draw","develop","draw","develop","draw","develop"]);
    assert.equal(calls[0].visualConsent,true);
    assert.equal(calls[0].sourceRevision,project.sourceRevision);
    assert.equal(calls[0].brief.name,project.brief.name);
    assert.equal(calls[0].brief.use,placement);
    assert.equal(calls[0].brief.secondary,companion);
    assert.deepEqual(calls[0].designEvidence,project.designEvidence);
    assert.equal(calls[0].publicTopic,project.publicTopic);
    assert.deepEqual(calls.slice(1).map(c=>c.index),[0,0,1,1,2,2]);
    assert.ok(calls.slice(1).every(c=>c.ticket===(c.action==="draw"?"fixture-ticket":"fixture-continuation-"+c.index)));
    for(const c of calls){
      assert.equal(c.confirmed,true);
      for(const field of ["enableForTest","project","sessionId","archiveScope","key","styleEvidence"])assert.ok(!(field in c),field);
    }
    for(const id of ["direction","sketch","choose"])assert.equal(await find(id).count(),3);
    await checkOptionTabs(find("choose"));
    const sheets=[];
    for(const [i,d] of study.directions.entries()){
      assert.ok((await find("choose").nth(i).getAttribute("aria-label")).includes(d.title));
      const sheet=await find("sketch").nth(i).evaluate(async image=>{
        await image.decode();
        return {src:image.src,width:image.naturalWidth,height:image.naturalHeight};
      });
      assert.deepEqual([sheet.width,sheet.height],[1536,1536]);
      assert.ok(sheet.src.startsWith("data:image/png;base64,")&&sheet.src!==images[i].master&&sheet.src!==images[i].rough);
      sheets.push(sheet.src);
    }
    const evidence=page.getByTestId("visual-evidence").first();
    const researchPanel=page.getByText("Research and sources",{exact:true}).first();
    const collapsed=!await evidence.isVisible();
    if(collapsed)await researchPanel.click();
    await evidence.waitFor();
    assert.ok((await page.locator("body").innerText()).includes(study.references[0].observation));
    if(collapsed)await researchPanel.click();

    await find("choose").first().click();
    assert.doesNotMatch(await page.locator("body").innerText(),/Needs refinement|This fold could identify any printer|Independent AI critique/i);
    assert.equal(await page.getByTestId("use-wordmark").isEnabled(),true);
    await page.getByTestId("inspect-ink").click();
    await page.getByTestId("ink-master").waitFor();
    assert.equal(await page.getByTestId("ink-master").getAttribute("src"),images[0].master);
    await page.keyboard.press("Escape");
    await page.getByRole("button",{name:"Hide stories",exact:true}).click();
    assert.equal(await find("story").count(),0);
    await page.getByRole("button",{name:"64 px reverse",exact:true}).click();
    const proofs=page.locator('canvas[aria-label*="reduced to 64 pixels"]');
    await proofs.nth(2).waitFor({state:"attached"});
    for(let i=0;i<3;i++){
      await find("choose").nth(i).click();
      await proofs.nth(i).waitFor();
      assert.equal(await find("choose").nth(i).getAttribute("aria-selected"),"true");
    }
    assert.equal(await proofs.count(),3);
    assert.ok(await proofs.evaluateAll(canvases=>canvases.every(c=>{
      const rgba=c.getContext("2d").getImageData(0,0,64,64).data;
      return c.width===64 && c.height===64 && rgba.some((v,i)=>i%4===0&&v<145);
    })));
    await page.getByRole("group",{name:"Preview size and contrast"}).getByRole("button",{name:"Logo",exact:true}).click();
    await page.getByRole("button",{name:"Show stories",exact:true}).click();
    assert.ok((await find("choose").nth(1).getAttribute("aria-label")).toLowerCase().includes(reuse?"combination":width===828?"wordmark":"monogram"));
    assert.equal(await find("mark").count(),0);
    assert.equal(await page.getByTestId("client-mark").count(),0);
    const transition=page.getByTestId("logo-to-type");
    const typography=page.getByTestId("client-typography");
    const pairs=page.getByTestId("type-choice");
    const selected=page.getByTestId("type-selected");
    const continueType=page.getByTestId("continue-typography");
    await setMotion();
    // Each save must receive its server receipt before advancing.
    // A click alone must not send the client to the next stage.
    const beforePreview=saves;
    await find("choose").nth(1).click();
    assert.equal(await find("choose").nth(1).getAttribute("aria-selected"),"true");
    assert.equal(await transition.count(),0);
    assert.equal(saves,beforePreview);
    assert.equal(await page.getByTestId("critique-rework").count(),0);
    await capture("wordmarks");
    const [sheetFile]=await Promise.all([
      page.waitForEvent("download"),find("download").nth(1).click(),
    ]);
    assert.equal(sheetFile.suggestedFilename(),"Folio-Press-sketch-02-v1.png");
    assert.ok(readFileSync(await sheetFile.path()).equals(Buffer.from(sheets[1].split(",")[1],"base64")));
    let releaseSave;
    holdSave=new Promise(resolve=>{releaseSave=resolve});
    try{
      await Promise.all([
        page.waitForRequest(r=>r.method()==="POST"&&r.url()===studyApi),
        page.getByTestId("use-wordmark").click(),
      ]);
      assert.equal(await transition.count(),0);
      assert.equal(await typography.count(),0);
      assert.equal(await find("sketch").count(),3);
    }finally{releaseSave();holdSave=undefined;}
    const receipt=page.getByTestId("logo-confirmed");
    await receipt.waitFor();
    assert.match(await receipt.innerText(),/Drawn taut/);
    assert.equal(await receipt.locator("img").getAttribute("src"),images[1].master);
    assert.equal(await transition.count(),0);
    await receipt.getByTestId("logo-confirmed-next").click();
    if(companion!=="none"){
      const studio=page.getByTestId("client-mark");
      await studio.waitFor();
      assert.equal(await typography.count(),0);
      assert.equal(await appearances("logo-to-type"),0);
      await capture("mark");
      if(reuse){
        const original=page.getByTestId("component-original");
        await original.waitFor();
        await page.getByTestId("component-trace").waitFor();
        assert.equal(await page.getByTestId("component-source").getAttribute("src"),images[1].master);
        icon=await original.getAttribute("src");
        assert.notEqual(icon,images[1].master);
        assert.equal(await original.evaluate(img=>img.naturalWidth>=360&&img.naturalHeight<550),true);
        const [file]=await Promise.all([page.waitForEvent("download"),page.getByTestId("component-download").click()]);
        assert.ok(readFileSync(await file.path()).equals(Buffer.from(icon.split(",")[1],"base64")));
        assert.equal(symbolCalls.length,0);
        await capture("icon");
      }else if(companion==="symbol"){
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
      assert.equal(calls.length,7);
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
    for(const role of ["Headlines","Body text"])
      await typography.getByText(role,{exact:true}).first().waitFor();
    await typography.locator("summary").filter({hasText:"What informed this pairing?"}).click();
    await typography.getByText("Additional roles",{exact:true}).waitFor();
    await pairs.nth(1).waitFor();
    assert.equal(await pairs.count(),3);
    await page.waitForFunction(()=>document.querySelectorAll('[data-testid="type-choice"]:enabled').length===3);
    assert.equal(await typography.getByText("Drawn taut · v1",{exact:true}).count(),1);
    assert.ok(await typography.locator("img").getAttribute("src")===images[1].master,"Typography lost the selected master.");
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
    await checkOptionTabs(pairs);
    await pairs.nth(1).click();
    assert.equal(await selected.isVisible(),false);
    assert.equal(await pairs.nth(1).getAttribute("aria-selected"),"true");
    const roles=await typography.locator("dl dd").evaluateAll(elements=>elements.map(el=>{
      const css=getComputedStyle(el);
      return {family:css.fontFamily.replace(/['"]/g,""),weight:css.fontWeight};
    }));
    assert.equal(roles.length,3);
    assert.deepEqual(roles.map(r=>r.weight),["700","400","400"]);
    await page.getByTestId("apply-type").click();
    await selected.waitFor();
    const confirmation=(await selected.innerText()).trim();
    assert.ok(confirmation.length>0);
    assert.ok((await typography.innerText()).includes("Each Folio Press edition starts at the bindery."));
    assert.doesNotMatch(await typography.innerText(),/clipped excer/);
    await checkHeader(page,page.getByTestId("identity-header"));
    assert.equal(await selected.getAttribute("data-choice-index"),"1");
    assert.ok(roles.every(r=>r.family===roles[0].family && confirmation.includes(r.family)));
    await capture("typography");
    const palette=page.getByTestId("client-palette");
    const swatches=palette.getByTestId("palette-choice");
    const paletteSaved=palette.getByTestId("palette-selected");
    const review=page.getByTestId("identity-review");
    const confirmed=page.getByTestId("study-confirmed");
    const checkReview=async saved=>{
      const next=review.getByTestId("next-stage");
      assert.equal(await review.locator('a[download],a[href^="blob:"],a[href^="data:"]').count(),0);
      assert.doesNotMatch(await review.innerText(),/\bzip\b|download study/i);
      assert.equal(await review.getByRole("button",{name:/download|export/i}).count(),0);
      assert.equal(await review.getByTestId("confirm-study").count(),Number(!saved));
      assert.equal(await next.count(),Number(saved));
      if(saved){
        assert.ok(await next.getByRole("heading",{name:"Core elements",exact:true}).isVisible());
        assert.match(await next.innerText(),/next stage after full identity approval/i);
        assert.equal(await next.locator("a,button,[role=button],[role=link]").count(),0);
        assert.ok(await next.evaluate(el=>el.getBoundingClientRect().right<=window.innerWidth+1));
      }
    };
    const treatment=page.getByTestId("client-logo-colour");
    const proofColour=page.getByTestId("logo-colour-proof");
    const colourSaved=page.getByTestId("logo-colour-selected");
    const enterColour=(skip=false)=>advance(page.getByTestId("continue-logo-colour"),"transition-logo-colour",treatment,skip);
    const production=page.getByTestId("client-production");
    const checkedProof=production.getByTestId("production-selected");
    const waitForProof=()=>production.locator('[data-ready="true"]').waitFor();
    const enterProduction=async(saved=false,changed=false)=>{
      const ink=await proofColour.getAttribute("data-ink");
      await advance(page.getByTestId("continue-production"),"transition-production",production,saved);
      await waitForProof();
      await production.getByTestId("production-locked").waitFor();
      assert.equal(await production.locator('a[download],a[href^="blob:"],a[href^="data:"]').count(),0);
      assert.equal(await production.getByRole("button",{name:/download|export/i}).count(),0);
      assert.equal(await production.getByRole("link",{name:/download|export/i}).count(),0);
      const original=production.getByTestId("production-original");
      const vector=production.getByTestId("production-vector");
      // Both previews must have actual ink in the saved colour as well as clear pixels.
      for(const canvas of [original,vector]){
        await canvas.waitFor();
        const pixels=await canvas.evaluate(c=>{
          const data=c.getContext("2d").getImageData(0,0,c.width,c.height).data;
          let clear=false,colour;
          for(let i=0;i<data.length;i+=4){
            if(data[i+3]===0)clear=true;
            if(data[i+3]===255&&!colour)colour="#"+[...data.slice(i,i+3)].map(v=>v.toString(16).padStart(2,"0")).join("");
            if(clear&&colour)break;
          }
          return {clear,colour};
        });
        assert.deepEqual(pixels,{clear:true,colour:ink.toLowerCase()});
      }
      assert.equal(await vector.getAttribute("data-ink"),ink);
      const icons=production.getByTestId("production-favicon");
      assert.deepEqual(await icons.evaluateAll(list=>list.map(c=>{
        const data=c.getContext("2d").getImageData(0,0,c.width,c.height).data;
        return [c.width,c.height,c.clientWidth,c.clientHeight,data.some((v,i)=>i%4===3&&v>0)];
      })),[16,32,48].map(n=>[n,n,n,n,true]));
      const checker=production.getByTestId("production-transparent");
      await checker.click();
      assert.equal(await checker.getAttribute("aria-pressed"),"true");
      assert.match(await vector.evaluate(c=>getComputedStyle(c.closest('[data-transparent]')).backgroundImage),/gradient/);
      await checker.click();
      assert.equal(await checker.getAttribute("aria-pressed"),"false");
      const save=production.getByTestId("apply-production");
      const check=production.getByTestId("production-check");
      if(!saved){
        assert.equal(await checkedProof.count(),0,"Changed artwork must be checked again");
        assert.equal(await check.isChecked(),false);
        assert.equal(await save.isEnabled(),false);
        assert.equal(await production.getByTestId("continue-review").count(),0);
        if(!changed){
          await checkHeader(page,page.getByTestId("identity-header"));
          await capture("production");
          const inks=production.getByTestId("production-colour");
          for(const which of ["Black","White"]){
            const swatch=inks.filter({hasText:which});
            if(await swatch.count()){
              await swatch.first().click();
              await waitForProof();
              assert.equal((await vector.getAttribute("data-ink")).toLowerCase(),which==="Black"?"#000000":"#ffffff");
            }
          }
          await inks.first().click();
          await waitForProof();
          const designs=production.getByTestId("production-design");
          if(companion!=="none"){
            await designs.nth(1).click();
            await waitForProof();
            assert.equal(await designs.nth(1).getAttribute("aria-pressed"),"true");
            await capture("production-mark");
            await designs.first().click();
            await waitForProof();
          }
        }
        await check.check();
        await save.click();
      }
      await checkedProof.waitFor();
      assert.equal(await check.count(),0);
      assert.equal(await save.count(),0);
    };
    const backToTreatment=async()=>{
      await page.getByTestId("review-back").click();
      await checkedProof.waitFor();
      await page.getByTestId("production-back").click();
      await colourSaved.waitFor();
    };
    await advance(page.getByTestId("continue-colour"),"transition-colour",palette);
    assert.equal(await swatches.count(),3);
    assert.equal(await paletteSaved.count(),0);
    await checkOptionTabs(swatches);
    await swatches.nth(1).click();
    assert.equal(await paletteSaved.isVisible(),false);
    await page.getByTestId("apply-palette").click();
    await paletteSaved.waitFor();
    assert.equal(await swatches.nth(1).getAttribute("aria-selected"),"true");
    const colourChoice=(await paletteSaved.innerText()).trim();
    const colours=await palette.locator("code").allTextContents();
    assert.ok(colours.length>=2&&colours.every(c=>/^#[a-f0-9]{6}$/i.test(c)));
    await checkHeader(page,page.getByTestId("identity-header"));
    await capture("palette");
    await enterColour();
    assert.equal(await colourSaved.count(),0);
    await checkOptionTabs(page.getByTestId("logo-colour-choice"));
    await page.getByTestId("logo-colour-choice").nth(1).click();
    const selectedInk=await proofColour.getAttribute("data-ink");
    assert.equal(selectedInk,colours[0]);
    assert.equal(await proofColour.getAttribute("data-paper"),colours[1]);
    await treatment.getByText("Colour details and downloads",{exact:true}).click();
    const [logoPng]=await Promise.all([page.waitForEvent("download"),page.getByTestId("download-logo-colour").click()]);
    assert.ok(logoPng.suggestedFilename().endsWith(".png"));
    assert.equal(await page.getByTestId("download-mark-colour").count(),Number(companion!=="none"));
    const proofPixel=await proofColour.locator("canvas").first().evaluate(canvas=>{
      const p=canvas.getContext("2d").getImageData(0,0,canvas.width,canvas.height).data;
      for(let i=0;i<p.length;i+=4)if(p[i+3]===255)return "#"+[...p.slice(i,i+3)].map(v=>v.toString(16).padStart(2,"0")).join("");
    });
    assert.equal(proofPixel,selectedInk.toLowerCase());
    await page.getByTestId("apply-logo-colour").click();
    await colourSaved.waitFor();
    await checkHeader(page,page.getByTestId("identity-header"));
    await capture("logo-colour");
    await enterProduction();
    await advance(page.getByTestId("continue-review"),"transition-review",review);
    assert.equal(await confirmed.count(),0);
    await checkReview(false);
    await checkHeader(page,page.getByTestId("identity-header"));
    assert.equal(await page.getByTestId("review-logo-colour").getAttribute("data-ink"),selectedInk);
    await capture("identity");
    await page.getByTestId("confirm-study").click();
    await confirmed.waitFor();
    await checkReview(true);
    await capture("identity-confirmed");
    await backToTreatment();
    await page.getByTestId("logo-colour-back").click();
    await paletteSaved.waitFor();
    assert.equal((await paletteSaved.innerText()).trim(),colourChoice);
    assert.deepEqual(await palette.locator("code").allTextContents(),colours);
    await page.getByTestId("palette-back").click();
    await selected.waitFor();
    assert.equal((await selected.innerText()).trim(),confirmation);
    await page.getByTestId("type-back").click();
    await find("sketch").nth(2).waitFor({state:"attached"});
    assert.equal(await find("choose").nth(1).getAttribute("aria-selected"),"true");
    assert.equal(await typography.isVisible(),false);
    assert.equal(calls.length,7);
    await find("saved").first().waitFor();
    await capture("results");
    const [file]=await Promise.all([page.waitForEvent("download"),find("case-zip").first().click()]);
    const zip=readFileSync(await file.path());
    assert.ok(zip.includes("process.json")&&zip.includes(placement));
    const files=exportedFiles(zip);
    const saved=JSON.parse(files.get("process.json").toString("utf8"));
    assert.ok(!files.get("process.json").includes("data:image/"),"Study manifest must link to original files.");
    assert.ok(!zip.includes("fixture-continuation-"));
    assert.deepEqual(saved.study.references,study.references);
    assert.deepEqual(saved.study.directions.map(d=>d.strategy.form),["typographic-symbol",reuse?"combination":width===828?"wordmark":"monogram","wordmark"]);
    assert.deepEqual(saved.study.directions.map(d=>d.strategy.presentation),["symbol",reuse?"lockup":width===828?"name":"symbol","name"]);
    assert.deepEqual(Object.keys(saved.drafts??{}),[]);
    function checkAsset(meta,path,src){
      assert.equal(meta.original,path);
      const data=files.get(path);
      assert.ok(data&&data.equals(Buffer.from(src.split(",")[1],"base64")),path+" must preserve the exact image.");
      assert.equal(meta.sha256,createHash("sha256").update(data).digest("hex"));
    }
    for(let i=0;i<3;i++){
      const sketch=saved.book[i][0],dev=sketch.development;
      assert.equal(dev.chosen,"left");
      assert.equal(dev.verdict,i===0?"rework":"ready");
      assert.match(dev.revision,/white gap/);
      assert.ok(dev.feature&&dev.critique&&dev.observation&&dev.reviewedAt);
      assert.ok(sketch.crop.y>=744&&sketch.crop.y+sketch.crop.height<=1300,"Crop contains non-artwork");
      const stem="logo-"+(i+1)+"-v1";
      checkAsset(sketch,"sketches/"+stem+".png",sheets[i]);
      checkAsset(dev.rough,"development/"+stem+"-roughs.png",images[i].rough);
      checkAsset(dev.master,"development/"+stem+"-ink.png",images[i].master);
    }
    assert.ok(zip.includes("Why this form"));
    assert.deepEqual(saved.choice,{index:1,version:0});
    for(const preference of [saved.typography,saved.palette,saved.review])
      assert.deepEqual(preference.logo,saved.choice);
    if(companion!=="none"){
      assert.deepEqual(Object.keys(saved.marks),["1"]);
      assert.equal(saved.core.index,1);
      const proof=saved.book[1][0].proofs.find(p=>p.markVersion===saved.core.mark+1);
      assert.equal(proof.file,"proofs/logo-2-v1-mark-"+(saved.core.mark+1)+".png");
      assert.equal(proof.sha256,createHash("sha256").update(files.get(proof.file)).digest("hex"));
      const mark=saved.marks[1][saved.core.mark];
      assert.equal(mark.kind,companion);
      if(reuse){
        assert.deepEqual(mark.component.logo,saved.choice);
        assert.equal(mark.component.source,"master");
        checkAsset(mark.component,"marks/logo-2-v1-source.png",icon);
        assert.ok(files.get("core/mark/source.png").equals(files.get(mark.component.original)));
        assert.equal(JSON.parse(files.get("core/manifest.json")).component.sha256,mark.component.sha256);
        assert.equal(saved.symbolStudies?.length??0,0);
        assert.equal(await page.locator('[data-testid="identity-specimen"] svg[aria-label="Selected symbol"]').count(),0);
      }else if(companion==="symbol"){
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
    assert.equal(saved.typography.optics.sampled,true,"Use the actual ink crop at every screen width.");
    assert.equal(saved.palette.typeAt,saved.typography.at);
    assert.equal(saved.production.delivery,"locked");
    assert.equal(saved.production.iconFrom,companion==="none"?"logo":"mark");
    assert.equal(saved.review.productionDigest,saved.production.digest);
    assert.equal(saved.production.colourAt,saved.logoColour.at);
    assert.ok(saved.production.comparisons.every(c=>c.score>=.86));
    assert.ok(![...files.keys()].some(p=>/^production\/|^delivery\/|favicon|\.eps$/.test(p)));
    assert.equal(saved.review.typeAt,saved.typography.at);
    assert.equal(saved.review.paletteAt,saved.palette.at);
    assert.equal(saved.review.logoColourAt,saved.logoColour.at);
    assert.equal(saved.logoColour.ink,selectedInk);
    assert.ok(files.get("colour/logo.png").equals(readFileSync(await logoPng.path())));
    assert.equal(files.has("colour/mark.png"),companion!=="none");
    assert.ok(colourChoice.includes(saved.palette.title));
    assert.deepEqual(saved.palette.roles.map(r=>r.hex),colours);
    assert.ok(!zip.includes("fixture-ticket")&&!zip.includes(key)&&!zip.includes(archiveScope));
    assert.doesNotMatch(zip.toString("latin1"),/imprint_admin|requestId|sessionId/);
    const before=loads;
    assert.ok(saves>0);
    await page.goto(origin+"/logo");
    await find("open-case").first().click();
    assert.equal(await appearances("transition-logo"),0);
    await find("sketch").nth(2).waitFor({state:"attached"});
    assert.ok(loads>before);
    for(let i=0;i<3;i++)assert.ok(await find("sketch").nth(i).getAttribute("src")===sheets[i],"Recovered a different sheet.");
    assert.equal(await find("choose").nth(1).getAttribute("aria-selected"),"true");
    assert.equal(await find("sketch").count(),3);
    assert.equal(await typography.isVisible(),false);
    if(companion==="symbol"){
      await page.getByTestId("open-mark").click();
      await page.getByTestId("mark-saved").waitFor();
      assert.equal(await page.getByTestId("research-symbol").count(),0);
      assert.equal(symbolCalls.length,reuse?0:1);
      if(reuse)assert.equal(await page.getByTestId("component-original").getAttribute("src"),icon);
      await page.getByTestId("identity-nav-logos").click();
      await find("sketch").nth(2).waitFor({state:"attached"});
    }
    await continueType.click();
    await typography.waitFor();
    await selected.waitFor();
    assert.equal((await selected.innerText()).trim(),confirmation);
    assert.equal(await selected.getAttribute("data-choice-index"),"1");
    await advance(page.getByTestId("continue-colour"),"transition-colour",palette,true);
    await paletteSaved.waitFor();
    assert.equal(await swatches.nth(1).getAttribute("aria-selected"),"true");
    assert.equal((await paletteSaved.innerText()).trim(),colourChoice);
    assert.deepEqual(await palette.locator("code").allTextContents(),colours);
    await enterColour(true);
    await colourSaved.waitFor();
    assert.equal(await proofColour.getAttribute("data-ink"),selectedInk);
    await enterProduction(true);
    await advance(page.getByTestId("continue-review"),"transition-review",review,true);
    await confirmed.waitFor();
    await checkReview(true);
    // Changing the colours and then choosing the original palette again
    // must not revive a review made against an earlier saved version.
    if(width===828){
      await backToTreatment();
      await page.getByTestId("logo-colour-back").click();
      await paletteSaved.waitFor();
      for(const index of [0,1]){
        await swatches.nth(index).click();
        await page.getByTestId("palette-impact").waitFor();
        await page.getByTestId("apply-palette").click();
        await paletteSaved.waitFor();
        await page.waitForFunction(i=>{
          const option=document.querySelectorAll('[data-testid="palette-choice"]')[i];
          return option?.getAttribute("aria-selected")==="true"&&!option.disabled;
        },index);
      }
      assert.deepEqual(await palette.locator("code").allTextContents(),colours);
      await enterColour(true);
      assert.equal(await colourSaved.count(),0);
      await page.getByTestId("apply-logo-colour").click();
      await colourSaved.waitFor();
      await enterProduction(false,true);
      await advance(page.getByTestId("continue-review"),"transition-review",review);
      await page.getByTestId("confirm-study").waitFor();
      assert.equal(await confirmed.count(),0,"Stale review was restored");
      await checkReview(false);
    }
    assert.equal(new URL(page.url()).pathname,"/logo");
    assert.equal(calls.length,7);
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
    assert.equal(symbolCalls.length,!reuse&&companion==="symbol"?1:0);
    console.log("Client logo journey passed at",width,"px including signed-out entry, visual research, three rough and ink studies, independent critique, typography, colour, production previews, identity review, export and recovery.");
  }finally{await page.close();}
}

async function signedOutAdmin(browser){
  const page=await browser.newPage({serviceWorkers:"block"});
  const requests=[];
  try{
    await page.route("**/*",route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin)return route.abort();
      if(url.pathname.startsWith("/api/admin/")){
        requests.push(url.pathname);
        return route.fulfill({status:401,json:{error:"Sign in required."}});
      }
      return route.request().method()==="GET"?route.continue():route.abort();
    });
    await page.goto(origin+"/admin");
    // Exercise the hydrated form without submitting any credentials.
    await page.getByLabel("Studio key").fill("synthetic");
    await page.locator("form button:enabled").waitFor();
    assert.deepEqual(requests,[],"Signed-out visitors should not request private workspace data");
  }finally{await page.close();}
}

async function run(){
  const browser=await chromium.launch({headless:true});
  try{
    await signedOutAdmin(browser);
    for(const width of [390,828,1360,320,375])await exercise(browser,width);
  }
  finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
