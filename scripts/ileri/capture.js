// Runs inside a network-denied, sandboxed preview frame.
function installReplay(part,run){
  // Test the application’s reduced-motion JS branch without changing the
  // system preference. CSS-only media rules still use the actual device.
  if(location.hash==="#reduce"){
    const native=window.matchMedia.bind(window);
    window.matchMedia=query=>/prefers-reduced-motion:\s*reduce/.test(query)?native("all"):native(query);
  }
  const send=(type,fields)=>parent.postMessage({part,run,type,...fields},"*");
  for(const key of ["localStorage","sessionStorage"]){
    const m=new Map();
    Object.defineProperty(window,key,{configurable:true,value:{
      setItem:(k,v)=>m.set(String(k),String(v)),getItem:k=>m.get(String(k))??null,
      removeItem:k=>m.delete(String(k)),clear:()=>m.clear(),key:n=>[...m.keys()][n]??null,get length(){return m.size}
    }});
  }
  // SVG <image> is not in document.images. Keep the original bytes until
  // the application revokes its object URL, without allowing network access.
  const blobs=new Map();
  const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
  URL.createObjectURL=object=>{
    const url=create(object);
    if(object instanceof Blob)blobs.set(url,object);
    return url;
  };
  URL.revokeObjectURL=url=>{blobs.delete(url);revoke(url)};
  const embedded=blob=>new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
  });
  window.fetch=async()=>{throw Error("Network is disabled in this replay")};
  const fail=e=>send("failure",{message:String(e?.stack||e).slice(0,700),text:document.body.innerText.slice(-600)});
  addEventListener("error",e=>fail(e.error||e.message));
  addEventListener("unhandledrejection",e=>fail(e.reason));
  addEventListener("load",async()=>{
    try{
      const logs=[];
      let printSlot;
      const start=performance.now();
      await document.fonts.ready;
      await window.play(async label=>{
        await new Promise(r=>requestAnimationFrame(r));
        const slot=document.querySelector("[data-print-slot]");
        if(slot)printSlot={className:slot.className,width:slot.getBoundingClientRect().width};
        const root=document.body.cloneNode(true);
        const tree=[...document.body.querySelectorAll("*")];
        const copy=[...root.querySelectorAll("*")];
        for(const a of document.getAnimations()){
          const el=copy[tree.indexOf(a.effect?.target)];
          if(!el||a.animationName||a.transitionProperty||!a.effect)continue;
          const frames=a.effect.getKeyframes().map(({computedOffset,...props})=>props);
          // Save the live destination, too. Different device scales can round
          // inline text and illustration bounds to different fractions of a pixel.
          let landing;
          if(el.matches('[data-testid="naming-fingerprint"]')){
            const parent=a.effect.target.parentElement;
            const box=parent.querySelector("[data-print-target]").getBoundingClientRect();
            const origin=parent.getBoundingClientRect();
            landing={x:box.left-origin.left+box.width/2-142.5,
              y:box.top-origin.top+box.height/2-132,width:box.width};
          }
          el.dataset.recordedMotion=JSON.stringify({frames,timing:a.effect.getTiming(),landing,departure:landing?printSlot:undefined});
        }
        root.querySelectorAll("script,link,iframe").forEach(e=>e.remove());
        for(const selector of ["canvas","input","textarea","select"]){
          const items=document.body.querySelectorAll(selector);
          root.querySelectorAll(selector).forEach((c,i)=>{
            const src=items[i];
            if(selector==="canvas"){
              if(src.width&&src.height)c.dataset.poster=src.toDataURL();
            }else if(selector==="input"){c.setAttribute("value",src.value);c.toggleAttribute("checked",src.checked)}
            else if(selector==="select")[...c.options].forEach((o,j)=>o.toggleAttribute("selected",j===src.selectedIndex));
            else c.textContent=src.value;
          });
        }
        for(const a of root.querySelectorAll("a[href]")){a.removeAttribute("target");a.href="#"}
        for(const e of root.querySelectorAll("img[src]"))if(!e.getAttribute("src").startsWith("data:")){
          if(e.src.startsWith("blob:")){
            const src=[...document.images].find(img=>img.src===e.src);
            // A fast transition can reach Files before the blob image decodes.
            if(src&&!src.complete)await src.decode();
            if(!src?.naturalWidth)throw Error("Unresolved image in "+label);
            const c=document.createElement("canvas");c.width=src.naturalWidth;c.height=src.naturalHeight;
            c.getContext("2d").drawImage(src,0,0);e.src=c.toDataURL();
          }else throw Error("Asset not embedded in "+label);
        }
        for(const image of root.querySelectorAll("svg image")){
          const href=image.href.baseVal;
          if(href.startsWith("data:image/"))continue;
          const blob=blobs.get(href);
          if(!blob?.type.startsWith("image/"))throw Error("Unresolved SVG image in "+label);
          image.setAttribute("href",await embedded(blob));
          image.removeAttributeNS("http://www.w3.org/1999/xlink","href");
        }
        const scroll=[];
        [...document.body.querySelectorAll("*")].forEach(el=>{if(el.scrollTop||el.scrollLeft)scroll.push([el.className?.toString()?.slice(0,70),el.scrollTop,el.scrollLeft])});
        const visible=el=>el.getClientRects().length&&getComputedStyle(el).visibility!=="hidden";
        const controls=Array.from(document.querySelectorAll("button:enabled,input:enabled,a[href]")).filter(visible);
        const small=controls.filter(el=>{const rect=el.getBoundingClientRect();return (rect.width<24||rect.height<24)&&![...(el.labels||[])].some(l=>{const r=l.getBoundingClientRect();return r.width>=24&&r.height>=24})}).map(el=>(el.innerText||el.getAttribute("aria-label")||el.type).slice(0,50));
        const overflow=Math.max(0,document.documentElement.scrollWidth-innerWidth,...Array.from(document.querySelectorAll("dialog[open]"),e=>e.scrollWidth-e.clientWidth));
        const animations=document.getAnimations().map(a=>[a.animationName||a.constructor.name,a.effect?.getTiming().duration]);
        const m={label,width:innerWidth,height:innerHeight,at:Math.round(performance.now()-start),controls:controls.length,small,overflow,animations,scroll};
        logs.push(m);
        send("state",{m,html:root.outerHTML});
      });
      send("done",{count:logs.length});
    }catch(e){fail(e)}
  },{once:true});
}
