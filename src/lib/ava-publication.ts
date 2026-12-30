// A quote may omit a restriction in the same answer. Test the complete turn
// before extracting anything that might become public-facing copy.
export function restrictedUse(answer:string):boolean {
  const instruction=/\b(?:do not|don['’]?t|never|please (?:do )?not|not to|must not|cannot|can['’]?t)\s+(?:ever\s+)?(?:publish|share|repeat|disclose|mention|quote|tell anyone|make (?:it|this|that) public|(?:include|display|use|print) (?:my|our|this|that|it|what I|the story|these details|anything I))\b/i;
  const confidence=/\b(?:keep (?:it|that|this|my .{1,35}?) (?:private|confidential|between us)|off the record|not for (?:publication|sharing|public use)|for your eyes only|strictly confidential|just between us|this is (?:private|confidential))\b/i;
  return instruction.test(answer)||confidence.test(answer);
}

// A selected direction can paraphrase any interview answer. It has no
// per-sentence source map, so a narrower approval invalidates it as a whole.
export function privateNamingNote(note:string) {
  return restrictedUse(note)||/\b(?:remove|withdraw|forget|leave out|exclude|drop|omit|do not mention|don['’]?t include)\b.{0,55}\b(?:origin|story|family|past|private|background|history)\b/i.test(note);
}
export function withholdStrategy(total:number,selected:number,note=""){
  return total!==selected||privateNamingNote(note);
}
