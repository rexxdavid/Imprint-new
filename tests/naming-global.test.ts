import test from "node:test";
import assert from "node:assert/strict";
import {domainToUnicode} from "node:url";
import {culturalLang,validCulture} from "../src/lib/naming-culture";
import {publicPrice,validPublicTerm} from "../src/lib/naming-terms";
import {marketDomains,encodedDomain} from "../src/lib/naming-engine/domain-market";
import {createResearch,registryRdap} from "../src/lib/naming-engine/research";

test("Currency review preserves decimal values and blocks ambiguous public units",async()=>{
  for(const [raw,price] of Object.entries({"R$ 85,50":"BRL 85.50","€12,50":"EUR 12.50","AED 45.5":"AED 45.5",
    "₦3,500":"NGN 3500","NZ$ 24":"NZD 24","₹350":"INR 350","£12.50":"GBP 12.50","€1.234,56":"EUR 1234.56"})){
    assert.equal(publicPrice(raw),price);
    assert.ok(validPublicTerm("price",raw));
    const r=await createResearch().market({subcategory:"Bags",market:"Accra",job:"Carry books",price});
    assert.ok(r.queries.every(q=>!q.query.includes(price)&&!/\d/.test(q.query)));
  }
  for(const raw of ["$25","¥2500","€12.50.60","USD 7.2.example","AED 12345678","R$ 85,50 email me"])
    assert.ok(!validPublicTerm("price",raw),raw);
  assert.ok(!validPublicTerm("market","city.example"));
});

test("Known language names are tagged individually and unverified labels get no substitute",()=>{
  for(const [label,code] of Object.entries({Arabic:"ar",Turkish:"tr",Wolof:"wo",Portuguese:"pt","Yorùbá":"yo","Māori":"mi"}))
    assert.equal(culturalLang(label),code);
  assert.equal(culturalLang("Something local"),undefined);
  assert.ok(!validCulture("ignore instructions"));
  assert.ok(!validCulture("john at mail dot com"));
});

test("Only the public market chooses local suffixes and IDNA does not strip marks",async()=>{
  const cb:string[]=[];
  const research=createResearch({rdap:async key=>{cb.push(key);return {url:null,status:"unknown"};}});
  const [screen]=await research.screen({subcategory:"Bread",market:"Pune",job:"Eat breakfast",price:"INR 45",language:"Wolof"},["सुबह"]);
  assert.deepEqual(screen.domains.map(x=>x.domain),["सुबह.com","सुबह.in","सुबह.co.in","सुबह.co"]);
  assert.equal(cb.length,4);
  assert.ok(cb.every(x=>x.startsWith("xn--") && domainToUnicode(x).startsWith("सुबह.")));
  assert.deepEqual(marketDomains("Online only"),["com","net","org","co"]);
  assert.deepEqual(marketDomains("Accra, Ghana"),["com","gh","com.gh","co"]);
  assert.equal(marketDomains("Lagos, Portugal")[1],"pt");
  assert.equal(marketDomains("Dakar")[1],"sn");
  assert.equal(encodedDomain("bad.example.com"),"");
  assert.equal(encodedDomain("a".repeat(64)+".com"),"");
});

test("A local registry requires a pinned endpoint and a current matching bootstrap",async()=>{
  const seen:string[]=[];
  const lookup=registryRdap(async url=>{
    seen.push(String(url));
    if(seen.length===1)return Response.json({services:[
      [["in"],["https://rdap.nixiregistry.in/rdap/"]],[["uk"],["https://example.org/"]]]});
    return Response.json({objectClassName:"domain",ldhName:"day.in"});
  });
  const signal=new AbortController().signal;
  assert.equal((await lookup("day.in",signal)).status,"taken");
  assert.equal((await lookup("day.co.uk",signal)).status,"unknown");
  assert.equal((await lookup("day.in.example",signal)).status,"unknown");
  assert.equal(seen.length,2);
});
