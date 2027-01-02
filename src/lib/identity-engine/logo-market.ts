import {unsafePublicContact} from "../ava-privacy";
// Shared, local preview for a standalone admin test. The owner must see and
// consent to the exact topic before the server can start a paid study.
// Extract one short product/service phrase. Never forward a brief as a query.
const boundary=new Set((
  "a an the it this that these those our your their its my i we us who they you s of by from for to in near at on "+
  "and or with without into out under around over across between plus as through per which when where each using used "+
  "is are were be can has have do does helps help makes make made builds build built offers offer sells sell "+
  "creates create provides provide produces produce delivering delivers designed based serving specialises specializes "+
  "company business brand independent local small full new kg mg cm ml oz size"
).split(" "));
const risky=/[@<>\p{Cf}]|(?:https?:|www\.|(?:\d[ ().+-]*){7})|\b(?:email|address|street|road|suite|contact|account|client|patient|token|password|secret|private|confidential|ignore|prompt|instructions?|override|search|keyword|query|founder|named|called)\b/iu;

export function offerTopic(name:string,business:string):string {
  const offer=business.normalize("NFC").trim().replace(/\s+/gu," ");
  if (!name.trim() || offer.length>320 || unsafePublicContact(offer) || risky.test(offer)) return "";
  const words=(value:string)=>value.normalize("NFC").toLowerCase().match(/[\p{L}\p{M}]+/gu)??[];
  const excluded=new Set(words(name));
  let chunk:string[]=[],best="",score=0;
  // Prefer a complete early noun phrase to scattered specifications. End a
  // phrase at punctuation, numbers, function words or potential proper names.
  function finish(){
    const phrase=chunk.join(" ");
    if(chunk.length>0 && chunk.length<=5 && phrase.length>=3 && phrase.length<=65){
      const rank=Math.min(2,chunk.length);
      if(rank>score){best=phrase;score=rank;}
    }
    chunk=[];
  }
  for(const part of offer.split(/[.!?]/u,1)[0].split(/[^\p{L}\p{M} ]+/u)){
    const tokens=part.trim().split(" ");
    for(const [i,raw] of tokens.entries()){
      const word=raw.toLowerCase();
      const initial=i===0 && raw.slice(1)===word.slice(1) && tokens.length>1 &&
        tokens[1]===tokens[1].toLowerCase();
      if(word.length<2 || word.length>25 || boundary.has(word) || excluded.has(word) ||
         (raw!==word && !initial)){
        finish();
      }else chunk.push(word);
    }
    finish();
  }
  return best;
}

// The same two searches used by open studies with owner-supplied keywords.
export function marketQueries(topic:string) {
  return [topic+" customer experience and competing brands",
    topic+" logo applications and visual conventions brand identity case study"];
}

