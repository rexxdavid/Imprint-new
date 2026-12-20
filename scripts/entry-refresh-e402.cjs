// Focused screen/refresh checks only; fake API responses, no real interviews/providers.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
const base='http://127.0.0.1:3000';
const report={scope:'E402 footer alignment and reload-only UI checks with synthetic mocked API',checks:[],passed:false,fullInterviewRun:false};
const assets=['name','logo','colours','typography','guidelines','photos','website','social'].map(key=>({key,exists:false,approved:false,disposition:null,detail:''}));
const prompt={phase:'question',questionId:7,subKey:'',chapter:'Your audience',lead:'',ask:'What do your customers need?',hint:'',steps:[],guide:null,choices:null,input:'text',aside:'',playIntro:false};
function view(phase='question'){return {id:'e402-synthetic-session',phase,mode:'write',followupEnabled:false,semanticAvailable:false,semanticConsent:false,respondentName:'',respondentEmail:'',identity:'',scope:'',creativeFreedom:'',progress:{done:6,total:20},brandStatus:{startingFromScratch:false,assets},route:{steps:[],note:''},history:[],prompt:phase==='status'?null:phase==='review'?{...prompt,phase:'review',questionId:20,ask:'Review your answers',input:'none'}:prompt,suggestions:[],linkLabel:'E402 synthetic',files:[]};}
(async()=>{
 let browser,page;const errors=[];let posts=0,gets=0;
 try{
  fs.mkdirSync('evidence',{recursive:true});browser=await chromium.launch({headless:true});
  async function context(options={}){
   const c=await browser.newContext({viewport:{width:1365,height:900},...options});
   c.on('page',p=>{p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(e.message));});
   await c.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
   return c;
  }
  const c=await context();page=await c.newPage();
  await page.route('**/api/**',r=>{posts++;return r.fulfill({status:500,json:{error:'No API expected'}});});
  await page.goto(base,{waitUntil:'domcontentloaded'});await page.locator('[data-intro-phase="intro"]').waitFor();
  const geometry=await page.evaluate(()=>{
   const baseline=document.querySelector('.intro-baseline'),wrap=document.querySelector('.intro-brand-content'),copy=document.querySelector('.intro-message p');
   const r=baseline.getBoundingClientRect(),w=wrap.getBoundingClientRect(),st=getComputedStyle(wrap);
   return {left:r.left,right:r.right,expectedLeft:w.left+parseFloat(st.paddingLeft),expectedRight:w.right-parseFloat(st.paddingRight),bottom:r.bottom,expectedBottom:w.bottom-parseFloat(st.paddingBottom),labels:[...baseline.children].map(x=>getComputedStyle(x).textAlign),copy:getComputedStyle(copy).textAlign};
  });
  assert.ok(Math.abs(geometry.left-geometry.expectedLeft)<2&&Math.abs(geometry.right-geometry.expectedRight)<2,'Divider spans both page margins');
  assert.ok(Math.abs(geometry.bottom-geometry.expectedBottom)<2,'Footer is at the bottom');
  assert.deepEqual(geometry.labels,['center','center','center']);assert.equal(geometry.copy,'center');
  await page.screenshot({path:'evidence/01-centered-full-width-footer.png'});report.checks.push('Intro divider spans both margins at the bottom; all labels and supporting copy centered');
  await page.getByRole('button',{name:/^Get started/}).waitFor();await page.waitForTimeout(100);
  assert.equal(await page.locator('#brand-discovery-title').count(),0);
  await page.reload({waitUntil:'networkidle'});await page.getByRole('button',{name:/^Get started/}).waitFor();assert.equal(await page.locator('#brand-discovery-title').count(),0);
  report.checks.push('Welcome remains welcome on refresh; first entry still requires Get started');
  await page.getByRole('button',{name:/^Get started/}).click();await page.locator('#brand-discovery-title').waitFor();
  await page.reload({waitUntil:'networkidle'});await page.locator('#brand-discovery-title').waitFor();
  assert.equal(await page.getByRole('button',{name:/^Get started/}).count(),0);assert.equal(await page.locator('.imprint-intro-veil').count(),0);
  await page.screenshot({path:'evidence/02-discovery-after-refresh.png'});
  report.checks.push('Brand Discovery persists after reload without replaying intro or calling API');
  await page.getByRole('button',{name:'← Back to welcome',exact:true}).click();await page.reload({waitUntil:'networkidle'});await page.getByRole('button',{name:/^Get started/}).waitFor();
  report.checks.push('Explicit Back to welcome remains effective after reload');
  assert.equal(posts,0);await c.close();
  for(const phase of ['status','question','review']){
   const scoped=await context({reducedMotion:'reduce'});page=await scoped.newPage();
   let current=view(phase),reads=0,reviewReads=0,mode='ok';
   await page.route('**/api/**',async r=>{
    const req=r.request(),path=new URL(req.url()).pathname;
    if(req.method()==='GET'&&path==='/api/sessions/current'){
     gets++;reads++;assert.equal(req.headers().authorization,'Bearer e402-synthetic-credential');
     return r.fulfill({status:mode==='expired'?401:200,json:mode==='expired'?{error:'Expired session'}:{view:mode==='mismatch'?{...current,id:'different-session'}:current}});
    }
    if(req.method()==='GET'&&path==='/api/sessions/current/review'){reviewReads++;return r.fulfill({json:{review:{evidenceHash:'synthetic',status:'draft',stale:false,items:[],gaps:[]}}});}
    posts++;return r.fulfill({status:500,json:{error:'Unexpected non-read request'}});
   });
   await page.goto(base+'/i/e402-a');await page.getByRole('button',{name:/^Get started/}).waitFor();
   await page.evaluate(()=>{
    localStorage.setItem('imprint-discovery-v146:invite:e402-a',JSON.stringify({token:'e402-synthetic-credential',linkCode:'e402-a'}));
    sessionStorage.setItem('imprint:location:e402:invite:e402-a',JSON.stringify({version:1,screen:'session',sessionId:'e402-synthetic-session'}));
   });
   await page.reload({waitUntil:'networkidle'});
   const selector=phase==='status'?'.client-assets':phase==='question'?'.client-active-question':'.review-composer';
   await page.locator(selector).waitFor();assert.equal(reads,1);assert.equal(await page.locator('.imprint-entry').count(),0);
   await page.reload({waitUntil:'networkidle'});await page.locator(selector).waitFor();assert.equal(reads,2);
   if(phase==='review'){
    await page.getByRole('button',{name:'Start discovery review',exact:true}).click();await page.getByRole('button',{name:'Save review draft',exact:true}).waitFor();
    await page.reload({waitUntil:'networkidle'});await page.getByRole('button',{name:'Save review draft',exact:true}).waitFor();assert.equal(reviewReads,2);
   }
   if(phase==='question'){
    await page.screenshot({path:'evidence/03-question-after-refresh.png'});
    current={...current,mode:'voice'};
    await page.addInitScript(()=>{window.__e402Playback=0;HTMLMediaElement.prototype.play=function(){window.__e402Playback++;return Promise.resolve();}; if(window.speechSynthesis)window.speechSynthesis.speak=()=>{window.__e402Playback++;};});
    await page.reload({waitUntil:'networkidle'});await page.locator(selector).waitFor();assert.equal(await page.evaluate(()=>window.__e402Playback),0);
    report.checks.push('Reloaded voice-mode screen never automatically speaks or records');
    const before=reads;await page.goto(base+'/i/e402-b',{waitUntil:'networkidle'});await page.getByRole('button',{name:/^Get started/}).waitFor();assert.equal(reads,before);
    report.checks.push('Invitation scope prevents another invitation from restoring this session');
    await page.goto(base+'/i/e402-a',{waitUntil:'networkidle'});await page.locator(selector).waitFor();mode='mismatch';
    await page.reload({waitUntil:'networkidle'});await page.locator('#brand-discovery-title').waitFor();assert.equal(await page.locator('.client-active-question').count(),0);
    report.checks.push('Wrong server session identity falls back safely without displaying its questions');
    await page.evaluate(()=>sessionStorage.setItem('imprint:location:e402:invite:e402-a',JSON.stringify({version:1,screen:'session',sessionId:'e402-synthetic-session'})));mode='expired';
    await page.reload({waitUntil:'networkidle'});await page.getByRole('button',{name:/Resume saved interview/}).waitFor();
    report.checks.push('Expired credential shows recovery action; no duplicate session is created');
   }
   report.checks.push('Refresh restores saved '+phase+' screen'+(phase==='review'?' including opened saved review':''));
   await scoped.close();
  }
  const mobile=await context({reducedMotion:'reduce',viewport:{width:390,height:844}});page=await mobile.newPage();
  await page.goto(base);await page.getByRole('button',{name:/^Get started/}).click();await page.reload({waitUntil:'networkidle'});await page.locator('#brand-discovery-title').waitFor();
  for(const width of [390,320]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);}
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'evidence/04-mobile-refresh.png'});await mobile.close();
  report.checks.push('Mobile screen survives refresh at 390px and fits 320px without horizontal overflow');
  const blocked=await context({reducedMotion:'reduce'});await blocked.addInitScript(()=>Object.defineProperty(window,'sessionStorage',{get(){throw new Error('Blocked');}}));page=await blocked.newPage();
  await page.goto(base);await page.getByRole('button',{name:/^Get started/}).click();await page.locator('#brand-discovery-title').waitFor();await blocked.close();
  report.checks.push('Storage-blocked browsing still enters discovery normally');
  assert.equal(posts,0);assert.deepEqual(errors,[]);report.checks.push('No API writes, interview submissions or uncaught browser errors');report.passed=true;
 }catch(e){report.error=String(e?.stack||e);process.exitCode=1;if(page&&!page.isClosed())await page.screenshot({path:'evidence/failure.png'}).catch(()=>{});}
 finally{if(browser)await browser.close();fs.writeFileSync('evidence/entry-refresh.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
})();
