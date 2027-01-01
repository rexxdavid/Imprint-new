// Browser fixture only. Mount the real Studio entry and portal. All simulated
// worker replies use the production request parser and Studio state machine.
import {useLayoutEffect,useState} from "react";
import {StudioEntry} from "../../components/studio-live/StudioJourney";
import {readChoice,type Choice,type Screen,type Picture} from "../../src/lib/studio-live/contract";
import {openStudio,advanceStudio,type StudioState,type StudioEvent} from "../../src/lib/studio-live/studio-flow";
import type {ApprovedScreen} from "../../src/lib/studio-live/entry";

type Fixture={
  study:{productionCount:number}&Pick<ApprovedScreen,"name"|"fonts"|"colours"|"core"|"logo"|"namingCulture"|"identityRevision"|"version"|"proof">;
  boards:Picture[];pixels:string[];applications:Picture[];revision:Picture;
  delivery:NonNullable<Screen["delivery"]>;
  index:Record<string,{start:number;length:number;mime:string}>;content:string;
};
// Generated outside the worktree only when this offline exercise is built.
const sample:Fixture=require("../../../work/dawnfold/studio/fixtures.json");
const {study,boards,applications,delivery}=sample;
export const story=delivery.story;
export const change="Enlarge the Drip bags label on the box.";
const lock={projectId:"offline",sessionId:"fictional",identityDigest:study.version,coreDigest:study.proof!};
const asset=(digest:string)=>({id:digest,digest});
const basis={lock,boardId:boards[0].id,boardDigest:boards[0].image};
const application=(p:Picture)=>({...basis,id:p.id,title:p.title,purpose:p.copy,asset:asset(p.image)});
const checks=["Check both roast stripes and the Drip bags label against the café card."];
const deny=(status=409)=>Response.json({error:"fixture_mismatch"},{status});

class OfflineStudio {
  screen:ApprovedScreen={...study,revision:0,stage:"ready",boards:[],applications:[]};
  private state?:StudioState;
  private setup=false;
  private readyForSignoff=false;
  events:string[]=[];
  private update(stage:Screen["stage"],fields:Partial<Screen>={}){
    this.screen={...this.screen,...fields,revision:this.screen.revision+1,stage};
  }
  private advance(event:StudioEvent){
    if(!this.state)throw Error("Missing fixture state");
    this.state=advanceStudio(this.state,lock,this.state.revision,event);
  }
  private post(event:Choice){
    const s=this.screen;
    if(event.type==="start"&&s.stage==="ready"){
      this.update("research",{coreElements:["imagery","colour"]});
    }else if(event.type==="select"&&s.stage==="boards"&&event.boardId===basis.boardId){
      // This approved archive is bound to the first of the three moodboards.
      this.advance(event);this.update("planning",{selected:event.boardId});
    }else if(event.type==="keep_note"&&s.stage==="review"&&s.applications.some(
      a=>a.id===event.applicationId&&a.image===event.image)){
      this.update("review",{notes:{...s.notes,[event.image]:event.note}});
    }else if(event.type==="request_change"&&s.stage==="review"&&event.applicationId===sample.revision.id&&event.note===change){
      this.advance(event);this.update("changes",{notes:{}});
    }else if(event.type==="approve"&&s.stage==="review"&&event.story===story&&event.inspected&&
      s.applications[1].image===sample.revision.image){
      this.advance(event);this.update("building",{buildPhase:"research"});
    }else return false;
    this.events.push(event.type);
    return true;
  }
  private poll(){
    switch(this.screen.stage){
      case "research":
        this.state=openStudio(lock,boards.map((p,i)=>({lock,title:p.title,id:p.id,asset:asset(p.image),
          pixelDigest:sample.pixels[i],story:p.copy,opening:p.opening})));
        this.update("boards",{boards});
        break;
      case "planning":
        this.advance({type:"plan",plan:{...basis,research:asset(study.proof!),media:[]}});
        this.update("applications");
        break;
      case "applications":
        this.advance({type:"applications",applications:applications.map(application)});
        this.update("review",{applications,storyDraft:story.split("\n\n")[0],reviewChecks:checks});
        break;
      case "changes":
        this.advance({type:"revise",application:application(sample.revision)});
        this.update("review",{applications:[applications[0],sample.revision,applications[2]]});
        break;
      case "building":
        if(this.screen.buildPhase==="research"){this.update("building",{buildPhase:"assembly"});break;}
        this.advance({type:"pdf_created",pdf:{...basis,asset:asset(delivery.pdf),pages:delivery.pages.length,
          story,approvalRevision:this.state!.approvalRevision!}});
        this.update("verifying");
        break;
      case "verifying":
        this.advance({type:"fail",reason:"delivery_review"});
        this.update("failed",{deliveryReview:"pending"});
        this.readyForSignoff=true;
        break;
    }
  }
  // A test action stands in for a signed review response. Polling alone can
  // never release an edition. The HTTP integration test covers real sign-in.
  review(){
    if(!this.readyForSignoff||this.screen.deliveryReview!=="pending")throw Error("No pending proof");
    this.advance({type:"retry"});
    this.advance({type:"pdf_checked",verified:true,pages:delivery.pages.length,digest:delivery.pdf});
    this.update("revealed",{delivery,deliveryReview:undefined});
    this.readyForSignoff=false;
  }
  file(key:string){
    const s=this.screen,d=s.delivery;
    const allowed=[s.logo,...s.boards.flatMap(p=>[p.image,p.openingImage]),...s.applications.map(p=>p.image),
      ...(d?.pages??[]),d?.pdf,d?.guide,d?.kit,...(d?.spreads??[]).map(p=>"image" in p?p.image:undefined)];
    if(!allowed.includes(key)||!sample.index[key])return deny(404);
    const {start,length,mime}=sample.index[key];
    // Decode just this asset at base64 block boundaries. Decoding the complete
    // archive for a single logo can outlast the 1650 ms opening animation.
    const base=Math.floor(start/3);
    const raw=atob(sample.content.slice(4*base,4*Math.ceil((start+length)/3)));
    const bytes=new Uint8Array(length);
    for(let i=0;i<length;i++)bytes[i]=raw.charCodeAt(start-3*base+i);
    return new Response(bytes,{headers:{"content-type":mime}});
  }
  async handle(input:RequestInfo|URL,init?:RequestInit){
    const path=new URL(input instanceof Request?input.url:String(input),"https://preview.invalid");
    if(path.origin!=="https://preview.invalid"||path.pathname!=="/api/studio")return deny(404);
    if(init?.signal?.aborted)throw init.signal.reason;
    const key=path.searchParams.get("asset");
    if(key)return this.file(key);
    const post=init?.method==="POST";
    const body=post?JSON.parse(String(init?.body)):undefined;
    if(!this.setup){
      if(!post)return Response.json({error:"studio_setup_pending"},{status:409});
      if(body.action!=="setup"||body.identityRevision!==this.screen.identityRevision)return deny();
      this.setup=true;this.events.push("setup");
    }else if(post){
      const input=readChoice(body);
      if(!input||input.version!==this.screen.version||input.revision!==this.screen.revision||!this.post(input.event))return deny();
    }else this.poll();
    return Response.json(this.screen);
  }
}
let active:OfflineStudio|undefined;
// Bind the local archive only to the actual reviewed master in this tab.
export async function connectStudio(workspace: {
  brand:{approved_name:string};revision:number;logo:{svg:string};approvals:{logo_direction:boolean;identity_system:boolean}
},submission:{proof:string;productionCount:number;display:string;body:string;colours:{role:string;hex:string}[]}){
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(workspace.logo.svg));
  const master=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("");
  if(active||submission.productionCount!==study.productionCount||master!==study.version||workspace.brand.approved_name!==study.name||
    !workspace.approvals.logo_direction||!workspace.approvals.identity_system||
    submission.display!==study.fonts[0].family||submission.body!==study.fonts.find(f=>f.role==="body")?.family||
    submission.colours.length!==study.colours.length||submission.colours.some((c,i)=>
      c.role!==study.colours[i].role||c.hex!==study.colours[i].hex))throw Error("Studio archive mismatch");
  active=new OfflineStudio();
  Object.assign(active.screen,{identityRevision:workspace.revision,proof:submission.proof,masterDigest:master});
  return active;
}
export function fixture(){
  if(!active)throw Error("Studio fixture is not mounted");
  return active;
}

export default function DawnfoldStudio(){
  const [run]=useState(()=>new OfflineStudio());
  useLayoutEffect(()=>{
    const previous=window.fetch;
    active=run;
    window.fetch=(url,init)=>run.handle(url,init);
    return ()=>{window.fetch=previous;active=undefined;};
  },[run]);
  return <StudioEntry name={study.name} identityRevision={study.identityRevision} proof={study.proof}
    pending="Unable to open the offline Studio fixture."/>;
}
