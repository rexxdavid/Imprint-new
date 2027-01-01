import {reviewQueued} from "./identity";

const delay = ms=>new Promise(r=>setTimeout(r,ms));
const byId = id=>document.querySelector('[data-testid="'+id+'"]');
async function wait(id,find=()=>byId(id)){
  for(let i=0;i<450;i++){
    const node=find();
    if(node&&!node.disabled)return node;
    await delay(33);
  }
  throw Error("Could not reach "+id+" | "+[...document.querySelectorAll("button,input")].map(e=>(e.disabled?"!":"")+(e.dataset.testid||e.textContent.trim().slice(0,22))).join(" "));
}
async function click(id){(await wait(id)).click();await delay(80)}
export async function play(capture){
  const snap=async(id,label)=>{await wait(id);await delay(50);if(["types","review","approved"].includes(label)&&byId("identity-nav-mark"))throw Error("Unexpected Symbol step on a logo-only project");
    await capture("identity-"+label)};
  async function transition(id,label){
    if(!window.matchMedia("(prefers-reduced-motion: reduce)").matches)await snap(id,label);
  }
  await transition("transition-logo","to-logo");
  await snap("explore-logo-types","brief");
  const brief=document.getElementById("root").textContent;
  if(/Cold brew|Ìlérí|body oils|shea-baobab/i.test(brief)||!["Dawnfold","Enugu","whole beans","drip bags","₦4,500–₦12,000",
      "Online orders and cafés.","We are launching in Abuja. We plan to add stockists in Jos later."].every(v=>brief.includes(v)))
    throw Error("Public summary does not match the approved brief");
  await click("explore-logo-types");
  await snap("logo-styles","styles");
  (await wait("Review choices",()=>[...document.querySelectorAll("button")].find(b=>/Review my choices/.test(b.textContent)))).click();
  await click("client-mark-none");
  await snap("paid-consent","consent");
  await click("paid-consent");
  await click("paid-start");
  await snap("logo-research","study");
  await wait("all logos",()=>document.querySelectorAll('[data-testid="paid-choose"]').length===3&&byId("use-wordmark"));
  await click("paid-choose");
  await snap("use-wordmark","logos");
  const story=byId("paid-story");
  if(!story?.textContent||story.nextElementSibling?.textContent===story.textContent)
    throw Error("Missing or repeated logo story");
  await click("use-wordmark");
  await snap("logo-confirmed-next","logoDone");
  await click("logo-confirmed-next");
  await transition("logo-to-type","to-type");
  await click("type-choice");
  await snap("apply-type","types");
  await click("apply-type");
  await snap("continue-colour","typeDone");
  await click("continue-colour");
  await transition("transition-colour","to-colour");
  await click("palette-choice");
  await snap("apply-palette","palettes");
  await click("apply-palette");
  await snap("continue-logo-colour","palette-saved");
  await click("continue-logo-colour");
  await transition("transition-logo-colour","to-logo-colour");
  await click("logo-colour-choice");
  await snap("apply-logo-colour","paint");
  await click("apply-logo-colour");
  await snap("continue-production","paint-saved");
  await click("continue-production");
  await transition("transition-production","to-production");
  await snap("production-check","production");
  await click("production-check");
  await click("apply-production");
  await snap("continue-review","production-saved");
  await click("continue-review");
  await transition("transition-review","to-review");
  await snap("confirm-study","review");
  // A preview from Review must not replace the approved choice or force
  // the founder through Colour and Proof again.
  const visit=async step=>{
    const tab=await wait("identity-nav-"+step);
    const box=tab.getBoundingClientRect();
    if(box.width<44||box.height<44||box.right<1||box.left>=innerWidth)
      throw Error("Unreachable Identity tab "+step);
    tab.click();
    await wait("active "+step,()=>byId("identity-nav-"+step)?.getAttribute("aria-current")==="step");
    const active=byId("identity-nav-"+step),style=getComputedStyle(active);
    if(parseFloat(style.borderRadius)<20||style.textDecorationLine!=="none"||
       getComputedStyle(active,"::after").content!=="none")throw Error("Inconsistent tab "+step);
  };
  await visit("type");
  await snap("apply-type","type-revisit");
  const pairings=document.querySelectorAll('[data-testid="type-choice"]');
  if(pairings.length<2||pairings[0].getAttribute("aria-selected")!=="true")throw Error("Lost selected pair");
  pairings[1].click();
  await wait("preview",()=>pairings[1].getAttribute("aria-selected")==="true");
  await click("type-return-review");
  await wait("confirm-study");
  if(!byId("client-logo").textContent.includes("Fraunces + Atkinson Hyperlegible"))throw Error("Preview changed approved type");
  await click("confirm-study");
  await snap("send-for-review","approved");
  await click("send-for-review");
  await snap("track-c-status","queued");
  if(!byId("track-c-status").textContent.includes("waiting for a human review"))throw Error("Missing review gate");
  const button=label=>[...document.querySelectorAll("button:enabled")].find(b=>b.textContent.trim()===label);
  const press=async label=>{(await wait(label,()=>button(label))).click();await delay(80)};
  if(byId("open-studio"))throw Error("Queued work entered Studio");
  const signed=await reviewQueued();
  if(signed.name!=="Dawnfold"||signed.display!=="Fraunces"||signed.body!=="Atkinson Hyperlegible"||
    signed.colours.map(c=>c.hex.toUpperCase()).join("|")!=="#FFF3D8|#392317"||!signed.logo.toUpperCase().includes("#392317")){
    throw Error("Signed identity differs from the selected sunrise proof");
  }
  await press("Check again");
  await wait("signoff",()=>byId("track-c-status")?.textContent.includes("reviewer signed off this version"));
  await snap("track-c-status","signed");
  await click("review-saved-identity");
  await wait("founder review",()=>button("Approve logo direction"));
  const saved=byId("saved-identity");
  if(saved.querySelector("img")?.getAttribute("src")!=="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(signed.logo)||
     ![signed.name,signed.display,signed.body,...signed.colours.map(c=>c.name)].every(v=>saved.textContent.includes(v)))
    throw Error("Saved identity changed after review");
  if(button("Approve identity")||byId("open-studio"))throw Error("Reviewer bypassed founder approval");
  await snap("saved-identity","founder");
  await visit("type");
  await snap("saved-type-preview","saved-type");
  if(!saved.textContent.includes(signed.display)||!saved.textContent.includes(signed.body))
    throw Error("Type roles missing");
  await visit("colour");
  await snap("saved-identity","saved-colour");
  await visit("logos");
  await snap("saved-identity","saved-logo");
  await visit("review");
  await press("Approve logo direction");
  await wait("identity decision",()=>button("Approve identity"));
  if(byId("open-studio"))throw Error("Logo approval alone enabled Studio");
  await snap("saved-identity","logo-approved");
  await press("Approve identity");
  await wait("open-studio");
  const portal="dialog.imprintStudio[open]";
  const logo=await wait("signed Studio artwork",()=>document.querySelector(portal+" .coreSignature img"));
  if(logo.alt!==signed.name)throw Error("Studio opened another project");
  await snap("open-studio","core");
  (await wait("Back",()=>document.querySelector(portal+" header button"))).click();
  await wait("return to identity",()=>!document.querySelector(portal));
  await snap("open-studio","studio");
}
