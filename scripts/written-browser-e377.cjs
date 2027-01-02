// Real browser interaction on disposable application. Not a live provider/host test.
const assert=require('node:assert/strict');
const {mkdirSync,writeFileSync,readFileSync}=require('node:fs');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.IMPRINT_ACCEPTANCE_SYNTHETIC,'1');
const base='http://127.0.0.1:3000';
const report={scope:'disposable Chromium written interview',externalAI:false,checks:[],journey:[],passed:false};
const facts={1:'We are preparing a home fragrance business. We have not launched.',2:'We plan to sell soy candles and reed diffusers in reusable jars.',3:'I worked in retail helping people choose gifts.',4:'I wanted welcoming spaces for people at home.',5:'We will begin in Lagos and deliver across Nigeria.',6:'Everyone',7:'They need gentle scents with clear burn-time information.',8:'Quality',9:'Not sure yet',11:'Honesty, careful testing and less waste.',12:'Warm, calm and thoughtful.',13:'Relaxed and confident in their choice.',14:'Grow',15:'We need a new business name.',16:'No ideas yet.',17:'Short familiar names with clear spelling.',18:'No personal or cultural reference is required.',19:'Simple everyday words.',20:'Avoid perfume ingredients and difficult spelling.'};
const replies={6:'Adults aged 25 to 40 buying candles for their homes.',8:'Tested burn times printed on the label and refillable jars.',14:'Repeat customers in Lagos before expanding to other cities.'};
(async()=>{
 let browser,page,view,token;
 try{
  const apiHeaders={'content-type':'application/json','sec-fetch-site':'same-origin','x-real-ip':'127.0.0.1'};
  const login=await fetch(base+'/api/admin/login',{method:'POST',headers:apiHeaders,body:JSON.stringify({key:process.env.IMPRINT_ADMIN_KEY})});assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const lr=await fetch(base+'/api/admin/links',{method:'POST',headers:{...apiHeaders,cookie},body:JSON.stringify({label:'E377 SYNTHETIC BROWSER ONLY'})});assert.equal(lr.status,200);
  const {link}=await lr.json();
  browser=await chromium.launch({headless:true,channel:process.env.PLAYWRIGHT_CHROME_CHANNEL});
  const context=await browser.newContext({viewport:{width:1365,height:900},acceptDownloads:true});
  page=await context.newPage();page.setDefaultTimeout(20000);
  // No provider calls or cross-origin resources are needed by the written fixture.
  await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  await page.goto(base+link.path,{waitUntil:'networkidle'});
  assert.equal(await page.title(),'IMPRINT — Your Brand Studio');
  for(const [rel,file] of [['icon','favicon.ico'],['icon','icon.svg'],['apple-touch-icon','apple-icon.png']]){
    const href=await page.locator(`link[rel="${rel}"][href^="/${file}"]`).getAttribute('href');
    const url=new URL(href,base);
    assert.equal(url.origin,base);
    const icon=await context.request.get(url.href,{maxRedirects:0});
    assert.equal(icon.status(),200);
    assert.deepEqual(await icon.body(),readFileSync('app/'+file));
  }
  report.checks.push('The client tab title and all three IMPRINT icon files match the release');
  // E398 presentation step does not create or consume an interview.
  await page.getByRole('button',{name:/^Start using IMPRINT/}).click();
  await page.getByPlaceholder('Your name',{exact:true}).fill('E377 Browser Synthetic');
  await page.getByPlaceholder('you@example.com').fill('browser@example.invalid');
  const started=page.waitForResponse(r=>r.url()===base+'/api/sessions'&&r.request().method()==='POST');
  await page.getByRole('button',{name:/Write with Ava/}).click();
  const response=await started;assert.equal(response.status(),200);const data=await response.json();view=data.view;token=data.token;
  assert.equal(view.mode,'write');assert.equal(view.semanticConsent,false);
  report.checks.push('Fresh invitation opened and written mode started in Chromium');
  await page.getByRole('button',{name:"I'm starting from scratch",exact:true}).click();
  const statusReady=page.waitForResponse(r=>r.url().endsWith('/sessions/current/status')&&r.request().postDataJSON()?.continue===true);
  await page.getByRole('button',{name:/^Continue/}).click();view=(await (await statusReady).json()).view;
  for(let i=0;i<64&&view.phase!=='review';i++){
   const p=view.prompt;assert.ok(p);
   const answer=page.waitForResponse(r=>r.url().endsWith('/sessions/current/answers')&&r.request().method()==='POST');
   if(p.input==='choice'||p.phase==='freedom')await page.getByRole('button',{name:p.choices[1]||p.choices[0],exact:true}).click();
   else if(p.input==='split10'){
    await page.getByLabel('Price',{exact:true}).fill('Mid-range');
    await page.getByLabel('Where they buy',{exact:true}).fill('Website and Instagram');
    await page.getByRole('button',{name:/^Send/}).click();
   }else{
    const text=p.phase==='followup'?(replies[p.questionId]||'Not sure yet'):p.questionId===10?(p.subKey==='price'?'Mid-range':'Website and Instagram'):facts[p.questionId];
    await page.getByRole('textbox',{name:'Your answer to question '+p.questionId,exact:true}).fill(text);
    await page.getByRole('button',{name:/^Send/}).click();
   }
   const a=await answer;assert.equal(a.status(),200);view=(await a.json()).view;
   report.journey.push({phase:p.phase,questionId:p.questionId,nextPhase:view.phase});
   if(i===8){
    const expected=view.prompt;
    // E402: reload restores this tab's active interview with an authenticated read only.
    const resuming=page.waitForResponse(r=>r.url().endsWith('/sessions/current')&&r.request().method()==='GET');
    await page.reload({waitUntil:'networkidle'});
    view=(await (await resuming).json()).view;assert.deepEqual(view.prompt,expected);
    report.checks.push('Actual page reload automatically restored interview progress');
   }
  }
  assert.equal(view.phase,'review');report.checks.push('Full written journey reached review using visible controls');
  await page.getByRole('button',{name:'Start discovery review',exact:true}).click();
  const draftText=page.locator('.review-composer .route .review-notes textarea').first();
  await draftText.waitFor();const original=await draftText.inputValue();const revised=original+' This is a synthetic browser test.';
  await draftText.fill(revised);
  await page.getByRole('button',{name:'Confirm wording',exact:true}).first().click();
  const saving=page.waitForResponse(r=>r.url().endsWith('/sessions/current/review')&&r.request().method()==='POST');
  await page.getByRole('button',{name:'Save review draft',exact:true}).click();assert.equal((await saving).status(),200);
  await page.getByRole('button',{name:'Reload review',exact:true}).click();
  await page.waitForFunction(v=>[...document.querySelectorAll('textarea')].some(x=>x.value===v),revised);
  assert.equal(await draftText.inputValue(),revised);report.checks.push('Visible review edit, confirmation, save and reload preserve wording');
  const downloading=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download answers (.json)',exact:true}).click();
  const dl=await downloading;const path=await dl.path();const record=JSON.parse(readFileSync(path,'utf8'));
  assert.ok(record.raw_answers.length>=20);assert.ok(record.review_draft.items.some(x=>x.reviewed===revised));
  assert.ok(record.raw_answers.every(x=>x.answer!==revised));report.checks.push('Actual JSON download contains reviewed copy and preserved original answers');
  const textDownload=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download readable brief (.txt)',exact:true}).click();
  const txt=readFileSync(await (await textDownload).path(),'utf8');assert.ok(txt.includes('IMPRINT')&&txt.includes(revised));
  report.checks.push('Actual readable brief download contains the saved review');
  mkdirSync('evidence',{recursive:true});
  await page.screenshot({path:'evidence/browser-review-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+2);
  assert.equal(overflow,false,'Review should fit phone-width viewport');
  await page.screenshot({path:'evidence/browser-review-phone.png',fullPage:true});
  report.checks.push('Phone-width review has no horizontal overflow (emulated viewport only)');
  report.passed=true;
 }catch(e){report.error=String(e?.message||e);process.exitCode=1;
  if(page){mkdirSync('evidence',{recursive:true});await page.screenshot({path:'evidence/browser-failure.png',fullPage:true}).catch(()=>{});}}
 finally{if(browser)await browser.close();mkdirSync('evidence',{recursive:true});writeFileSync('evidence/written-browser.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));}
})();
