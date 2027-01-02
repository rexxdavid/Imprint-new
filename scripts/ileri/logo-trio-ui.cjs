// Offline component regression. Supply JSDOM_MODULE when jsdom is installed
// separately. The tests exercise the real client, archive and recovery flow.
// Only raster sheet generation and the services are fixtures.
const assert=require("node:assert/strict");
const {JSDOM}=require(process.env.JSDOM_MODULE||"jsdom");
const {build}=require("esbuild");
const {test,before}=require("node:test");
let bundle;
before(async()=>{
  const result=await build({
    stdin:{resolveDir:__dirname,loader:"tsx",contents:[
      'import {createRoot} from "react-dom/client";',
      'import PaidLogoLab from "../../components/identity/PaidLogoLab";',
      'const root=createRoot(document.querySelector("#app"));',
      'window.mount=key=>root.render(<PaidLogoLab key={key} client={window.client}/>);'
    ].join("\n")},
    bundle:true,write:false,outfile:"study.js",jsx:"automatic",target:"es2022",
    define:{"process.env.NODE_ENV":'"production"'},
    plugins:[{name:"no-canvas",setup(b){
      b.onLoad({filter:/\/logo-development-sheet\.ts$/},()=>({contents:
        'export const clientSheetCopy=()=>({});export const composeDevelopmentSheet=async(_,d)=>({image:d.master,crop:null});'}));
      b.onLoad({filter:/specimen-fonts\.ts$/},()=>({contents:""}));
    }}]
  });
  bundle=result.outputFiles.find(file=>file.path.endsWith(".js")).text;
});
const tick=()=>new Promise(r=>setTimeout(r,15));
for(const [name,count] of [["Ìlérí",2],["Dawnfold",0]])test(name+" · partial planning and missing ink survive refresh",async t=>{
  const dom=new JSDOM('<div id="app"></div>',{url:"https://offline.invalid/",runScripts:"outside-only",pretendToBeVisual:true});
  t.after(()=>dom.window.close());
  const w=dom.window,get=id=>w.document.querySelector('[data-testid="'+id+'"]');
  const until=async fn=>{
    for(let i=0;i<150;i++){if(fn())return;await tick();}
    assert.fail(String(fn)+"\n"+w.document.body.textContent.slice(0,500));
  };
  w.scrollTo=w.Element.prototype.scrollIntoView=w.Element.prototype.scrollTo=()=>{};
  w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute("open","")};
  w.HTMLDialogElement.prototype.close=function(){this.removeAttribute("open")};
  w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});
  Object.defineProperty(w,"crypto",{value:crypto});
  Object.assign(w,{AbortSignal,AbortController,TextEncoder,TextDecoder,structuredClone,Uint8Array});
  const archiveScope="b".repeat(64);
  const brief={name,business:count?"Body care":"Coffee",audience:"Busy adults",positioning:"Simple rituals",
    personality:"Direct",meaning:"",use:"On the label",research:"",avoid:"",format:"open",preference:"open"};
  w.client={archiveScope,token:"offline",providerScope:"fixture",testing:true,ready:true,
    project:{brief,publicTopic:brief.business,sourceRevision:"a".repeat(64),sources:["Ava interview"],nameSource:"naming"}};
  const study={findings:[],explored:3,costUSD:0,sources:[{title:"Books",url:"https://example.com"}],
    references:[{source:1,digest:"b".repeat(64),observation:"Paper",avoid:"Birds"}],
    directions:["Fold","Seam","Gap"].map(title=>({title,source:1,idea:"Open "+title,construction:"Draw "+title,rationale:"Fits the label"}))};
  const calls=[],unexpected=[];
  let record,saved;
  w.fetch=async(url,init={})=>{
    if(url==="/api/sessions/current/feedback")return Response.json({enabled:false});
    if(url.endsWith("?archive=unlock"))return Response.json({key:"c".repeat(64),archiveScope});
    if(url.startsWith("/api/identity/logo/studies")){
      if(init.body){
        const next=JSON.parse(init.body);
        assert.equal(next.expected,record?.revision??0);
        assert.doesNotMatch(init.body,/completionTicket|drawing-access|missing-ideas/);
        record=next.record;saved={id:record.id,name,updated:record.updated,revision:record.revision};
      }
      return Response.json({archiveScope,record,saved,list:saved?[saved]:[]});
    }
    if(url!=="/api/identity/logo/client"){unexpected.push(url);throw Error("unexpected request");}
    const req=JSON.parse(init.body);
    calls.push(req);
    assert.equal(req.confirmed,true);
    if(req.action==="research"){
      assert.equal(req.providerScope,"fixture");
      assert.equal(req.visualConsent,true);
      if(!req.completionTicket)return Response.json({study:{...study,directions:study.directions.slice(0,count)},
        message:"Research saved",completionTicket:"missing-ideas"});
      assert.equal(req.completionTicket,"missing-ideas");
      assert.equal(req.publicTopic,undefined);
      return Response.json({study,ticket:"drawing-access"});
    }
    if(req.action==="draw"||req.action==="refine"){
      assert.equal(req.ticket,"drawing-access");
      const rejected=req.index===0&&req.action==="draw";
      return Response.json({rough:"data:image/png;base64,iVBORw0KGgoA",costUSD:0,chosen:rejected?"neither":"left",
        observation:"Open shapes",revision:"Widen the gap",continuation:rejected?undefined:"ink-"+req.index});
    }
    assert.equal(req.action,"develop");
    assert.equal(req.ticket,"ink-"+req.index);
    return Response.json({image:"data:image/png;base64,"+Buffer.from("fixture"+req.index).toString("base64"),
      model:"fixture",costUSD:0,feature:"Corner",critique:"Clear",fidelity:"pass",creative:"pass",verdict:"ready"});
  };
  w.eval(bundle);w.mount(1);
  await until(()=>get("explore-logo-types"));get("explore-logo-types").click();
  const review=()=>[...w.document.querySelectorAll("button")].find(el=>el.textContent.includes("Review my choices"));
  await until(review);review().click();
  await until(()=>get("paid-consent")&&!get("paid-consent").disabled);get("paid-consent").click();
  await until(()=>get("paid-start")&&!get("paid-start").disabled);get("paid-start").click();
  const finish=()=>get("complete-logo-trio");
  await until(()=>finish()&&!finish().disabled);
  assert.equal(calls.length,1);
  assert.ok(!get("wordmark-comparison"));
  assert.doesNotMatch(JSON.stringify(w.sessionStorage),/missing-ideas/);
  w.mount(2);await until(()=>get("paid-open-case"));get("paid-open-case").click();
  await until(()=>finish()&&!finish().disabled);
  assert.equal(calls.length,1);finish().click();
  await until(()=>get("review-count")?.textContent.includes("2 of 3"));
  assert.deepEqual(calls.map(r=>r.action),["research","research","draw","draw","develop","draw","develop"]);
  w.mount(3);await until(()=>get("paid-open-case"));get("paid-open-case").click();
  await until(()=>get("paid-refine")&&!get("paid-refine").disabled);
  const tabs=()=>w.document.querySelectorAll('[data-testid="paid-choose"]');
  assert.equal(tabs().length,3);
  tabs()[1].click();
  await until(()=>get("use-wordmark"));assert.ok(get("use-wordmark").disabled);
  tabs()[0].click();await tick();get("paid-refine").click();
  const suggest=()=>[...w.document.querySelectorAll("button")].find(el=>el.textContent==="Suggest a new approach");
  await until(suggest);suggest().click();
  await until(()=>!get("paid-submit-refine").disabled);get("paid-submit-refine").click();
  await until(()=>get("use-wordmark")&&!get("use-wordmark").disabled);
  assert.deepEqual(calls.slice(7).map(r=>[r.action,r.index]),[["refine",0],["develop",0]]);
  get("use-wordmark").click();await until(()=>record.choice?.index===0);
  assert.equal(w.sessionStorage.length,0);
  assert.deepEqual(unexpected,[]);
});
