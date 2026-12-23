import type { NamingBrief, NamingPreferences } from "./naming-types";
import { isOffer } from "./naming-research";

// IMPRINT naming labs 07–11K and fragrance trials, tied to the type of
// purchase. These are editorial lessons, not a bank of previous winners.
const lessons:[RegExp,string][]=[
  [/\b(fragrance|perfume|cologne|candles?|diffusers?)\b/i,"Home fragrance. Prefer desirability and natural sound. Try it on a very small bottle and as a gift. Never staple a category noun to an admired structure or translate a word merely to sound expensive."],
  [/\b(food delivery|meal delivery|delivery app|food ordering|takeaway app)\b/i,"11A. Name the ordering service separately from the restaurant or dish. Test a recommendation between hungry friends, and how it sounds in a delivery update."],
  [/\b(restaurant|café|cafe|bistro|eatery|dining|food stall|coffee shop)\b/i,"11B. Name a destination. Say a dinner invitation, find it on a sign and imagine its menu. The address need not dictate the language."],
  [/\b(bank|payments?|fintech|wallet|lending|loans?)\b/i,"11C. Distinguish the company, bank and product. Test spelling on a transfer screen and trust on a receipt. Avoid generic pay or money variants, misleading status or promises."],
  [/\b(garment|apparel|streetwear|shoes?|fashion|clothing|tailor|bags?|womenswear|wear)\b/i,"11D. Separate house from collection. Test a tiny sewn label, shopping bag, website, international stockist and spoken referral. Leave room for future seasons."],
  [/\b(saas|technology|ai|software|digital|app|platform|tech|productivity)\b/i,"11E. Differentiate consumer app, B2B product and company. Test dictation, app search and a buyer meeting. Avoid productivity clichés or arbitrary suffixes."],
  [/\b(hotel|hospitality|lodge|resort|guesthouse)\b/i,"11F. Imagine a reservation, arrival sign, room key and the hotel's restaurant. Test the name's ability to support a whole guest experience."],
  [/\b(skin|skincare|cosmetics|beauty|hair|makeup|serum)\b/i,"11G. Use the product's real price and aesthetic. Compare its shelf voice to clinical, expressive and quiet alternatives. Do not assume heritage or invent efficacy."],
  [/\b(property|real estate|apartments?|developer|housing)\b/i,"11H. A developer must span future addresses. A single residence can lean on place. Test an agent referral and development sign."],
  [/\b(agency|creative|design studio|branding|production studio)\b/i,"11I. Test a portfolio credit, pitch invitation and an introduction. Reject decorative studio suffixes and references that only insiders would appreciate."],
  [/\b(architects?|architecture|interiors?|furniture)\b/i,"11K. Differentiate practice from object or project. Test a drawing title block, client referral and building credit. Avoid architecture jargon used solely for effect."],
  [/\b(coffee(?![- ]tables?\b)|tea|snack|food|drink|beverage|bread|bakery|packaged|grocery|chocolate|packets?|sachets?)\b/i,"11J. Test pack silhouette, retail shelf, quick order by voice and reorder by message. Prioritise sounds a buyer can repeat. Avoid forced slang, jokes and literal slogans."],
];

export const styles=["Elegant","Minimalist","Artistic","Cultural","Playful","Bold","Contemporary","Institutional","Luxurious","Friendly","Expressive","Futuristic","Classic"];

export function preferenceLines(p?:NamingPreferences) {
  if(!p)return [];
  return ["Naming target · "+p.target, "Creative freedom · "+p.freedom,
    ...(p.styles.length?["Style in priority order · "+p.styles.join(", ")]:[]),
    ...(p.notes?["Naming notes · "+p.notes]:[])];
}
export function methodFor(brief:NamingBrief,step:number) {
  const offer=brief.evidence.filter(isOffer).join(" ");
  const lesson=lessons.filter(([pattern])=>pattern.test(offer)).slice(0,2).map(([,s])=>s);
  const freedom=brief.preferences?.freedom;
  const control=freedom==="close"?"Stay close to the chosen ideas while finding ownable language.":
    freedom==="surprise"?"Surprise me means broad exploration within the actual business, audience and constraints. Keep ideas relevant.":
    "Treat client ideas as inspiration. Extract what appeals rather than imitating the sound or spelling.";
  const stages=[
    "Distinguish the parent, product, service, platform or collection. Identify the purchase, primary region, expansion ambitions, price and relevant competitors. Compare category conventions, crowded sounds and gaps. Treat market assumptions as hypotheses. Use specific founder memories and rituals only where volunteered. Local familiarity vs global reach follows the brief, never an accent.",
    "Use parallel briefs. Range from a real detail to a distant association. Consider an authorised personal detail, material, landscape, animal, action, ritual, metaphor, sound symbolism, real expression, initials, compound or coinage. Choose techniques for taste, never for a quota. Look at neighbouring and distant industries. Preserve customer exclusions, including previous names.",
    "Be the independent editor before writing stories. In a blind comparison test the sound, immediate desirability, spelling after hearing it once, shop or referral sentence, actual brand application and ability to extend creatively. Weight market, category, distinction, language and character most, then recall and relevance, then flexibility. Reject copycats, inside jokes, slogans, weak variants and restrictive or confusing words. A clever narrative cannot rescue a weak name. Label a documented word, derived name or coinage accurately. Separate real meaning from imaginative interpretation. Do not add a literal category noun to improve a weak result. No padding if quality fails. Return {} if there are fewer than five strong picks.",
  ];
  return [control,...lesson,stages[Math.min(step,2)]].join("\n");
}
