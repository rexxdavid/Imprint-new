// Keep an independent working directory and proof for each offline test brand.
const path=require("node:path");
const key=process.env.IMPRINT_TRIAL||"ileri";
if(!["ileri","dawnfold"].includes(key))throw Error("Unknown local trial: "+key);
const root=path.resolve(__dirname,"../../..");
const coffee=key==="dawnfold";
const brand=coffee?"Dawnfold":"Ìlérí";
const fixture=path.join(__dirname,"..",key);
const dest=path.join(root,"work",coffee?key:"","compare");
const comparison=path.resolve(process.env.IMPRINT_COMPARISON_DIR||path.join(root,"outputs"),
  "IMPRINT_"+(coffee?brand:"Ileri")+"_Comparison.html");
const tabs=coffee?[["Morning roast","MR"],["Drip bags","DB"],["Café counter card","CCC"]]:
  [["The daily pair","TDP"],["Counter card","CC"],["Linen wrap","LW"]];
const notes=coffee?{
  "foundation-correction":"The founder returns to the sales answer and corrects it to online orders and cafés.",
  "foundation-heroes":"Whole beans and drip bags both lead. Cold brew stays a proposed extension.",
  "name-evidence":"Abuja is the launch market. Jos is for later stockists.",
  "foundation-check":"Enugu is the founder’s hometown. Abuja is the launch city. Jos comes later.",
  "name-flight":"The original print lands on a toy train. Dawnfold uses a coffee cup. Both flights take 1.68 seconds.",
  "name-done":"Check that Dawnfold carries through to the logo brief with the same spelling.",
  "identity-logos":"Three new logo directions were drawn locally for the coffee roaster.",
  "studio-revised":"The revised design makes the drip bag label easier to read. The other applications keep their original proofs.",
  "studio-files":"The reviewed ZIP includes the same signed vector and all 51 production files. The replay checked all three downloads before Done."
}:{};
module.exports={coffee,brand,fixture,dest,comparison,tabs,notes};
