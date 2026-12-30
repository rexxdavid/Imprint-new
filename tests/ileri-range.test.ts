import {test} from "node:test";
import assert from "node:assert/strict";
import {rangeMatchesOffers,validProductRange} from "../src/lib/product-range";

const heroes=["Body oils","shea-baobab balms"];
const hand={name:"Hand balm",reason:"Extend the daily ritual",category:"Body care",
  priceLevel:"Follow the same tier",materials:"Use amber glass",story:"A smaller version of the balm ritual"};
const offer=["We sell body oils and shea-baobab balms."];

test("Ìlérí • only distinct, supported lead offers can anchor proposals",()=>{
  const valid={heroes,proposals:[hand]};
  assert.ok(rangeMatchesOffers(valid,offer));
  assert.ok(rangeMatchesOffers({...valid,proposals:[hand,{...hand,name:"Foot balm"}]},offer));
  assert.equal(rangeMatchesOffers(valid,["We sell soap, not body oils."]),false);
  assert.equal(rangeMatchesOffers(valid,[]),false);
  for(const candidate of [
    {...valid,heroes:[]},{heroes:["Body oils","body oil"],proposals:[]},
    {...valid,proposals:[hand,{...hand,name:"Hand balms"}]},
    {...valid,proposals:[hand,{...hand,name:"Foot balm"},{...hand,name:"Body wash"}]},
    {...valid,proposals:[{...hand,name:"Body oils"}]},
    {...valid,proposals:[{...hand,approved:true}]},
    ...Object.keys(hand).map(k=>({...valid,proposals:[{...hand,[k]:""}]})),
    ...["On sale in Lagos","Available now","₦26,000","Contains shea butter","Heals eczema","user@example.invalid"]
      .map(reason=>({...valid,proposals:[{...hand,reason}]})),
  ])assert.equal(validProductRange(candidate),false,JSON.stringify(candidate));
});

test("Services can lead with a confirmed offer and propose a fitting add-on",()=>{
  const selection={heroes:["Wardrobe styling"],proposals:[{name:"Closet planner",reason:"Maintain outfits between sessions",
    category:"Styling support",priceLevel:"Keep the same service tier",materials:"An optional digital guide",story:"Repeat favourite looks"}]};
  assert.ok(rangeMatchesOffers(selection,["We offer wardrobe styling."]));
  assert.equal(rangeMatchesOffers(selection,["Wardrobe cleaning."]),false);
  selection.proposals[0].reason="Already available in Calabar";
  assert.equal(validProductRange(selection),false);
});

test("Lead aliases, refused offers and bundled or priced proposals cannot expand the allowance",()=>{
  for(const names of [["Body oils","oils"],["Body","Body oils"],["Serum"]])
    assert.equal(rangeMatchesOffers({heroes:names,proposals:[]},["We sell body oils. We don’t sell serum."]),false);
  for(const name of ["Hand balm & serum","Hand balm, 20,000","Hand balm now in stores"])
    assert.equal(validProductRange({heroes,proposals:[{...hand,name}]}),false);
});
