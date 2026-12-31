import type {CreativeInspection,CreativeReview,DeliveryReview,Inspection} from "../../src/lib/studio-live/delivery-policy";

function creativeDecision(proof:CreativeInspection,form:FormData):CreativeReview{
  const value=(key:string)=>String(form.get(key)??"").trim();
  const recognition=value("recognition");
  if(!recognition||value("verdict")!=="approve"||["colour","craft","pacing"].some(k=>value(k)!=="on")||
    proof.applications.some((_,i)=>value("application-"+i)!=="on"))
    throw Error("Complete the editorial review before approving this edition.");
  let social:CreativeReview["social"];
  if(value("social")==="included"){
    const profile=value("social-profile");
    const posts=[0,1,2].map(i=>({page:value("social-page-"+i),job:value("social-job-"+i)}));
    const ids=[profile,...posts.map(p=>p.page)];
    if(value("social-flat")!=="on"||ids.some(id=>!proof.pages.includes(id))||
      proof.applications.some(a=>a.social&&!ids.includes(a.id))||posts.some(p=>!p.job)||
      new Set(posts.map(p=>p.job.normalize("NFC").toLowerCase())).size!==3)
      throw Error("Identify the flat profile and three different posts on the pages you inspected.");
    social={kind:"included",flat:true,profile,posts};
  }else{
    const reason=value("social-reason");
    if(value("social")!=="omitted"||proof.applications.some(a=>a.social)||!reason)
      throw Error("Review the social work or explain why it falls outside this edition.");
    social={kind:"omitted",reason};
  }
  const continuity=value("continuity");
  if(proof.moodboard&&!continuity)throw Error("Compare this book with the selected board.");
  return {...(proof.moodboard?{moodboard:{id:proof.moodboard.id,continuity}}:{}),pages:[...proof.pages],applications:proof.applications.map(a=>a.id),recognition,colour:true,craft:true,
    pacing:true,verdict:"approve",social};
}

// The expected list comes from the independent delivery promise. Never
// initialise it from the archive or copy expected products into a scene.
export function deliveryDecision(proof:Inspection,form:FormData):DeliveryReview{
  const reviewer=String(form.get("reviewer")??"").trim();
  const promised=String(form.get("promised")??"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const checks=["facts","clean","master","typography","concepts"];
  if(!reviewer||!promised.length||checks.some(k=>!form.has(k)))throw Error("Complete all delivery checks.");
  const scenes=proof.assets.flatMap(({id,kind},i)=>{
    if(!form.has("checked-"+i))throw Error("Inspect each saved file and rendered page.");
    if(kind!=="image")return [];
    const shown=form.getAll("shown-"+i).map(String);
    const lead=String(form.get("lead-"+i)??"")||null;
    if(lead&&(!proof.range.heroes.includes(lead)||!shown.includes(lead)))
      throw Error("Choose a visible, confirmed offer as the lead.");
    return [{id,shown,lead}];
  });
  return {version:proof.version,reviewer,promised,scenes,checkedAssets:proof.assets.map(({id})=>id),
    facts:true,clean:true,master:true,typography:true,concepts:true,
    ...(proof.creative?{creative:creativeDecision(proof.creative,form)}:{})};
}
