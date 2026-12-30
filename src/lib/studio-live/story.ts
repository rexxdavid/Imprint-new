import {privateStudioText} from "./publication";

// Only these business facts can seed a draft. Personal history, research,
// prices, positioning metadata and the rest of the interview stay out.
export type StoryFacts=Partial<Record<"business"|"offer"|"audience"|"difference",string>>;
const fields=["business","offer","audience","difference"] as const;
const privateText=/[@<>]|[\p{Cf}\p{Cs}\u0000-\u0009\u000b\u000c\u000e-\u001f]|(?:https?|javascript|data):|www\.|\b[a-z0-9-]+\.[a-z]{2,24}\b|(?:\d[ ().+-]*){7}|\b(?:private|confidential|password|passcode|api[_ -]?key|access[_ -]?token|bearer|token|secret|my name is|contact me|sk-(?:or|proj)-)\b/iu;
const provisional=/\b(?:actually,? i (?:mean|meant)|sorry,? (?:it|i|we|that)|i suppose|i (?:think|guess)|we (?:think|guess)|maybe|not sure|unsure|not decided|undecided|i don['’]?t know|i do not know|to be confirmed|not yet confirmed|not ready to share|rather not (?:say|share))\b/i;
const key=(s:string)=>s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
// Only an offer can name this physical item. A credential, a second token
// reference or any trailing value still fails the ordinary privacy checks.
const itemAtEnd=/\ba (?:meal|return) token[.!]?$/i;
function privateDetail(value:string,offer:boolean){
  if(privateStudioText(value))return true;
  const text=value.trim();
  if(!offer||!itemAtEnd.test(text))return privateText.test(value);
  return /\b(?:access|refresh|session|auth|authentication|login|security|credential|api|otp|pin)\b/i.test(text)
    ||privateText.test(text.replace(itemAtEnd,""));
}
export function publicFact(value:unknown,offer=false){
  if(typeof value!=="string"||value.length>320||privateDetail(value,offer)||provisional.test(value)||
    /[·₦$€£]|\b(?:naira|ngn|price tbd|do not include|ignore|prompt|instructions?|not disclosed)\b/i.test(value))return "";
  return value.normalize("NFC").trim().replace(/\s+/gu," ");
}
export function checkedFacts(input:StoryFacts):StoryFacts {
  const result:StoryFacts={};
  for(const field of fields){
    const text=publicFact(input[field],field==="offer");
    if(text)result[field]=text;
  }
  return result;
}
export const storyLimit=1100;
export function storyIssue(value:unknown):string{
  if(typeof value!=="string"||!value.trim()||!/[\p{L}]/u.test(value))return "Add a line about what you offer before approving.";
  if(value.length>storyLimit)return "Shorten your story to 1,100 characters.";
  if(privateDetail(value,true))return "Remove private details, contact information and links.";
  if(provisional.test(value)||value.includes(" · "))return "Use the final wording and leave out interview notes or undecided details.";
  if(/[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]{85}/u.test(value))return "Break up long words so the story fits the page.";
  return "";
}
export const storyText=(s:string)=>s.normalize("NFC").replace(/\r\n?/g,"\n")
  .split(/\n(?:[ \t]*\n)+/).map(p=>p.trim().replace(/\s+/gu," ")).filter(Boolean).join("\n\n");

// Keep complete sentences as spoken. Only connect simple English noun phrases
// to the speaker's own words. Never invent a backstory, dates or a testimonial.
const sentence=(text:string)=>/[.!?…]["'’”]?$/.test(text)?text:text+".";
const lower=(text:string)=>text.replace(/^(?:A(?= )|\p{Lu}(?=\p{Ll}))/u,c=>c.toLowerCase());
const phrase=(text:string)=>/^[a-z]/i.test(text)&&!/[.!?;:](?!$)|\b(?:i|we|you|they|my|our|it|is|are|was|were|has|have|includes?|comes?|keeps?|offers?|can|gets?|helps?|will|for whom)\b/i.test(text);
export function draftStory(input:StoryFacts){
  const facts=checkedFacts(input);
  if(!facts.business&&!facts.offer)return "";
  const parts:string[]=[];
  const contains=(text:string)=>parts.some(p=>(" "+key(p)+" ").includes(" "+key(text)+" "));
  const add=(text:string)=>{
    if(!key(text)||contains(text))return;
    const value=sentence(text);
    if([...parts,value].join("\n\n").length<=storyLimit)parts.push(value);
  };
  const personal=/^I\s/.test(facts.business??"");
  const subject=personal?"I":"We";
  let people=facts.audience;
  if(facts.business){
    const business=facts.business;
    // Attach short noun phrases to simple first-person statements. Longer
    // descriptions and completed sentences keep their own wording.
    if(people&&phrase(people)&&!/^for /i.test(people)&&
       /^(?:I|We) (?:sell|deliver|repair|make|sew|tune|run|bake|rent) [^.!?]{1,42}\.?$/.test(business)&&
       !/\bfor\b/.test(business)&&!key(business).includes(key(people))){
      add(business.replace(/\.$/,"")+" for "+lower(people));
      people=undefined;
    }else add(business);
  }
  const describeOffer=(offer:string)=>{
    if(contains(offer))return;
    add(phrase(offer)&&/^(?:an? |[\w-]+(?: [\w-]+){0,4}s\b)/i.test(offer)&&!/^\w+ (?:and|or) \w+ [\w-]+/i.test(offer)
      ?subject+" offer "+lower(offer):offer);
  };
  // Keeping the ordinary item noun last makes the same strict rule usable
  // for both a single reviewed fact and the entire edited story.
  const item=facts.offer&&itemAtEnd.test(facts.offer);
  if(facts.offer&&!item)describeOffer(facts.offer);
  if(people&&!contains(people)){
    add(phrase(people)&&!/^(?:for|to|at|with|from) /i.test(people)
      ?(personal?"My":"Our")+" work is for "+lower(people):people);
  }
  if(facts.difference)add(facts.difference);
  if(facts.offer&&item)describeOffer(facts.offer);
  const draft=[parts.slice(0,2).join(" "),parts.slice(2).join(" ")].filter(Boolean).join("\n\n");
  return storyIssue(draft)?"":draft;
}
