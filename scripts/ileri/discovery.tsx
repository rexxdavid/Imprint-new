// Offline UI exercise only. Mount this in a fresh browser context, without a
// session. The fixture owns fetch for this mount and has no network fallback.
import { useLayoutEffect, useState } from "react";
import { emptyStatus } from "../../src/lib/status";
import { Interview } from "../../components/Interview";
import type { AvaMemory } from "../../src/lib/ava-supervisor";
import type { NamingAction, NamingRound, NamingView } from "../../src/lib/naming-types";
import { localIllustration } from "../../src/lib/naming-art-direction";
import { FIELD_LABELS } from "../../src/lib/questions";
import { currentOffers, rangeMatchesOffers } from "../../src/lib/product-range";

export const interview = [
  ["offer", "What do you make?", "We make body oils and shea-baobab balms."],
  ["audience", "Who are you making them for?", "Young urban professionals aged 24 to 38 who want lightweight skin care in humid weather."],
  ["difference", "What makes your approach different?", "We wrap amber apothecary glass in raw linen."],
  ["origin", "What started this idea?", "My family’s Yorùbá tradition of caring for skin inspired this business."],
  ["founder", "Where did you grow up?", "I grew up in Lagos."],
  ["launch", "Where are you launching first?", "We are launching in Port Harcourt."],
  ["reach", "Where might the business go after that?", "We plan to add stockists in Calabar later."],
  ["naming", "What would you like to do about the name?", "Please find a new name with Yorùbá roots."],
];

const questions = [
  {field:"price", question:"What price range do you have in mind?"},
  {field:"channels", question:"How will customers buy your products?"},
];

const directions = [
  {title:"A ritual in two steps", idea:"Show how an oil and a balm fit into a simple routine.",
    example:"Pair the bottles on a linen tray.", difference:"Two familiar steps keep the choice simple."},
  {title:"A promise of care", idea:"Lead with the daily act of care passed down in the founder’s family.",
    example:"Tell the family story on a folded note under the linen wrap.", difference:"A personal story gives the ritual a reason to return."},
  {title:"The linen wrap", idea:"Let the first touch of linen introduce the range.",
    example:"Photograph each product midway through unwrapping.", difference:"The texture is recognisable before a label comes into view."},
];

function collection(start: Extract<NamingAction,{action:"start"}>, evidence:string[]):NamingRound {
  const more=start.intent==="more";
  const names=more?["Ìlérí","Ìfẹ́","Àánú","Àbíkẹ́","Ìtẹ́jú","Ìtùnú","Àlàáfíà","Àṣà","Ayọ̀","Ìmọ́lẹ̀"]:
    ["Àkójọ","Ìṣúra","Ìrètí","Ìbùkún","Ìsinmi","Ọ̀sán","Àlùkò","Òwúrọ̀","Ẹwà","Ìrẹ̀lẹ̀"];
  const round:NamingRound={
    run:more?"offline-ileri-more":"offline-ileri", mode:start.mode, language:start.language, scope:start.scope, preferences:start.preferences,
    protectedSpellings:start.protectedSpellings, evidence:start.include.map(i=>evidence[i]), sources:[], saved:[], ratings:{},
    plan:{groups:["Care passed down","The daily ritual"],insight:"Care expressed through a daily ritual.",
      crossover:"Family tradition and contemporary body care.", hero:{subject:"body care",title:"A daily ritual.",
        emphasis:"A promise of care.",scenario:"Names with Yorùbá roots for your body oils and balms.",art:"",palette:"clay"}},
    ideas:names.map(name=>({
      name, say:name!=="Ìlérí" ? name : "ee-leh-ree", idea:name!=="Ìlérí" ? "A daily reminder to care for yourself." : "A promise of care, kept every day.",
      meaning:name!=="Ìlérí" ? "Check the meaning with a native speaker." : "A promise.",
      origin:"A Yorùbá naming direction from the founder’s brief.",
      story:name!=="Ìlérí" ? "Consider the sound alongside the founder’s family story." :
        "An amber bottle on the shelf is a daily reminder of the founder’s family ritual. The name carries that promise into each new morning.",
      why:"A short name leaves space for the body oil and balm labels.", line:"Care passed down.",
      quote:"I use "+name+" every morning.",risk:"Check pronunciation and spelling before publication.",
      screening:["Offline example. No trademark, domain or availability checks were performed."],
    })),
  };
  // The approved local illustration and a fallback without a drawing exercise
  // both reveal paths. The fallback must not manufacture a replacement image.
  if(!more)round.plan.illustration=localIllustration(round);
  return round;
}

const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
const invalid=()=>json({error:"unsupported_fixture_request"},400);

type Finalist=(name:string,memory:AvaMemory)=>typeof window.fetch;
function offlineFetch(connect?:Finalist):typeof window.fetch {
  let identity:typeof window.fetch|undefined;
  const view={id:"offline-ileri",avaAvailable:true,mode:"write",phase:"status",brandStatus:emptyStatus(),history:[]};
  const memory:AvaMemory={turns:[], coverage:Object.keys(FIELD_LABELS).map((field,i)=>({field,area:i+1,status:"missing",evidence:[]})),
    question:interview[0][1],focus:interview[0][0],done:false,usage:[],dna:null};
  let revision=0;
  let started=0;
  let study="ready";
  let choice:number|undefined;
  let naming:NamingView|undefined;
  let request:Extract<NamingAction,{action:"start"}>|undefined;
  const score=(count:number)=>({count,total:memory.coverage.length,percent:Math.round(count*100/memory.coverage.length)});
  const topUps=()=>questions.filter(q=>!memory.topUp?.some(a=>a.field===q.field));
  const facts=()=>[
    ...memory.turns.map(({focus,answer})=>({field:focus,line:[focus==="offer"?"Offer":FIELD_LABELS[focus],focus==="reach"?"Plan":"Direct",answer].join(" · ")})),
    ...(memory.topUp??[]).map(({field,answer})=>({field,line:[FIELD_LABELS[field],"Note",answer].join(" · ")})),
  ];

  return async(input,init)=>{
    const path=new URL(input instanceof Request?input.url:String(input),"https://offline.invalid").pathname;
    const body=typeof init?.body==="string"?JSON.parse(init.body):undefined;
    if(path==="/api/sessions"&&body?.publicAva&&body.name==="Tola Adeyemi")return json({token:"synthetic",view});
    if(path==="/api/sessions/current")return json({view});
    if(identity&&(path.startsWith("/api/identity/")||path==="/api/studio"))return identity(input,init);
    // Supply only the fields read by the post-confirmation logo shortcut.
    if(path==="/api/identity/workspace"&&naming?.finalist&&!body){
      const name=naming.rounds[naming.finalist.mode]?.ideas[naming.finalist.index].name;
      return json({schema:"identity-customer-workspace/v1",enabled:true,brand:{approved_name:name},
        approvals:{logo_direction:false,identity_system:false},
        logo:{present:false},typography:{present:false},colour:{present:false}});
    }
    if(path==="/api/identity/logo/client")return naming?.finalist
      ?json({project:{brief:{name:naming.rounds.cultural?.ideas[naming.finalist.index].name}}}):json({},404);
    if(path==="/api/sessions/current/ava"){
      if(body){
        if(body.revision!==revision)return invalid();
        switch(body.action){
          case "consent":
            if(!body.semantic||body.audio||!body.startingFromScratch)return invalid();
            started=Date.now();
            memory.startingFromScratch=true;
            break;
          case "answer":{
            if(!started||memory.done||!body.text)return invalid();
            const id=memory.turns.length+1;
            const {focus,question}=memory;
            const item=memory.coverage.find(c=>c.field===focus);
            if(!item)return invalid();
            item.status=focus==="reach"?"planned":"confirmed";
            item.evidence=[{turn:id,quote:body.text}];
            memory.turns.push({id,mode:"write",focus,question,answer:body.text,assessment:[item]});
            [memory.focus,memory.question]=interview[id]??["feeling","How should the brand feel?"];
            break;
          }
          case "finish":
            memory.done=true;
            memory.focus=memory.question="";
            memory.spellings=[{turn:4,heard:"Yorùbá",kind:"language"}];
            memory.dna={approved:false,facts:memory.coverage.filter(c=>c.status==="confirmed"),plans:memory.coverage.filter(c=>c.status==="planned"),
              assumptions:[],unresolved:memory.coverage.filter(c=>c.status==="missing"),research:[],proposals:[]};
            break;
          case "topup":
            if(!memory.done||!body.confirm)return invalid();
            for(const {field,answer} of body.answers){
              const question=questions.find(q=>q.field===field)?.question;
              if(!question||!answer)return invalid();
              memory.topUp=[...(memory.topUp??[]).filter(a=>a.field!==field),{field,question,answer,reviewed:true}];
            }
            break;
          case "range":
            if(!body.confirm||!rangeMatchesOffers(body.range,currentOffers(memory)))return invalid();
            memory.range=body.range;
            break;
          case "spellings":
            if(!memory.spellings||!memory.range)return invalid();
            memory.spellings[0].value=body.values[0];
            break;
          default:return invalid();
        }
        revision++;
      }
      const count=memory.turns.length;
      return json({state:{memory,revision,semantic:!!started,mode:"write",voiceAvailable:true,audio:false,
        expiresAt:started?new Date(started+300000).toISOString():null,hardEndsAt:started?new Date(started+420000).toISOString():null,
        spoken:{},receipts:[],busy:false,strategyAvailable:true,topUp:memory.done?topUps():[],topUpSaved:!!memory.topUp?.length,
        corrections:questions.filter(q=>memory.topUp?.some(a=>a.field===q.field)).map(q=>({...q,label:FIELD_LABELS[q.field]})),
        closing:{before:score(count),after:score(count+(memory.topUp?.length??0)),missing:[]}}});
    }
    if(path==="/api/strategy"){
      if(body?.action==="research"&&body.consent)study="research";
      else if(!body&&study==="research")study="clarify";
      else if(body?.action==="clarify"&&body.confirm&&body.answers.feeling)study="creating";
      else if(!body&&study==="creating")study="review";
      else if(body?.action==="reopen"&&study==="selected"){choice=undefined;study="review"}
      else if(body?.action==="choose"&&study==="review"){choice=body.index;study="selected"}
      else if(body)return invalid();
      return json({status:study,interview:revision,revision,category:"Skincare",market:"Port Harcourt",scope:"Skincare in Port Harcourt",
        canUseAnswers:true,canResearch:true,canReopen:true,index:choice,sources:[],facts:facts().map(f=>f.line),
        questions:study==="clarify"?[{field:"feeling",question:"How should someone feel after using the oil or balm?"}]:[],
        directions:study==="review"||study==="selected"?directions:[]});
    }
    if(path==="/api/sessions/current/ava/naming"&&choice!==undefined&&memory.range){
      const data=facts();
      naming??={revision:1,canGenerate:true,fields:data.map(f=>f.field),conflicts:[],evidence:data.map(f=>f.line),
        language:memory.spellings?.[0].value??"",rounds:{},history:[],finalist:null,progress:null,
        direction:directions[choice].title+" · "+directions[choice].idea,draftScope:"offline-ileri-initial",fill:{proposals:[]},
        suggested:{subcategory:"Skincare",businessModel:"",market:"Port Harcourt",job:"",price:"",
          balance:"balanced",audience:"",channels:"",character:"",marksRequired:false,avoid:""}};
      const action:NamingAction|undefined=body;
      if(action&&body.revision!==naming.revision)return invalid();
      if(action?.action==="start"&&action.mode==="cultural"&&action.approval&&action.consent){
        request=action;
        naming.progress={mode:action.mode,step:0,total:6,busy:true,evidence:naming.evidence,language:action.language};
      }else if(!action&&request&&naming.progress){
        if(naming.rounds.cultural)naming.history?.push(naming.rounds.cultural);
        naming.rounds.cultural=collection(request,naming.evidence);
        // Production scopes tab-local drafts to the published round.
        naming.draftScope=naming.rounds.cultural.run;
        naming.progress=null;
      }else if(action?.action==="review"&&naming.rounds.cultural){
        const {saved,ratings,rejected,reasons}=action;
        Object.assign(naming.rounds.cultural,{saved,ratings,rejected,reasons});
      }else if(action?.action==="confirm"&&naming.rounds.cultural?.saved.includes(action.index)){
        naming.finalist={mode:action.mode,index:action.index};
        identity=connect?.(naming.rounds.cultural.ideas[action.index].name,memory);
      }else if(action)return invalid();
      if(action)naming.revision++;
      return json(naming);
    }
    return json({error:"offline_route_not_found"},404);
  };
}

export default function Discovery({connect}:{connect?:Finalist}){
  const [fresh,setFresh]=useState(false);
  useLayoutEffect(()=>{
    const previous=window.fetch;
    window.fetch=offlineFetch(connect);
    // Branch before any credentials or answers exist. This second intake
    // starts without the explicitly kept name from the first visit.
    const restart=()=>setFresh(true);
    window.addEventListener("offline-fresh-intake",restart);
    return ()=>{
      window.removeEventListener("offline-fresh-intake",restart);
      window.fetch=previous;
    };
  },[connect]);
  return <Interview key={String(fresh)} avaInvitation/>;
}
