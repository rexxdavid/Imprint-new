// Exercise the customer Naming component with real saved plan shapes.
// Change both the project and the finalist, then remove the scene entirely.
const assert=require("node:assert/strict");
const {buildSync}=require("esbuild");
require("tsx/cjs");
const {previewView}=require("../src/lib/naming-preview-fixtures.ts");
const output=buildSync({stdin:{contents:[
  'import {createRoot} from "react-dom/client";',
  'import NamingStudio from "./components/naming/NamingStudio";',
  'import "./app/globals.css";',
  'const root=createRoot(document.getElementById("app"));',
  'window.show=({key,initial,result})=>root.render(<NamingStudio endpoint={key} initial={initial} previewResult={result} onClose={()=>{}}/>);'
].join("\n"),loader:"tsx",resolveDir:process.cwd()},bundle:true,jsx:"automatic",write:false,outfile:"app.js",
  define:{"process.env.NODE_ENV":'"production"'},loader:{".woff2":"dataurl",".woff":"dataurl"}});
const get=ext=>output.outputFiles.find(f=>f.path.endsWith(ext)).text;
async function check(browser,width,height,reducedMotion){
  const page=await browser.newPage({viewport:{width,height},reducedMotion});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(9000);
  try{
    await page.route("**/*",route=>route.abort());
    await page.setContent('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><div id="app"></div>');
    await page.addStyleTag({content:get(".css")});
    await page.addScriptTag({content:get(".js")});
    const show=payload=>page.evaluate(payload=>window.show(payload),payload);
    const scene=page.locator('[data-print-target] svg[data-illustration="scene"]');
    const result=previewView("coffee","review");
    const initial=previewView("coffee","research");
    initial.progress.step=initial.progress.total-1;
    await show({key:"research",initial,result});
    await page.getByTestId("naming-research").waitFor({state:"attached"});
    await scene.waitFor({state:"attached"});
    const studio=page.getByTestId("naming-studio");
    if(reducedMotion!=="reduce"){
      assert.equal(await studio.getAttribute("data-motion"),"revealing");
      const ms=await page.getByTestId("naming-fingerprint").evaluate(node=>node.getAnimations()[0]?.effect?.getTiming().duration);
      assert.equal(ms,1680);
    }
    await page.locator('[data-testid="naming-studio"][data-motion="idle"]').waitFor({state:"attached"});
    assert.ok(await page.getByTestId("naming-fingerprint").evaluate(node=>node.hidden));
    const signature=()=>scene.evaluate(svg=>svg.innerHTML);
    const first=await signature();
    assert.ok(first.length>100);
    assert.equal(await page.locator('[data-testid="naming-review"] [data-print-target]').count(),1);
    const replay=page.getByTestId("naming-replay-reveal");
    if(reducedMotion==="reduce")assert.equal(await replay.isVisible(),false);
    else{
      await replay.click();
      await page.getByTestId("naming-replay").waitFor();
      await page.locator('[data-testid="naming-studio"][data-motion="revealing"]').waitFor();
      await page.locator('[data-testid="naming-studio"][data-motion="idle"]').waitFor();
      assert.equal(await signature(),first);
    }
    const names=page.getByTestId("naming-complete");
    // A visible result can still be covered or inherit pointer-events:none.
    // Use real clicks to go from the list to a different name and approve it.
    async function choose(index){
      const review=page.getByTestId("naming-review");
      const name=result.rounds.open.ideas[index].name;
      await review.getByTestId("naming-idea-"+index).click();
      if(width>760)await review.getByRole("button",{name:/Read the full story/}).click();
      assert.equal(await review.locator("h1 bdi").textContent(),name);
      // Both the headline and the detailed review offer confirmation.
      // Select the unique action belonging to the opened idea.
      await review.getByTestId("naming-choose-"+index).click();
      assert.equal(await page.locator("#naming-confirm-title bdi").textContent(),name);
      await page.getByTestId("naming-confirm").click();
      await names.waitFor();
      assert.equal(await names.locator("h1 bdi").textContent(),name);
      assert.equal(await names.locator('span[dir="auto"]').textContent(),name);
    }
    await choose(1);
    assert.equal(await signature(),first);
    async function finalist(project,index,key,missing=false){
      const view=previewView(project,"finalist");
      const round=view.rounds[view.finalist.mode];
      assert.ok(round.ideas[index],`Missing ${project} finalist ${index} in ${round.ideas.length} ideas`);
      view.finalist.index=index;
      const name=round.ideas[index].name;
      if(missing)round.plan.illustration={...round.plan.illustration,plan:null,fallback:true};
      await show({key,initial:view});
      await names.locator("h1 bdi").filter({hasText:name}).waitFor({state:"attached"});
      assert.equal(await names.locator("h1 bdi").textContent(),name);
      assert.equal(await names.locator('span[dir="auto"]').textContent(),name);
      assert.equal(await scene.count(),missing?0:1);
      if(!missing)return signature();
    }
    assert.equal(await finalist("coffee",6,"coffee"),first);
    // The current preview has two groups of five. Exercise the last idea too.
    const last=result.rounds.open.ideas.length-1;
    assert.ok(last>6,"The second winner must differ from the first");
    assert.equal(await finalist("coffee",last,"new-winner"),first);
    assert.notEqual(await finalist("bakery",3,"another-project"),first);
    await finalist("yoruba",8,"no-plan",true);
    const fallback=previewView("coffee","review");
    fallback.rounds.open.plan.illustration=null;
    await show({key:"no-scene",initial:fallback});
    await page.locator('[data-testid="naming-review"] mark[data-print-target]').waitFor({state:"attached"});
    await choose(3);
    assert.equal(await scene.count(),0);
    console.log("Post-reveal name selection and confirmation passed",width,reducedMotion);
    assert.deepEqual(errors,[]);
    console.log("Naming illustration, changed finalist, ticket and words-only fallback verified",width,reducedMotion);
  }finally{await page.close();}
}
module.exports=async browser=>Promise.all([[1366,800,"no-preference"],[1366,768,"no-preference"],[390,844,"no-preference"],[320,640,"reduce"]]
  .map(args=>check(browser,...args)));
