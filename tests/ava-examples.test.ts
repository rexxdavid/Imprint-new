import assert from "node:assert/strict";
import { test } from "node:test";
import { namingInScope, fixedName, exampleClaim, exampleEcho, sampleText, groupQuestions, invitedFields, paired, withExample, withoutExample } from "../src/lib/ava-examples";
import { FIELD_LABELS, QUESTIONS } from "../src/lib/questions";

function illustration(question: string) {
  assert.match(question, /^[^?？\r\n]+[?？]$/);
  assert.ok(question.length<=220 && question.trim().split(/\s+/).length<30,question);
  const samples = [...question.matchAll(/“([^”]+)”/gu)];
  assert.equal(samples.length,1,question);
  const stem=withoutExample(question).slice(0,-1);
  assert.ok(question.startsWith(stem+", ") && question.indexOf("“")>stem.length,question);
  assert.doesNotMatch(question,/^(?:for example|for instance|someone might say|think of|one example)/i);
  return samples[0][1];
}

test("all twenty discovery areas have concise examples, including a fresh example on rephrase",()=>{
  assert.equal(QUESTIONS.length,20);
  const covered = new Set<string>();
  for (const area of QUESTIONS) for (const field of area.fields) {
    covered.add(field);
    const first=withExample(field,area.ask);
    const second=withExample(field,area.ask,1);
    assert.notEqual(illustration(first),illustration(second),field);
    for (const line of [first,second]) {
      assert.equal(withoutExample(line),area.ask);
      assert.equal(withExample(field,line),line);
      assert.ok(exampleEcho(line,illustration(line)));
    }
  }
  assert.deepEqual(covered,new Set(Object.keys(FIELD_LABELS)));
});

test("joint questions demonstrate both parts while staying within the single question limit",()=>{
  for (const [field,ask] of Object.entries(groupQuestions)) {
    const first=withExample(field,ask);
    const second=withExample(field,ask,1);
    assert.notEqual(illustration(first),illustration(second));
    assert.equal(withoutExample(first),ask);
    assert.equal(withoutExample(second),ask);
    assert.notEqual(illustration(first),illustration(withExample(field,"What comes to mind?")));
  }
});

test("the greeting and reviewed upload keep their context and actual question",()=>{
  const greeting="Welcome to IMPRINT. I’m Ava, your brand strategist. What are you building?";
  const line=withExample("brand",greeting);
  assert.ok(line.startsWith("Welcome to IMPRINT."));
  assert.ok(line.startsWith(greeting.slice(0,-1)+", "));
  assert.equal(withoutExample(line),greeting);
  assert.ok(illustration(line));
  const lead="A first visual review suggests a detail worth checking with you. ";
  const q="What should the paired rings help regular customers recognise?";
  const reviewed=withExample("difference",lead+q);
  assert.ok(illustration(reviewed));
  assert.equal(withoutExample(reviewed),lead+q);
  const long="What should the paired rings help regular customers recognise when they arrive at your store for the first time?";
  const concise=withExample("difference",lead+long);
  assert.ok(illustration(concise));
  assert.equal(withoutExample(concise),long);
  const dispute="I may have misheard your goal. What do you hope to have by then?";
  assert.doesNotMatch(illustration(withExample("vision",dispute)),/shops|shots|locations|team|training/i);
});

test("the native speech choices fit the 100 character body limit and keep their exact questions",()=>{
  const choices={
    offer:["What would you love people to try first?", "What would I be able to buy or book?"],
    audience:["Who did you have in mind when you started?", "Who would you love to see using it?"],
    need:["What problem would you like to solve for them?", "What’s the tricky bit you’d make easier for them?"],
    difference:["What would make someone choose you?", "What would make them come back for more?"],
    launch:["Where would you like to launch first?", "Which city would you like to start in?"],
    channels:["How would someone place an order?", "How would I order from you?"],
    price:["Would you call it affordable, high-end, or somewhere in between?"],
    personality:["Who should you sound like when you talk to customers?", "How would you like to speak to your customers?"],
    feeling:["How would you love people to feel afterwards?"],
    values:["What promise would you always keep to customers?"],
  };
  for (const [field,lines] of Object.entries(choices)) for (const q of lines) for (const variant of [0,1]) {
    const line=withExample(field,q,variant,100);
    assert.match(line,/^[^?\r\n]{4,100}\?$/);
    assert.equal(withoutExample(line),q);
    assert.ok(illustration(line));
  }
});

test("an echoed example alone cannot supply evidence, but a separate buyer remains usable",()=>{
  const q="For example, “Nurses on night shifts.” Who do you want to reach?";
  assert.ok(exampleEcho(q,"NURSES on night-shifts!"));
  assert.ok(exampleEcho(q,"For example, nurses on night shifts."));
  assert.ok(exampleEcho(q,"Who do you want to reach?"));
  const mixed="Nurses on night shifts? I sell to independent bookshops.";
  assert.equal(exampleEcho(q,mixed),false);
  assert.ok(exampleEcho(q,"nurses",mixed));
  assert.equal(exampleEcho(q,"independent bookshops",mixed),false);
  assert.equal(exampleEcho(q,"nurses","We make uniforms for nurses in training."),false);
  assert.equal(exampleEcho(q,"Nurses run the business."),false);
  assert.equal(exampleEcho("Who buys?","Nurses on night shifts."),false);
});

test("long suggestions use a bounded prompt while unrecognised or invalid input is left for normal validation",()=>{
  for (const field of Object.keys(FIELD_LABELS)) {
    const line=withExample(field,"Which "+("detail ".repeat(26))+"helps?");
    assert.ok(illustration(line));
    assert.ok(!line.includes("detail detail"));
  }
  const cited="When you say “bold”, what do you picture?";
  assert.equal(withoutExample(cited),cited);
  assert.equal(withoutExample(withExample("style",cited)),cited);
  assert.equal(withExample("brand",""),"");
  assert.equal(withExample("brand","A? B?"),"A? B?");
  assert.equal(withExample("__proto__","What?"),"What?");
});

test("only actual invitations count, including either wording of a pair and excluding speech checks",()=>{
  for (const [focus,partner] of Object.entries(paired)) {
    const q=groupQuestions[focus as keyof typeof paired];
    for (const question of [q,withExample(focus,q),withExample(focus,q,1)]) {
      const turns=[{id:1,focus,question}];
      assert.deepEqual([...invitedFields(turns)],[focus,partner]);
      assert.deepEqual([...invitedFields(turns,[{replyTurn:1}])],[]);
      assert.deepEqual([...invitedFields(turns,[{}])],[focus,partner]);
      assert.deepEqual([...invitedFields([{id:2,focus:partner,question}])],[partner]);
    }
  }
  assert.deepEqual([...invitedFields([
    {id:1,focus:"price",question:withExample("price","What would a purchase cost?")},
    {id:2,focus:"price",question:"What price feels right?"},
    {id:3,focus:"vision",question:"What did you mean?"},
  ],[{replyTurn:3}])],["price"]);
});

test("proposal and quote checks catch complete examples inside longer claims without losing independent evidence",()=>{
  const q=withExample("brand","What are you building?");
  assert.equal(sampleText(q),"a little shop");
  assert.ok(exampleClaim(q,"I run a little shop. Our other business is furniture."));
  assert.equal(exampleClaim(q,"Our other business is furniture."),false);
  const buyer=withExample("audience","Who would buy this?");
  assert.ok(exampleClaim(buyer,"Support SOMEONE on a LUNCH-BREAK through faster delivery."));
  assert.equal(exampleClaim(buyer,"Support someone through faster delivery."),false);
  assert.equal(sampleText("You said “my shop”. Who visits it?"),"");
  assert.equal(exampleClaim("You said “my shop”. Who visits it?","My shop."),false);
});

test("a saved R28 example or paired invitation still resolves after the wording change",()=>{
  const greeting="Welcome to IMPRINT. I’m Ava, your brand strategist. ";
  const saved=greeting+"A line like “I run a bakery” works well. What are you building?";
  assert.equal(sampleText(saved),"I run a bakery");
  assert.equal(withoutExample(saved),greeting+"What are you building?");
  assert.equal(withExample("brand",saved),saved);
  assert.ok(exampleEcho(saved,"I run a bakery."));
  assert.ok(exampleClaim(saved,"I run a bakery. Our other business is furniture."));
  const pairs=[
    ["origin","founder","For example, “Teaching showed me a gap in textbooks.” What experience of yours sparked the idea for this business?"],
    ["launch","reach","For instance, “Local now, nationwide later.” Where do you see the business operating now and later?"],
    ["price","channels","For example, “Everyday prices, ordered by phone.” What would buying from you look like, from price to ordering?"],
    ["personality","feeling","Think “A calm voice that puts people at ease.” How should your brand sound to make customers feel the way you want?"],
    ["ideas","admired","For example, “I like Dawn and thought of Daybreak.” What names do you like, including any rough ideas of your own?"],
    ["style","roots","For instance, “A short word from my language.” What kind of name appeals to you, perhaps one with a cultural connection?"],
  ];
  for(const [focus,partner,question] of pairs) {
    assert.ok(sampleText(question));
    assert.ok(exampleEcho(question,sampleText(question)));
    assert.deepEqual([...invitedFields([{id:1,focus,question}])],[focus,partner]);
  }
});

test("the spoken example follows the request and is safe to replay without becoming evidence",()=>{
  const question="Who would buy your coffee first?";
  const spoken=withExample("audience",question);
  assert.equal(spoken,"Who would buy your coffee first, maybe “someone on their way to work”?");
  assert.equal(withoutExample(spoken),question);
  assert.equal(withExample("audience",spoken),spoken);
  for (const echo of [spoken,"maybe someone on their way to work", "someone on their way to work"]) {
    assert.ok(exampleEcho(spoken,echo));
  }
  assert.ok(!exampleEcho(spoken,"Our customers are school teachers."));
  const cited="You mentioned “early mornings”. Who’s buying the coffee?";
  const line=withExample("audience",cited);
  assert.equal(withoutExample(line),cited);
  assert.equal(sampleText(line),"someone on their way to work");
  assert.ok(!exampleClaim(line,"early mornings"));
  assert.equal(withoutExample("What do you mean by “someone on their way to work”?"),"What do you mean by “someone on their way to work”?");
});

test("a question can sound like a real call, a sold-out coffee or a simple first order",()=>{
  assert.equal(withExample("personality",groupQuestions.personality),
    "When customers call, how should your voice make them feel, maybe “as relaxed as talking to a friend”?");
  assert.equal(withExample("competitors","If your coffee sold out, where would people go instead?"),
    "If your coffee sold out, where would people go instead, say “the café next door”?");
  assert.equal(withExample("offer","How do you sell your coffee?"),
    "How do you sell your coffee, maybe “one cup at a time”?");
  for (const [field,question] of Object.entries(groupQuestions)) for (const variant of [0,1]) {
    const line=withExample(field,question,variant);
    assert.doesNotMatch(line,/cook|spices|commuter|servings|operating|premium|positioning|identity|archetype/i);
    assert.ok(line.trim().split(/\s+/).length<=24,line);
  }
  assert.doesNotMatch(withExample("competitors","Who else could they choose?"),/coffee|caf[eé]|tea/i);
  const q=withExample("audience","Who do you want to reach?");
  const mixed="Someone on a lunch break? Our buyers are teachers.";
  assert.ok(exampleEcho(q,"LUNCH-BREAK",mixed));
  assert.ok(!exampleEcho(q,"Our buyers are teachers",mixed));
  assert.ok(!exampleEcho(q,mixed));
});

test("examples follow the specific question without becoming claims",()=>{
  for (const [field,ask,word] of [
    ["audience","Who chooses a collection service for those bookshop returns?","shop owner"],
    ["offer","What format will the drink come in?","one cup"],
    ["offer","How do you sell the coffee beans?","bag"],
    ["competitors","Where would they go instead if you ran out of coffee?","café"],
    ["competitors","If your coffee sold out, what would they buy instead?","drink"],
    ["need","What is missing from a typical meal?","make"],
    ["audience","Which companies would use the product?","businesses"],
    ["need","What do customers find confusing about your brand today?","prices"],
    ["difference","What would you most want your customers to recognise after the refresh?","colour"]
  ]) {
    const line=withExample(field,ask);
    assert.ok(illustration(line).includes(word));
    assert.equal(withoutExample(line),ask);
    assert.ok(exampleEcho(line,sampleText(line)));
    assert.ok(exampleClaim(line,"Use "+sampleText(line)+" in the strategy."));
    assert.notEqual(sampleText(line),sampleText(withExample(field,ask,1)));
  }
});

test("tentative name ideas stay distinct from a settled name or a request for a new one",()=>{
  for (const answer of ["We already have a brand name.", "I have already chosen a name."]) assert.ok(fixedName.test(answer),answer);
  for (const answer of ["I have a name idea", "We already have a name in mind.", "We already have a name but want to rename.", "I already have a name idea."]) assert.ok(!fixedName.test(answer),answer);
  for(const quote of ["No brand name yet","We don't have a name","We haven't chosen a name yet","We need a new name"]) {
    assert.ok(namingInScope({area:15,field:"naming",status:"confirmed",evidence:[{turn:1,quote}]}),quote);
  }
  for (const field of ["nameCommunity","namePlace","nameMeaning","nameIdeas","nameStyle"]) {
    const q=withExample(field,"What would you like the name to reflect?");
    const phrase=illustration(q);
    assert.ok(exampleClaim(q,phrase));
    assert.ok(!exampleClaim(q,"Yoruba"));
    assert.ok(!exampleClaim(q,"Nigeria"));
  }
});
