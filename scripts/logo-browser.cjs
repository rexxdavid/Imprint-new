// Isolated browser smoke test with fictional input. Never targets a customer project.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const fs = require("node:fs/promises");

async function run() {
  const browser = await chromium.launch({headless:true});
  try {
    for (const width of [390,1360]) {
      const page = await browser.newPage({viewport:{width,height:900},acceptDownloads:true});
      page.setDefaultTimeout(12000);
      const errors = [];
      const unexpected = [];
      page.on("pageerror", e=>errors.push(e.message));
      page.on("request", req=>{
        const url = new URL(req.url());
        if (url.pathname.startsWith("/api/") && url.pathname+url.search !== "/api/identity/logo?preview=1") unexpected.push(url.pathname);
      });
      const button = (name, scope=page) => scope.getByRole("button",{name,exact:true});
      const capture = async stage=>{
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,"horizontal overflow on "+stage);
        if (process.env.LOGO_SCREENSHOTS) await page.screenshot({path:"/tmp/logo-"+stage+"-"+width+".jpg",quality:57,type:"jpeg"});
      };
      await page.goto("http://127.0.0.1:3037/logo?mode=vector");
      await button("Try an example").waitFor();
      await capture("brief");
      await button("Try an example").click();
      if (width === 390) await page.locator("input[name=name]").fill("Àmì");
      const next = page.getByTestId("logo-continue");
      await next.click();
      await page.locator("input[name=personality]").waitFor();
      await next.click();
      await page.getByRole("checkbox").check();
      await next.click();
      const directions = page.getByTestId("logo-direction");
      const first=directions.first();
      await first.waitFor();
      assert.ok([2,3].includes(await directions.count()));
      await page.waitForFunction(()=>Array.from(document.images).every(i=>i.complete && i.naturalWidth>0));
      await capture("gallery");
      for (const mode of ["Black","Reversed","Colour"]) {
        await button(mode,first).click();
        assert.equal(await button(mode,first).getAttribute("aria-pressed"),"true");
      }
      const [download]=await Promise.all([page.waitForEvent("download"),first.getByRole("link").click()]);
      const svg = await fs.readFile(await download.path(),"utf8");
      assert.match(svg,/^<svg[^>]+>.*<path/);
      assert.doesNotMatch(svg,/<script|<image|<text/i);
      const before = await first.locator("img").getAttribute("src");
      await button("Refine",first).click();
      await first.locator('input[type="color"]').fill("#fafafa");
      await button("Apply changes",first).click();
      await page.getByText(/Updated\. Review the new drawing/).waitFor();
      assert.notEqual(await first.locator("img").getAttribute("src"),before);
      assert.equal(await first.locator("[data-mode]").getAttribute("data-mode"),"dark");
      await button("Select direction",first).click();
      await first.getByRole("checkbox").check();
      await button("Confirm test approval",first).click();
      await first.getByText("Test approval",{exact:true}).waitFor();
      await page.reload();
      await first.getByText("Test approval",{exact:true}).waitFor();
      await button("Clear test").click();
      await button("Clear this test").click();
      await button("Try an example").waitFor();
      assert.deepEqual(errors,[]);
      assert.deepEqual(unexpected,[]);
      console.log("Logo review passed at",width,"px including vector download, refinement, confirmation, reload and reset.");
      await page.close();
    }
  } finally { await browser.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
