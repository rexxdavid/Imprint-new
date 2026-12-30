import { present } from "./naming-presentation";
import type { NamingBrief, NamingRound, NamingScope, NamingView } from "./naming-types";

const blank=():NamingScope=>({subcategory:"",businessModel:"",market:"",job:"",price:"",balance:"balanced",audience:"",channels:"",character:"",marksRequired:false,avoid:""});
import type { MarketStudy, Query, Source } from "./naming-engine/research";

const checkedAt="2026-01-01T00:00:00Z";
const source=(title:string,id:number):Source=>({title,url:"https://example.com/study/"+id,checkedAt,description:"Fixture"});
const query=(purpose:Query["purpose"],results:Source[]):Query=>({purpose,query:"fixture",status:"completed",checkedAt,results});
const references=[source("Directory",0),source("Market",1),source("Hotel",2),source("Venue",3)];
const market:MarketStudy={status:"completed",references,crowded:[],competitors:["A neighbour"],
  queries:[query("category",[references[0]]),query("market",[references[1]]),query("analogue",[references[2]]),query("analogue",[references[3]])]};
const pool={opening:"Look for a buying ritual.",analogues:[{source:3,interpretation:"A practical gesture."},{source:2,interpretation:"A warm welcome."}]};

export const INDUSTRIES = {
  coffee:{subcategory:"Coffee",market:"Lagos",job:"Make a quick cup before work",character:"Warm and familiar",businessModel:"Sell coffee packs through Instagram and WhatsApp",evidence:["Offer · Direct · Everyday coffee sachets","Launch · Direct · Starting in Lagos"]},
  bakery:{subcategory:"Bakery",market:"Bristol",job:"Grab breakfast before the ferry",character:"Warm and early",businessModel:"Walk-up sales from a kiosk",evidence:["Offer · Direct · Fresh bread each morning","Launch · Direct · A bakery at the Bristol ferry pier"]},
  skincare:{subcategory:"Skincare",market:"Accra",job:"Keep a simple evening ritual",character:"Calm and precise",businessModel:"Sell serum bottles through a studio shop",evidence:["Offer · Direct · A light facial serum","Launch · Direct · Starting in Accra"]},
  architecture:{subcategory:"Architecture",market:"Lagos",job:"Bring light into tight courtyards",character:"Measured and generous",businessModel:"Project fees for residential redesign",evidence:["Offer · Direct · Courtyard renovations","Launch · Direct · Lagos"]},
  fashion:{subcategory:"Fashion",market:"London",job:"Dress for a long city day",character:"Quiet and exact",businessModel:"Small seasonal collections",evidence:["Offer · Direct · Tailored everyday clothing","Launch · Direct · London"]},
  fintech:{subcategory:"Fintech",market:"Lagos",job:"Reconcile the till at closing time",character:"A careful colleague",businessModel:"Monthly bookkeeping subscription",evidence:["Offer · Direct · Daily closing reports","Launch · Direct · Lagos"]},
  telescope:{subcategory:"Night telescope rental",market:"Bristol",job:"Lend a telescope for one clear night",character:"Quiet and exact",businessModel:"Nightly rental with a numbered case",evidence:["Offer · Direct · Night-time telescope rental with a folded tripod and numbered case","Launch · Direct · Bristol"]},
  piano:{subcategory:"Piano tuning",market:"Lagos",job:"Tune a piano before a lesson",character:"Patient and precise",businessModel:"Home visits",evidence:["Offer · Direct · Piano tuning with a lever and pins","Launch · Direct · Lagos"]},
  sensor:{subcategory:"Cold-chain sensors",market:"Accra",job:"Watch crate temperature in transit",character:"Calm and factual",businessModel:"Sensor tags for crates",evidence:["Offer · Direct · Temperature tags clipped to crates","Launch · Direct · Accra"]},
  weddingbakery:{subcategory:"Bakery",market:"London",job:"Collect a wedding cake",character:"Warm and formal",businessModel:"Ribboned cake boxes",evidence:["Offer · Direct · Ribboned cake boxes for weddings","Launch · Direct · London"]},
  yoruba:{subcategory:"Coffee",market:"Lagos",job:"Offer a morning cup",character:"Warm",businessModel:"Cafe counter",evidence:["Offer · Direct · Everyday coffee","Launch · Direct · Lagos"]},
  missing:{subcategory:"",market:"",job:"",character:"",businessModel:"",evidence:[]},
  mushroom:{subcategory:"Rooftop mushroom spawn delivery",market:"Ibadan",job:"Deliver fresh spawn to growers",character:"Earthy and practical",businessModel:"Weekly spawn boxes",evidence:["Offer · Direct · Rooftop mushroom spawn delivery","Launch · Direct · Ibadan"]},
} as const;

export type Industry = keyof typeof INDUSTRIES;

function brief(industry:Industry):NamingBrief {
  const item=INDUSTRIES[industry];
  return {mode:industry==="yoruba"?"cultural":"open",language:industry==="yoruba"?"Yorùbá":"",sources:[],evidence:[...item.evidence],
    scope:{...blank(),subcategory:item.subcategory||"Unspecified",market:item.market,job:item.job,price:"Everyday",
      businessModel:item.businessModel,audience:"Local customers",channels:"Direct sales",character:item.character}};
}

function ready(industry:Industry) {
  const group=(index:number)=>Array.from({length:5},(_,i)=>{
    const name=industry==="yoruba"?"Káàárọ̀ "+(index*5+i+1):industry.slice(0,1).toUpperCase()+industry.slice(1)+" "+(index*5+i+1);
    return {name,pronunciation:name,origin:"A creative route",idea:"A central idea",meaning:"A possibility",
      story:"A customer asks for "+name+" by name.",why:"Fits the offer",tagline:"Ask for it plainly",
      sentence:"Please add "+name+" to my order.",risk:"Check the spelling.",
      notice:"Preliminary screening only.",interpretation:"creative_proposal" as const,rating:null,saved:false,
      critic:{name,mean:8.6,scores:[9,8,9,8,9],pass:true,read:"Brief and inviting",sentence:"Ask for "+name,tradeoff:"May need repeating"},
      screen:{name,status:"completed" as const,preliminary:true as const,conflict:"no_obvious_match" as const,meaning:"no_obvious_match" as const,
        domains:[{domain:industry+".com",status:"unknown" as const,checkedAt,url:null}],
        queries:[query("name-brand",[source("Mention",4)])]}};
  });
  return {status:"ready" as const,collections:[group(0),group(1),group(2),group(3)],
    stats:{calls:6,paid:0,screened:20,domains:80,searches:84,cached:0}};
}

export function previewRound(industry:Industry):NamingRound {
  return present("preview-"+industry, brief(industry), ready(industry), market, pool);
}

export function previewView(industry:Industry, screen:"brief"|"research"|"review"|"finalist"|"congrats"="review"):NamingView {
  const item=INDUSTRIES[industry];
  const mode=industry==="yoruba"?"cultural":"open";
  const view:NamingView={
    revision:1, canGenerate:true, fields:["offer","launch"], conflicts:[], suggested:{...blank(),subcategory:item.subcategory,market:item.market},
    evidence:[...item.evidence], language:industry==="yoruba"?"Yorùbá":"", fill:{proposals:[]}, rounds:{}, finalist:null, progress:null,
  };
  if(screen==="brief"||industry==="missing") return view;
  const round=previewRound(industry);
  if(screen==="research") return {...view, progress:{mode,step:0,total:6,busy:true,evidence:[...item.evidence],language:view.language}};
  view.rounds=industry==="yoruba"?{cultural:round}:{open:round};
  if(screen==="finalist"||screen==="congrats") view.finalist={mode,index:0};
  return view;
}
