import type {DeliveryReview,Inspection} from "../../src/lib/studio-live/delivery-policy";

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
    facts:true,clean:true,master:true,typography:true,concepts:true};
}
