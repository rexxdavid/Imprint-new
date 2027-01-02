import { initialMemory, type AvaCoverage, type AvaMemory } from "../src/lib/ava-supervisor";
import { digest, version, type Approval, type Choices, type NamingBrief } from "../src/lib/naming-engine/brief";
// Fictional interviews. These approvals are test inputs, never user feedback
// or authorization to contact a search service or a model.
type Fixture={
  category:string; lab?:string; market:string; target:Choices["target"]; balance:Choices["balance"];
  model:string; job:string; price:string; styles:string[]; avoid:string[];
  business:string; offer:string; audience:string; need:string; different:string;
  channels:string; pricing:string; character:string;
};
export const founders:Fixture[]=[
  {
    category:"SME fintech",lab:"11C",market:"Lagos",target:"service",balance:"regional",
    model:"Monthly bookkeeping subscription for small retailers",job:"Reconcile the till at closing time",
    price:"Low monthly fee",styles:["Friendly","Minimalist"],avoid:["Pay","Moni"],
    business:"We help owners compare the cash drawer with the daily sales book.",
    offer:"A daily closing report for each outlet.",
    audience:"Shopkeepers with two or three branches and no full time accountant.",
    need:"Missing payments are hard to trace once the shift changes.",
    different:"We plan to flag unmatched transfers before the cashier leaves.",
    channels:"Our first signups will come through wholesale trade groups.",
    pricing:"We plan to charge a small monthly fee per outlet.",
    character:"A careful colleague who explains a discrepancy without blaming the cashier.",
  },
  {
    category:"AI productivity software",lab:"11E",market:"Bristol",target:"product",balance:"global",
    model:"Annual software subscription per project team",job:"Recover decisions from design reviews",
    price:"Mid market subscription",styles:["Contemporary","Bold"],avoid:["Pilot","Bot"],
    business:"We make a tool for turning design reviews into a decision log.",
    offer:"A searchable timeline of decisions and their owners.",
    audience:"Product managers coordinating designers across three time zones.",
    need:"New team members struggle to find the reason behind an old change.",
    different:"We plan to point each decision back to the relevant minute of a meeting.",
    channels:"We will distribute it through a workplace app marketplace.",
    pricing:"We expect a mid range annual fee for each active project team.",
    character:"A quiet editor who can find the right line in seconds.",
  },
  {
    category:"Packaged plantain chips",lab:"11J",market:"Ibadan",target:"product",balance:"regional",
    model:"Single serving packets sold wholesale to kiosks",job:"Choose a snack between classes",
    price:"Affordable single portion",styles:["Playful","Bold"],avoid:["Forced slang","Rhyming slogans"],
    business:"We slice and fry green plantains in small batches.",
    offer:"A slim pack of lightly salted chips.",
    audience:"Students with ten minutes to spare between lectures.",
    need:"They have trouble carrying a half open bag without spilling crumbs.",
    different:"Our first pack will fold shut with a paper tab.",
    channels:"We intend to stock kiosks next to lecture halls.",
    pricing:"We want one pack to cost about the same as a small meat pie.",
    character:"Bright and cheeky enough for a quick recommendation at the kiosk.",
  },
  {
    category:"Architecture and interiors",lab:"11K",market:"Lagos",target:"business",balance:"balanced",
    model:"Project fees for residential redesign",job:"Bring light into tight courtyards",
    price:"Premium fixed fee",styles:["Artistic","Classic"],avoid:["Studio","Luxury"],
    business:"We redesign terraced homes around existing courtyards.",
    offer:"Measured drawings and a phased renovation plan.",
    audience:"Families trying to make an inherited house work for two generations.",
    need:"The downstairs rooms are too dark for older relatives to read comfortably.",
    different:"We plan to test the light with a scale model before proposing any demolition.",
    channels:"The first introductions will come from local builders.",
    pricing:"We plan a premium fixed fee for the design phase.",
    character:"Measured and generous, like a shady place to sit at noon.",
  },
  {
    category:"Instant coffee",market:"Ilorin",target:"product",balance:"regional",
    model:"Sachets supplied by carton to staff canteens",job:"Make coffee between shifts",
    price:"Budget sachets",styles:["Friendly","Classic"],avoid:["Energy claims"],
    business:"We blend coffee for people working late shifts.",
    offer:"A small sachet that mixes in a mug.",
    audience:"Night workers who share a kettle in the staff room.",
    need:"The old canteen coffee was too expensive for a second cup.",
    different:"We will try a smaller portion with the same roast.",
    channels:"We plan to supply cartons through canteen managers.",
    pricing:"We aim to keep a sachet within the price of a cup of tea.",
    character:"Warm, steady and easy to ask for across the counter.",
  },
];

export function add(m:AvaMemory,field:string,status:AvaCoverage["status"],quote:string) {
  const row=m.coverage.find(r=>r.field===field)!;
  const turn=m.turns.length+1;
  row.status=status;
  row.evidence.push({turn,quote});
  m.turns.push({id:turn,question:"What can you tell me about that?",answer:quote,
    mode:"voice",focus:field,assessment:[structuredClone(row)]});
  return {field,turn};
}

export function fixture(f=founders[4]) {
  const memory:AvaMemory={...initialMemory(),startingFromScratch:true,done:true,focus:"",question:""};
  const include=[
    add(memory,"brand","confirmed",f.business),add(memory,"offer","partial",f.offer),
    add(memory,"audience","confirmed",f.audience),add(memory,"difference","planned",f.different),
    add(memory,"launch","planned","We intend to launch in "+f.market+"."),
    add(memory,"price","planned",f.pricing),add(memory,"channels","planned",f.channels),
    add(memory,"values","confirmed",f.character),{field:"need",note:1},
  ];
  memory.topUp=[{field:"need",question:"What makes that frustrating?",answer:f.need}];
  add(memory,"founder","confirmed","Contact the owner at founder@example.invalid");
  add(memory,"origin","confirmed","The first prototype was a gift for a neighbour.");
  const report={memory,respondent_email:"staff@example.invalid",respondent_name:"Private Respondent",
    approval:"Already approved",recording:"private recording"};
  const choices:Choices={subcategory:f.category,businessModel:f.model,market:f.market,job:f.job,price:f.price,
    target:f.target,balance:f.balance,aesthetics:[...f.styles],freedom:"surprise",avoid:[...f.avoid],include};
  return {report,choices,memory};
}

export const approval=(b:NamingBrief):Approval=>({version,revision:b.revision,digest:digest(b),approved:true,model:true,publicSearch:true});

// The first pool deliberately includes names that must fail gates. The existing
// refill can supply additional proposals, each subject to all the same checks.
export const refillSamples=[
  "Restitch","Hemroom","Bell & Thread","Second Seam","The Repair Desk",
  "Cuffkeeper","Odd Button","Patch Club","Sleevenote","Mend Round",
  "Roll Call","Needle House","Loop End","Side Pocket","Darning Hall",
  "Back in Blue","Schoolyard","Tuckline","Spare Bobbin","The Uniform Key",
];
export const namingSamples=[
  "Undated","Nexa","Have You Eaten?","Studio Olne",
  "Lumina","Basket","Banyan","Ticket",
  "Portico","Masthead","Maple","Old Pond",
  "Cherish","Treetop","Point of View","Decimal",
  "Turtle","Indigo","Swift River","Rye",
];
export function generatorBuckets(names=namingSamples){
  return ["t27","t29","t31","t38","t40"].map((id,j)=>({id,candidates:Array.from({length:4},(_,k)=>
    ({name:names[j*4+k],hook:"GENERATOR_PRIVATE_HOOK"}))}));
}

