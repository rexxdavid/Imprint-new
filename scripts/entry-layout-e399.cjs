// Screen-only check. No interview, database, provider or session creation.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
const base='http://127.0.0.1:3000';
const report={scope:'E399 intro/Get started/Brand discovery screens only',checks:[],passed:false,fullInterviewRun:false};
(async()=>{
 let browser,page,context;const errors=[];let apiCalls=0;
 try{
  fs.mkdirSync('evidence',{recursive:true});
  browser=await chromium.launch({headless:true});
  context=await browser.newContext({viewport:{width:1365,height:900},recordVideo:{dir:'evidence/video',size:{width:1365,height:900}}});
  await context.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin!==base)return r.abort();
   if(u.pathname.startsWith('/api/')){apiCalls++;return r.fulfill({status:500,json:{error:'Entry must not call API'}});}
   return r.continue();
  });
  page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.locator('[data-intro-phase="intro"]').waitFor();
  const centered=await page.locator('#intro-title').evaluate(el=>{const r=el.getBoundingClientRect();return Math.abs(r.x+r.width/2-innerWidth/2)<2&&getComputedStyle(el).textAlign==='center';});
  assert.ok(centered,'Make your mark must be horizontally centered');
  await page.screenshot({path:'evidence/01-centered-intro.png'});
  report.checks.push('Initial Make your mark is centered');
  await page.getByRole('button',{name:/^Get started/}).waitFor({state:'visible'});
  await page.waitForTimeout(600);
  assert.equal(await page.locator('#brand-discovery-title').count(),0,'Animation must not enter discovery');
  await page.screenshot({path:'evidence/02-get-started.png'});
  report.checks.push('Animation stops at Get started; discovery remains absent until click');
  await page.getByRole('button',{name:/^Get started/}).click();
  await page.locator('#brand-discovery-title').waitFor();await page.waitForTimeout(350);
  assert.equal(await page.locator('.client-entry-hero,.client-welcome-hero').count(),0,'No left brand section');
  assert.equal(await page.locator('.client-stage').innerText(),'01 / Brand discovery');
  const full=await page.locator('.client-welcome-form').evaluate(el=>{const r=el.getBoundingClientRect();return Math.abs(r.x)<2&&Math.abs(r.width-innerWidth)<2;});
  assert.ok(full,'Brand discovery spans page width');
  await page.screenshot({path:'evidence/03-full-width-discovery.png'});
  report.checks.push('Click opens full-width Brand discovery step 1 without a sidebar');
  await context.close();context=null;
  const mobile=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
  await mobile.route('**/api/**',r=>{apiCalls++;return r.abort();});
  page=await mobile.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base);await page.getByRole('button',{name:/^Get started/}).waitFor();
  assert.equal(await page.locator('#brand-discovery-title').count(),0);
  await page.getByRole('button',{name:/^Get started/}).click();await page.locator('#brand-discovery-title').waitFor();
  for(const width of [390,320]){
   await page.setViewportSize({width,height:844});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
   assert.equal(await page.locator('.client-entry-hero').count(),0);
  }
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'evidence/04-mobile-discovery.png'});
  await mobile.close();report.checks.push('Full-width entry fits 390px and 320px screens');
  const returning=await browser.newContext({viewport:{width:1365,height:900},reducedMotion:'reduce'});
  await returning.addInitScript(()=>{if(location.origin==='http://127.0.0.1:3000')localStorage.setItem('imprint-discovery-v146',JSON.stringify({token:'synthetic-resume-only',linkCode:''}));});
  await returning.route('**/api/**',r=>{apiCalls++;return r.abort();});
  page=await returning.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base);await page.getByRole('button',{name:/^Get started/}).waitFor();
  assert.equal(await page.locator('#brand-discovery-title').count(),0,'Saved credential cannot skip Get started');
  await page.getByRole('button',{name:/^Get started/}).click();await page.getByRole('button',{name:/Resume saved interview/}).waitFor();
  await returning.close();report.checks.push('Saved interviews also require Get started and retain explicit Resume');
  assert.equal(apiCalls,0);assert.deepEqual(errors,[]);report.checks.push('No API/session creation, interview submissions or browser errors');
  report.passed=true;
 }catch(e){report.error=String(e?.stack||e);process.exitCode=1;if(page&&!page.isClosed())await page.screenshot({path:'evidence/failure.png'}).catch(()=>{});}
 finally{if(context)await context.close();if(browser)await browser.close();fs.writeFileSync('evidence/entry-layout.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
})();
