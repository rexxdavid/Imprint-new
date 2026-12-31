// Deterministic local alternatives. The actual React panels and proof builder
// still run, with the same chosen type and colours as the Studio fixture.
export async function researchTypography(){
  return {options:[
    ["Fraunces","Atkinson Hyperlegible","Promise","The serifs echo the name. The ingredients stay clear."],
    ["Instrument Sans","Newsreader","Everyday","A direct label with a softer story on the back."],
    ["Newsreader","Newsreader","Quiet","One family separates the title from the daily ritual by weight."]
  ].map(([display,body,short,reason],i)=>({display,body,short,reason,support:short,weight:700,bodyWeight:400})),
    samples:[],optics:{sampled:false},pairs:3,families:4};
}
export function paletteStudies(){
  return [
    ["Porcelain","Graphite",null,"#F8F7F6","#1D1916",null,"Graphite carries the name. Porcelain keeps the lettering clear against the amber glass."],
    ["Rice","Olive","Sage","#F8F6EF","#303A21","#809267","Soft green lifts the balm label from the dark glass."],
    ["Ivory","Plum","Clay","#FEF5F1","#531D36","#BF7057","A dark plum title frames the warm clay accent."]
  ].map(([canvas,ink,accent,a,b,c,rationale],i)=>({id:"p"+i,title:canvas+" & "+ink,compact:ink,rationale,
    roles:[a,b,c].filter(Boolean).map((hex,j)=>({hex,role:["canvas","ink","accent"][j],name:[canvas,ink,accent][j],proportion:(c?[60,30,10]:[70,30])[j]}))}));
}
