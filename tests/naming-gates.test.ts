import test from "node:test";
import assert from "node:assert/strict";
import {gateNames,identity,isAbstractMashup,isEmptyCoinage,isGenericName,isOffCategoryFiller,isRoutineCaption,near,ownerRivals,sound} from "../src/lib/naming-engine/gates";
import {failureLessons,lessonsFor,selectTechniques,techniques,validTerritories} from "../src/lib/naming-engine/techniques";

const base={history:[],competitors:[]};

test("Compare proposals to each owner-named competitor, including spoken respellings",()=>{
  const competitors=ownerRivals([
    "In Lagos, we compete with Kuda, PalmPay and OPay.",
    "People also buy from Phooka when we're closed.",
    "Our closest competitor is Blue Bottle Coffee in London.",
  ]);
  assert.deepEqual(competitors,["Kuda","PalmPay","OPay","Phooka","Blue Bottle Coffee"]);
  const verdicts=gateNames(["Kudá","PalmPya","opay","Fuka","Blue-Bottle Coffee","Bottle"],{...base,competitors});
  assert.deepEqual(verdicts.map(r=>r.reasons.filter(tag=>tag.startsWith("competitor_"))),[
    ["competitor_exact"],["competitor_spelling"],["competitor_exact"],["competitor_sound"],["competitor_exact"],[],
  ]);
});

test("Preserve quoted phrases, apostrophes, letter case, marks and multiword names in owner lists",()=>{
  const quotes=[
    "Competitors: iPay / 9mobile; eBay | Konga\n• Jumia",
    "Our alternatives include ‘Kọ́lá’s Kitchen’, “Marks and Spencer” and 'Bird & Rye'.",
    'They buy from "House of Tara" or United Bank for Africa.',
    "We’re mainly up against Mama's Pride and Éclat & Co.",
    "opay, palmpay and first bank",
    "IPAY, konga, Eclat & Co",
  ];
  assert.deepEqual(ownerRivals(quotes),["iPay","9mobile","eBay","Konga","Jumia",
    "Kọ́lá’s Kitchen","Marks and Spencer","Bird & Rye","House of Tara","United Bank for Africa",
    "Mama's Pride","Éclat & Co","opay","palmpay","first bank"]);
  assert.deepEqual(ownerRivals([
    "The competitors I know are Jumia, Kuda & Moniepoint.",
    "We are similar to PalmPay & OPay.",
    "Two competitors are ‘Blue & Green’ and Edison & Co.",
  ]),["Jumia","Kuda","Moniepoint","PalmPay","OPay","Blue & Green","Edison & Co"]);
});

test("Generic interview replies, locations and sentence fragments are not rival names",()=>{
  const competitors=ownerRivals([
    "I don’t know. There’s no one in particular.", "No direct competitors right now.",
    "They buy from the shop down the road or local supermarkets.",
    "We compete with local shops, banks and other vendors in Lagos.",
    "Our competitors are the big chains. Maybe a nearby bakery.",
    "None", "I don't know of any", "‘the shop down the road’", "In Lagos, we compete with Jumia.",
  ]);
  assert.deepEqual(competitors,["Jumia"]);
  assert.ok(gateNames(["Shop","People","Lagos","Bank","Direct"],{...base,competitors})
    .every(r=>!r.reasons.some(tag=>tag.startsWith("competitor_"))));
});

// Fixed control cases, not a quality score or a simulation of paying customers.
test("Retrieve the four weak category lessons and reject old lab winners and failures",()=>{
  const cases=[
    ["Nigerian packaged snacks","11J","Pass Am","Gisties"],
    ["Nigerian SME fintech","11C","Tillmark","Setlo"],
    ["AI productivity tech","11E","Alltold","Pencilmark"],
    ["Lagos architecture and interiors","11K","Studio Olne","Long Noon"],
  ];
  const routes=new Set<string>();
  for(const [offer,id,first,second] of cases) {
    const lessons=lessonsFor(offer);
    assert.deepEqual(lessons.map(l=>l.id),[id]);
    assert.ok(lessons[0].trap.length>75);
    const territoryIds=selectTechniques(offer,false).map(t=>t.id);
    assert.ok(validTerritories(territoryIds,false));
    routes.add(territoryIds.join());
    const controls=gateNames([first,second],base);
    assert.ok(controls[1].reasons.includes("research_reuse"));
    assert.ok(controls[0].reasons.includes("research_reuse"));
  }
  assert.equal(routes.size,4);
  assert.equal(new Set(failureLessons.map(l=>l.id)).size,5);
  assert.deepEqual(lessonsFor("Restaurant on the high street"),[]);
  assert.equal(lessonsFor("Food delivery platform")[0].id,"09");
  const repeats=["In the Meantime","Have You Eaten?","Half-Turn","Úndated","The Orange Room",
    "Ṣíbí","Same Again","Satinwood","Bellycall","LEGO"];
  assert.ok(gateNames(repeats,base).every(r=>r.reasons.includes("research_reuse")));
});

test("All 45 working techniques keep their handover numbering and require permission for cultural routes",()=>{
  assert.equal(techniques.length,45);
  assert.equal(new Set(techniques.map(t=>t.id)).size,45);
  assert.equal(techniques[9].label,"Indigenous language");
  assert.equal(techniques[44].label,"Unexpected combinations");
  for(const count of [4,5,6]) {
    const open=selectTechniques("Everyday instant coffee in Lagos",false,count);
    assert.equal(open.length,count);
    assert.ok(validTerritories(open.map(t=>t.id),false));
    assert.ok(open.every(t=>!t.requiresCulture));
    assert.ok(open.some(t=>["t36","t39","t38"].includes(t.id)));
    const chosen=selectTechniques("Everyday instant coffee in Lagos",true,count).map(t=>t.id);
    assert.ok(validTerritories(chosen,true));
    assert.ok(!validTerritories(chosen,false));
  }
  assert.throws(()=>selectTechniques("snacks",false,7),RangeError);
  assert.ok(!validTerritories(["t29","t35","bad","t36"],true));
  assert.ok(!validTerritories(["t29","t29","t30","t31"],true));
  assert.ok(!validTerritories(["t29","t30","t31"],true));
});

test("Keep coinage as a warning unless explicitly excluded, and reject off-category moodboard filler",()=>{
  for(const name of ["Nimoru","Tavumi","Mavelo","Velumee","Nolavi"])
    assert.ok(isEmptyCoinage(name),name);
  for(const name of ["Redial","Daydot","Camera","Sevenish","Same Again","Banana"])
    assert.ok(!isEmptyCoinage(name),name);
  assert.ok(gateNames(["Nimoru"],base)[0].warnings.includes("empty_coinage"));
  assert.deepEqual(gateNames(["Nimoru"],base)[0].reasons,[]);
  assert.deepEqual(gateNames(["Nimoru"],{...base,allowInvented:true})[0].warnings,[]);
  for(const term of ["Invented names","made-up words","coined names"]){
    const [coined,ordinary]=gateNames(["Nimoru","Camera"],{...base,avoid:[term]});
    assert.deepEqual(coined.reasons,["owner_exclusion"]);
    assert.deepEqual(ordinary.reasons,[]);
  }
  assert.ok(isOffCategoryFiller("Linen Hour","instant coffee sachets"));
  assert.ok(isOffCategoryFiller("Cotton Fold","SME fintech"));
  assert.ok(!isOffCategoryFiller("Linen Hour","linen apparel"));
  assert.ok(gateNames(["Linen Hour"],{...base,offer:"packaged snacks"})[0].reasons.includes("off_category_filler"));
  assert.ok(!gateNames(["Linen Hour"],{...base,offer:"linen apparel"})[0].reasons.includes("off_category_filler"));
  assert.ok(!gateNames(["Desk Kettle","Same Again"],{...base,offer:"instant coffee"})[0].reasons.length);
});

test("Reject literal routine captions while keeping coined, compound and three-word brand names",()=>{
  for(const name of ["Spoon Then Screen","Mug Before Mail","Keep One Here","Make Mine Coffee","Kettle Before Calls","I'll Have One","Cup on Cue","Morning Stock","Just Add Quiet"])
    assert.ok(isRoutineCaption(name),name);
  for(const name of ["Nescafé","Stirwell","Eko Brew","North Star Coffee","Desk Kettle","Blue Bottle","Before the First Call"])
    assert.ok(!isRoutineCaption(name),name);
  assert.ok(gateNames(["Keep One Here","Make Mine Coffee"],{...base,offer:"instant coffee"}).every(r=>r.warnings.includes("routine_caption")));
  assert.ok(!gateNames(["Eko Brew","Stirwell","North Star Coffee"],{...base,offer:"instant coffee"}).some(r=>r.reasons.length));
});

test("Reject abstract poetry mashups while keeping legitimate one-, two- and three-word names",()=>{
  for(const name of ["Velvet Sprint","Quiet Flash","Dry Lightning","Slant Rain","Tender Riot","Pleat Arcade","Seam Current","Pocket Orbit"])
    assert.ok(isAbstractMashup(name),name);
  for(const name of ["Jester","Old Pond","Swift River","North Star Coffee","Eko Brew","Maki Oh"])
    assert.ok(!isAbstractMashup(name),name);
  assert.ok(gateNames(["Velvet Sprint","Quiet Flash"],{...base,offer:"clothing"}).every(r=>r.warnings.includes("abstract_mashup")));
  assert.ok(!gateNames(["Jester","Old Pond","North Star Coffee"],{...base,offer:"clothing"}).some(r=>r.reasons.length));
});

test("Ban generic AI filler and slogans without discarding words just for their ending",()=>{
  for(const n of ["The Top Daily","Smart Harvest","Nexa","Lumina","NovaPay","Quantum"])
    assert.ok(isGenericName(n));
  for(const n of ["Family","Amplify","Monogram","Sparkle"])assert.ok(!isGenericName(n));
  for(const n of ["Have You Eaten","In the Meantime","Order Now","Feel the Difference","Ready?"])
    assert.ok(gateNames([n],base)[0].reasons.includes("campaign_phrase"));
  const [hard,soft]=gateNames(["Wzqrt","Amplify"],base);
  assert.ok(hard.reasons.includes("opaque_cluster"));
  assert.ok(soft.warnings.includes("check_formulaic_ending")&&!soft.reasons.length);
});

test("Block word-level exclusions, spelling, sound, transpositions and historical variants",()=>{
  assert.equal(identity("Àbù-já"),"abuja");
  assert.equal(sound("phooka"),sound("fuka"));
  assert.ok(near("clearpath","claerpath"));
  assert.ok(!near("pan","tan"));
  const results=gateNames(["Sun-Room","Kudá","PalmPya","Fuka","Rail Post","Office","Under Cover","UndercoveR"],{
    history:["Sun Room","Rale Post"],competitors:["Kuda","PalmPay","Phooka"],avoid:["post","ice"],
  });
  assert.ok(results[0].reasons.includes("history_exact"));
  assert.ok(results[1].reasons.includes("competitor_exact"));
  assert.ok(results[2].reasons.includes("competitor_spelling"));
  assert.ok(results[3].reasons.includes("competitor_sound"));
  assert.ok(results[4].reasons.includes("owner_exclusion"));
  assert.ok(!results[5].reasons.length);
  assert.ok(!results[6].reasons.length);
  assert.ok(results[7].reasons.includes("batch_exact"));
});

test("Preserve display accents and scripts, flag a broken spelling lock and never infer language from a market",()=>{
  const opts={...base,language:"Yorùbá",marksRequired:true,lockedSpellings:["Ọ̀nà"]};
  const decomposed="Ọ̀nà".normalize("NFD");
  const correct=gateNames([decomposed],opts)[0];
  assert.equal(correct.name,decomposed);
  assert.deepEqual(correct.reasons,[]);
  assert.ok(correct.warnings.includes("native_review"));
  for(const name of ["Ona","Ona House","Ọ́ná","Ọ́ná House"])
    assert.ok(gateNames([name],opts)[0].reasons.includes("changed_spelling"));
  assert.ok(gateNames(["Ona"],opts)[0].reasons.includes("missing_marks"));
  assert.ok(gateNames(["Ona"],{...base,marksRequired:true})[0].reasons.includes("unconfirmed_language"));
  assert.equal(gateNames(["花園"],{...base,language:"Japanese"})[0].name,"花園");
  assert.equal(gateNames(["花園"],{...base,language:"Japanese"})[0].reasons.length,0);
});

test("Cap repeated stems and suffixes against survivors, with a fresh calculation after pruning",()=>{
  const others=["Roof","Forest","Red Door","Elm","Sunday","Hearth","Rudder","Grain"];
  for(const cluster of [["PayClover","PayDome","PayWest","PayRocket"],["SkyPay","AmberPay","GridPay","SunPay"]]) {
    const verdicts=gateNames([...cluster,...others],base);
    const passed=verdicts.filter(r=>!r.reasons.length);
    assert.ok(verdicts.some(r=>r.warnings.includes("repeated_stem_or_suffix")));
    assert.ok(passed.length>=8);
  }
});
