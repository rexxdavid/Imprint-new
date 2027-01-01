import {fixture,change,story} from "./studio";

const delay=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
const root="dialog.imprintStudio[open]";
const get=(selector:string)=>document.querySelector<HTMLElement>(root+" "+selector);
const entries=()=>document.querySelector<HTMLButtonElement>('[data-testid="open-studio"]:enabled');
async function until<T>(check:()=>T,label:string){
  const start=Date.now();
  while(Date.now()-start<14_000){
    const value=check();
    if(value)return value;
    await delay(24);
  }
  throw Error("Studio timed out waiting for "+label+". Visible text: "+document.body.textContent?.slice(-420));
}
function verify(condition:unknown,problem:string):asserts condition{
  if(!condition)throw Error("Studio fixture: "+problem);
}
async function press(label:string,area=""){
  const button=await until(()=>Array.from(document.querySelectorAll<HTMLButtonElement>(root+" "+area+" button:enabled"))
    .find(b=>b.textContent?.trim()===label||b.title===label),label);
  button.click();
  await delay(42);
}
async function fill(label:string,value:string){
  const field=await until(()=>get('textarea[aria-label="'+label+'"]') as HTMLTextAreaElement|null,label);
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(field,value);
  field.dispatchEvent(new Event("input",{bubbles:true}));
  await delay(38);
  verify(field.value===value,"lost "+label);
}

// Walk the real portal with the original motion preferences and timings.
// No direct component state edits. A simulated reviewer responds separately.
export async function play(capture:(label:string)=>Promise<void>){
  const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let sections:string|undefined;
  const phone=window.matchMedia("(max-width:760px)").matches;
  const checkLabels=(selector:string,expected:string[])=>{
    const buttons=Array.from(document.querySelectorAll<HTMLButtonElement>(root+" "+selector+" button"));
    verify(buttons.length===expected.length,"Unexpected switcher size");
    buttons.forEach((button,i)=>{
      const label=button.innerText.trim().replace(/\s+/g," ");
      verify(label===expected[i],button.title+" showed "+label);
      verify(button.title&&button.getAttribute("aria-label")?.includes(button.title),"Missing full tab name");
      const text=button.querySelector("span")??button;
      verify(text.scrollWidth<=text.clientWidth+1&&text.scrollHeight<=text.clientHeight+1,"Clipped tab "+label);
    });
  };
  const snap=async(name:string,selector?:string)=>{
    if(selector)await until(()=>get(selector),selector);
    await delay(40);
    if(name.startsWith("board-"))checkLabels("nav",phone?["01 FL","02 CB","03 NS"]:["01 First light","02 Coffee break","03 Night shift"]);
    if(["set","layout","revised","item-0","item-1","item-2"].includes(name)){
      checkLabels("nav",phone?["All three","MR","DB","CCC"]:["All three","Morning roast","Drip bags","Café counter card"]);
      checkLabels(".seg",["In use","Layout sketches"]);
    }
    if(name.startsWith("case-")||["story","guide","files"].includes(name)){
      checkLabels("nav",["Case study","Your story","Guide","Files"]);
    }
    if(["set","item-0","item-1","item-2","case-0","story","guide","files"].includes(name)){
      const context=get(".studioCanvas>.studioContext");
      verify(!!get("header .studioLabel")?.getClientRects().length!==phone,"Unexpected stage title in the header");
      verify(context&&!!context.getClientRects().length===phone&&context.textContent===get("nav")?.getAttribute("aria-label"),
        "Missing stage context in the content");
      const tabs=Array.from(document.querySelectorAll<HTMLButtonElement>(root+" nav button"));
      verify(tabs.length===4&&tabs.filter(t=>t.getAttribute("aria-pressed")==="true").length===1,"Ambiguous tab state");
      const geometry=tabs.map(t=>{
        const {left,top,width,height}=t.getBoundingClientRect();
        verify(height>=44&&width>=44&&left>=0&&left+width<=innerWidth+1,"Studio tab outside viewport");
        const style=getComputedStyle(t);
        verify(style.borderRadius==="32px"&&style.textDecorationLine==="none"&&
          style.backgroundColor===(t.getAttribute("aria-pressed")==="true"?"rgb(32, 36, 29)":"rgba(0, 0, 0, 0)"),"Studio tab style changed");
        return [left,top,width,height,style.fontSize,style.fontWeight];
      });
      sections??=JSON.stringify(geometry);
      verify(sections===JSON.stringify(geometry),"Tab geometry changed on "+name);
    }
    await capture("studio-"+name);
  };
  const motion=async(stage:string,name:string)=>{
    if(reduced)return;
    const target='[data-testid="transition-'+stage+'"]';
    await until(()=>get(target),stage);
    await delay(440);
    await snap(name,target);
  };
  const progress=async(label:string,name:string)=>{
    await until(()=>get("main h1")?.textContent===label,label);
    await snap(name,'[data-testid="studio-fingerprint"]');
  };
  const tab=async(n:number)=>{
    const button=await until(()=>document.querySelectorAll<HTMLButtonElement>(root+" nav button")[n],"tab "+n);
    button.click();
    await until(()=>button.getAttribute("aria-pressed")==="true","selected tab "+n);
  };
  (await until(entries,"eligible Studio entry")).click();
  const run=fixture();
  verify(run.events.join()==="setup","entry must not start a worker");
  await motion("core-elements","core");
  // Demo rows 50 and 51 are two identical references to one transition.
  // Capture it again before it finishes, then record the real approval separately.
  if(!reduced)await snap("core-pick",'[data-testid="transition-core-elements"]');
  await snap("core-confirm",".coreSignature img");
  await press("Develop core elements");
  for(let i=0;i<3;i++){
    await until(()=>get("main small")?.textContent?.includes("0"+(i+1)+" of 03"),"core research "+i);
    await snap("core-study-"+i,'[data-testid="studio-fingerprint"]');
    await press("Next","footer");
  }
  await snap("core-ready",".coreDetail img");
  await press("See three moodboards");
  for(let i=0;i<3;i++){
    await tab(i);
    await snap("board-"+i,".composition img");
    verify(get(".explain h1")?.textContent===run.screen.boards[i].title,"moodboard mismatch");
  }
  await tab(0);
  await press("Core element");
  await snap("element","dialog[open] .element img");
  await press("Close ×","dialog[open]");
  verify(run.events.join()==="setup,start","preview selected a moodboard");
  await press("Use this moodboard");
  await motion("brand-applications","bag");
  await progress("Studying your moodboard.","planning");
  await progress("Developing your applications.","applications");
  await until(()=>document.querySelectorAll(root+" .cards img").length===3,"all three proofs");
  await snap("set");
  await press("Layout sketches");
  await until(()=>document.querySelectorAll(root+" .sketchLogo").length===3,"logo on each sketch");
  await snap("layout",".sketchSheet");
  await press("In use");
  for(let i=0;i<3;i++){
    await tab(i+1);
    await snap("item-"+i,".media img");
    verify(get("main h1")?.textContent===run.screen.applications[i].title,"application mismatch");
  }
  await tab(2);
  const before=run.screen.applications.map(a=>a.image);
  await press("Request a change");
  await fill("Change note",change);
  await snap("change");
  await press("Keep note");
  await press("All three","footer");
  await snap("saved-note",".pending");
  await press("Back","header");
  await until(()=>!document.querySelector(root),"return to identity");
  (await until(entries,"resume saved work")).click();
  await press("Review changes (1)");
  verify((get('textarea[aria-label="Change note"]') as HTMLTextAreaElement)?.value===change,"note lost on reopen");
  await press("Apply change");
  await progress("Applying your note.","applying");
  await until(()=>document.querySelectorAll(root+" .cards img").length===3,"revised coffee box");
  verify(run.screen.applications.every((a,i)=>(a.image!==before[i])===(i===1)),"unexpected proof revision");
  await snap("revised");
  await press("Review before approval");
  await snap("inspection","dialog[open]");
  await press("I checked all three");
  await fill("Case study story",story);
  await snap("edit-story",".storyReview");
  await press("Approve and reveal");
  await motion("brand-reveal","curtain");
  await progress("Studying your moodboard.","research");
  await progress("Making your PDF.","assembly");
  await progress("Checking the PDF.","checking");
  await until(()=>get("main h1")?.textContent==="Your files are ready for review.","pending review");
  verify(!run.screen.delivery&&!get(".caseWrap"),"premature delivery");
  await snap("pending-review");
  await press("Check review status");
  verify(!run.screen.delivery,"polling released a pending kit");
  run.review();
  await press("Check review status");
  if(!reduced)await snap("count",'[aria-label="Your case study is ready"]');
  const delivery=fixture().screen.delivery!;
  verify(delivery.story.includes("whole beans and drip bags")&&delivery.story.includes("We are launching in Abuja.")&&
    delivery.story.includes("We plan to add stockists in Jos later.")&&!/cold brew/i.test(delivery.story),
    "Confirmed offers, proposal or launch changed at delivery");
  let cover:string|undefined;
  for(let i=0;i<delivery.pages.length;i++){
    await snap("case-"+i,'.fullpage[aria-label="Enlarge Case study · Page '+(i+1)+'"] img');
    const kind=delivery.spreads?.[i].kind;
    if(phone&&kind==="cover"){
      cover=get(".mobileView .art img")?.getAttribute("src")??undefined;
      verify(cover,"cover unavailable");
    }
    if(phone&&kind==="story"){
      verify(get(".mobileView .art img")?.getAttribute("src")===cover,
        "mobile story substituted a moodboard for the approved cover");
      verify(get(".mobileView h1")?.textContent===run.screen.boards[0].opening,
        "mobile story lost the approved opening line");
    }
    if(phone&&kind==="board"){
      const board=get(".mobileView .complete img")?.getAttribute("src");
      verify(board&&board!==cover,"moodboard lost its own page");
    }
    await press(i===delivery.pages.length-1?"Your story":"Next","footer");
  }
  await snap("story",".narrative p");
  verify(Array.from(document.querySelectorAll(root+" .narrative p")).map(e=>e.textContent).join("\n\n")===story,"story changed");
  await press("Brand guide","footer");
  await snap("guide",".guidePic img");
  await press("Get the files","footer");
  await snap("files",".downloads");
  verify(document.querySelectorAll(root+" .downloads button").length===3,"missing download");
  // Exercise the actual download handler. Capture the Blob sent to the
  // download link, without writing test files to the user's Downloads folder.
  const buttons=document.querySelectorAll<HTMLButtonElement>(root+" .downloads button");
  const urls=new Map<string,Blob>(),links:HTMLAnchorElement[]=[];
  const create=URL.createObjectURL;
  URL.createObjectURL=object=>{
    const url=create.call(URL,object);
    if(object instanceof Blob)urls.set(url,object);
    return url;
  };
  const record=(e:MouseEvent)=>{
    if(e.target instanceof HTMLAnchorElement&&e.target.download){
      e.preventDefault();
      links.push(e.target);
    }
  };
  document.addEventListener("click",record,true);
  try{
    for(const [i,key] of [delivery.pdf,delivery.guide,delivery.kit].entries()){
      buttons[i].click();
      const link=await until(()=>links[i],"prepared download "+i);
      const blob=urls.get(link.href);
      verify(blob&&link.download==="Dawnfold - "+["Case study.pdf","Brand guide.pdf","Brand kit.zip"][i],"wrong file or name");
      const digest=await crypto.subtle.digest("SHA-256",await blob.arrayBuffer());
      verify(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("")===key,"download content changed");
      await until(()=>!buttons[i].disabled&&get('.words [role="status"]')?.textContent==="Download prepared.","prepared status");
      const file=await fetch("/api/studio?asset="+key);
      const bytes=new Uint8Array(await file.arrayBuffer());
      if(key===delivery.kit){
        const zip=new DataView(bytes.buffer);
        verify(zip.getUint32(bytes.length-22,true)===0x06054b50,"missing ZIP directory");
        const count=zip.getUint16(bytes.length-12,true);
        verify(count===delivery.kitFileCount,"ZIP file count differs from the verified manifest");
        verify(get(".downloads button:last-child small")?.textContent===count+" files · ZIP ↓","wrong kit label");
      }
      verify(file.ok&&bytes.length>1024&&(key===delivery.kit?bytes[0]===80&&bytes[1]===75:bytes[0]===37&&bytes[1]===80),
        "unreadable delivery");
    }
    verify(links.length===3,"duplicate downloads");
  }finally{
    URL.createObjectURL=create;
    document.removeEventListener("click",record,true);
  }
  await press("Done","footer");
  await until(()=>!get("main"),"exit after download");
  verify(run.events.join()==="setup,start,select,keep_note,request_change,approve","unexpected duplicate or missing action");
}
