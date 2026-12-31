// Only these offline responses replace live research. The client still
// selects, renders and verifies every type and colour decision.
export async function researchTypography(){
  return {options:[
    ["Fraunces","Atkinson Hyperlegible","First light","The round serifs echo the sunrise. Open letterforms keep brewing instructions clear."],
    ["Instrument Sans","Newsreader","First bus","Bold roast names lead, with room for a short family story on the reverse."],
    ["Newsreader","Newsreader","Roast notes","A single editorial family separates tasting notes from the brewing method by weight."]
  ].map(([display,body,short,reason])=>({display,body,short,reason,support:short,weight:700,bodyWeight:400})),
    samples:[],optics:{sampled:false},pairs:3,families:4};
}
export function paletteStudies(){
  return [
    ["Parchment","Roast",null,"#FFF3D8","#392317",null,"A roasted brown sunrise stands out against the warm cream of a paper filter."],
    ["Oat","Cedar","Copper","#FEF7EB","#273E37","#B65223","A copper stripe draws the eye to the roast level above deep green type."],
    ["Mist","Twilight","Dawn","#F8F7F1","#222C46","#F29353","A bright stripe over navy recalls the sky before the first bus."]
  ].map(([canvas,ink,accent,a,b,c,rationale],i)=>({id:"p"+i,title:canvas+" & "+ink,compact:ink,rationale,
    roles:[a,b,c].filter(Boolean).map((hex,j)=>({hex,role:["canvas","ink","accent"][j],name:[canvas,ink,accent][j],proportion:(c?[60,30,10]:[70,30])[j]}))}));
}
