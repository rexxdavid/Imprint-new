// Decorative evidence for a picture, never a substitute for the founder's
// words. Require both the current offer and a compatible story. An unrelated,
// omitted or ambiguous subject retains the neutral stationery illustration.
export type DirectionIllustration = "toyBox"|"companion"|"discovery"|"sharing"|"salt"|"origin";

export function directionIllustration(offer:string,idea:string):DirectionIllustration|undefined {
  const toy=/\btoys?\b/i.test(offer);
  const chocolate=/\b(?:chocolates?|cacao|cocoa)\b/i.test(offer);
  if(toy===chocolate || /\b(?:no|without|not|never|don['’]t|isn['’]t)\b/i.test(offer))return;
  if(toy){
    if(/\b(?:bunn(?:y|ies)|teddy|plush|soft toy|cuddle\w*)\b/i.test(idea))return "companion";
    if(/\b(?:drum\w*|musical toys?|percussion)\b/i.test(idea))return "discovery";
    if(/\b(?:swaps?|swapping|declutter\w*|clutter|toy boxes?|shel(?:f|ves)|storage)\b/i.test(idea))return "toyBox";
  }else{
    if(/\b(?:salt|salted)\b/i.test(offer)&&/\b(?:salt|salted)\b/i.test(idea))return "salt";
    if(/\b(?:cocoa|bean|beans|pod|pods|farm|growers?|harvest)\b/i.test(idea))return "origin";
    if(/\b(?:shar(?:e|ed|ing)|friends?|gift\w*|together)\b/i.test(idea))return "sharing";
  }
}
