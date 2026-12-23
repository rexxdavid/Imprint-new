import type { NamingBrief, NamingHero, NamingIdea, NamingRound, NamingSource } from "./naming-types";
import type { runNaming } from "./naming-engine/run";
import { cleanHit, type MarketStudy, type Source } from "./naming-engine/research";

type Ready=Extract<Awaited<ReturnType<typeof runNaming>>,{status:"ready"}>;
type Card=Ready["collections"][number][number];
type Pool={opening:string;analogues:{source:number;interpretation:string}[]};

// Use only the approved subcategory to choose the setting. Market references,
// interview examples and cross-industry inspiration can describe other products.
function setting({scope,mode}:NamingBrief) {
  const subject=scope.subcategory.trim();
  const market=scope.market.trim();
  const scene=(art:string,open:NamingHero["palette"],cultural:NamingHero["palette"],
    title:string,emphasis:string,scenario:string,groups:[string,string])=>({
      hero:{subject,art,palette:mode==="cultural"?cultural:open,title,emphasis,scenario},
      groups
    });
  if(/\b(?:baker(?:y|ies)|bread|pastr(?:y|ies)|baked goods|cakes?|croissants?)\b/i.test(subject))
    return scene("bakery","forest","clay","What’s in","the bag?",
      "You bring something warm to the table and a friend asks where you got it. Which name do you say out loud?",["At the counter","On the way home"]);
  if(/\b(?:furniture|coffee[- ]tables?|architects?|architecture|interiors?|property|real estate|construction|housing)\b/i.test(subject))
    return scene("property","ink","clay","Who made","this space?",
      "A guest stops to admire the room. You tell them who brought it together. Which name would they remember tomorrow?",["First impressions","A closer look"]);
  if(/\b(?:coffee|espresso|latte|cappuccino|cafe)\b|\bcafé(?!\p{L})/iu.test(subject))
    return scene("coffee","forest","clay","What’s in","your cup?",
      "You’re texting a friend who’s at the shop. Which coffee would you ask for by name?",["First sip","A second cup"]);
  if(/\b(?:snacks?|chips|crisps|confectionery|biscuits?|chocolates?|popcorn|peanuts?)\b/i.test(subject))
    return scene("food","clay","berry","One","more bite?",
      "The packet is empty before the film starts. A friend heads out for more. What name do you call after them?",["On the shelf","Pass it round"]);
  if(/\b(?:food|meals?|restaurants?|catering|takeaway|dining|groceries|drinks?|juice|beverages?)\b/i.test(subject))
    return scene("food","forest","clay","What shall","we order?",
      "It’s your turn to choose for the group. Say each name as if you were sending a voice note with your pick.",["On the menu","At the table"]);
  if(/\b(?:fintech|payments?|finance|financial|banking|lending|insurance|accounting|bookkeeping)\b/i.test(subject))
    return scene("services","ocean","forest","Who do","you trust?",
      "A business owner asks who you trust with your money. Try each name in a recommendation you’d give in person.",["First meeting","A referral"]);
  if(/\b(?:software|apps?|ai|productivity|technology|tech|saas|platform|digital tools?)\b/i.test(subject))
    return scene("tech","ink","ocean","What’s open","on your screen?",
      "A teammate sees you finish a task early and asks what you used. Which name is easy to say and easy to find?",["First click","Daily use"]);
  if(/\b(?:fashion|clothing|footwear|apparel|accessories|jewell?ery|shoes?|bags?)\b/i.test(subject))
    return scene("fashion","plum","berry","Who are","you wearing?",
      "Someone stops you to ask where you found it. Picture each name on the label as you answer.",["On the label","Out in town"]);
  if(/\b(?:skin ?care|hair ?care|beauty|cosmetics|makeup|fragrance|perfume)\b/i.test(subject))
    return scene("skincare","berry","plum","What’s on","your shelf?",
      "You’re sharing a favourite find with a friend. Which name would they recognise on the shelf later?",["First look","Daily ritual"]);
  if(/\b(?:travel|tourism|hotels?|hospitality|holidays?|tours?|flights?)\b/i.test(subject))
    return scene("travel","ocean","clay","Where to","next?",
      "A friend is planning a trip. Which name would you send them with a note saying you’d book again?",["The invitation","A postcard"]);
  const services=/\b(?:services?|consulting|legal|agency|logistics|cleaning|education)\b/i.test(subject);
  return scene(services?"services":"general","forest","clay","What will","they remember?",
    "Picture someone in "+market+" asking a friend for a recommendation. Say each name out loud. Which one would they remember the next day?",["First impression","Word of mouth"]);
}

function sources(market:MarketStudy,pool:Pool):NamingSource[] {
  const unique=new Map<string,NamingSource>();
  const add=(ref:Source,sector:string,principle:string)=>{
    const hit=cleanHit(ref);
    if(!hit||unique.has(hit.url))return;
    unique.set(hit.url,{url:hit.url,brand:hit.title||new URL(hit.url).hostname,sector,principle});
  };
  for(const a of pool.analogues){
    const ref=market.references[a.source];
    if(!ref||!market.queries.some(q=>q.purpose==="analogue"&&q.results.some(r=>r.url===ref.url)))
      throw new Error("ungrounded_analogue");
    add(ref,"Outside the category","IMPRINT’s interpretation · "+a.interpretation);
  }
  for(const q of market.queries){
    if(q.purpose!=="category"&&q.purpose!=="market")continue;
    const ref=q.results.find(r=>!unique.has(r.url));
    if(ref)add(ref,q.purpose==="market"?"Local market":"Category research","Checked "+ref.checkedAt.slice(0,10));
  }
  return [...unique.values()];
}

function idea(card:Card):NamingIdea {
  const {screen,critic,name}=card;
  if(critic.name!==name||!critic.pass||critic.scores.length!==5||screen.name!==name||
    screen.status!=="completed"||!["unrelated","no_obvious_match"].includes(screen.conflict)||
    !["no_obvious_match","definition_found"].includes(screen.meaning))throw new Error("incomplete_review");
  const links=new Map<string,string>();
  for(const q of screen.queries){
    const purpose=q.purpose==="meaning"?"Local meaning":q.purpose==="name-market"?"Market":
      q.purpose==="name-category"?"Category":"Brand search";
    for(const result of q.results){
      const hit=cleanHit(result);
      if(!hit||links.has(hit.url))continue;
      links.set(hit.url,purpose+" · "+(hit.title||new URL(hit.url).hostname));
    }
  }
  const domains=screen.domains.map(d=>{
    const status=d.status==="taken"?"Registered":d.status==="not_found"?
      "No record found. Availability unconfirmed.":"Unknown";
    const link=d.url&&cleanHit({url:d.url,title:d.domain});
    if(link)links.set(link.url,"Registry lookup · "+d.domain);
    return d.domain+" · "+status+" · "+d.checkedAt.slice(0,10);
  });
  return {
    name,say:card.pronunciation,origin:card.origin,meaning:card.meaning,idea:card.idea,story:card.story,
    why:card.why,line:card.tagline,quote:card.sentence,risk:card.risk,
    critic:{mean:critic.mean,scores:[...critic.scores],read:critic.read,sentence:critic.sentence,tradeoff:critic.tradeoff},
    screening:[card.notice,screen.conflict==="unrelated"?"A match appeared in a different field.":"No obvious competing use appeared in the results.",
      screen.meaning==="definition_found"?"A possible definition surfaced. Check its meaning in context with a fluent speaker.":
        "No obvious local meaning surfaced. Check regional expressions with a fluent speaker."],
    domains,links:[...links].map(([url,title])=>({title,url}))
  };
}

// Present only the work that passed all five tests and was published by the
// engine. Neither provider receipts nor rejected candidates enter this view.
export function present(run:string,brief:NamingBrief,result:Ready,market:MarketStudy,pool:Pool):NamingRound {
  if(result.status!=="ready"||market.status!=="completed"||![1,2].includes(result.collections.length)||
    result.collections.some(group=>group.length!==5))throw new Error("incomplete_collection");
  const {hero,groups}=setting(brief);
  return {
    run,mode:brief.mode,scope:brief.scope,preferences:brief.preferences,language:brief.language,evidence:brief.evidence,
    sources:sources(market,pool),ideas:result.collections.flat().map(idea),
    plan:{hero,groups:groups.slice(0,result.collections.length),insight:pool.opening,
      crossover:"The following ideas are IMPRINT’s reading of the research. Each story imagines how your brand could use a name."},
    saved:[],ratings:{},rejected:[],reasons:{}
  };
}
