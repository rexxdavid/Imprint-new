// Exploratory traces for the remaining device and motion trials. All requests
// are local CI fixtures. Timings complement the strict checks in studio-browser.
const {buildSync}=require("esbuild");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const trace=(id,data)=>console.log("IMPRINT_TRIAL "+JSON.stringify({id,...data}));

async function record(page){
  await page.addInitScript(()=>{
    const root=window.__studioTrace={events:[],signature:[],maxFrame:0,ticks:0,readyWithoutImage:0};
    let current="",mark=0,last=0;const seen=new Set();
    function frame(now){
      requestAnimationFrame(frame);
      const dialog=document.querySelector("dialog.imprintStudio[open]");
      if(!dialog){last=0;return}
      if(last)root.maxFrame=Math.max(root.maxFrame,Math.round(now-last));last=now;root.ticks++;
      const main=dialog.querySelector("main");
      if(!main)return;
      const opening=main.querySelector('[data-testid^="transition-"]');
      const fingerprint=main.querySelector('[data-testid="studio-fingerprint"]');
      const key=opening?.dataset.testid || (fingerprint?"research:"+main.querySelector("h1")?.textContent:
        main.querySelector(".choice")?"board:"+main.querySelector("h1")?.textContent:
        main.querySelector(".caseWrap")?"unveil":dialog.dataset.step);
      if(current!==key){
        if(current&&root.events.length)root.events.at(-1).elapsed=Math.round(now-mark);
        mark=now;current=key;
        root.events.push({key,at:Math.round(now)});
      }
      if(main.querySelector(".caseWrap")&&!Array.from(main.querySelectorAll(".caseWrap img")).some(i=>i.complete&&i.naturalWidth>0&&i.offsetWidth))root.readyWithoutImage++;
      const type=key.split(":")[0];
      if(!seen.has(type)&&["transition-core-elements","transition-brand-applications","transition-brand-reveal","research","board","countdown","unveil"].includes(type)){
        const motion=main.getAnimations({subtree:true});
        if(!motion.length)return;
        seen.add(type);
        root.signature.push({type,animations:motion.map(a=>{
          const t=a.effect.getTiming();
          return [a.animationName?.split("_").at(-1),Math.round(t.duration),Math.round(t.delay),a.effect.getKeyframes().map(k=>+k.computedOffset.toFixed(3))];
        })});
      }
    }
    requestAnimationFrame(frame);
  });
}
async function tablet(page,studio,w){
  const r=await studio.evaluate(root=>{
    const canvas=root.querySelector("main"),buttons=[...root.querySelectorAll("nav button,header button,footer button")];
    return {selected:root.querySelector(".explain h1").textContent,
      overflow:canvas.scrollWidth-canvas.clientWidth,
      clip:buttons.filter(el=>el.scrollWidth>el.clientWidth+2||el.scrollHeight>el.clientHeight+2||el.getBoundingClientRect().right>innerWidth+1).map(el=>el.innerText),
      heading:root.querySelector(".explain h1").scrollWidth-root.querySelector(".explain h1").clientWidth,
      fonts:document.fonts.status};
  });
  trace("UX10",{width:w,...r});
}
async function storyCheck(page,studio,story,click,wait){
  const text=studio.locator(".mobileView p");
  const before=await text.evaluate(e=>parseFloat(getComputedStyle(e).fontSize));
  await text.evaluate((e,f)=>{e.style.fontSize=(2*f)+"px"},before);
  const canvas=studio.locator("main");
  await canvas.evaluate(e=>{e.scrollTop=e.scrollHeight});
  const measure=()=>canvas.evaluate(e=>{
    const p=e.querySelector(".mobileView p");return {page:e.closest("dialog").querySelector(".pageNum").textContent,top:e.scrollTop,
      end:e.scrollHeight-e.scrollTop-e.clientHeight,overflow:e.scrollWidth-e.clientWidth,
      size:parseFloat(getComputedStyle(p).fontSize),height:p.clientHeight,contentHeight:p.scrollHeight};});
  const start=await measure();await click("See PDF page");await wait(".zoomScroll img");
  const image=await studio.locator(".zoomScroll img").first().evaluate(e=>e.complete&&e.naturalWidth>0);
  await click("Close ×");const back=await measure();
  trace("UX11",{before,start,back,image,exactText:await text.textContent()===story});
  await text.evaluate(e=>e.style.removeProperty("font-size"));
}
async function summary(page,width){
  const v=await page.evaluate(()=>window.__studioTrace);
  const {signature,events,...rest}=v;
  trace("UX12",{width,...rest,events:events.map(e=>[e.key,e.elapsed])});
  for(const sig of signature)trace("UX12-keyframes",{width,...sig});
}

// A synthetic sound and pause exercise the native MediaStream and original
// AudioWorklet without any human recording or speech provider.
async function audioTrial(chromium,origin){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"imprint-mic-"));
  const f=path.join(dir,"mic.wav");
  const rate=48000,n=rate*4,buf=Buffer.alloc(44+2*n);
  buf.write("RIFF");buf.writeUInt32LE(buf.length-8,4);buf.write("WAVEfmt ",8);
  buf.writeUInt32LE(16,16);buf.writeUInt16LE(1,20);buf.writeUInt16LE(1,22);
  buf.writeUInt32LE(rate,24);buf.writeUInt32LE(rate*2,28);buf.writeUInt16LE(2,32);buf.writeUInt16LE(16,34);
  buf.write("data",36);buf.writeUInt32LE(2*n,40);
  for(let i=rate/2;i<rate*2;i++){
    const t=i/rate;buf.writeInt16LE(Math.round((11500+3000*Math.sin(29*t))*Math.sin(2*Math.PI*(260*t+64*t*t))),44+i*2);
  }
  fs.writeFileSync(f,buf);
  let browser;
  try{
    const script=buildSync({stdin:{contents:'import {AvaAudio,ConversationAudio} from "./components/ava-audio"; window.voice={AvaAudio,ConversationAudio}',resolveDir:process.cwd()},bundle:true,write:false}).outputFiles[0].text;
    browser=await chromium.launch({channel:"chrome",headless:true,args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--use-file-for-fake-audio-capture="+f]});
    for(const fallback of [false,true]){
    const page=await browser.newPage({serviceWorkers:"block"});
    const packets=[];
    const reply=Buffer.alloc(12000);
    for(let i=0;i<6000;i++)reply.writeInt16LE(Math.round(2000*Math.sin(i*.09)),i*2);
    await page.route("**/*",route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==origin)return route.abort();
      if(u.pathname==="/ava-processor.js")return route.continue();
      if(u.pathname==="/audio-check")return route.fulfill({contentType:"text/html",body:'<button>Start test</button><script src="/audio-check.js"></script>'});
      if(u.pathname==="/audio-check.js")return route.fulfill({contentType:"application/javascript",body:script});
      if(u.pathname==="/api/sessions/current/ava/audio"){
        packets.push([req.headers()["x-ava-revision"],req.postDataBuffer().length]);
        const lines=[{type:"heard",transcript:"Synthetic reply"},{type:"audio",data:reply.toString("base64")},{type:"done",state:{revision:Number(req.headers()["x-ava-revision"])+1}}];
        return route.fulfill({contentType:"application/x-ndjson",body:lines.map(x=>JSON.stringify(x)).join("\n")+"\n"});
      }
      return route.fulfill({status:204});
    });
    await page.goto(origin+"/audio-check");
    await page.evaluate(fallback=>{
      const NativeContext=window.AudioContext;
      window.AudioContext=class extends NativeContext {
        constructor(){
          super(fallback ? {sampleRate:96000} : {});
          window.micRate=this.sampleRate;
          if(fallback)Object.defineProperty(this,"audioWorklet",{value:undefined});
        }
        createScriptProcessor(...args){
          window.usedBuffer=true;
          return super.createScriptProcessor(...args);
        }
      };
      const tracks=[],get=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia=async c=>{const s=await get(c);tracks.push(...s.getTracks());return s};
      const run=window.run={events:[],phases:[],errors:[],levels:0};
      const output=new window.voice.ConversationAudio();
      const audio=new window.voice.AvaAudio({onEvent:e=>run.events.push(e.type),onPhase:p=>run.phases.push(p),
        onError:e=>run.errors.push(e),onLevel:l=>{if(l>.01)run.levels++}},output);
      window.statusCheck=()=>({...run,buffer:!!window.usedBuffer,rate:window.micRate,tracks:tracks.map(t=>t.readyState)});
      window.endTest=()=>{audio.cancel();output.close()};
      let revision=0;
      document.querySelector("button").onclick=()=>void audio.start({revision,consent:revision++>0});
    },fallback);
    await page.locator("button").click();
    const denied=await page.evaluate(()=>window.statusCheck());
    for(let j=1;j<=2;j++){
      await page.locator("button").click();
      await page.waitForFunction(n=>window.run.phases.filter(p=>p==="idle").length>=n||window.run.errors.length>1,j,{timeout:8500}).catch(()=>{});
      if(packets.length<j)break;
    }
    const final=await page.evaluate(()=>{window.endTest();return window.statusCheck()});
    trace(fallback?"JT01-buffer":"JT01-audio",{denied,packets,final});
    if(denied.tracks.length||denied.events.length||denied.errors.length!==1||
      final.errors.length!==1||final.buffer!==fallback||(fallback&&final.rate!==96000)||
      packets.length!==2||packets.some(([r,n],i)=>r!==String(i+1)||!n)||
      final.tracks.join()!=="ended,ended"||final.events.join()!=="heard,done,heard,done")
      throw Error("Consent, capture or cleanup failed for "+(fallback?"buffer":"worklet"));
    await page.close();
    }
  }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
}
module.exports={record,tablet,storyCheck,summary,audioTrial};
