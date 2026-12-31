import ClientLogo from "../../components/identity/ClientLogo";
import primary from "../../../work/studio/ileri.png";
import sans from "../../../work/studio/ileri1.png";
import italic from "../../../work/studio/ileri2.png";

const archiveScope="c1".repeat(32);
const project={
  sourceRevision:"bd".repeat(32),nameSource:"naming",sources:["Ava interview","Selected name","Name Intelligence"],
  publicTopic:"Port Harcourt body care",designEvidence:["Product — body oils and shea-baobab balms in amber glass."],
  styleEvidence:{typeLock:"open",colourLock:"open",typeSignals:["editorial"],colourSignals:["warm"],
    research:["Keep the acute and grave accents clear on small labels."]},
  brief:{name:"Ìlérí",meaning:"Promise in Yorùbá. The daily promise to care for your skin.",
    business:"I grew up in Lagos. My family’s Yorùbá tradition of caring for skin inspired this business. We make body oils and shea-baobab balms. We wrap amber apothecary glass in raw linen. ₦18,000–₦28,000. Instagram, WhatsApp and stockists. We are launching in Port Harcourt. We plan to add stockists in Calabar later.",
    audience:"Young urban professionals aged 24 to 38 who want lightweight skin care in humid weather.",positioning:"Small daily rituals, made to keep.",
    personality:"Grounded, warm and quiet.",use:"Bottle and jar labels.",avoid:"Frosted white packs.",
    research:"Keep the accents distinct on the smallest amber bottle.",preference:"open",format:"open"}
};
const studies=new Map();
const study={
  sources:[{title:"Offline founder brief",url:"https://preview.invalid/brief"}],references:[{source:1,digest:"a".repeat(64),observation:"Amber glass",avoid:"White bottles"}],findings:["Keep the accents clear on both the bottle and jar."],explored:3,costUSD:0,
  directions:[
    ["Promise Thread","The serif letters carry the rhythm of a handwritten note.","Leave space above all three accents and keep the thread beneath the name."],
    ["Dry-to-Touch Arc","A light arc follows the glide of the oil.","Open up the counters for a small label."],
    ["Amber Seal","A circular seal follows the shoulder of the bottle.","Keep enough space between the ring and the name."]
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
  if(name!==project.brief.name||memory.range?.heroes.join("|")!=="Body oils|Shea-baobab balms"||
    memory.range.proposals.length!==1||memory.range.proposals[0].name!=="Hand balm")
    throw Error("Unexpected name or offer selection");
  const facts=Object.fromEntries([...memory.turns.map(t=>[t.focus,t.answer]),...memory.topUp.map(t=>[t.field,t.answer])]);
  if(facts.launch!=="We are launching in Port Harcourt."||facts.reach!=="We plan to add stockists in Calabar later."||
    facts.channels!=="Instagram, WhatsApp and stockists"||facts.price!=="₦18,000–₦28,000"||
    facts.audience!==project.brief.audience)throw Error("Missing corrections or changed market");
  project.brief.name=name;
  project.brief.business=[facts.founder,facts.origin,facts.offer,facts.difference,facts.price+".",
    facts.channels+".",facts.launch,facts.reach].join(" ");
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
    const image=[primary,sans,italic][req.index];
    if(req.action==="draw"&&image)return reply({rough:image,chosen:"left",observation:"Diacritics retained.",revision:"Check the small size.",costUSD:0,continuation:"local-"+req.index});
    if(req.action==="develop"&&image)return reply({model:"fixture",image,costUSD:0,verdict:"ready",fidelity:"pass",creative:"pass",
      critique:"The accents read clearly.",feature:study.directions[req.index].idea});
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
