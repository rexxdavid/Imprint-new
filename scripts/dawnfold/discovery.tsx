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
import { refinedBrief } from "../../src/lib/ava-refinement";
import { launchMarket } from "../../src/lib/naming-terms";

export const interview = [
  ["offer", "What are you selling?", "We roast coffee and sell whole beans and drip bags."],
  ["audience", "Who will brew your coffee?", "Busy Abuja commuters who want good coffee without a machine."],
  ["difference", "How will they recognise the right roast?", "A sunrise stripe marks each roast level."],
  ["origin", "What started the business?", "I brewed coffee before the first bus with my sister."],
  ["founder", "Where did you grow up?", "I grew up in Enugu."],
  ["launch", "Where will you launch first?", "We are launching in Abuja."],
  ["reach", "Where might you expand?", "We plan to add stockists in Jos later."],
  ["competitors", "Are there other roasters you compare yourself with?", "I’d rather not name any competitors."],
  ["naming", "Do you already have a name?", "Please find a new name for our coffee business."],
];

const questions = [
  {field:"price", question:"What is the price range for your coffee?"},
  {field:"channels", question:"Where will people buy it?"},
];

const directions = [
  {title:"Two ways to brew", idea:"Start with a choice between grinding beans and opening a drip bag.",
    example:"Show both packs beside a kettle and an empty cup.", difference:"A shopper can pick a brewing method at a glance."},
  {title:"First light", idea:"Bring the sisters’ first cup before the bus into every morning.",
    example:"A sunrise stripe on both packs marks the roast level.", difference:"The same stripe ties the story to a useful choice."},
  {title:"On the way", idea:"Follow the morning commute from the kitchen to the bus stop.",
    example:"Show a drip bag hooked over a travel mug.", difference:"The pack shows how little equipment you need."},
];

function collection(start: Extract<NamingAction,{action:"start"}>, evidence:string[]):NamingRound {
  const more=start.intent==="more";
  const names=more?[
    ["Dawnfold","DAWN-fohld","A folded filter opens as the day begins."],
    ["Twinrise","TWIN-ryze","Two sisters share their first cup before sunrise."],
    ["Daybreak Press","DAY-brayk press","A first cup that starts the working day."],
    ["First Pour","furst POHR","The first kettle poured just before the bus."],
    ["Morning Line","MOR-ning line","The stripe of light along the horizon."],
    ["Fold & Fill","fohld and fil","Open the drip bag and fill your cup."],
    ["Wakeway","WAYK-way","The short walk from home to the first stop."],
    ["Sunstrip","SUN-strip","A band of light across each pack."],
    ["Dawn Parcel","DAWN PAR-suhl","A small pack of coffee for the road."],
    ["Sister Roast","SIS-ter rohst","A roastery that began with two sisters."],
  ]:[
    ["Early Route","ER-lee root","A familiar coffee for the first bus of the day."],
    ["Bean Post","BEEN pohst","A morning delivery of fresh beans."],
    ["Cupside","KUP-side","A handy way to brew at the side of your cup."],
    ["Light Rail","lite rayl","The line of sunlight crossing the kitchen counter."],
    ["Before Eight","bih-FOR ayt","An unhurried coffee before work."],
    ["First Mile","furst mile","A warm drink for the start of your commute."],
    ["Roastline","ROHST-line","A stripe guides you to your favourite roast."],
    ["Slow Stop","sloh stop","A moment to pause before a busy ride."],
    ["Gold Filter","gohld FIL-ter","The colour of coffee as it catches the light."],
    ["Open Mug","OH-pən mug","A coffee welcome with no machine required."],
  ];
  const round:NamingRound={
    run:more?"offline-dawnfold-more":"offline-dawnfold", mode:start.mode, language:start.language, scope:start.scope, preferences:start.preferences,
    protectedSpellings:start.protectedSpellings, evidence:start.include.map(i=>evidence[i]), sources:[], saved:[], ratings:{},
    plan:{groups:["Before the bus","The first pour"],insight:"A few quiet minutes to brew before leaving home.",
      crossover:"Use a bus route and a line of sunlight to describe the same morning.", hero:{subject:"coffee",title:"What’s in",
        emphasis:"your cup?",scenario:"Your friend is at the café. Which coffee would you ask for by name?",art:"",palette:"clay"}},
    ideas:names.map(([name,say,idea])=>({
      name,say,idea,meaning:name==="Dawnfold"?"Dawn and the folded paper of a drip bag.":idea,
      origin:"Inspired by the sisters’ kitchen before the first bus.",
      story:name==="Dawnfold"?
        "Before the first bus, two sisters brewed coffee together. The fold of a paper filter and the first stripe of light on the counter gave their roastery a name.":
        idea+" The name takes a moment from the sisters’ morning routine and puts it on a coffee pack.",
      why:"Easy to ask for in a café, with room for both whole beans and drip bags.",
      line:"Before the first bus.",quote:"Can you pick up some "+name+" on your way home?",
      risk:"Check for similar coffee names in Abuja.",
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
  const view={id:"offline-dawnfold",avaAvailable:true,mode:"write",phase:"status",brandStatus:emptyStatus(),history:[]};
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
  // Use the same publication boundary as Closing Review. The raw transcript
  // still contains the refusal, but it must never appear in Naming.
  const facts=()=>refinedBrief(memory)?.sections.flatMap(section=>section.sources).map(({field,kind,quote})=>({
    field,line:[field==="offer"?"Offer":FIELD_LABELS[field],kind,quote].join(" · "),
  }))??[];
  const market=()=>{
    const row=refinedBrief(memory)?.sections.flatMap(s=>s.sources).find(r=>r.field==="launch"&&r.kind==="Direct");
    return row?launchMarket(row.quote):"";
  };

  return async(input,init)=>{
    const path=new URL(input instanceof Request?input.url:String(input),"https://offline.invalid").pathname;
    const body=typeof init?.body==="string"?JSON.parse(init.body):undefined;
    if(path==="/api/sessions"&&body?.publicAva&&body.name==="Ada Nwosu")return json({token:"synthetic",view});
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
      ?json({project:{brief:{name:naming.rounds.open?.ideas[naming.finalist.index].name}}}):json({},404);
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
            item.status=focus==="competitors"?"declined":focus==="reach"?"planned":"confirmed";
            item.evidence=[{turn:id,quote:body.text}];
            memory.turns.push({id,mode:"write",focus,question,answer:body.text,assessment:[item]});
            [memory.focus,memory.question]=interview[id]??["feeling","How should the brand feel?"];
            break;
          }
          case "finish":
            memory.done=true;
            memory.focus=memory.question="";
            memory.spellings=[{turn:6,heard:"Abuja",kind:"place"}];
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
      const count=memory.coverage.filter(c=>c.status==="confirmed"||c.status==="planned").length;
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
      return json({status:study,interview:revision,revision,category:"Coffee roastery",market:market(),scope:"Coffee roastery in "+market(),
        canUseAnswers:true,canResearch:true,canReopen:true,index:choice,sources:[],facts:facts().map(f=>f.line),
        questions:study==="clarify"?[{field:"feeling",question:"How should a customer feel after the first sip?"}]:[],
        directions:study==="review"||study==="selected"?directions:[]});
    }
    if(path==="/api/sessions/current/ava/naming"&&choice!==undefined&&memory.range){
      const data=facts();
      if(data.some(f=>f.field==="competitors")||memory.spellings?.[0]?.value!==market())return invalid();
      naming??={revision:1,canGenerate:true,fields:data.map(f=>f.field),conflicts:[],evidence:data.map(f=>f.line),
        language:"",rounds:{},history:[],finalist:null,progress:null,
        direction:directions[choice].title+" · "+directions[choice].idea,draftScope:"offline-dawnfold-initial",fill:{proposals:[]},
        suggested:{subcategory:"Coffee roastery",businessModel:"",market:market(),job:"",price:"",
          balance:"balanced",audience:"",channels:"",character:"",marksRequired:false,avoid:""}};
      const action:NamingAction|undefined=body;
      if(action&&body.revision!==naming.revision)return invalid();
      if(action?.action==="start"&&action.mode==="open"&&action.approval&&action.consent){
        if(action.scope.market!==market()||action.language||action.scope.marksRequired)return invalid();
        const selected=action.include.map(i=>naming!.evidence[i]);
        if(!selected.some(line=>line.includes(interview[0][2]))||selected.some(line=>line.includes(interview[7][2])))return invalid();
        request=action;
        naming.progress={mode:action.mode,step:0,total:6,busy:true,evidence:naming.evidence,language:action.language};
      }else if(!action&&request&&naming.progress){
        if(naming.rounds.open)naming.history?.push(naming.rounds.open);
        naming.rounds.open=collection(request,naming.evidence);
        // Production scopes tab-local drafts to the published round.
        naming.draftScope=naming.rounds.open.run;
        naming.progress=null;
      }else if(action?.action==="review"&&naming.rounds.open){
        const {saved,ratings,rejected,reasons}=action;
        Object.assign(naming.rounds.open,{saved,ratings,rejected,reasons});
      }else if(action?.action==="confirm"&&naming.rounds.open?.saved.includes(action.index)){
        naming.finalist={mode:action.mode,index:action.index};
        const name=naming.rounds.open.ideas[action.index].name;
        if(name!=="Dawnfold"||action.mode!=="open"||choice!==1)return invalid();
        identity=connect?.(name,memory);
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
