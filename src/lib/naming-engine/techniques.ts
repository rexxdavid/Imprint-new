// IMPRINT Naming Intelligence Handover §10. Stable numbering from the
// consolidated working list. The earlier 40-item taxonomy was not identical.
const labels = [
  "Founder name", "Founder initials", "Founder nickname", "Family names",
  "Personal memories", "Meaningful childhood experiences", "Important places",
  "Personal philosophies", "Founder interests and passions",
  "Indigenous language", "Cultural expressions", "Historical references",
  "Mythological references", "Greek linguistic roots", "Hebrew linguistic roots",
  "Latin linguistic roots", "Multilingual exploration", "Linguistic reinterpretation",
  "Animals", "Birds", "Plants", "Trees", "Geological references", "Natural phenomena",
  "Landscapes", "Material references", "Abstract ideas", "Philosophical concepts",
  "Metaphors", "Unexpected real words", "Emotional associations", "Human behaviour",
  "Customer rituals", "Contradictions", "Cultural or commercial reframing",
  "Invented words", "Meaningful compounds", "Word modification", "Blended words",
  "Sound symbolism", "Letter-based identities", "Numerical identities",
  "Unusual multiword expressions", "Pronunciation-led exploration", "Unexpected combinations",
];
const techniqueId=(n:number)=>"t"+String(n).padStart(2,"0");
export const techniques = labels.map((label,i)=>({
  id:techniqueId(i+1),label,
  family:i<9?"founder":i<18?"cultural":i<26?"nature":i<35?"conceptual":"structural",
  requiresCulture:i>=9&&i<18,
}));

// The stable technique IDs describe making up, modifying or blending words.
// Real-word compounds (t37) remain available when a founder opts out.
export const coinageRoute=(id:string)=>id==="t36"||id==="t38"||id==="t39";

// The traps preserve the reason for the correction. Study names are indexed
// separately so the generator does not receive past pitches to imitate.
const labs = [
  {id:"09",category:"Food delivery",
    match:/\b(?:(?:meal|food|takeaway|restaurant|grocery|lunch)[ -](?:ordering|delivery|courier)|deliver(?:ing)? (?:meals|food|groceries)|takeaway app)\b/i,
    trap:"Lab 09. A campaign question or a restaurant phrase can miss the delivery platform. Test a hungry customer recommending the service and saying its name at pickup.",
    picks:[39,31,37,30,36,29]},
  {id:"11C",category:"SME fintech",
    match:/\b(?:fin[ -]?tech|finance|financial|banking|bank|payment[s]?|merchant services|loans?|accounting|wallets?|money transfer|lending)\b/i,
    trap:"Lab 11C. The ten rated SME fintech names averaged 5.8/10. Abstract corporate language fell flat. Test a merchant saying the name aloud and recognising a receipt. Avoid repeated Pay or Moni variants and claims about a licence.",
    picks:[39,44,31,37,29,36]},
  {id:"11E",category:"AI productivity technology",
    match:/\b(?:ai|saas|artificial intelligence|productivity|workflow[s]?|software|automation|digital assistant|b2b tech)\b/i,
    trap:"Lab 11E. The AI productivity round scored 6/10 overall. Productivity metaphors alone lacked credibility. Distinguish a tool, a platform and a company. Test app search, spoken spelling, invitations and a buyer meeting.",
    picks:[39,34,30,38,44,36]},
  {id:"11J",category:"Packaged snacks",
    match:/\b(?:snack[s]?|chips|crisps|confectionery|biscuits?|popcorn|crackers?|plantain chips|packaged (?:foods?|sweets?|nuts)|mass.market food)\b/i,
    trap:"Lab 11J. Nigerian packaged snacks scored 1/10 overall. Forced Pidgin, jokes, literal descriptions and weak sounds failed. Test a shop request, recall after hearing it once and recognition on a small pack. Never default to slang.",
    picks:[44,31,39,30,37,36]},
  {id:"11K",category:"Architecture and interiors",
    match:/\b(?:architects?|architecture|architectural|interior[s]?|building design|space planning)\b/i,
    trap:"Lab 11K. The Lagos architecture direction was rejected without a numerical score. Putting Studio before a hollow coinage cannot establish a philosophy. Use project values, materials and actual practice details. Test a drawing credit and client referral.",
    picks:[26,25,34,29,30,37]},
];
export const failureLessons=labs.map(({id,category,trap})=>({id,category,trap}));
export function lessonsFor(offer:string) {
  return failureLessons.filter((_,i)=>labs[i].match.test(offer));
}

export function validTerritories(ids:string[],cultural:boolean):boolean {
  return Array.isArray(ids)&&ids.length>=4&&ids.length<=6&&new Set(ids).size===ids.length&&
    ids.every(id=>techniques.some(t=>t.id===id&&(!t.requiresCulture||cultural)));
}

// A shortlist of routes to explore. Never select a particular language or a
// founder's biography from the market. Exact target language is set elsewhere.
// Interleave the routes when multiple categories describe this purchase.
export function selectTechniques(offer:string,cultural:boolean,count=5,coined=true) {
  if(!Number.isInteger(count)||count<4||count>6)throw new RangeError("territory_count");
  const matches=labs.filter(lab=>lab.match.test(offer)).map(lab=>lab.picks);
  if(/\b(?:coffee(?![- ]tables?\b)|tea|drink[s]?|cocoa|beverages?|espresso|caf[ée]|bakery|baker|bread|chocolate)(?!\p{L})/iu.test(offer))
    matches.push([39,36,29,37,30,31]);
  if(/\b(?:hotel|restaurant|resort|hospitality|bistro|travel|food stall)\b/i.test(offer)&&!labs[0].match.test(offer))
    matches.push([25,29,24,37,39,31]);
  if(/\b(?:fashion|apparel|clothing|wear|beauty|perfume|skincare|fragrance)\b/i.test(offer))
    matches.push([30,26,34,31,21,39]);
  const order:number[]=[];
  if(cultural)order.push(10,11,7);
  if(/\b(?:childhood|founder memory|personal memory|my first|grew up)\b/i.test(offer))order.push(5);
  if(/\b(?:family business|family name|founder initials)\b/i.test(offer))order.push(2);
  for(let i=0;i<6;i++)for(const match of matches)order.push(match[i]);
  // Split the pool across coined/blended, evocative, real-word compounds
  // and, in Cultural mode, place-rooted routes. Ritual captions stay unused.
  order.push(39,36,29,37,30,31,38,27,26);
  return Array.from(new Set(order)).filter(n=>coined||!coinageRoute(techniqueId(n))).slice(0,count).map(n=>techniques[n-1]);
}
