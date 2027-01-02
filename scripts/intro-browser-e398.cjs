// Real UI in a built Next application; mocked synthetic API only, no live users/providers.
const assert = require('node:assert/strict');
const { mkdirSync, writeFileSync } = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE);
assert.equal(process.env.IMPRINT_ACCEPTANCE_SYNTHETIC, '1');
const base = 'http://127.0.0.1:3000';
const report = { scope: 'Built client UI in Chromium with synthetic mocked API; not live interview acceptance', checks: [], screenshots: [], passed: false };
const assets = ['name','logo','colours','typography','guidelines','photos','website','social'].map((key, i) => ({ key, label: ['Brand name','Logo or symbol','Brand colours','Typography','Brand guidelines','Product photographs','Website','Social media accounts'][i], exists: false, approved: false, disposition: null, detail: '' }));
const prompt = { phase: 'question', questionId: 1, subKey: '', chapter: 'Your business', lead: '', ask: 'What does your business do?', hint: '', steps: [], guide: null, choices: null, input: 'text', aside: '', playIntro: false };
function fresh(mode='write') { return { id: 'e398-synthetic', phase:'status', mode, followupEnabled:false, semanticAvailable:false, semanticConsent:false, respondentName:'', respondentEmail:'', identity:'', scope:'', creativeFreedom:'', progress:{done:0,total:20}, brandStatus:{startingFromScratch:false,assets:structuredClone(assets)}, route:{steps:[],note:''}, history:[], prompt:null, suggestions:[], linkLabel:'E398 synthetic', files:[] }; }
(async () => {
  let browser, page;
  const errors = [];
  try {
    mkdirSync('evidence', { recursive: true });
    browser = await chromium.launch({ headless: true });
    async function context(options={}) {
      const c=await browser.newContext({ viewport:{width:1365,height:900}, ...options });
      await c.route('**/*', route => new URL(route.request().url()).origin===base ? route.continue() : route.abort());
      c.on('page', p => p.on('pageerror', e => errors.push(e.message)));
      return c;
    }
    async function shot(name) { if(!name.startsWith('01-')&&!name.startsWith('02-'))await page.waitForTimeout(400);await page.screenshot({path:'evidence/'+name,fullPage:false});report.screenshots.push(name); }
    function check(name) { report.checks.push(name); }
    async function noOverflow() { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth+2), false, 'horizontal overflow'); }
    const c=await context({recordVideo:{dir:'/tmp/imprint-e398-video',size:{width:1365,height:900}}}); page=await c.newPage(); page.setDefaultTimeout(12000);
    let posts=0;
    await page.route('**/api/**', route => { posts++;return route.fulfill({status:500,json:{error:'Unexpected API request before choosing mode'}}); });
    await page.goto(base, {waitUntil:'domcontentloaded'});
    await page.locator('[data-intro-phase="intro"]').waitFor();
    assert.equal(await page.getByRole('button',{name:/^Start using IMPRINT/}).count(),0,'CTA is inert during the intro');
    await shot('01-fullscreen-introduction.png');
    assert.ok(await page.locator('.imprint-intro-veil').evaluate(el => el.getBoundingClientRect().height >= innerHeight-1));
    await page.locator('[data-intro-phase="dissolving"]').waitFor();
    await page.waitForTimeout(280);
    await shot('02-bubble-transition.png');
    assert.equal(await page.locator('.finger .trace').count(),9);
    assert.ok(await page.locator('.imOrbit canvas').isVisible());
    await page.getByRole('button',{name:/^Start using IMPRINT/}).waitFor({state:'visible'});
    check('The fingerprint animation docks the wordmark, then exposes Start using IMPRINT');
    await shot('03-get-started.png');
    await page.getByRole('button',{name:/^Start using IMPRINT/}).press('Enter');
    await page.getByRole('heading',{name:'Brand discovery.'}).waitFor();
    assert.equal(await page.locator('#brand-discovery-title').evaluate(el=>el===document.activeElement),true);
    assert.equal(await page.locator('.client-stage').innerText(),'01 / Brand discovery');
    assert.equal(posts,0,'Start using IMPRINT must not create an interview');
    check('Start using IMPRINT opens Step 1, focuses its heading and makes no session/API request');
    await shot('04-brand-discovery-desktop.png');
    await page.setViewportSize({width:1280,height:720});
    await page.getByText('How your answers are used',{exact:true}).click();
    await page.evaluate(()=>scrollTo(0,0));
    const before=await page.locator('.client-entry-hero').boundingBox();
    const formBefore=await page.locator('.client-welcome-form').boundingBox();
    await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
    await page.waitForTimeout(100);
    const after=await page.locator('.client-entry-hero').boundingBox();
    const formAfter=await page.locator('.client-welcome-form').boundingBox();
    assert.equal(await page.locator('.client-entry-hero').evaluate(el=>getComputedStyle(el).position),'fixed');
    assert.ok(Math.abs(before.y-after.y)<1,'Left panel must not move on scroll');
    assert.ok(formAfter.y < formBefore.y-10,'Right content must scroll independently of the left panel');
    check('Desktop left brand panel stays at the same viewport position while right-hand content scrolls');
    await shot('05-fixed-panel-scrolled.png');
    await page.getByPlaceholder('Your name',{exact:true}).fill('E398 synthetic name');
    await page.getByRole('button',{name:'← Back to welcome',exact:true}).click();
    await page.getByRole('button',{name:/^Start using IMPRINT/}).waitFor();
    assert.equal(await page.locator('.imprint-intro-veil').count(),0);
    await page.getByRole('button',{name:/^Start using IMPRINT/}).click();
    assert.equal(await page.getByPlaceholder('Your name',{exact:true}).inputValue(),'E398 synthetic name');
    check('Back to welcome and Start using IMPRINT preserve entered details without replaying the introduction');
    for(const [width,height] of [[390,844],[320,568],[844,390]]) {
      await page.setViewportSize({width,height});await page.evaluate(()=>scrollTo(0,0));await noOverflow();
      if(width<=800)assert.equal((await page.locator('.client-hero-title').innerText()).replace(/\s+/g,' ').trim(),'Make your mark.');
      if(width===390)await shot('06-brand-discovery-phone.png');
    }
    check('Discovery screen fits 390px/320px mobile and 844px landscape viewports without horizontal overflow');
    const motionVideo=page.video();await c.close();
    if(motionVideo)await motionVideo.saveAs('evidence/entry-motion.webm');

    const reduced=await context({reducedMotion:'reduce',viewport:{width:390,height:844}});
    page=await reduced.newPage();await page.goto(base,{waitUntil:'networkidle'});
    assert.equal(await page.locator('.imprint-intro-veil').count(),0);await noOverflow();
    await shot('07-get-started-phone.png');
    check('Reduced-motion preference skips the entire opening sequence and exposes the CTA');
    await reduced.close();

    const skipped=await context();page=await skipped.newPage();await page.goto(base,{waitUntil:'domcontentloaded'});
    await page.locator('.imOrbit canvas[width]').waitFor();
    assert.equal(await page.locator('#introRoot .introHead button, .imprint-intro-veil button').count(), 0);
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:/^Start using IMPRINT/}).waitFor();
    assert.equal(await page.locator('.imprint-intro-veil').count(),0);
    check('Keyboard Escape skips the intro and moves focus to Start using IMPRINT');await skipped.close();

    const blocked=await context();await blocked.addInitScript(()=>{Object.defineProperty(window,'sessionStorage',{get(){throw new Error('Storage unavailable');}})});
    page=await blocked.newPage();await page.goto(base,{waitUntil:'networkidle'});
    await page.getByRole('button',{name:/^Start using IMPRINT/}).waitFor();await page.getByRole('button',{name:/^Start using IMPRINT/}).click();
    await page.getByRole('heading',{name:'Brand discovery.'}).waitFor();
    check('Blocked animation storage cannot prevent entering discovery');await blocked.close();

    const returning=await context();const invite='e398demo';
    await returning.addInitScript(({invite,base})=>{ if(location.origin===base) localStorage.setItem('imprint-discovery-v146:invite:'+invite,JSON.stringify({token:'synthetic-resume',linkCode:invite})); },{invite,base});
    page=await returning.newPage();let resumed=0,creates=0;
    await page.route('**/api/**',async route=>{
      const req=route.request();
      if(req.method()==='GET'&&new URL(req.url()).pathname==='/api/sessions/current'){
        resumed++;assert.equal(req.headers().authorization,'Bearer synthetic-resume');
        const view=fresh();view.phase='question';view.prompt=prompt;
        return route.fulfill({json:{view}});
      }
      creates++;return route.fulfill({status:500,json:{error:'Unexpected request'}});
    });
    await page.goto(base+'/i/'+invite,{waitUntil:'networkidle'});
    await page.getByRole('button',{name:/Resume saved interview/}).waitFor();
    assert.equal(await page.locator('.imprint-intro-veil').count(),0);assert.equal(resumed,0);
    assert.equal(await page.getByRole('button',{name:/Write with Ava/}).count(),0);
    await page.getByRole('button',{name:/Resume saved interview/}).click();
    await page.getByRole('heading',{name:prompt.ask,exact:true}).waitFor();
    assert.equal(resumed,1);assert.equal(creates,0);
    check('Matching saved invitation bypasses intro, keeps explicit Resume and never creates a duplicate session');
    await returning.close();

    const freshContext=await context({reducedMotion:'reduce'});page=await freshContext.newPage();
    let view=fresh(), createCount=0;const sent=[];
    await page.route('**/api/**',async route=>{
      const req=route.request(),path=new URL(req.url()).pathname,body=req.postDataJSON();
      if(req.method()==='POST'&&path==='/api/sessions'){
        createCount++;sent.push(body);await new Promise(r=>setTimeout(r,200));view=fresh(body.mode);
        return route.fulfill({json:{token:'synthetic-new',view}});
      }
      if(path==='/api/sessions/current/status'){
        view.brandStatus=body.status;if(body.continue){view.phase='question';view.prompt=prompt;}
        return route.fulfill({json:{view}});
      }
      return route.fulfill({status:500,json:{error:'Unexpected synthetic path'}});
    });
    await page.goto(base+'/i/e398fresh',{waitUntil:'networkidle'});
    await page.getByRole('button',{name:/^Start using IMPRINT/}).click();
    await page.getByPlaceholder('Your name',{exact:true}).fill('Synthetic UI');
    await page.getByPlaceholder('you@example.com').fill('ui@example.invalid');
    assert.equal(createCount,0);
    await page.getByRole('button',{name:/Write with Ava/}).evaluate(button=>{button.click();button.click();});
    await page.getByRole('button',{name:"I'm starting from scratch",exact:true}).waitFor();
    assert.equal(createCount,1);assert.deepEqual(sent[0],{name:'Synthetic UI',email:'ui@example.invalid',mode:'write',linkCode:'e398fresh'});
    await page.getByRole('button',{name:"I'm starting from scratch",exact:true}).click();
    await page.getByRole('button',{name:/^Continue/}).click();
    await page.getByRole('heading',{name:prompt.ask,exact:true}).waitFor();
    check('Fresh invitation creates one session only on mode choice and continues through assets to question 1');
    await freshContext.close();

    // Repeat the intro at phone dimensions and switch motion preference mid-animation.
    const switched=await context({viewport:{width:320,height:568}});page=await switched.newPage();
    await page.goto(base,{waitUntil:'domcontentloaded'});await noOverflow();
    await page.emulateMedia({reducedMotion:'reduce'});await page.getByRole('button',{name:/^Start using IMPRINT/}).waitFor();
    assert.equal(await page.locator('.imprint-intro-veil').count(),0);
    check('Phone intro fits 320px and responds immediately when reduced motion is enabled');await switched.close();
    assert.deepEqual(errors,[],'No uncaught browser errors');check('No uncaught browser errors across all tested entry and resume paths');
    report.passed=true;
  } catch (e) {
    report.error=String(e?.stack||e);process.exitCode=1;
    if(page&&!page.isClosed())await page.screenshot({path:'evidence/ui-failure.png',fullPage:true}).catch(()=>{});
  } finally {
    if(browser)await browser.close();
    report.browserErrors=errors;writeFileSync('evidence/intro-browser-e398.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
  }
})();
