import { interview } from "./discovery";

const delay=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
const id=(value:string)=>'[data-testid="'+value+'"]';
const query=(selector:string)=>document.querySelector<HTMLElement>(selector);

async function until<T>(read:()=>T, description:string):Promise<NonNullable<T>>{
  const start=Date.now();
  while(Date.now()-start<12000){
    const result=read();
    if(result)return result;
    await delay(25);
  }
  throw Error("Discovery timed out waiting for "+description);
}
const wait=(selector:string)=>until(()=>query(selector),selector);
async function click(selector:string){
  const el=await wait(selector+":not(:disabled)");
  el.click();
  await delay(35);
}
async function press(label:RegExp,scope=""){
  const candidates=()=>Array.from(document.querySelectorAll<HTMLButtonElement>(scope+" button:enabled"))
    .filter(btn=>label.test(btn.textContent?.trim()??""));
  const button=await until(()=>{
    const matches=candidates();
    return matches.find(btn=>btn.getClientRects().length)||matches[0];
  },label.toString());
  button.click();
  await delay(35);
}
async function fill(selector:string,value:string,index=0){
  const input=await until(()=>document.querySelectorAll<HTMLInputElement|HTMLTextAreaElement>(selector+":enabled")[index],selector+" "+index);
  const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),"value")!.set!;
  setter.call(input,value);
  input.dispatchEvent(new Event("input",{bubbles:true}));
  await delay(25);
  if(input.value!==value)throw Error("Discovery input did not retain "+selector);
}

// Read the download locally, without sending a file to the browser's Downloads folder.
async function checkReviewExport(){
  const menu=await wait(id("naming-nav")+" [data-header-actions]");
  const trigger=menu.querySelector("summary")!;
  trigger.click();
  const button=await wait(id("naming-export"));
  const create=URL.createObjectURL;
  const urls=new Map<string,Blob>();
  let file:Blob|undefined;
  URL.createObjectURL=object=>{
    const url=create.call(URL,object);
    if(object instanceof Blob)urls.set(url,object);
    return url;
  };
  const record=(e:MouseEvent)=>{
    const link=e.target;
    if(!(link instanceof HTMLAnchorElement)||!link.download)return;
    e.preventDefault();
    if(link.download==="IMPRINT_Naming_Review.txt")file=urls.get(link.href);
  };
  document.addEventListener("click",record,true);
  try{
    button.focus();
    button.click();
    // Assert the synchronous focus handoff before another frame can take focus during Blob I/O.
    if(menu.hasAttribute("open")||document.activeElement!==trigger)throw Error("Export did not return focus to More options");
    if(!file||!(await file.text()).includes("Dawnfold · Saved"))throw Error("Missing saved name in Export review");
  }finally{
    URL.createObjectURL=create;
    document.removeEventListener("click",record,true);
  }
}

async function checkPrivacyReturn(expected:string){
  await click(id("naming-nav")+" [data-header-actions] summary");
  await click(id("naming-nav")+" "+id("ava-privacy"));
  await wait("#privacy-title");
  if(query(id("naming-studio"))?.getClientRects().length)throw Error("Naming visible behind Privacy");
  await press(/^Cancel$/,'[aria-labelledby="privacy-title"]');
  await wait(id("naming-review"));
  if(!query(expected)?.getClientRects().length)throw Error("Lost Naming position after cancelling Privacy");
}

// Operate the same controls a founder uses. Reduced-motion sessions skip
// transient labels when the production component omits that transition.
export async function play(capture:(label:string)=>Promise<void>){
  const snapshot=async(label:string)=>{
    const bar=query(id("naming-nav"))||query(id("ava-header"));
    if(bar&&document.documentElement.clientWidth){
      const menu=bar.querySelector<HTMLDetailsElement>("[data-header-actions]");
      const trigger=menu?.querySelector("summary");
      if(!menu||!trigger||menu.open)throw Error("Expected one collapsed actions menu on "+label);
      const current=bar.querySelector<HTMLElement>('[aria-current="step"]')!;
      const mobile=window.innerWidth<=760;
      const centre=(current.parentElement===bar?current:current.parentElement!).getBoundingClientRect();
      if(mobile?centre.width>0:!centre.width||Math.abs(centre.left+centre.width/2-window.innerWidth/2)>1)
        throw Error("Unexpected stage placement on "+label);
      if(["foundation-conversation","name-brief","name-saved"].includes(label)){
        const target=trigger.getBoundingClientRect();
        if(target.width<44||target.height<44)throw Error("More options too small");
        trigger.click();
        const context=menu.querySelector<HTMLElement>("[data-menu-stage]");
        if(!context||context.textContent!==current.textContent||!!context.getClientRects().length!==mobile)
          throw Error("More options lost the current stage on "+label);
        const opened=trigger.getBoundingClientRect();
        const dots=trigger.querySelector("svg")!.getBoundingClientRect();
        if(Math.abs(opened.top-target.top)>1||Math.abs(opened.left-target.left)>1||
          Math.abs(dots.top+dots.height/2-opened.top-opened.height/2)>1||
          Math.abs(dots.left+dots.width/2-opened.left-opened.width/2)>1||
          !["none","normal"].includes(getComputedStyle(trigger,"::after").content))
          throw Error("More options shifted or gained an accordion marker on "+label);
        const actions=[id("ava-privacy"),id("ava-exit")];
        if(label==="name-saved")actions.push(id("naming-export"));
        for(const selector of actions){
          const box=menu.querySelector(selector)?.getBoundingClientRect();
          if(!box||box.width<44||box.height<44||box.left<0||box.right>window.innerWidth+1||box.bottom>window.innerHeight)
            throw Error("Missing or clipped "+selector+" on "+label);
        }
        trigger.dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,key:"Escape"}));
        if(menu.open||document.activeElement!==trigger)throw Error("More options did not return focus");
        trigger.click();
        bar.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}));
        if(menu.open)throw Error("Outside tap did not dismiss More options");
        trigger.blur();
      }
    }
    if(label==="name-brief"||label==="name-done"){
      const bar=await wait(id("naming-nav"));
      if(query(id("ava-header"))||!bar.querySelector(id("ava-exit"))||!bar.querySelector(id("naming-close"))||
        !bar.querySelector('[aria-current="step"]'))throw Error("Naming must use one complete navigation bar");
      if(bar.scrollWidth>window.innerWidth+1)throw Error("Naming controls overflow the viewport");
    }
    await capture(label);
  };
  const shot=async(label:string,selector?:string)=>{
    if(selector)(await wait(selector)).scrollIntoView({block:"center"});
    await delay(35);
    await snapshot(label);
  };
  await wait("#introRoot");
  if(query('[data-intro-phase="intro"]'))await shot("foundation-opening");
  await wait('[data-intro-phase="ready"]');
  await shot("foundation-landing");
  await click(id("intro-start"));
  await wait(id("ava-intake"));
  await shot("foundation-intake");
  await click('button[aria-label="Add Brand name"]');
  await fill('dialog[open] input[data-first]',"Dawnfold");
  await shot("foundation-kept-name");
  await press(/^Save name/,"dialog[open]");
  await press(/^Review details/,id("ava-intake"));
  await press(/^Meet Ava/,id("ava-intake"));
  const named=await wait(id("ava-welcome"));
  if(!named.textContent?.includes("Dawnfold"))throw Error("Kept name missing on welcome");
  await shot("foundation-hello-name");
  // Re-enter from intake with a clean draft, before any session is created.
  window.dispatchEvent(new Event("offline-fresh-intake"));
  await until(()=>query(id("ava-intake"))||query('[data-intro-phase="ready"]'),"fresh intake");
  if(query(id("intro-start")))await click(id("intro-start"));
  await press(/^Start from scratch/,id("ava-intake"));
  await wait(id("ava-welcome"));
  await fill(id("ava-name"),"Ada Nwosu");
  await shot("foundation-hello");
  await click(id("ava-start"));
  await click(id("ava-starting-from-scratch"));
  await click(id("ava-semantic-consent"));
  await shot("foundation-consent");
  await click(id("ava-save-consent"));
  await wait(id("ava-mode-voice"));
  await shot("foundation-speech");
  await click(id("ava-mode-voice"));
  await wait(id("ava-audio-consent"));
  await shot("foundation-voice-permission");
  if(document.documentElement.clientWidth){
    const footer=await wait(id("ava-voice-footer"));
    const pane=await wait('[role="region"][aria-labelledby="voice-title"]');
    const buttons=Array.from(footer.querySelectorAll("button"));
    if(buttons.length!==2||!buttons[0].matches(id("ava-audio-consent"))||buttons[1].textContent!=="Cancel")
      throw Error("Both voice choices must be in the permission footer");
    const top=footer.getBoundingClientRect().top;
    for(const offset of [0,pane.scrollHeight,0]){
      pane.scrollTop=offset;
      const box=footer.getBoundingClientRect();
      if(Math.abs(box.bottom-innerHeight)>1||Math.abs(box.top-top)>1||pane.getBoundingClientRect().bottom>box.top+1)
        throw Error("Voice permission footer moved or covered the terms");
      for(const button of buttons){
        const rect=button.getBoundingClientRect();
        if(rect.height<44||rect.width<44||rect.left<0||rect.right>innerWidth+1||rect.top<box.top||rect.bottom>box.bottom)
          throw Error("Voice permission choice clipped or too small");
      }
    }
  }
  // Exercise the voice choice without granting access to the microphone.
  await press(/^Cancel$/);
  await click(id("ava-mode-write"));
  for(const [field,,answer] of interview){
    await fill(id("ava-answer"),answer);
    if(field==="offer")await shot("foundation-conversation");
    await click(id("ava-send"));
    await until(()=>query(id("ava-answer"))&&!(query(id("ava-answer")) as HTMLTextAreaElement).value,"answer accepted");
  }
  await click(id("ava-review"));
  const recap=await wait(id("ava-answer-review"));
  for(const [,,answer] of interview)if(!recap.textContent?.includes(answer))throw Error("Original answer missing in private recap: "+answer);
  await shot("foundation-recap");
  await click(id("ava-finish"));
  await wait(id("ava-closing"));
  if(query(id("ava-closing"))?.innerText.includes(interview[7][2]))throw Error("Declined answer published in Closing Review");
  await shot("foundation-closing");
  await fill('[data-field="price"]',"₦4,500–₦12,000");
  await click(id("ava-save-topup"));
  await wait(id("ava-topup-saved"));
  await fill('[data-field="channels"]',"Weekend markets");
  await shot("foundation-add-details",id("ava-topup"));
  await click(id("ava-save-topup"));
  await until(()=>!query(id("ava-topup")),"both additional answers saved");
  const correction=Array.from(document.querySelectorAll("summary")).find(node=>node.textContent?.includes("Correct a saved answer"));
  if(!correction)throw Error("Closing Review did not reopen after two saves");
  correction.click();
  await press(/^Where customers buy/,id("ava-closing"));
  await fill('[data-field="channels"]',"Online orders and cafés");
  await shot("foundation-correction",id("ava-topup"));
  await click(id("ava-save-topup"));
  await until(()=>!query(id("ava-topup")),"updated channels saved");
  const range=id("ava-range");
  await fill(range+" input","Whole beans");
  await press(/^Add another lead offer/,range);
  await fill(range+" input","Drip bags",1);
  await shot("foundation-heroes",range);
  await press(/^Suggest a concept/,range);
  const proposed=["Cold brew","Offer a chilled option for the bus ride","Ready to drink coffee","Same tier as drip bags","A returnable glass bottle with a sunrise stripe","Take the sisters’ first cup on the road"];
  for(const [i,text] of proposed.entries())await fill(range+" fieldset input",text,i);
  await shot("foundation-concept",range+" fieldset");
  await press(/^Confirm lead offers and concepts/,range);
  await until(()=>query(range+" summary")?.textContent?.includes("Confirmed lead offers"),"founder-approved offers");
  await fill(id("ava-name-check")+" input","Abuja");
  await shot("foundation-spelling",id("ava-name-check"));
  await click(id("ava-save-names"));

  const strategy='dialog[aria-label="Your brand directions"][open]';
  await wait(strategy);
  await click(strategy+' input[type="checkbox"]');
  await shot("foundation-direction-brief");
  await press(/^Start research/,strategy);
  await shot("foundation-research");
  await fill(strategy+" textarea","Ready for the first bus, with time to finish a good cup of coffee.");
  await shot("foundation-check");
  await press(/^See directions/,strategy);
  await until(()=>query(strategy+' [data-phase="intro"]')||query("#direction-0"),"directions");
  if(query(strategy+' [data-phase="intro"]'))await shot("foundation-transition");
  for(const i of [0,1,2]){
    await click("#direction-"+i);
    await shot("foundation-directions"+i);
  }
  // Test the change-direction path, ending with the founder's chosen direction.
  for(const i of [0,2,1]){
    await click("#direction-"+i);
    await press(new RegExp("^Choose 0"+(i+1)),strategy);
    await wait(id("ava-open-naming"));
    await shot("foundation-handoff"+i);
    if(i!==1){
      await press(/^Change direction/,strategy);
      await press(/^Compare again/,strategy);
    }
  }
  await click(id("ava-open-naming"));
  await until(()=>query(id("transition-naming"))||query(id("naming-brief")),"Naming opening");
  if(query(id("transition-naming")))await shot("name-opening");
  await wait(id("naming-brief"));
  await shot("name-brief");
  await click(id("naming-edit-facts"));
  // The founder explicitly includes both notes in the Naming brief.
  await press(/^Review all/,id("naming-evidence"));
  for(const input of Array.from(document.querySelectorAll<HTMLInputElement>(id("naming-evidence")+" input:not(:checked)"))){
    input.click();
    await delay(35);
  }
  const evidence=query(id("naming-evidence"))?.textContent??"";
  for(const fact of ["Enugu","We are launching in Abuja","We plan to add stockists in Jos later","₦4,500–₦12,000","Online orders and cafés"]){
    if(!evidence.includes(fact))throw Error("Missing Naming evidence: "+fact);
  }
  if(/Ada Nwosu|Cold brew|Weekend markets|rather not name|Similar brands/.test(evidence))throw Error("A contact or unconfirmed idea escaped into the brief");
  if((query(id("naming-market")) as HTMLInputElement)?.value!=="Abuja")throw Error("Wrong launch market");
  if(!evidence.includes(interview[0][2])||!evidence.includes(interview[1][2]))throw Error("The original offer or audience quote changed");
  await shot("name-evidence");
  await press(/^Show less/,id("naming-evidence"));
  for(const [field,value] of Object.entries({
    businessModel:"Direct sales and wholesale",job:"Brew coffee without a machine",price:"Mid-range",character:"Bright and direct",
    audience:"Busy Abuja commuters",channels:"Online orders and cafés",
  })){
    const selector=id("naming-"+field);
    if(query(selector))await fill(selector,value);
  }
  await shot("name-facts");
  await press(/^Keep changes/,"dialog[open]");
  await click(id("naming-edit-preferences"));
  if(query(id("naming-language"))||query(id("naming-marks")))throw Error("Place spelling incorrectly forced cultural naming");
  const balance=await wait(id("naming-balance")) as HTMLSelectElement;
  balance.value="regional";
  balance.dispatchEvent(new Event("change",{bubbles:true}));
  await shot("name-prefs");
  await press(/^Save preferences/,"dialog[open]");
  await click(id("naming-edit-words"));
  await fill(id("naming-avoid"),"Buzz, fuel");
  await fill(id("naming-notes"),"Keep it easy to say at a busy coffee counter.");
  await shot("name-avoid");
  await press(/^Save notes/,"dialog[open]");
  const checkNameLayout=()=>{
    const page=query(id("naming-studio"));
    if(!page||page.querySelector('[aria-label="Naming briefs"],[data-testid="naming-history"],[data-testid^="naming-mode-"]')||
       /Current rounds|10 coffee names|10 open names/i.test(page.innerText))throw Error("Extra Naming toolbar or category label");
  };
  for(const more of [false,true]){
    if(more)await click(id("naming-more"));
    await click(id("naming-review-brief"));
    await click(id("naming-approval"));
    await click(id("naming-consent"));
    if(!more)await shot("name-review");
    await click(id("naming-start"));
    const research=await wait(id("naming-research"));
    if(query(id("naming-pause-motion")))throw Error("Unexpected motion control");
    const update=await wait('[data-research-status]');
    const fingerprint=await wait(id("naming-fingerprint"));
    // Check both the illustrated and word-only rounds, including reduced motion.
    const bounds=update.getBoundingClientRect();
    if(!update.querySelector('[role="status"][aria-live="polite"]')?.textContent?.trim()||
      bounds.height>1||bounds.width>1||getComputedStyle(update).clipPath==="none"||
      getComputedStyle(update).display==="none"||fingerprint.hidden||
      !fingerprint.getBoundingClientRect().width||!query(id("naming-cancel"))||
      Array.from(research.children).some(el=>!el.matches("[data-print-slot],[data-research-status]"))){
      throw Error("Naming should show only the fingerprint, with accessible progress and separate controls");
    }
    if(!more)await shot("name-study");
    await wait(id("naming-review"));
    const art=query(id("naming-review")+" [data-research-scene]");
    if(!!art===more)throw Error("Unexpected saved Naming illustration");
    if(!query(id("naming-review"))?.textContent?.includes(more?"Dawnfold":"Early Route"))throw Error("Wrong name round");
    if(query('[data-motion="revealing"]')){
      await snapshot(more?"name-wordflight":"name-flight");
      await until(()=>!query('[data-motion="revealing"]'),"Naming reveal");
    }
    await shot(more?"name-words":"name-results");
    checkNameLayout();
  }
  // An older set is still available on request without displacing the results.
  const earlier=await wait(id("naming-earlier-0"));
  const notes=earlier.closest("details");
  // Chromium can give descendants of closed details a layout rectangle.
  // Check what the user sees on the page before and after the toggle.
  const historyVisible=()=>query(id("naming-review"))?.innerText.includes("Earlier names ·");
  if(!notes||notes.open||historyVisible())throw Error("History exposed above the results");
  notes.querySelector("summary")!.click();
  await until(historyVisible,"earlier names inside research notes");
  await click(id("naming-earlier-0"));
  await wait(id("naming-latest"));
  if(!query(id("naming-review")+" [data-research-scene]"))throw Error("Did not reopen the illustrated set");
  await click(id("naming-latest"));
  if(query(id("naming-review")+" [data-research-scene]"))throw Error("Lost the current set");
  await click(id("naming-save-0"));
  await press(/^Saved \(1\)/,id("naming-review"));
  await shot("name-saved");
  checkNameLayout();
  if(document.documentElement.clientWidth){
    await checkPrivacyReturn("[data-shortlist]");
    await checkReviewExport();
  }
  const review=await wait(id("naming-review"));
  const allNames=Array.from(review.querySelectorAll("button")).find(b=>b.textContent?.trim()==="All names");
  const more=await wait(id("naming-more")),refine=await wait(id("naming-refine"));
  if(!allNames||allNames.parentElement!==review.lastElementChild||
     ![more,refine].every(b=>b.compareDocumentPosition(allNames)&Node.DOCUMENT_POSITION_FOLLOWING))
    throw Error("All names must follow the shortlist suggestions");
  if(document.documentElement.clientWidth){
    const bar=allNames.parentElement!.getBoundingClientRect();
    const back=allNames.getBoundingClientRect();
    if(back.height!==46||(window.innerWidth<=760&&Math.abs(back.width-bar.width)>1))
      throw Error("All names must use the demo's secondary button size");
    // Saved and All names share a button with a background transition.
    await until(()=>getComputedStyle(allNames).backgroundColor==="rgb(239, 239, 230)","All names to settle on the demo colour");
    const paragraph=more.closest("section")!.querySelector("p")!.getBoundingClientRect();
    const actions=[more,refine].map(b=>b.getBoundingClientRect());
    if(Math.abs(bar.bottom-window.innerHeight)>1||actions.some(r=>r.bottom>bar.top)||
       Math.abs(actions[0].top-paragraph.bottom-16)>1)throw Error("Shortlist footer spacing or overlap: "+JSON.stringify({bar,actions,paragraph}));
  }
  await press(/^All names$/,id("naming-review"));
  await press(/^Saved \(1\)/,id("naming-review"));
  await click(id("naming-idea-0"));
  await wait(id("naming-choose-0"));
  await shot("name-detail");
  checkNameLayout();
  if(document.documentElement.clientWidth)await checkPrivacyReturn(id("naming-choose-0"));
  await click(id("naming-choose-0"));
  await wait(id("naming-confirm"));
  if(!query("dialog[open]")?.textContent?.includes("First light"))throw Error("Naming lost the selected direction");
  await shot("name-confirm");
  checkNameLayout();
  await click(id("naming-confirm"));
  const done=await wait(id("naming-complete"));
  if(!done.textContent?.includes("Dawnfold"))throw Error("Naming lost the founder’s chosen spelling");
  await wait(id("naming-open-logo"));
  await shot("name-done");
}
