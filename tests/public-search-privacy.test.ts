import test from "node:test";
import assert from "node:assert/strict";
import {blank,changeNaming,fresh,namingInputs} from "../src/lib/naming-state";
import {approved,fromReport} from "../src/lib/naming-engine/brief";
import {fixture,founders} from "./naming-fixtures";
import {publicResearchJob,publicResearchPrice,withoutPublicPrices} from "../src/lib/naming-terms";
import {createResearch,firecrawlSearch} from "../src/lib/naming-engine/research";

test("Outbound Firecrawl queries drop founder price ranges and keep the product terms",async()=>{
  assert.equal(withoutPublicPrices("packaged snacks Lagos NGN 14500 to NGN 24000 quick comfort"),"packaged snacks Lagos quick comfort");
  assert.equal(withoutPublicPrices("₦14500 coffee"),"coffee");
  assert.equal(withoutPublicPrices("snacks N14,500 Lagos"),"snacks Lagos");
  assert.equal(withoutPublicPrices("snacks N 14,500 to N 24,000 Lagos"),"snacks Lagos");
  assert.equal(withoutPublicPrices("snacks 14500-24000 naira Lagos"),"snacks Lagos");
  assert.equal(withoutPublicPrices("snacks 14500 to 24000 naira Lagos"),"snacks Lagos");
  assert.equal(withoutPublicPrices("₦ snacks 14,500"),"snacks");
  assert.equal(withoutPublicPrices("snacks 14,500 Lagos"),"snacks Lagos");
  assert.equal(withoutPublicPrices("Route N7 snacks"),"Route N7 snacks");
  assert.equal(withoutPublicPrices("coffee N 14,500 to N 24,000 beans"),"coffee beans");
  assert.equal(withoutPublicPrices("N26 banking"),"N26 banking");
  assert.equal(withoutPublicPrices("14.5k naira roast"),"roast");
  assert.equal(withoutPublicPrices("NGN 2m budget brand"),"budget brand");
  assert.equal(withoutPublicPrices("N7 Bikes"),"N7 Bikes");
  assert.equal(withoutPublicPrices("N26 banking"),"N26 banking");
  assert.equal(withoutPublicPrices("boxes 18k to 25k per box wholesale"),"boxes wholesale");
  assert.equal(withoutPublicPrices("boxes 18k-25k per unit"),"boxes");
  assert.equal(withoutPublicPrices("snack 18k roast"),"snack roast");
  assert.equal(withoutPublicPrices("3M"),"3M");
  assert.equal(withoutPublicPrices("5K Run"),"5K Run");
  assert.equal(withoutPublicPrices("7-Eleven"),"7-Eleven");
  assert.equal(withoutPublicPrices("N7 Bikes"),"N7 Bikes");
  assert.equal(withoutPublicPrices("N26"),"N26");
  assert.equal(withoutPublicPrices("N18,000"),"");
  assert.equal(withoutPublicPrices("N500 per meal"),"");
  assert.equal(withoutPublicPrices("18k to 25k per box"),"");
  assert.equal(withoutPublicPrices("NGN 14500 to NGN 24000"),"");
  assert.equal(withoutPublicPrices("N14500"),"");
  assert.equal(withoutPublicPrices("N14.5k"),"");
  assert.equal(withoutPublicPrices("budget 14500 to 24000 naira"),"budget");
  assert.equal(withoutPublicPrices("budget 14500 to 24000 per box"),"budget");
  assert.equal(withoutPublicPrices("NGN 2m budget brand"),"budget brand");
  for(const price of ["N18000","₦18,000","NGN 18000","N500","N500 to N900","18k","18k to 25k","18k–25k","500 per pack","from 1,500 to 2,000","Meals under N500","Order a cake for 18k to 25k","USD 25 to 40","$25–$40","£12.50","EUR 15","BRL 125 to 150","GHS 200","KES 1500"])
    assert.doesNotMatch(withoutPublicPrices("research "+price+" terms"),/\d/,price);
  for(const keep of ["Route N7","N1 highway","Vitamin B12","500 ml bottle","24-hour delivery"])
    assert.equal(withoutPublicPrices(keep),keep);
  const queries:string[]=[];
  const search=firecrawlSearch("fixture-only",async(_url,init)=>{
    queries.push(JSON.parse(String(init?.body)).query);
    return Response.json({success:true,data:{web:[]}});
  },{sleep:async()=>{}});
  await search("instant coffee Lagos NGN 14500 to NGN 24000 competing brands",new AbortController().signal);
  await search("instant coffee Lagos N14,500 competing brands",new AbortController().signal);
  assert.deepEqual(queries,["instant coffee Lagos competing brands","instant coffee Lagos competing brands"]);
  assert.doesNotMatch(queries.join(" "),/NGN|14500|24000|14,500/);
});

test("Stored research queries keep the sanitized search text",async()=>{
  const sent:string[]=[];
  const study=await createResearch({search:async query=>{
    sent.push(query);
    return {status:"completed",results:[{title:"Lagos snacks",description:"A public snack brand.",url:"https://sample.example/snacks"}]};
  }}).market({subcategory:"packaged snacks N14,500",market:"Lagos",job:"quick comfort",price:"NGN 14500 to NGN 24000"});
  assert.ok(study.queries.length>0);
  assert.ok(study.queries.every(item=>item.query===withoutPublicPrices(item.query)));
  assert.doesNotMatch(study.queries.map(item=>item.query).join(" "),/N14,500|14500|24000|NGN/);
  assert.deepEqual(sent,study.queries.map(item=>item.query));
  assert.equal(withoutPublicPrices("hospitality NGN 14500 to NGN 24000 quick comfort brand identity case study"),
    "hospitality quick comfort brand identity case study");
});

const privateJobs=[
  "Get lunch priced 2000 to 3500","Each order costs 5k","Pay 2500 for lunch","Meals under N500",
  "Order a cake for 18k to 25k","Delivery costs ٢٥٠٠","Pay between 20 and 25","Lunch is priced at 35",
  "Meals under N50","Delivery 18k-only",
];
const productJobs=[
  "Meals for 4 kids","Order refills for 500 ml bottles","training for 5K Run","Bags for N7 Bikes",
  "3M and 5K Run","Route N7 snacks","Order 24-hour delivery","Vitamin B12 for children",
];

test("Price detection distinguishes currency and whole amounts from product and quantity words",()=>{
  for(const job of privateJobs){
    assert.doesNotMatch(withoutPublicPrices(job),/\p{N}/u,job);
    assert.equal(publicResearchJob(job),"",job);
  }
  for(const job of productJobs){
    assert.equal(withoutPublicPrices(job),job);
    assert.equal(publicResearchJob(job),job);
  }
  assert.equal(publicResearchPrice("NGN ٢٥"),"");
  assert.equal(publicResearchPrice("Affordable"),"Affordable");
  assert.equal(withoutPublicPrices("500 ml bottle priced 2500 each"),"500 ml bottle");
  assert.equal(withoutPublicPrices("coffee 25 to 40 dollars"),"coffee");
  assert.equal(withoutPublicPrices("tea £12.50 to £14.80"),"tea");
  assert.equal(withoutPublicPrices("snacks N500 per pack"),"snacks");
});

test("Ava to Firecrawl keeps signed prices private, including fallback queries and price-related job fragments",async()=>{
  const {memory,report}=fixture({...founders[4],market:"Port Harcourt then Calabar later"});
  const input=namingInputs(memory);
  for(const job of [...privateJobs,...productJobs]){
    const state=fresh();
    changeNaming(state,{
      action:"start",mode:"open",approval:true,consent:true,language:"",
      include:input.fields.map((_,i)=>i),
      scope:{...blank(),subcategory:"Coffee",market:"Port Harcourt, Nigeria",job,price:"NGN 2500"},
      preferences:{target:"product",styles:["Minimalist"],freedom:"inspired",notes:""},
    },memory,1,2,true);
    const work=state.pending!;
    const brief=fromReport(report,work.choices,work.interview);
    approved(brief,work.receipt);
    assert.equal(brief.publicScope.job,job);
    assert.equal(brief.publicScope.price,"NGN 2500");
    const sent:string[]=[];
    const search=firecrawlSearch("fixture-only",async(_url,init)=>{
      sent.push(JSON.parse(String(init?.body)).query);
      return Response.json({success:true,data:{web:[]}});
    },{sleep:async()=>{}});
    const study=await createResearch({search}).market(brief.publicScope);
    assert.deepEqual(sent.slice().sort(),study.queries.map(q=>q.query).sort());
    assert.ok(sent.length>4,"No fallback for "+job);
    assert.ok(sent.includes("Coffee Port Harcourt, Nigeria competing brands"));
    assert.ok(sent.every(q=>!/(?:Calabar|NGN|2500)/u.test(q)));
    if(privateJobs.includes(job)){
      assert.doesNotMatch(sent.join(" "),/\p{N}|Meals|Order a cake|Get lunch|Each order|for lunch|Delivery|Pay|priced/iu,job);
      assert.ok(sent.includes("Coffee Port Harcourt, Nigeria products companies"));
    }else assert.ok(sent.includes("Coffee Port Harcourt, Nigeria "+job+" products companies"),job);
    approved(brief,work.receipt);
  }
});
