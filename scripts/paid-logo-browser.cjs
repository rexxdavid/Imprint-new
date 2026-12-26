// Loopback only. Exercise the real signed-out boundary, then use browser
// fixtures to test the paid journey without any credentials or provider.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const assert=require("node:assert/strict");
const root="http://127.0.0.1:3037";
const path="/api/identity/logo/test";
const sample={authorized:true,ready:true,message:"",remainingCents:500,studyCents:26,sketchCents:35,model:"test image model"};
const first={notes:{origin:"Twice folded",revision:"Open up the counter",meaning:"The loop is a stitch",test:"Try it on cloth"},title:"Tension",idea:"Pinch the two counters.",construction:"Pull a join into the gutter.",rationale:"A tiny seam on a book."};
async function run(){
  const browser=await chromium.launch({headless:true});
  try {
    for(const width of [390,1360]){
      const page=await browser.newPage({viewport:{width,height:900}});
      page.setDefaultTimeout(12500);
      const find=name=>page.getByTestId("paid-"+name);
      const errors=[];page.on("pageerror",e=>errors.push(e.message));
      const response=await page.goto(root+"/logo");
      assert.equal(response.status(),200);
      await page.getByRole("link",{name:/Sign in at/}).waitFor();
      assert.equal(await find("start").isEnabled(),false);
      if(process.env.LOGO_SCREENSHOTS)await page.screenshot({path:"/tmp/logo-access-"+width+".jpg",quality:58,type:"jpeg"});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
      const denied=await page.request.post(root+path,{headers:{"sec-fetch-site":"same-origin"},data:{confirmed:true,enableForTest:true}});
      assert.equal(denied.status(),401);
      const requests=[];
      let count=2;
      await page.route(root+path+"?example=fold-study",route=>route.fulfill({path:"scripts/fixtures/folio-fold-study.jpg",contentType:"image/jpeg"}));
      const png=await page.evaluate(()=>{const c=document.createElement("canvas");c.width=200;c.height=200;return c.toDataURL()});
      await page.route(root+path,async route=>{
        if(route.request().method()==="GET")return route.fulfill({json:sample});
        const obj=route.request().postDataJSON();
        assert.ok(obj.confirmed&&obj.enableForTest);
        requests.push(obj);
        const directions=[first,{...first,title:"Outset"}].slice(0,count);
        const review=Array.from({length:12},(_,i)=>({
          title:directions[i]?.title || "Trial "+i,idea:"A binding",construction:"A loop",source:1,score:i<count?9:6,
          outcome:i<count?"shortlisted":"score",rationale:"Test the loop on cloth.",
        }));
        const json=obj.action==="research"?{ticket:count?"synthetic-ticket":undefined,study:{sources:[{title:"London binding",url:"https://example.org"}],findings:["Hand bound."],costUSD:.0762,explored:12,review,directions},remainingCents:492}
          :{model:sample.model,costUSD:.05,image:png,remainingCents:490-5*requests.length};
        return route.fulfill({json});
      });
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
      await find("consent").check();
      await find("start").click();
      await find("sketch").nth(1).waitFor();
      assert.deepEqual(requests.map(x=>x.action),["research","draw","draw"]);
      assert.equal(requests[0].brief.name,"Folio Press");
      assert.deepEqual(requests.slice(1).map(x=>x.index),[0,1]);
      assert.equal(await find("download").count(),2);
      await find("notes").first().locator("summary").click();
      await page.getByText("The loop is a stitch").first().waitFor();
      await find("refine").first().click();
      await page.getByRole("button",{name:"Feels generic"}).click();
      assert.match(await find("direction").first().locator("textarea").inputValue(),/interchangeable/);
      assert.equal(requests.length,3);
      await find("direction").first().locator("textarea").fill("Open up the counter");
      await find("submit-refine").click();
      await find("refine").first().waitFor();
      assert.equal(requests[3].action,"refine");
      assert.equal(new Set(requests.map(x=>x.requestId)).size,4);
      for(count of [0,1]){
        await page.getByRole("button",{name:"Return to the brief"}).click();
        await page.getByRole("button",{name:"Clear results"}).click();
        await find("consent").check();
        const before=requests.length;
        await find("start").click();
        const review=find("review");
        await review.getByText(count?"One direction is ready to draw.":"Research complete. No direction is ready to draw.").waitFor();
        await review.getByText("Review all 12 ideas").click();
        await review.getByText("Trial 11",{exact:true}).waitFor();
        assert.equal(await find("draw").count(),count);
        const [file]=await Promise.all([page.waitForEvent("download"),find("save-study").click()]);
        const copy=require("node:fs").readFileSync(await file.path(),"utf8");
        assert.match(copy,/Trial 11/);
        assert.match(copy,/0\.0762/);
        assert.doesNotMatch(copy,/synthetic-ticket|requestId|imprint_admin/);
        assert.deepEqual(requests.slice(before).map(x=>x.action),["research"]);
        if(count){
          await find("draw").click();
          await find("sketch").first().waitFor();
          assert.deepEqual(requests.slice(before).map(x=>x.action),["research","draw"]);
        }
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
      }
      console.log("Verified zero and one shortlisted idea at",width,"with no automatic image requests or repeated research.");
      assert.deepEqual(errors,[]);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
      console.log("Owner test at",width,"passed with real anonymous denial, simulated research, two sketches and one targeted redraw.");
      await page.close();
    }
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
