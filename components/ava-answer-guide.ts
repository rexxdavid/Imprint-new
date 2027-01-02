import { groupQuestions, quickBuyingQuestion, sampleText, withoutExample } from "../src/lib/ava-examples";
import { QUESTIONS } from "../src/lib/questions";

// A prompt may already contain an approved example. Keep the actual wording
// in the transcript and make the shorter, visible version easier to scan.
const starters: Record<string,string> = {
  brand:"I’m building", offer:"I’d like to help people", founder:"My background is in",
  origin:"The idea came to me when", launch:"I’m starting in", reach:"Later I’d like to reach",
  audience:"My first customers will be", need:"They find it hard to", difference:"What makes us different is",
  competitors:"People usually go to", price:"I’d describe our prices as", channels:"People can order through",
  values:"What matters most to me is", personality:"I want us to sound", feeling:"I want people to feel",
  vision:"In five years I’d love to", naming:"I’d like a name for", ideas:"A word I keep coming back to is",
  admired:"I like the sound of", roots:"A connection I’d like to explore is", style:"The name should feel",
  limits:"I’d rather avoid",
};

export function answerGuide(field: string, line: string, first: boolean) {
  const question=withoutExample(line).replace(/^Welcome to IMPRINT\. I’m Ava, your brand strategist\. /u,"");
  const guide=QUESTIONS.find(item=>item.fields.includes(field));
  const paired=question===quickBuyingQuestion || Object.values(groupQuestions).some(q=>q===question);
  const voice=guide?.voiceParts?.find(item=>item.key===(field==="channels"?"channel":field));
  const ordinary=(!paired && voice) || guide;
  const checking=/misheard|misunderstood|I want to get this right|first visual review/i.test(line);
  const opening=first && (field==="offer" || field==="brand");
  const example=sampleText(line);
  const context=example?"For example, “"+example+"”."
    :checking?"Just tell me what you meant in your own words."
    :opening?"One sentence is enough. We can work out the rest together."
    :field==="naming"?"Are you keeping your business name or looking for a new one?"
    :ordinary?.hint||"A few words are enough.";
  const again=checking?"What would you like me to understand here?"
    :opening?"What would someone come to you for?"
    :paired&&field==="price"?"How much might someone spend, and how would they order?"
    :paired&&field==="personality"?"What should you sound like and how should that make people feel?"
    :paired&&field==="ideas"?"What names have caught your eye, including ideas of your own?"
    :ordinary?.ask && ordinary.ask!==question?ordinary.ask:"How would you explain that to a friend?";
  const hint=opening?"Try starting with “I want to help someone do…”"
    :checking||field==="naming"||again==="How would you explain that to a friend?"?question
    :ordinary?.hint||question;
  const fill=example || (checking?"What I meant was":starters[field] || "In my own words")+"…";
  return {question, context, again, hint, fill, starter:!example};
}

// An example isn't the founder's evidence. Ignore punctuation and spacing so
// a stray space or full stop can't turn a suggested reply into a real answer.
export function unchangedExample(value:string, fill:string) {
  const fold=(s:string)=>s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu,"");
  return fold(value)===fold(fill);
}
