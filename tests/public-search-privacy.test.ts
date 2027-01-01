import test from "node:test";
import assert from "node:assert/strict";
import {withoutPublicPrices} from "../src/lib/naming-terms";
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
