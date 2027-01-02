import ClientLogo from "../../components/identity/ClientLogo";
import sunrise from "../../../work/dawnfold/studio/dawnfold.png";
import fold from "../../../work/dawnfold/studio/dawnfold1.png";
import stacked from "../../../work/dawnfold/studio/dawnfold2.png";

const archiveScope="c5".repeat(32);
const project={
  sourceRevision:"dc".repeat(32),nameSource:"naming",sources:["Ava interview","Selected name","Name Intelligence"],
  publicTopic:"Abuja coffee roaster",designEvidence:["Product — whole beans and drip bags distinguished by a sunrise stripe."],
  styleEvidence:{typeLock:"open",colourLock:"open",typeSignals:["editorial"],colourSignals:["warm"],
    research:["Check the roast stripe on a single drip bag and a full coffee pouch."]},
  brief:{name:"Dawnfold",meaning:"The first light of the day and the paper filter folded over a cup.",
    business:"I grew up in Enugu. I brewed coffee before the first bus with my sister. We roast coffee and sell whole beans and drip bags. A sunrise stripe marks each roast level. ₦4,500–₦12,000. Online orders and cafés. We are launching in Abuja. We plan to add stockists in Jos later.",
    audience:"Busy Abuja commuters who want good coffee without a machine.",positioning:"Fresh coffee before the first bus.",
    personality:"Warm, clear and spirited.",use:"Whole bean pouches and single drip bags.",avoid:"Generic cup and steam symbols.",
    research:"Keep the sunrise clear on the smallest drip bag.",preference:"open",format:"open"}
};
const studies=new Map();
const study={
  sources:[{title:"Offline founder brief",url:"https://preview.invalid/brief"}],references:[{source:1,digest:"d".repeat(64),observation:"A sunrise stripe marks each roast level.",avoid:"Steam symbols"}],findings:["Use the same stripe across both packs."],explored:3,costUSD:0,
  directions:[
    ["First light","A sunrise above the w recalls the first brew before the bus.","Keep a sliver of light between the sun and the roast stripe."],
    ["Filter fold","The fold beneath the name comes from the paper wings on a drip bag.","Cut a tapered notch into a straight line and pair it with wide capitals."],
    ["Morning stamp","The two halves of the name sit close together like packets stacked at a café.","Set the two words in sloping type and frame the lower word with two small strokes."]
  ].map(([title,idea,construction])=>({title,idea,construction,rationale:construction,source:1,
    strategy:{form:"wordmark",presentation:"name",insight:idea,technique:"direct",basis:project.designEvidence[0],feature:construction,why:idea},
    process:{source:"Read the founder’s brief.",extraction:idea,application:construction}}))
};
const reply=(value,status=200)=>Response.json(value,{status});
let receipt={revision:0},submission,workspace,studio;

// Simulate the independent reviewer only after the founder sees the queue.
// Polls never sign or approve anything. Bind the reply to the saved proof.
export async function reviewQueued(){
  if(receipt.status!=="queued"||receipt.proof!==submission?.proof)throw Error("No queued proof");
  const {proof,logo,sourceRevision,display,weight,body,bodyWeight,colours,paper}=submission;
  const record=[...studies.values()].find(s=>s.record.production?.digest===proof)?.record;
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(logo));
  const digest=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
  if(sourceRevision!==project.sourceRevision||record?.source?.sourceRevision!==sourceRevision||
     record.review?.productionDigest!==proof||record.production.masterDigest!==digest||record.production.fileCount!==submission.productionCount||
     record.typography.display!==display||record.typography.body!==body||
     record.palette.roles.length!==colours.length||record.palette.roles.some(({role,hex},i)=>
       role!==colours[i].role||hex!==colours[i].hex))throw Error("Submitted identity differs from the study");
  const {name,positioning,audience,personality}=project.brief;
  const direction=study.directions[record.choice.index];
  workspace={schema:"identity-customer-workspace/v1",revision:1,
    brand:{approved_name:name,positioning,audience,personality:[personality]},
    logo:{present:true,svg:logo,svg_renderable:true,paper,concept_name:direction.title,story:direction.idea,needs_review:false},
    typography:{present:true,roles:[{role:"display",family:display,weight},{role:"body",family:body,weight:bodyWeight}]},
    colour:{present:true,roles:colours.map(({proportion,...c})=>({...c,usage_proportion_pct:proportion}))},
    approvals:{logo_direction:false,identity_system:false,can_approve_logo:true,can_approve_system:false}};
  receipt={...receipt,status:"approved"};
  return {name,logo,display,body,colours};
}
let studioClient;
export function connectIdentity(name,memory,connectStudio){
  if(name!==project.brief.name||memory.range?.heroes.join("|")!=="Whole beans|Drip bags"||
    memory.range.proposals.length!==1||memory.range.proposals[0].name!=="Cold brew")
    throw Error("Unexpected name or offer selection");
  const facts=Object.fromEntries([...memory.turns.map(t=>[t.focus,t.answer]),...memory.topUp.map(t=>[t.field,t.answer])]);
  if(facts.launch!=="We are launching in Abuja."||facts.reach!=="We plan to add stockists in Jos later."||
    facts.channels!=="Online orders and cafés"||facts.price!=="₦4,500–₦12,000"||
    facts.audience!==project.brief.audience)throw Error("Missing corrections or changed market");
  project.brief.name=name;
  const approvedBusiness=[facts.founder,facts.origin,facts.offer,facts.difference,facts.price+".",
    facts.channels+".",facts.launch,facts.reach].join(" ");
  if(approvedBusiness!==project.brief.business)throw Error("Coffee brief changed between Naming and Identity");
  project.brief.business=approvedBusiness;
  studioClient=connectStudio;
  return identityRequest;
}
async function identityRequest(input,init={}){

  const url=new URL(typeof input==="string"?input:input.url,"https://preview.invalid/");
  const path=url.pathname, req=init.body&&JSON.parse(init.body);
  if(path==="/api/identity/logo/client"){
    if(url.search)return reply({archiveScope,key:"a2".repeat(32)});
    if(!req)return reply({project,ready:true,message:"",archiveScope});
    if(req.action==="research"){
      await new Promise(r=>setTimeout(r,1100));
      return reply({ticket:"offline",study});
    }
    const image=[sunrise,fold,stacked][req.index];
    if(req.action==="draw"&&image)return reply({rough:image,chosen:"left",observation:"The name and roast detail fit together.",revision:"Check the small size.",costUSD:0,continuation:"local-"+req.index});
    if(req.action==="develop"&&image)return reply({model:"fixture",image,costUSD:0,verdict:"ready",fidelity:"pass",creative:"pass",
      critique:"The lettering keeps its shape on a drip bag.",feature:study.directions[req.index].idea});
  }
  if(path==="/api/identity/logo/studies"){
    if(req){
      const {record,expected}=req;
      const {id,revision,brief:{name}}=record;
      if(expected!==(studies.get(id)?.record.revision??0))return reply({},409);
      const saved={id,revision,name,updated:new Date().toISOString()};
      studies.set(id,{record,saved});
      return reply({archiveScope,saved});
    }
    const id=url.searchParams.get("id");
    return reply(id?{archiveScope,...studies.get(id)}:{archiveScope,list:[...studies.values()].map(s=>s.saved)});
  }
  if(path==="/api/identity/submission"){
    if(req){
      if(!req.logo||!req.proof||receipt.revision||req.revision!==receipt.revision)return reply({},409);
      submission=req;
      receipt={revision:1,proof:req.proof,status:"queued",submittedAt:new Date().toISOString()};
    }
    return reply(receipt);
  }
  if(path==="/api/identity/workspace")return workspace?reply(workspace):reply({
    schema:"identity-customer-workspace/v1",enabled:true,brand:{approved_name:project.brief.name},
    approvals:{logo_direction:false,identity_system:false},
    logo:{present:false},typography:{present:false},colour:{present:false}
  });
  if(path==="/api/identity/approve"){
    const a=workspace?.approvals;
    if(!a||req?.revision!==workspace.revision||
       !(req.kind==="logo_direction"&&a.can_approve_logo||req.kind==="identity_system"&&a.can_approve_system))
      return reply({},409);
    a[req.kind]=true;
    a.can_approve_logo=false;
    a.can_approve_system=!a.identity_system;
    workspace.revision++;
    return reply(workspace);
  }
  if(path==="/api/studio"){
    // An immediate miss must still refresh the submission on "Check again".
    if(!workspace?.approvals.identity_system)return reply({error:"not_available"},404);
    if(studioClient){
      studio??=await studioClient(workspace,submission);
      return studio.handle(input,init);
    }
    if(req){
      if(req.action!=="setup"||req.identityRevision!==workspace.revision||studio)return reply({},409);
      studio={stage:"ready",revision:0,name:workspace.brand.approved_name,identityRevision:workspace.revision,
        version:submission.proof,proof:submission.proof,logo:submission.proof,core:workspace.brand.positioning,
        boards:[],applications:[],fonts:workspace.typography.roles,colours:workspace.colour.roles};
    }
    if(!studio)return reply({error:"studio_setup_pending"},409);
    if(url.searchParams.has("asset"))return url.searchParams.get("asset")===studio.logo?
      new Response(workspace.logo.svg,{headers:{"Content-Type":"image/svg+xml"}}):reply({},404);
    return reply(studio);
  }
  throw Error("Unrecognised offline request "+path);
};
export default function Identity(){ window.fetch=identityRequest; return <ClientLogo token="offline-founder" back={()=>{}}/> }
