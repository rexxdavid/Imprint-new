import { logoInitials, type LogoBrief, type LogoStrategy } from "./logo-contract";

export const forms:Record<LogoStrategy["form"],string>={
  wordmark:"Wordmark",lettermark:"Lettermark",monogram:"Monogram",abstract:"Abstract symbol",
  pictorial:"Pictorial mark",emblem:"Emblem",mascot:"Mascot",combination:"Combination mark",
  "typographic-symbol":"Typographic symbol",
};
export function logoFormLabel(form:LogoStrategy["form"]) {
  return forms[form];
}
export const techniques:Record<LogoStrategy["technique"],string>={
  direct:"Direct", "negative-space":"Negative space", illustrated:"Custom illustration", dynamic:"Dynamic identity",
};

// The role of the mark is separate from how it is drawn or exported.
// Only real, reviewed content can become a basis for a design.
export function planLogo(brand:LogoBrief, context:string[]) {
  const initials=brand.secondary==="monogram"&&brand.initials ? brand.initials : logoInitials(brand.name);
  const caps=brand.name.replace(/[^\p{L}\p{M}]/gu,"");
  const acronym=/^\p{Lu}{2,5}$/u.test(caps) && !/\s/.test(brand.name);
  const letters=acronym ? caps : initials;
  const canCombine=(letters.match(/\p{L}/gu)??[]).length>=2;
  const available=(Object.keys(forms) as LogoStrategy["form"][]).filter(f=>
    f==="monogram" || f==="lettermark" ? canCombine : f!=="typographic-symbol" || !!letters);
  const anchors=[
    ["Offer",brand.business],["Difference",brand.positioning],["Customer",brand.audience],
    ["Where it appears",brand.use],["Character",brand.personality],
    ["Name story",brand.meaning],["References",brand.research],
    ...context.map(line=>["Brand DNA",line]),
  ].filter(([,v])=>!!v).map(([label,value],i)=>({id:i+1,label,value}));
  return {available,techniques:Object.keys(techniques),anchors,
    possibleLetters:letters,firstEncounter:"Choose what must be recognised. The name may appear as a separate caption outside the mark.",
    hardestUse:brand.use, companionRequested:brand.secondary??"none"};
}

export type LogoPlan=ReturnType<typeof planLogo>;
