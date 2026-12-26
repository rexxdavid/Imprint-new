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
    process:{source:"Draw one stitch between two leaves.",extraction:"Trace the loop as the thread pulls taut.",
      application:"Fit the tightened loop into the bowl of P."},
    notes:{origin:"A loop joins two pages",revision:"Opened the loop inside P",meaning:"The loop is a stitch",test:"Will it print on cloth?"}},
  {title:"Outset",source:1,idea:"A single folded sheet gives a folio its name.",
    construction:"Cut a diagonal into the arm of the F.",rationale:"The notch recalls the first fold of an edition.",
    process:{source:"Draw one turned paper corner.",extraction:"Trace the diagonal between the two edges.",
      application:"Cut the top arm of F along that diagonal."},
    notes:{origin:"One folded sheet",revision:"Cut the corner of F",meaning:"The cut marks the fold",test:"Will linen hold the edge?"}},
  {title:"Interval",source:1,idea:"A pause between photographs leaves space to look again.",
    construction:"Space the counters along a measured baseline.",rationale:"The gap mirrors how a photographer sequences a book.",
    process:{source:"Draw two facing photographs.",extraction:"Measure the white strip between their inner edges.",
      application:"Repeat that spacing between the strokes of F and P."},
    notes:{origin:"Facing photographs",revision:"Widened the gap between letters",meaning:"White space gives a pause",test:"Is the gap visible in print?"}},
];
const marks=[
  "M10 10H45V20H20V42H40V52H20V90H10ZM50 10H90V55H60V90H50ZM60 20V45H80V20Z",
  "M8 8H38L48 18H18V40H40V50H18V92H8ZM52 8H82L92 18V56H62V92H52ZM62 18V46H82V18Z",
  "M12 12H46V22H22V44H42V54H22V88H12ZM54 12H78Q92 12 92 36Q92 58 78 58H64V88H54ZM64 22V48H76Q82 48 82 36Q82 22 76 22Z",
];
// Read the actual exported, uncompressed ZIP entries, not a filename list.
function caseFiles(bytes){
  const files=new Map();
  let i=0;
  while(bytes.readUInt32LE(i)===0x04034b50){
    assert.equal(bytes.readUInt16LE(i+8),0);
    const size=bytes.readUInt32LE(i+18);
    const nameEnd=i+30+bytes.readUInt16LE(i+26);
    const name=bytes.toString("utf8",i+30,nameEnd);
    const start=nameEnd+bytes.readUInt16LE(i+28);
    assert.ok(!files.has(name));
    files.set(name,bytes.subarray(start,start+size));
    i=start+size;
  }
  assert.equal(bytes.readUInt32LE(i),0x02014b50);
  assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50);
  assert.equal(bytes.readUInt16LE(bytes.length-12),files.size);
  return files;
}
// Isolate linked projects from manual studies. Hold the free lookup open
// so an authorised session alone cannot enable payment while it loads.
async function linkedBrief(browser,width,failed){
  const sessionId="6ca220c0-c517-4b0f-9597-187ec331d9a2";
  const fields={
    name:"Àmì",meaning:"A mark left by hand.",business:"Hand binding small editions.",
    audience:"Artists publishing their first book.",personality:"Warm and quiet.",
    positioning:"Every section is sewn by hand.",use:"",
    research:"Compare the intervals between stitches.",avoid:"Open book silhouettes.",
  };
  const project={sessionId,sourceRevision:"b".repeat(64),nameSource:"naming",
    brief:{...fields,preference:"open",format:"open"},publicTopic:"book binding",
    sources:["Ava interview","Selected name"]};
  const message="This project is unavailable for review.";
  const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:"block"});
  page.setDefaultTimeout(12500);
  const consent=page.getByTestId("paid-consent"),start=page.getByTestId("paid-start");
  const calls=[],errors=[];
  let release;
  const waiting=new Promise(resolve=>{release=resolve});
  page.on("pageerror",e=>errors.push(e.message));
  try {
    await page.route("**/*",async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==root)return route.abort();
      if(req.method()==="GET"){
        if(req.url()===root+path)return route.fulfill({json:sample});
        if(req.url()===root+path+"?archive=unlock")return route.fulfill({json:{key:"a".repeat(64)}});
        if(!url.pathname.startsWith("/api/"))return route.continue();
      }
      const body=req.method()==="POST"?req.postDataJSON():null;
      calls.push({url:req.url(),method:req.method(),body});
      if(req.url()===root+path&&body?.action==="research"){
        return route.fulfill({status:409,json:{error:"stale_project",message:"This source changed. Reload the brief."}});
      }
      if(req.url()!==root+path||body?.action!=="projectBrief")return route.abort();
      await waiting;
      return failed?route.fulfill({status:404,json:{error:"not_found",message}}):route.fulfill({json:{project}});
    });
    const lookup=page.waitForRequest(req=>req.method()==="POST"&&req.url()===root+path);
    await Promise.all([lookup,page.goto(root+"/logo#project="+sessionId)]);
    assert.equal(await consent.isEnabled(),false);
    assert.equal(await consent.isChecked(),false);
    assert.equal(await start.isEnabled(),false);
    release();
    if(failed){
      const error=page.getByTestId("project-brief-error");
      await error.waitFor();
      assert.ok((await error.textContent()).includes(message));
      assert.equal(await consent.isEnabled(),false);
      assert.equal(await page.getByTestId("project-brief").count(),0);
    }else{
      const banner=page.getByTestId("project-brief");
      await banner.waitFor();
      await page.waitForFunction(value=>document.querySelector('input[name="name"]')?.value===value,fields.name);
      const labels=await banner.textContent();
      for(const source of project.sources)assert.ok(labels.includes(source),source);
      for(const [key,value] of Object.entries({...fields,publicTopic:project.publicTopic})){
        assert.equal(await page.locator('form [name="'+key+'"]').inputValue(),value,key);
      }
      assert.equal(await page.locator('input[name="name"]').evaluate(input=>input.readOnly),true);
      const use=page.locator('input[name="use"]');
      assert.equal(await use.isEditable(),true);
      await use.fill("Spines on short editions.");
      await page.locator('[data-testid="paid-consent"]:enabled').waitFor({state:"attached"});
    }
    assert.equal(await consent.isChecked(),false);
    assert.equal(await start.isEnabled(),false);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
    assert.deepEqual(calls,[{url:root+path,method:"POST",body:{action:"projectBrief",sessionId}}]);
    if(!failed){
      await consent.check();
      await start.click();
      const notice=page.getByTestId("paid-logo-lab").getByRole("alert").filter({hasText:/\S/}).first();
      await notice.waitFor();
      assert.match(await notice.textContent(),/This source changed\. Reload the brief\./);
      assert.equal(await page.getByText(/Changes aren’t saved/).count(),0);
      assert.equal(calls.length,2);
      const request=calls[1].body;
      assert.deepEqual(request.project,{sessionId,sourceRevision:project.sourceRevision});
      assert.equal(request.brief.name,fields.name);
      assert.equal(request.brief.use,"Spines on short editions.");
      assert.equal(request.brief.sessionId,undefined);
      assert.equal(request.publicTopic,project.publicTopic);
      assert.equal(await consent.isChecked(),false);
      assert.equal(await start.isEnabled(),false);
    }
    assert.deepEqual(errors,[]);
  }finally{
    release();
    await page.close();
  }
}
async function run(){
  const browser=await chromium.launch({headless:true});
  try {
    for(const width of [390,1360]){
      await linkedBrief(browser,width,false);
      await linkedBrief(browser,width,true);
      const page=await browser.newPage({viewport:{width,height:900}});
      page.setDefaultTimeout(12500);
      const find=name=>page.getByTestId("paid-"+name);
      const fits=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
      const errors=[];page.on("pageerror",e=>errors.push(e.message));
      const response=await page.goto(root+"/logo?mode=admin");
      assert.equal(response.status(),200);
      await page.getByRole("link",{name:/Sign in at/}).waitFor();
      assert.equal(await find("start").isEnabled(),false);
      if(process.env.LOGO_SCREENSHOTS)await page.screenshot({path:"/tmp/logo-access-"+width+".jpg",quality:58,type:"jpeg"});
      await fits();
      const denied=await page.request.post(root+path,{headers:{"sec-fetch-site":"same-origin"},data:{confirmed:true,enableForTest:true}});
      assert.equal(denied.status(),401);
      assert.equal(await find("secondary").count(),0);
      assert.equal(await find("open-case").count(),0);
      assert.equal(await find("case-zip").count(),0);
      const unlock=root+path+"?archive=unlock";
      const refused=await page.request.get(unlock,{headers:{"sec-fetch-site":"same-origin"}});
      assert.equal(refused.status(),401);
      assert.equal((await refused.json()).key,undefined);
      const archiveKey="a".repeat(64);
      await page.route(unlock,route=>route.fulfill({json:{key:archiveKey}}));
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
      // The lower wordmark is deliberately absent on the last sheet.
      // The proof can still show its independent master, never an invented crop.
      const pairedImages=await page.evaluate(()=>[0,1,2].map(i=>{
        const c=document.createElement("canvas");
        c.width=c.height=600;
        const ctx=c.getContext("2d");
        ctx.fillStyle="#f4f1e8";
        ctx.fillRect(0,0,600,600);
        ctx.strokeStyle="#605c54";
        ctx.lineWidth=3;
        for(let n=0;n<3;n++){
          const x=110+150*n;
          ctx.beginPath();
          ctx.moveTo(x,140);
          ctx.quadraticCurveTo(x+22,80+i*8,x+74,86+n*8);
          ctx.stroke();
        }
        if(i<2){
          ctx.textAlign="center";
          ctx.fillStyle="#000000";
          ctx.font="bold 64px "+(i===0?"sans-serif":"serif");
          ctx.fillText("FOLIO PRESS",300,466,490);
        }
        return c.toDataURL("image/png");
      }));
      let sheets=images;
      await page.route(root+path,async route=>{
        if(route.request().method()==="GET")return route.fulfill({json:sample});
        const obj=route.request().postDataJSON();
        assert.ok(obj.confirmed&&obj.enableForTest);
        requests.push(obj);
        if(obj.action==="research"){
          sheets=obj.brief.secondary==="monogram"?pairedImages:images;
          const choices=incomplete?directions.slice(0,2):obj.brief.secondary==="monogram"?
            directions.map((d,i)=>({...d,mark:{kind:"monogram",initials:obj.brief.initials,art:{paths:[marks[i]]},
              story:"The F and P carry the same idea as "+d.title+".",
              construction:"Build two uprights with the counters kept open."}})):directions;
          const study={sources:[{title:"London binding",url:"https://example.org"}],findings:["Hand bound."],
            costUSD:.0762,explored:choices.length,directions:choices};
          return route.fulfill({json:{study,remainingCents:492,...(incomplete?{message}:{ticket:"synthetic-ticket"})}});
        }
        if(hold && obj.index===0)await hold;
        return route.fulfill({json:{model:sample.model,costUSD:.05,image:sheets[obj.index],remainingCents:490-5*requests.length}});
      });
      async function reset(confirm=true){
        await page.getByRole("button",{name:"Return to the brief"}).click();
        await page.getByRole("button",{name:"Clear results"}).click();
        if(confirm)await find("consent").check();
      }
      async function exported(name,extension,scope=page){
        const [file]=await Promise.all([page.waitForEvent("download"),scope.getByTestId("paid-"+name).first().click()]);
        assert.ok(file.suggestedFilename().endsWith("."+extension));
        return require("node:fs").readFileSync(await file.path());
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
      assert.match(await find("direction").first().locator("textarea").inputValue(),/specific detail/);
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
      // A mark is designed in the same three-logo pass. The independent
      // downloads, decisions, repeat and archive must never call a model.
      await reset(false);
      incomplete=false;
      hold=undefined;
      await find("secondary").selectOption("monogram");
      await find("initials").fill("FP");
      assert.equal(await find("start").isEnabled(),false);
      await find("consent").check();
      await find("start").click();
      await find("sketch").nth(2).waitFor();
      await find("saved").first().waitFor();
      assert.deepEqual(requests.slice(8).map(x=>x.action),["research","draw","draw","draw"]);
      assert.equal(requests[8].brief.secondary,"monogram");
      assert.equal(requests[8].brief.initials,"FP");
      assert.equal(await find("mark").count(),3);
      assert.ok(await find("mark").first().isVisible());
      assert.equal(await find("core").count(),0);
      const waitForProofs=()=>page.waitForFunction(()=>{
        const art=[...document.querySelectorAll('[data-testid="paid-sketch"]')];
        return art.length===3 && art.every(img=>img.src.startsWith("blob:") && img.complete && img.naturalWidth>0);
      },undefined,{timeout:30000});
      await waitForProofs();
      const proofs=[];
      for(const [i,source] of pairedImages.entries()){
        const card=find("direction").nth(i);
        const status=card.getByTestId(i===2?"paid-no-crop":"paid-lockup");
        await status.waitFor();
        assert.ok((await status.innerText()).trim().length>0);
        assert.equal(await card.getByTestId(i===2?"paid-lockup":"paid-no-crop").count(),0);
        const proof=await exported("proof-download","png",card);
        proofs.push(proof);
        assert.equal(proof.readUInt32BE(0),0x89504e47);
        assert.deepEqual([proof.readUInt32BE(16),proof.readUInt32BE(20)],[600,756]);
        const result=await page.evaluate(async({source,png,i})=>{
          const pixels=async uri=>{
            const img=new Image();
            img.src=uri;
            await img.decode();
            const c=document.createElement("canvas");
            c.width=img.naturalWidth;c.height=img.naturalHeight;
            const ctx=c.getContext("2d");
            ctx.drawImage(img,0,0);
            return ctx.getImageData(0,0,c.width,c.height).data;
          };
          const original=await pixels(source);
          const combined=await pixels("data:image/png;base64,"+png);
          const centre=i===2?300:90,side=156*.53;
          function sample(x,y){
            const p=4*(600*Math.floor(678+(y-50)*side/100)+Math.floor(centre+(x-50)*side/100));
            return Array.from(combined.slice(p,p+4));
          }
          let rightInk=0;
          for(let y=625;y<730;y++)for(let x=360;x<590;x++)if(combined[(y*600+x)*4]<90)rightInk++;
          return {same:original.every((v,k)=>v===combined[k]),stem:sample(15,35),counter:sample(70,30),rightInk};
        },{source,png:proof.toString("base64"),i});
        assert.equal(result.same,true,"full source retained above footer");
        assert.deepEqual(result.stem,[17,17,17,255]);
        assert.deepEqual(result.counter,[248,245,238,255]);
        if(i<2)assert.ok(result.rightInk>200,"cropped lettering in lockup");
        else assert.equal(result.rightInk,0,"no speculative lockup");
      }
      if(process.env.LOGO_SCREENSHOTS){
        await find("sketch").first().screenshot({path:"/tmp/logo-trio-proof-"+width+".jpg",quality:92,type:"jpeg"});
      }
      await fits();
      const svg=(await exported("mark-svg","svg")).toString("utf8");
      assert.ok(svg.includes('d="'+marks[0]+'"'));
      assert.doesNotMatch(svg,/<image|<text|<script|Folio Press|<foreignObject|data:/i);
      const png=await exported("mark-png","png");
      assert.equal(png.readUInt32BE(0),0x89504e47);
      const samples=await page.evaluate(async data=>{
        const img=new Image();
        img.src="data:image/png;base64,"+data;
        await img.decode();
        const canvas=document.createElement("canvas");
        canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
        const context=canvas.getContext("2d");
        context.drawImage(img,0,0);
        const alpha=(x,y)=>context.getImageData(x*canvas.width/100,y*canvas.height/100,1,1).data[3];
        return [alpha(1,1),alpha(15,35),alpha(70,30)];
      },png.toString("base64"));
      assert.deepEqual(samples,[0,255,0]); // margin, F stem and P counter
      const pdf=(await exported("mark-pdf","pdf")).toString("ascii");
      assert.ok(pdf.startsWith("%PDF-") && pdf.includes("10 10 m") && pdf.includes("45 10 l"));
      assert.doesNotMatch(pdf,/\/Image|\/Font|\/JavaScript/);
      await find("choose").first().click();
      const rules="Press the monogram once on a book spine, with clear margins.";
      await find("rules").first().fill(rules);
      await find("pin").first().click();
      await find("core").waitFor();
      await find("repeat").click();
      await find("tile").waitFor();
      await find("saved").first().waitFor();
      await fits();
      if(process.env.LOGO_SCREENSHOTS){
        await find("mark").first().evaluate(el=>el.scrollIntoView({block:"start"}));
        await page.screenshot({path:"/tmp/logo-trio-mark-"+width+".jpg",quality:65,type:"jpeg"});
      }
      const journal=name=>page.getByTestId("journal-"+name);
      const addEntry=async(note)=>{
        await journal("note").fill(note);
        await journal("submit").click();
        await page.waitForFunction(()=>document.querySelector('[data-testid="journal-note"]')?.value==="");
        await find("saved").first().waitFor();
      };
      await addEntry("The letter spacing suits short spines.");
      await journal("kind").selectOption("artwork");
      await journal("construction").fill("Fold the F around the inner edge of the book.");
      const master=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M10 10H45V20H20V90H10Z"/></svg>');
      await journal("file").setInputFiles({name:"master.svg",mimeType:"image/svg+xml",buffer:master});
      await journal("confirm").check();
      await addEntry("Synthetic fixture approved for a blind impression.");
      await journal("kind").selectOption("application");
      await addEntry("The short spine uses the independent mark below the title.");
      const zip=await exported("case-zip","zip");
      const files=caseFiles(zip);
      for(const name of ["core/manifest.json","core/mark/editable-source.json","core/repeat.svg","process.json",
        "core/mark/colour.svg","core/mark/black.svg","core/mark/white.svg","core/mark/usage.txt"]){
        assert.ok(files.get(name)?.length,name);
      }
      const manifest=JSON.parse(files.get("core/manifest.json").toString());
      assert.equal(manifest.scope,"admin_test");
      assert.equal(manifest.productionApproved,false);
      assert.equal(manifest.permittedUse,rules);
      assert.equal(manifest.svg,svg);
      assert.ok(files.get("core/repeat.svg").toString().includes(marks[0]));
      assert.equal(files.get("core/mark/colour.svg").toString(),svg);
      assert.deepEqual(JSON.parse(files.get("core/mark/editable-source.json").toString()).art.paths,[marks[0]]);
      const record=JSON.parse(files.get("process.json").toString());
      assert.equal(record.brief.initials,"FP");
      assert.equal(record.choice.index,0);
      assert.ok(record.events.some(e=>e.action==="Feedback" && /letter spacing/.test(e.detail)));
      assert.deepEqual(record.evidence.map(e=>e.kind),["artwork","application"]);
      assert.match(record.evidence[0].details,/Fold the F/);
      assert.deepEqual(files.get(record.evidence[0].original),master);
      assert.deepEqual(record.evidence[1].core,record.core);
      assert.deepEqual(record.evidence[1].choice,record.choice);
      assert.equal(record.core.repeat,true);
      assert.equal(record.study.directions.length,3);
      for(const [i,img] of pairedImages.entries()) {
        assert.deepEqual(record.study.directions[i].process,directions[i].process);
        assert.deepEqual(files.get("sketches/logo-"+(i+1)+"-v1.png"),Buffer.from(img.split(",")[1],"base64"));
        assert.deepEqual(files.get("proofs/logo-"+(i+1)+"-v1-mark-1.png"),proofs[i]);
      }
      assert.doesNotMatch(zip.toString("latin1"),/synthetic-ticket|imprint_admin|api[_ -]?key|access_token|requestId/i);
      assert.ok(!zip.includes(archiveKey));
      assert.equal(requests.length,12);
      await page.reload();
      await find("open-case").first().click();
      await find("sketch").nth(2).waitFor();
      await waitForProofs();
      await find("core").waitFor();
      await find("tile").waitFor();
      assert.deepEqual(await selected(),["true","false","false"]);
      assert.equal(await find("sketch").count(),3);
      assert.equal(requests.length,12);
      assert.equal(await find("refine").count(),0);
      const second=find("direction").nth(1);
      await second.getByTestId("paid-crop").click();
      await second.getByRole("button",{name:"Remove pairing"}).click();
      await second.getByTestId("paid-no-crop").waitFor();
      await find("saved").first().waitFor();
      await second.getByTestId("paid-crop").click();
      await second.getByRole("button",{name:"Start with the lower half"}).click();
      await second.getByTestId("paid-crop-apply").click();
      await second.getByTestId("paid-lockup").waitFor();
      await find("saved").first().waitFor();
      assert.equal(requests.length,12);
      const card=find("mark").first();
      await card.getByRole("button",{name:"Refine mark"}).click();
      await card.locator('input[type=color]').fill("#004433");
      await card.getByLabel("What changed and why?").fill("Try a deeper green on unbleached stock.");
      await card.getByRole("button",{name:"Save mark version"}).click();
      await card.getByRole("button",{name:"Mark v2"}).waitFor();
      await find("saved").first().waitFor();
      assert.ok((await exported("mark-svg","svg")).toString().includes("#004433"));
      assert.match(await find("core").innerText(),/Mark v1/);
      await find("choose").nth(1).click();
      await find("core").waitFor({state:"detached"});
      await find("saved").first().waitFor();
      await reset(false);
      await find("secondary").selectOption("symbol");
      assert.equal(await find("initials").count(),0);
      await page.route(unlock,route=>route.fulfill({status:401,json:{error:"admin_required"}}));
      await find("consent").check();
      await find("start").click();
      await page.getByText(/No paid request was sent/).first().waitFor();
      assert.equal(requests.length,12);
      assert.equal(new Set(requests.map(x=>x.requestId)).size,requests.length);
      assert.deepEqual(errors,[]);
      await fits();
      console.log("Owner test at",width,"passed with anonymous denial, three equal options, stories, owner selection, redraw, stop, incomplete research, separate marks, Core elements and case recovery.");
      await page.close();
    }
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
