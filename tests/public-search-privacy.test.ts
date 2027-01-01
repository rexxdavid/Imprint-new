import test from "node:test";
import assert from "node:assert/strict";
import {withoutPublicPrices} from "../src/lib/naming-terms";
import {firecrawlSearch} from "../src/lib/naming-engine/research";

test("Outbound Firecrawl queries drop founder price ranges and keep the product terms",async()=>{
  assert.equal(withoutPublicPrices("packaged snacks Lagos NGN 14500 to NGN 24000 quick comfort"),"packaged snacks Lagos quick comfort");
  assert.equal(withoutPublicPrices("₦14500 coffee"),"coffee");
  const queries:string[]=[];
  const search=firecrawlSearch("fixture-only",async(_url,init)=>{
    queries.push(JSON.parse(String(init?.body)).query);
    return Response.json({success:true,data:{web:[]}});
  },{sleep:async()=>{}});
  await search("instant coffee Lagos NGN 14500 to NGN 24000 competing brands",new AbortController().signal);
  assert.deepEqual(queries,["instant coffee Lagos competing brands"]);
  assert.doesNotMatch(queries.join(" "),/NGN|14500|24000/);
});
