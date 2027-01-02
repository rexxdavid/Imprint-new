import type { NamingBrief, NamingHero, NamingIdea, NamingRound, NamingSource } from "./naming-types";
import { collectionSize, runNameTarget } from "./naming-engine/editor";
import type { runNaming } from "./naming-engine/run";
import { cleanHit, type MarketStudy, type Source } from "./naming-engine/research";
import { directArt, localIllustration } from "./naming-art-direction";
import type { ApprovedIllustration } from "./naming-illustration";

type Ready=Extract<Awaited<ReturnType<typeof runNaming>>,{status:"ready"}>;
type Card=Ready["collections"][number][number];
type Pool={opening:string;analogues:{source:number;interpretation:string}[]};

// Presentation follows the approved Brand DNA. Coffee tables stay furniture.
function setting(brief:NamingBrief, collections:number) {
  const direction=directArt(brief, collections);
  const hero:NamingHero={
    subject:direction.subject, art:direction.motif, palette:direction.palette,
    title:direction.title, emphasis:direction.emphasis, scenario:direction.scenario
  };
  return {hero, groups:direction.groups, illustration:localIllustration(brief)};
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
    if(ref)add(ref,q.purpose==="market"?"Market research":"Category research","Checked "+ref.checkedAt.slice(0,10));
  }
  return [...unique.values()];
}

function idea(card:Card,local:boolean):NamingIdea {
  const {screen,critic,name}=card;
  if(critic.name!==name||!critic.pass||critic.scores.length!==5||screen.name!==name||
    screen.status!=="completed"||!["unrelated","no_obvious_match","adjacent"].includes(screen.conflict)||
    !["no_obvious_match","definition_found","needs_review"].includes(screen.meaning))throw new Error("incomplete_review");
  const links=new Map<string,string>();
  for(const q of screen.queries){
    const purpose=q.purpose==="meaning"?(local?"Local meaning":"Meaning"):q.purpose==="name-market"?"Market":q.purpose==="name-exact"?"Exact name":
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
    screening:[card.notice,screen.conflict==="adjacent"?"A nearby commercial use appeared. Check that this is not the same offer.":
      screen.conflict==="unrelated"?"A match appeared in a different field.":"No obvious competing use appeared in the results.",
      screen.meaning==="needs_review"?"A public meaning page needs a human check. Ordinary dictionary or explainer results are not a veto.":
      screen.meaning==="definition_found"?"A possible definition surfaced. Check its meaning in context with a fluent speaker.":
        local?"No obvious local meaning surfaced. Check regional expressions with a fluent speaker.":
        "No obvious meaning surfaced. Check regional use once you know your market."],
    domains,links:[...links].map(([url,title])=>({title,url}))
  };
}

// Present only the work that passed the critic mean threshold and was published
// by the engine. Neither provider receipts nor rejected candidates enter this view.
export function present(run:string,brief:NamingBrief,result:Ready,market:MarketStudy,pool:Pool,illustration?:ApprovedIllustration):NamingRound {
  const shown=result.collections.flat();
  if(result.status!=="ready"||!Array.isArray(market.queries)||!market.queries.length||!result.collections.length||
    shown.length<1||shown.length>runNameTarget||
    result.collections.some(group=>!group.length||group.length>collectionSize))throw new Error("incomplete_collection");
  const {hero,groups,illustration:local}=setting(brief, result.collections.length);
  if(illustration?.source==="directed"&&illustration.plan&&illustration.titleLines){
    [hero.title,hero.emphasis]=illustration.titleLines;
    hero.scenario=illustration.plan.customerMoment;
  }
  return {
    ...(brief.protectedSpellings?.length?{protectedSpellings:brief.protectedSpellings}:{}),
    run,mode:brief.mode,scope:brief.scope,preferences:brief.preferences,language:brief.language,evidence:brief.evidence,
    sources:sources(market,pool),ideas:result.collections.flat().map(card=>idea(card,!!brief.scope.market&&!/^online(?:[ -]only)?$/i.test(brief.scope.market))),
    plan:{hero,groups:groups.slice(0,result.collections.length),collectionSizes:result.collections.map(group=>group.length),insight:pool.opening,
      crossover:"The following ideas are IMPRINT’s reading of the research. Each story imagines how your brand could use a name.",
      illustration:illustration??local},
    saved:[],ratings:{},rejected:[],reasons:{}
  };
}
