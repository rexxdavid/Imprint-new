import type { NamingPreferences, NamingScope } from "../../src/lib/naming-types";

// A local writing aid, separate from generation. Never turn private interview
// excerpts into a new public note. A suggestion is inert until accepted.
export function namingNoteOptions(
  prefs:Pick<NamingPreferences,"styles"|"freedom"|"notes">,
  scope:Pick<NamingScope,"balance"|"marksRequired">,
  toyRental:boolean,
  cultural:boolean
) {
  const draft=prefs.notes.trim();
  const styles=prefs.styles.map(value=>value.toLowerCase());
  const feeling=styles.length>1?styles.slice(0,-1).join(", ")+" and "+styles.at(-1):styles[0];
  const ideas=[
    feeling?"I’d like a name that feels "+feeling+".":"",
    toyRental?"Keep it short enough for a child to remember and easy for a parent to recommend.":"",
    cultural&&scope.marksRequired?"Keep the tone marks and show me how to say each name.":"",
    scope.balance==="global"?"Try a name people can say easily in different countries.":"",
    prefs.freedom==="close"?"Give people a clue about what we do as soon as they hear the name.":
      prefs.freedom==="surprise"?"Try an unexpected word that makes people ask how we chose it.":"",
    "Make it easy to say when someone recommends us to a friend.",
    "I’d like a name that sounds good out loud and is easy to spell.",
    "Give me a name that makes people curious about our story."
  ];
  return ideas.filter(text=>text&&!draft.includes(text))
    .map(text=>draft?draft+" "+text:text)
    .filter(option=>option.length<=220);
}
