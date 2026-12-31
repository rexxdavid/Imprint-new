// Deterministic local alternatives. The actual React panels and proof builder
// still run, with the same chosen type and colours as the Studio fixture.
export async function researchTypography(){
  return {options:[
    ["Newsreader","Instrument Sans","Promise","The serifs echo the name. The ingredients stay clear."],
    ["Instrument Sans","Newsreader","Everyday","A direct label with a softer story on the back."],
    ["Newsreader","Newsreader","Quiet","One family separates the title from the daily ritual by weight."]
  ].map(([display,body,short,reason],i)=>({display,body,short,reason,support:short,weight:i?700:500,bodyWeight:400})),
    samples:[],optics:{sampled:false},pairs:3,families:2};
}
export function paletteStudies(){
  return [
    ["Raw linen","Umber","Amber","#F6EFE3","#49251A","#AA542A","The amber bottle sits against a pale linen label. Umber carries the name."],
    ["Rice","Olive","Sage","#F8F6EF","#303A21","#809267","Soft green lifts the balm label from the dark glass."],
    ["Ivory","Plum","Clay","#FEF5F1","#531D36","#BF7057","A dark plum title frames the warm clay accent."]
  ].map(([canvas,ink,accent,a,b,c,rationale],i)=>({id:"p"+i,title:canvas+" & "+ink,compact:ink,rationale,
    roles:[a,b,c].map((hex,j)=>({hex,role:["canvas","ink","accent"][j],name:[canvas,ink,accent][j],proportion:[60,30,10][j]}))}));
}
