import type {NamingSource} from "./naming-types";

// Editorial reference shelf. Study a mechanism, never propose a reference as a
// candidate. Only these fixed, reviewed links can appear in the client. No URLs
// are fetched from the interview and no public search gets a founder’s data.
type Reference = NamingSource & { match:RegExp };
const study=(sector:string,match:RegExp,brand:string,principle:string,url:string):Reference=>
  ({sector,match,brand,principle,url});
const examples = [
  study("Coffee",/\b(coffee(?![- ]tables?\b)|café|cafe|espresso|latte|cappuccino)(?!\p{L})/iu,"Nescafé","Its name combines part of Nestlé with café. Study the economy of saying a familiar category in a few sounds.","https://www.nescafe.com/gb/coffee-culture/knowledge/about-us"),
  study("Baking",/\b(bakery|baker|pastries|pastry|bread|cakes?|cookies?)\b/i,"Levain Bakery","Two friends started with a shared love of baking. Find the real detail that made the founders start working together.","https://levainbakery.com/pages/our-story"),
  study("Clothing",/\b(garment|apparel|streetwear|shirt|dress|shoes?|clothing|fashion|tailor|wear|clothes|shapewear|footwear|denim|sneakers?)\b/i,"Uniqlo","LifeWear gives a short name to clothes made for everyday routines. Consider the occasion rather than listing product features.","https://www.uniqlo.com/us/en/special-feature/lifewear-magazine/about"),
  study("Skincare",/\b(beauty|skincare|skin|makeup|cleanser|cosmetic[s]?|hair|serum|salon|spa|wellness)\b/i,"The Ordinary","Plain product language and a focus on functional ingredients make a complex purchase easier to discuss. Test the value of plain speech.","https://theordinary.com/en-gb/about-us.html"),
  study("Logistics",/\b(courier|deliver(y|ies)|freight|logistics|parcel|transport|shipping|trucking|rides?)\b/i,"FedEx","Federal Express became FedEx. Try what a returning customer would naturally shorten in conversation.","https://investors.fedex.com/company-overview/financial-timeline/default.aspx"),
  study("Hospitality",/\b(hotel|guesthouse|travel|resort|stay|hospitality|tourism|lodge)\b/i,"Marriott","Courtyard was designed with business travellers. Choose a nameable place in a particular guest’s experience.","https://www.marriott.com/en-gb/about/culture-and-values/history.mi"),
  study("Homes",/\b(rental|housing|property|accommodation|apartment|real estate|flats?)\b/i,"Airbnb","The earliest stays were called Airbed & Breakfast. Look for the small object or experience present at the beginning.","https://news.airbnb.com/about-us"),
  study("Financial services",/\b(bank|banking|payment[s]?|fintech|loan[s]?|saving[s]?|finance|financial|wallet)\b/i,"Monzo","The transition from Mondo to Monzo shows why similar spellings need early checks. Test a spoken handoff and a typed search.","https://monzo.com/blog/2016/08/26/how-we-picked-monzo"),
  study("Education",/\b(training|teaching|school|learning|courses?|tutor|students?|education|academy)\b/i,"Duolingo","A streak makes a recurring habit visible. Explore a small repeatable signal the customer would recognise.","https://www.duolingo.com/help/what-is-a-streak"),
  study("Home and interiors",/\b(furniture|interiors?|furnishings|decor|cabinet|architecture|design studio|coffee[- ]tables?)\b/i,"IKEA","The name used initials from a founder and two places. Use only details volunteered for naming, never infer a family history.","https://www.ikea.com/gb/en/this-is-ikea/about-us/our-heritage-pubad29a981/"),
  study("Home care",/\b(cleaning|detergent|soap|laundry|household)\b/i,"Method","The brand brings play into everyday cleaning. Try turning a chore into something to look forward to.","https://methodproducts.com/pages/about"),
  study("Food and confectionery",/\b(cocoa|cake|sweets?|chocolate|food|drinks?|restaurant|dining|snack[s]?|kitchen|meal|beverages?|juice|tea|burger|catering|grocer[yies]*)\b/i,"Tony’s Chocolonely","A founder’s concern with the chocolate industry shapes the brand story. Find the frustration worth changing without manufacturing a cause.","https://uk.tonyschocolonely.com/blogs/news/its-chocolonely-not-chocoloney"),
  study("Software",/\b(saas|tech|software|app|platform|marketing|email|technology|digital|analytics|web)\b/i,"Mailchimp","A playful delivery metaphor made email tangible. Try a fresh physical image for something customers cannot touch.","https://styleguide.mailchimp.com/writing-about-mailchimp/"),
  study("Play",/\b(children|kids|toys?|games?|play)\b/i,"LEGO","A Danish phrase about playing well becomes a short name. Explore a natural phrase in an explicitly requested language, with native review.","https://www.lego.com/en-us/aboutus/lego-group/the-lego-group-history"),
  study("Professional services",/\b(advisory|accountants?|law|tax|legal|consulting|professional|corporate|incorporation)\b/i,"Stripe Atlas","Atlas uses the idea of navigation to name a complex company formation service. Consider what guides a buyer through a difficult first step.","https://stripe.com/Atlas"),
];

// References and selected lab examples are study material only. Check all
// of them, even if only three sources were selected for this particular round.
export const studyNames = [
  ...examples.map(s=>s.brand), "Undated", "Half Turn", "Full Days", "Satinwood",
  "Bellycall", "The Orange Room", "Gisties", "Krumpo", "Pass Am", "Chopabout", "The South Window",
] as const;

export function researchShelf(evidence:string[], cultural=false):NamingSource[] {
  const problem=evidence.join(" ");
  const category=evidence.filter(isOffer).join(" ");
  const direct=examples.find(s=>s.match.test(category));
  const pick=(brand:string)=>examples.find(s=>s.brand===brand)!;
  const goal = cultural ? "LEGO" :
    /\b(easy|convenience|routine|affordable|everyday|morning|daily|workers|workday|commuters?)\b/i.test(problem) ? "Uniqlo" :
    /\b(repeat|regular|frequent|habit|loyalty)\b/i.test(problem) ? "Duolingo" :
    /\b(places?|local|legacy|heritage|hometown|family|founder)\b/i.test(problem) ? "IKEA" :
    /\b(simpler?|trust|complex|clear|honest)\b/i.test(problem) ? "The Ordinary" :
    /\b(friendly|fun|lively|playful)\b/i.test(problem) ? "Mailchimp" : "Method";
  // For unclassified categories use transferable examples only. The prompt
  // derives category conventions from the selected evidence in either case.
  const first=direct??pick("Stripe Atlas");
  const outside=[goal,"Duolingo","Mailchimp","IKEA","FedEx","LEGO","Method"].map(pick)
    .filter(s=>s!==first&&!s.match.test(category));
  const refs=Array.from(new Set([first,...outside,...examples])).slice(0,3);
  return refs.map(({sector,brand,principle,url})=>({sector,brand,principle,url}));
}

export function isOffer(line:string) {
  return /^(?:Business|Offer) · /.test(line);
}
