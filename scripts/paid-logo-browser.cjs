// Loopback only. Exercise the real signed-out boundary, then use browser
// fixtures to test the paid journey without any credentials or provider.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const assert=require("node:assert/strict");
const root="http://127.0.0.1:3037";
const path="/api/identity/logo/test";
const sample={authorized:true,ready:true,message:"",remainingCents:500,studyCents:16,sketchCents:35,model:"test image model"};
const directions=[
  {title:"Tension",source:1,idea:"The thread pulls two pages together as the book is sewn.",
    construction:"Pull a join into the gutter.",rationale:"The joining stroke shows how Folio Press binds every copy by hand.",
    notes:{origin:"Hand sewing",revision:"Open up the counter",meaning:"The loop is a stitch",test:"Try it on cloth"}},
  {title:"Outset",source:1,idea:"A single folded sheet gives a folio its name.",
    construction:"Cut a diagonal into the arm of the F.",rationale:"The notch recalls the first fold of an edition.",
    notes:{origin:"One folded sheet",revision:"Shorten the lower arm",meaning:"The cut marks the fold",test:"Check the linen impression"}},
  {title:"Interval",source:1,idea:"A pause between photographs leaves space to look again.",
    construction:"Space the counters along a measured baseline.",rationale:"The gap mirrors how a photographer sequences a book.",
    notes:{origin:"Facing photographs",revision:"Widen the gap",meaning:"White space gives a pause",test:"Print at title page size"}},
];
async function run(){
  const browser=await chromium.launch({headless:true});
  try {
    for(const width of [390,1360]){
      const page=await browser.newPage({viewport:{width,height:900}});
      page.setDefaultTimeout(12500);
      const find=name=>page.getByTestId("paid-"+name);
      const fits=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
      const errors=[];page.on("pageerror",e=>errors.push(e.message));
      const response=await page.goto(root+"/logo");
      assert.equal(response.status(),200);
      await page.getByRole("link",{name:/Sign in at/}).waitFor();
      assert.equal(await find("start").isEnabled(),false);
      if(process.env.LOGO_SCREENSHOTS)await page.screenshot({path:"/tmp/logo-access-"+width+".jpg",quality:58,type:"jpeg"});
      await fits();
      const denied=await page.request.post(root+path,{headers:{"sec-fetch-site":"same-origin"},data:{confirmed:true,enableForTest:true}});
      assert.equal(denied.status(),401);
      const requests=[];
      let incomplete=false,hold;
      const message="Could not prepare three distinct logos.";
      await page.route(root+path+"?example=fold-study",route=>route.fulfill({path:"scripts/fixtures/folio-fold-study.jpg",contentType:"image/jpeg"}));
      const images=await page.evaluate(()=>[1,2,3].map(i=>{
        const c=document.createElement("canvas");
        c.width=200;c.height=200;
        const ctx=c.getContext("2d");
        ctx.fillStyle="#f4f1e8";
        ctx.fillRect(0,0,200,200);
        ctx.fillStyle="#272b25";
        ctx.font="italic 48px Georgia";
        ctx.fillText("0"+i,75,108);
        ctx.font="10px system-ui";
        ctx.fillText("TEST FIXTURE",68,135);
        return c.toDataURL();
      }));
      await page.route(root+path,async route=>{
        if(route.request().method()==="GET")return route.fulfill({json:sample});
        const obj=route.request().postDataJSON();
        assert.ok(obj.confirmed&&obj.enableForTest);
        requests.push(obj);
        if(obj.action==="research"){
          const choices=incomplete?directions.slice(0,2):directions;
          const study={sources:[{title:"London binding",url:"https://example.org"}],findings:["Hand bound."],
            costUSD:.0762,explored:choices.length,directions:choices};
          return route.fulfill({json:{study,remainingCents:492,...(incomplete?{message}:{ticket:"synthetic-ticket"})}});
        }
        if(hold && obj.index===0)await hold;
        return route.fulfill({json:{model:sample.model,costUSD:.05,image:images[obj.index],remainingCents:490-5*requests.length}});
      });
      async function reset(){
        await page.getByRole("button",{name:"Return to the brief"}).click();
        await page.getByRole("button",{name:"Clear results"}).click();
        await find("consent").check();
      }
      async function download(){
        const [file]=await Promise.all([page.waitForEvent("download"),find("save-study").click()]);
        const copy=require("node:fs").readFileSync(await file.path(),"utf8");
        assert.match(copy,/0\.0762/);
        assert.doesNotMatch(copy,/synthetic-ticket|requestId|imprint_admin|data:image|access_token|api[_ -]?key/i);
        for(const d of incomplete?directions.slice(0,2):directions){
          for(const text of [d.title,d.idea,d.rationale])assert.ok(copy.includes(text),text);
        }
        return copy;
      }
      await find("check").click();
      await page.getByText("Admin test enabled").first().waitFor();
      await find("preview").click();
      const preview=page.getByRole("dialog",{name:"Folio Press fold study"});
      await preview.locator("img").evaluate(img=>img.decode());
      assert.equal(await preview.locator("img").evaluate(img=>img.naturalWidth>1000),true);
      assert.equal(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
      await preview.getByRole("button",{name:/Close/}).click();
      await find("example").click();
      assert.equal(requests.length,0);
      assert.equal(await find("start").isEnabled(),false);
      await find("consent").check();
      await find("start").click();
      await find("sketch").nth(2).waitFor();
      if(process.env.LOGO_SCREENSHOTS){
        await find("direction").first().evaluate(el=>el.scrollIntoView({block:"start"}));
        await page.screenshot({path:"/tmp/logo-trio-"+width+".jpg",quality:65,type:"jpeg"});
      }
      assert.deepEqual(requests.map(x=>x.action),["research","draw","draw","draw"]);
      assert.equal(requests[0].brief.name,"Folio Press");
      assert.deepEqual(requests.slice(1).map(x=>x.index),[0,1,2]);
      assert.ok(requests.slice(1).every(x=>x.ticket==="synthetic-ticket"));
      for(const id of ["direction","sketch","download","story","choose"])assert.equal(await find(id).count(),3,id);
      for(const [i,d] of directions.entries()){
        const card=find("direction").nth(i);
        assert.equal(await card.getByRole("heading",{name:d.title,exact:true}).isVisible(),true);
        const story=card.getByTestId("paid-story");
        assert.equal(await story.isVisible(),true);
        const words=await story.innerText();
        assert.ok(words.includes(d.idea)&&words.includes(d.rationale),words);
        assert.equal(await card.getByTestId("paid-sketch").getAttribute("src"),images[i]);
      }
      const cards=await find("direction").evaluateAll(els=>els.map(el=>el.getBoundingClientRect().toJSON()));
      for(const [i,card] of cards.entries()){
        assert.ok(card.width>0&&card.left>=0&&card.right<=width+1);
        if(!i)continue;
        if(width===1360){
          assert.ok(card.left>=cards[i-1].right-1&&Math.abs(card.top-cards[0].top)<=1);
          assert.ok(Math.abs(card.width-cards[0].width)<=1);
        }else assert.ok(card.top>=cards[i-1].bottom-1);
      }
      await fits();
      const selected=()=>find("choose").evaluateAll(els=>els.map(el=>el.getAttribute("aria-pressed")));
      assert.deepEqual(await selected(),["false","false","false"]);
      await find("choose").nth(1).click();
      assert.deepEqual(await selected(),["false","true","false"]);
      await find("choose").first().click();
      assert.deepEqual(await selected(),["true","false","false"]);
      assert.match(await download(),/(?:chosen|selected).*Tension/i);
      assert.equal(requests.length,4);
      await find("notes").first().locator("summary").click();
      await page.getByText("The loop is a stitch").first().waitFor();
      await find("refine").first().click();
      await page.getByRole("button",{name:"Feels generic"}).click();
      assert.match(await find("direction").first().locator("textarea").inputValue(),/interchangeable/);
      assert.equal(requests.length,4);
      await find("direction").first().locator("textarea").fill("Open up the counter");
      await fits();
      await find("submit-refine").click();
      await find("direction").first().getByTestId("paid-refine").waitFor();
      assert.equal(requests[4].action,"refine");
      assert.equal(requests[4].index,0);
      assert.equal(requests[4].feedback,"Open up the counter");
      assert.equal(requests.length,5);
      // Redrawing must never silently replace the chosen version.
      assert.match(await download(),/Selected logo 01 · Tension · v1/);
      assert.deepEqual(await selected(),["false","false","false"]);
      await find("choose").first().click();
      assert.match(await download(),/Selected logo 01 · Tension · v2/);
      assert.equal(requests.length,5);

      // Hold the first reply until the owner stops the series. The in-flight
      // drawing may finish, but there must be no requests for the rest.
      await reset();
      let release;
      hold=new Promise(resolve=>{release=resolve});
      const drawing=page.waitForRequest(req=>req.url()===root+path&&req.method()==="POST"&&req.postDataJSON().action==="draw");
      await find("start").click();
      await drawing;
      try{await page.getByRole("button",{name:"Stop after this request"}).click();}
      finally{release();}
      await find("sketch").first().waitFor();
      assert.equal(await find("sketch").count(),1);
      assert.deepEqual(requests.slice(5).map(x=>x.action),["research","draw"]);
      assert.equal(requests[6].index,0);

      await reset();
      incomplete=true;
      await find("start").click();
      await page.getByText(message,{exact:false}).first().waitFor();
      assert.equal(await find("draw").count(),0);
      assert.equal(await find("sketch").count(),0);
      assert.doesNotMatch(await download(),/Interval/);
      assert.deepEqual(requests.slice(7).map(x=>x.action),["research"]);
      assert.equal(new Set(requests.map(x=>x.requestId)).size,requests.length);
      assert.deepEqual(errors,[]);
      await fits();
      console.log("Owner test at",width,"passed with anonymous denial, three equal options, stories, owner selection, one redraw, stop and incomplete research.");
      await page.close();
    }
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
