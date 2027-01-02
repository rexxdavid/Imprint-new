import type {ReactNode} from "react";

// An inline sketch of a possible touchpoint, never a customer-approved logo.
// Only show a pack where the founder has actually described a physical offer.
export function DirectionConcept({offer,title,index,children}:{offer:string;title:string;index:number;children:ReactNode}) {
  if(/\b(?:without|not|no|never|don['’]t)\b/i.test(offer))return children;
  const care=/\b(?:balms?|body oils?|skincare|serums?|fragrances?|soaps?|perfumes?)\b/i.test(offer);
  const clothes=/\b(?:clothing|fashion|garments?|shirts?|dresses|apparel|shoes?|sportswear)\b/i.test(offer);
  const food=/\b(?:coffee|tea|biscuits?|cookies?|cakes?|pastries|chocolate|confectionery|granola|snacks?|bread|cocoa)\b/i.test(offer);
  if(!care&&!clothes&&!food)return children;
  const ink="#26291f",paper="#fff8e6",accent=["#fc7050","#8c94ed","#b7d865"][index];
  const mark=Array.from(title.trim())[0]?.toLocaleUpperCase();
  const label=<g><circle r="24" fill={accent}/><text textAnchor="middle" fill={ink} stroke="none" fontFamily="Newsreader,Georgia,serif" fontSize="33" y="11">{mark}</text>
    <path d="M-24 32h48m-37 7h26" strokeWidth="2.6"/></g>;
  return <svg viewBox="0 0 320 215" fill="none" stroke={ink} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-label="Packaging idea for this direction" role="img">
    <ellipse cx="163" cy="188" rx="109" ry="10" fill={ink} opacity=".09" stroke="none"/>
    <g transform={"translate(93 34) rotate("+[-9,6,-4][index]+" 65 70)"}>
      <path d="M6 19 33 3h106l-26 16Z" fill={paper}/><path d="M113 19 139 3v133l-26 17Z" fill={accent}/>
      <rect x="6" y="19" width="107" height="134" fill={paper}/>
      {index===0?<path d="M6 106q58 32 107-42v89H6Z" fill={accent}/>:index===1?<path d="M6 19h28v134H6Z" fill={accent}/>:<path d="M6 123h107v30H6Z" fill={accent}/>}
      <g transform="translate(64 64)">{label}</g>
      <path d="M123 112v21m6-24v19"/>
    </g>
    {care?<g transform="translate(57 66) rotate(-5 30 58)">
      <rect x="14" width="33" height="25" rx="6" fill={ink}/><rect x="2" y="21" width="57" height="96" rx="14" fill={/amber/i.test(offer)?"#b96a2a":"#e5b371"}/>
      <path d="M3 49h55v49H3Z" fill={paper}/><g transform="translate(30 69) scale(.58)">{label}</g><path d="M11 41v-4l4-6" stroke={paper}/>
    </g>:clothes?<g transform="translate(242 71) rotate(16)">
      <path d="M0 18 14 0h32l14 18v81H0Z" fill={paper}/><circle cx="30" cy="11" r="4"/><path d="M30 11Q19-35-17-23T-52 2"/><g transform="translate(30 51) scale(.72)">{label}</g>
    </g>:<g transform="translate(50 98) rotate(-11 36 45)">
      <path d="M0 0h67l-5 47 5 49H0l5-49Z" fill={paper}/><path d="M1 8h65M1 88h65"/><g transform="translate(33 42) scale(.8)">{label}</g>
    </g>}
    <path d="m53 40-13-9m24 2-3-16m-15 38-16 2M265 33q1 17 14 18-13 1-14 17-1-16-15-17 14-1 15-18Z" fill={paper}/>
  </svg>;
}
