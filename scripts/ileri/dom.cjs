// Detached React interaction tests. This exercises event handlers, media
// queries and native canvas pixels. JSDOM cannot measure browser layout.
const fs=require("node:fs");
const path=require("node:path");
const {webcrypto}=require("node:crypto");
const canvas=require("@napi-rs/canvas");
canvas.GlobalFonts.registerFromPath(path.resolve(__dirname,"../../public/fonts/Instrument.ttf"),"Instrument Sans");
canvas.GlobalFonts.registerFromPath(path.resolve(__dirname,"../../public/fonts/News.ttf"),"Newsreader");
const output=path.resolve(__dirname,"../../../work/compare");
const hint=path.join(output,"jsdom-path.txt");
const {JSDOM,VirtualConsole}=require(process.env.JSDOM_MODULE||
  (fs.existsSync(hint)?fs.readFileSync(hint,"utf8").trim():"jsdom"));

function canvasSupport(w){
  const objects=new Map();
  w.URL.createObjectURL=blob=>{
    const url="blob:https://preview.invalid/"+webcrypto.randomUUID();
    objects.set(url,blob);return url;
  };
  w.URL.revokeObjectURL=url=>objects.delete(url);
  w.Image=class extends canvas.Image{
    set src(value){
      if(typeof value==="string"&&value.startsWith("blob:")){
        const blob=objects.get(value);
        if(!blob)throw Error("Unknown local image");
        this.pending=blob.arrayBuffer().then(bytes=>{super.src=Buffer.from(bytes);});
      }else{
        this.pending=undefined;
        if(typeof value==="string"){
          if(!value.startsWith("data:image/"))throw Error("Offline images must use data or blob URLs");
          const end=value.indexOf(","),body=value.slice(end+1);
          value=value.slice(0,end).includes(";base64")?Buffer.from(body,"base64"):Buffer.from(decodeURIComponent(body));
        }
        super.src=value;
      }
    }
    get src(){return super.src;}
    async decode(){await this.pending;return super.decode();}
  };
  const prototype=w.HTMLCanvasElement.prototype;
  const backing=element=>element.real??=canvas.createCanvas(element.width,element.height);
  for(const key of ["width","height"]){
    const descriptor=Object.getOwnPropertyDescriptor(prototype,key);
    Object.defineProperty(prototype,key,{...descriptor,set(value){
      descriptor.set.call(this,value);
      if(this.real)this.real[key]=this[key];
    }});
  }
  prototype.getContext=function(type){
    if(type!=="2d")return null;
    if(!this.ctx){
      this.ctx=backing(this).getContext(type);
      const draw=this.ctx.drawImage.bind(this.ctx);
      this.ctx.drawImage=(image,...args)=>draw(image.real??image,...args);
    }
    return this.ctx;
  };
  prototype.toDataURL=function(...args){return backing(this).toDataURL(...args);};
  prototype.toBlob=function(callback,type="image/png",quality=.9){
    const data=backing(this).toBuffer(type,Math.round(quality*100));
    callback(new Blob([data],{type}));
  };
  return ()=>objects.clear();
}

// The opening uses absolute moveto and cubic Bézier commands. Measure the
// actual ridges, respecting separate subpaths on the longer strokes.
function ridgeGeometry(w){
  const cache=new WeakMap();
  function sample(path){
    const d=path.getAttribute("d")??"";
    const cached=cache.get(path);
    if(cached?.d===d)return cached;
    const points=[];
    let x=0,y=0,length=0;
    for(const part of d.match(/[A-Za-z][^A-Za-z]*/g)??[]){
      const args=part.slice(1).trim().split(/[ ,]+/).map(Number);
      if(part[0]==="M"&&args.length===2){
        [x,y]=args;
        points.push({x,y,length});
        continue;
      }
      if(part[0]!=="C"||args.length!==6)throw Error("Unexpected opening path command");
      const [x1,y1,x2,y2,x3,y3]=args;
      const x0=x,y0=y;
      for(let n=1;n<=128;n++){
        const t=n/128,s=1-t;
        const cubic=(a,b,c,d)=>s*s*s*a+3*s*s*t*b+3*s*t*t*c+t*t*t*d;
        const nx=cubic(x0,x1,x2,x3),ny=cubic(y0,y1,y2,y3);
        length+=Math.hypot(nx-x,ny-y);
        x=nx;y=ny;points.push({x,y,length});
      }
    }
    const result={d,length,points};
    cache.set(path,result);
    return result;
  }
  w.SVGElement.prototype.getTotalLength??=function(){return sample(this).length;};
  w.SVGElement.prototype.getPointAtLength??=function(value){
    const {length,points}=sample(this);
    const target=Math.min(length,Math.max(0,value));
    let low=0,high=points.length-1;
    while(high-low>1){
      const mid=(low+high)>>1;
      if(points[mid].length<target)low=mid;else high=mid;
    }
    const a=points[low],b=points[high];
    const t=(target-a.length)/(b.length-a.length||1);
    return new canvas.DOMPoint(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t);
  };
}

// JSDOM has no layout engine. Supply only the opening canvas dimensions
// and logo anchors from client-intro.css so the real renderer can run.
function sizeOpening(veil,width,height){
  const narrow=width<=640,mobile=width<=760;
  const disk=narrow?27:mobile?31:36;
  const size=narrow?25:mobile?28:34;
  const orbit=narrow?Math.min(.91*width,.55*height):Math.min(.85*width,.62*height,700);
  const context=canvas.createCanvas(1,1).getContext("2d");
  context.font='700 '+size+'px "Instrument Sans"';
  const word="imprint.";
  const lock=disk+(mobile?7:9)+context.measureText(word).width-word.length*size*.082;
  const pad=width<=380?16:mobile?Math.min(32,Math.max(18,width*.056)):Math.min(92,Math.max(24,width*.05));
  const head=height<=480?49:Math.min(93,Math.max(64,height*.09));
  Object.defineProperties(veil,{clientWidth:{value:width},clientHeight:{value:height}});
  Object.defineProperty(veil.querySelector(".imOrbit"),"clientWidth",{value:Math.round(orbit)});
  Object.defineProperty(veil.querySelector(".imLock"),"offsetWidth",{value:Math.round(lock)});
  Object.defineProperty(veil.querySelector(".imLock b"),"offsetWidth",{value:disk});
  veil.closest("#introRoot").querySelector(".introHead .brand").getBoundingClientRect=()=>
    new canvas.DOMRect(pad,(head-disk)/2,lock,disk);
}

function configure(w,width,height){
  const noop=()=>{};
  ridgeGeometry(w);
  class Observer{
    observe(element){
      if(element.classList?.contains("introVeil")&&!element.clientWidth)sizeOpening(element,width,height);
    }
    unobserve(){}disconnect(){}
  }
  Object.assign(w,{innerWidth:width,innerHeight:height,devicePixelRatio:1,ResizeObserver:Observer,IntersectionObserver:Observer,
    TextEncoder,TextDecoder,structuredClone,Blob,Response,Request,Headers,Uint8ClampedArray,Uint8Array,ArrayBuffer,DataView,
    ImageData:canvas.ImageData,Path2D:canvas.Path2D,DOMMatrix:canvas.DOMMatrix,scrollTo:noop,scrollBy:noop,
    fetch:async()=>{throw Error("No network in the offline interaction runner");},
    matchMedia:query=>{
      const matches=query.split(",").some(q=>{
        const tests=[...q.matchAll(/\((max|min)-(width|height)\s*:\s*(\d+)px\)/gi)];
        if(/prefers-reduced-motion:\s*reduce/.test(q))return process.env.MOTION!=="1"&&process.env.IMPRINT_QA_MOTION!=="1";
        if(/pointer:\s*coarse|hover:\s*none/.test(q))return width<=760;
        return tests.length>0&&tests.every(([,limit,dimension,num])=>{
          const size=dimension==="width"?width:height;
          return limit==="min"?size>=Number(num):size<=Number(num);
        });
      });
      return {matches,media:query,addListener:noop,removeListener:noop,addEventListener:noop,removeEventListener:noop};
    }});
  // Fixture bundles may replace fetch with in-memory responses. No script
  // resources are loaded by JSDOM. Block the other transport APIs as well.
  w.XMLHttpRequest=w.WebSocket=w.EventSource=undefined;
  Object.defineProperty(w,"crypto",{value:webcrypto});
  w.AbortSignal.any??=signals=>{
    const ctl=new w.AbortController();
    for(const signal of signals){
      if(signal.aborted){ctl.abort(signal.reason);break;}
      signal.addEventListener("abort",()=>ctl.abort(signal.reason),{once:true,signal:ctl.signal});
    }
    return ctl.signal;
  };
  w.AbortSignal.timeout??=ms=>{
    const controller=new w.AbortController();
    w.setTimeout(()=>controller.abort(),ms);
    return controller.signal;
  };
  Object.assign(w.Element.prototype,{scrollTo:noop,scrollIntoView:noop,scrollBy:noop,
    animate(_,options){
      const duration=typeof options==="number"?options:options?.duration??0;
      let resolve,timer;
      const animation={
        finished:new Promise(done=>{resolve=done;}),
        cancel(){w.clearTimeout(timer);},
        finish(){animation.cancel();resolve(animation);animation.onfinish?.();},
      };
      timer=w.setTimeout(()=>animation.finish(),duration);
      return animation;
    }});
  Object.assign(w.HTMLDialogElement.prototype,{
    showModal(){this.setAttribute("open","");},
    close(){this.removeAttribute("open");this.dispatchEvent(new w.Event("close"));}
  });
  // Font loading events only. These checks do not certify installed faces,
  // final typography or any layout measurements.
  w.document.fonts={load:async()=>[{status:"loaded"}],ready:Promise.resolve()};
  return canvasSupport(w);
}

async function run(name,width,height,capture){
  if(!["journey","discovery","identity","studio"].includes(name)||!(width>0&&height>0))throw Error("Expected a flow and positive viewport dimensions");
  const consoleEvents=new VirtualConsole();
  let failure;
  const fail=e=>{failure??=e?.detail??e;};
  consoleEvents.on("jsdomError",e=>{if(e.type!=="css parsing")fail(e);});
  consoleEvents.on("error",fail);
  consoleEvents.on("log",(...args)=>console.log(...args));
  const dom=new JSDOM('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div></body></html>',
    {url:"https://preview.invalid/",runScripts:"outside-only",pretendToBeVisual:true,virtualConsole:consoleEvents});
  const w=dom.window;
  const cleanup=configure(w,width,height);
  try{
    const css=path.join(output,name+".css");
    if(fs.existsSync(css)){
      const style=w.document.createElement("style");
      style.textContent=fs.readFileSync(css,"utf8");
      w.document.head.append(style);
    }
    w.eval(fs.readFileSync(path.join(output,name+".js"),"utf8"));
    if(typeof w.play!=="function")throw Error("The fixture must expose window.play(capture)");
    await w.play(async label=>{
      if(failure)throw failure;
      return capture(label,w);
    });
    if(failure)throw failure;
  }catch(error){
    const text=w.document.body.textContent??"";
    console.error(name,width,"last rendered text:",text.slice(-600));
    throw failure??error;
  }finally{
    cleanup();
    w.close();
  }
}
module.exports={run};
if(require.main===module){
  const name=process.argv[2],width=Number(process.argv[3]||390),height=Number(process.argv[4]||(width<=760?844:900));
  run(name,width,height,(label,w)=>{
    console.log(name,width,label,w.document.body.textContent.trim().slice(0,100));
  }).catch(error=>{console.error(error);process.exitCode=1;});
}
