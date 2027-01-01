// Loaded only by the loopback test server with ?audit=1. Not in the download.
(async()=>{
 // Prevent a stationary pointer over a new iframe from injecting a
 // hover transition into the recorded intro and research timelines.
 $("grid").style.pointerEvents="none";
 const measurements=[];
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 async function until(match){for(let n=0;n<300;n++){if(match())return;await wait(20)}throw Error("Timed out at "+rows[index].id)}
 const banner=document.createElement("p");document.body.prepend(banner);banner.style.padding="8px 2.5%";
 const save=()=>fetch("/metrics",{method:"POST",headers:{"x-preview-id":"__TOKEN__"},body:JSON.stringify(measurements)}).then(r=>{if(!r.ok)throw Error("Unable to save measurements")});
 try{
   for(const mobile of [false,true]){
     phone=mobile;
     for(let i=0;i<rows.length;i++){
       show(i);
       const r=rows[i];banner.textContent="Measuring "+size()[0]+" · "+(i+1)+" / "+rows.length+" · "+r.id;
       await until(()=>loaded&&panes.every(p=>p.info));
       stop();
       const samples=[];
       for(const frac of r.id==="identity-to-type"?[0,.23,.29,.36,.39,.44,.54,.65,.82,1]:r.kind==="motion"?[0,.23,.54,.82,1]:[1]){
         const ms=Math.round(frac*span);
         seek(ms);post("sample",{ms});
         await until(()=>panes.every(p=>p.sampled===ms));
         samples.push(panes.map(p=>p.info));
       }
       measurements.push({id:r.id,width:size()[0],ms:span,paths:panes.map(p=>p.paths),tracks:r.kind==="motion"&&!r.extra?panes.map(p=>p.tracks):undefined,problem:problem?$("msg").textContent:"",samples});
       if(measurements.length%20===0)await save();
     }
   }
   await save();banner.textContent="Completed "+measurements.length+" browser comparisons";
 }catch(e){banner.textContent=String(e);if(measurements.length)await save()}
})();
