// Editorial inputs for the two historical, held shoots. Captured manuscripts,
// not templates. Neither player code nor layout coordinates live here. Each
// text belongs to one earlier master and commission; never a brand-name match.
// Sources: identity.jsx, discovery.tsx, studio-assets.ts, Dawnfold marks.cjs,
// the signed master and the existing photographs of the selected applications.
import type {DesignNotes,Essay} from "../../src/lib/studio-live/case-notes";
import {sha} from "./live-store";
const essay=(kind:Essay["kind"],title:string,body:string,details:string[]=[],index=-1):Essay=>
  ({kind,index,title,body,details});
const use=(i:number,t:string,b:string)=>essay("use",t,b,[],i);

const care:DesignNotes={
  version:1,headline:"Care passed down.",close:"A promise kept daily.",
  art:{subject:"Body oil & shea-baobab balm",specimen:["For you.","Shea-baobab balm"],
    windows:[{slot:"colour",index:0,x:36,y:26,zoom:327},{slot:"use",index:2,x:40,y:45,zoom:162}],
    lenses:[{x:19,y:13,span:22},{x:74,y:84,span:27}],contour:[52,37,49,62,56,38,34,51,48]},
  essays:[
    essay("brief","The promise in the name.",
      "Ìlérí means promise in Yorùbá. The name grew out of a family tradition of skin care passed down to the founder in Lagos.",
      ["To make the oil and balm feel like a gift, we gave the name a signature of its own. It signs the labels and the note inside the box."]),
    essay("mark","Promise Thread",
      "The serif letters stand upright. A single stroke runs through their feet and out at both ends, like the last flourish on a handwritten note.",
      ["The grave accent falls to the right. The two acute accents rise. Space above the letters keeps all three distinct on a small label.",
       "Look closely at the r. As the thread passes through its stem, the lettering and the line share a stroke."]),
    essay("type","Note and label.",
      "A note inside the box speaks to one person. A label on the jar has to speak clearly from a shelf.",
      ["The soft, heavy ends of Fraunces pick up the curves of the lettering. A few words can fill the face of a card.",
       "Atkinson Hyperlegible keeps the longer product name clear in a narrow space. Its open letters hold up as the type gets smaller."]),
    essay("colour","The amber comes from the glass.",
      "Two colours go on paper. Porcelain lets the grain show through. Graphite keeps the thread and accents sharp against it.",
      ["Light through the bottle supplies the warmth. It changes as the bottle turns."]),
    essay("core","A line you can feel.",
      "On the bottle, the fine line becomes a band of raw linen. Its two edges leave a strip of amber visible above and below.",
      ["On the counter card, the band carries the names. Inside the box, the weave spreads out beneath both pieces."]),
    use(0,"Tall oil, low balm.",
      "The oil bottle gives the wordmark room to stand high above the product name. On the shallow jar, the gap narrows. The clear space over the accents stays."),
    use(1,"Read across a counter.",
      "Shea-baobab balm is twice the length of Body oil. The card gives each a line of its own and centres the shorter name over the longer one."),
    use(2,"The note inside.",
      "A slim card sits flush with the bottle. With the two labels already in view, it only needs the signature and two words. For you."),
    essay("experience","From one hand to another.",
      "The thread starts in the lettering, runs across the wrapping and ends in a fine line of oil on skin.")
  ]};
const morning:DesignNotes={
  version:1,headline:"Before the first bus.",close:"Still time for coffee.",
  art:{subject:"Whole beans & drip bags",specimen:["Drip bags","ABUJA   /   COFFEE"],
    windows:[{slot:"core",index:0,x:67,y:64,zoom:290},{slot:"core",index:2,x:69,y:36,zoom:592},
      {slot:"use",index:2,x:69,y:35,zoom:267},{slot:"use",index:3,x:50,y:12,zoom:470}],
    lenses:[{x:36,y:28,span:20},{x:36,y:32,span:10}],contour:[100,39,14,3,0,3,14,39,100]},
  essays:[
    essay("brief","Dawn and fold.",
      "“I brewed coffee before the first bus with my sister.”",
      ["That memory from Enugu gave Dawnfold the first half of its name. Fold is there in the paper wings of a drip bag, bent over the rim of a cup."]),
    essay("mark","Above the w.",
      "The capital D and the tall f leave an opening above the shorter letters between them. The half sun sits in that space, centred on the w.",
      ["The lettering starts with Fraunces in bold. The shoulders of the w sit just below a bar with rounded ends.",
       "A sliver of paper separates the half disc from the bar. The two shapes stay distinct when the name shrinks to fit a filter."]),
    essay("core","From a bar to a horizon.",
      "In the wordmark, a single bar gives the sun a place to rise. On the pouch the bar multiplies. The upper stripes cut into the sun and the lower ones stretch past it.",
      ["There’s no room for a name on the filter tab. The stripes get shorter until the whole sunrise fits under a fingertip."]),
    essay("colour","One sunrise, two readings.",
      "Roast prints dark on the Parchment pouch. On the drip bag box the colours trade places. The two formats are easy to separate even when the type is too small to read."),
    essay("type","At shelf distance.",
      "The product name is the second thing you read, right after Dawnfold. The small line above the mark rewards a closer look.",
      ["Fraunces gives the product names the weight of the wordmark. The short name can grow to fill the front of the box.",
       "Atkinson Hyperlegible takes the smaller line above the name. Its open counters keep the letters clear beside the heavier serif."]),
    use(2,"Beans or bags?",
      "The card lists both formats under a single sunrise. Its width brings the two lines of type together. Behind it, the light pouch and dark box separate them again."),
    use(0,"The tall pack.",
      "The seal takes the top edge. Below it, the name, sunrise and words Whole beans step down the pouch. Even a hand across the seam leaves all three visible."),
    use(1,"The fold at work.",
      "The paper wings rest on the rim and hold the filter open. A small sunrise faces out on the tab, the one piece of the pack still visible while the coffee brews."),
    essay("experience","The first sip.",
      "The box takes a second to read. The coffee takes a little longer.")
  ]};
export function proofManuscript(svg:string,binding:string):DesignNotes{
  const master=sha(svg);
  if(master==="6103a0a3f30c00c3a4fe12b0cdf4e7d62742246e4cecef33e16a1afb09f84d4b"&&binding==="d11f5a314678f72a964bc75263786095e24ee5e5911f9017e02cd1c0a4a8bcad")return care;
  if(master==="b7c158c03c26e6c8dab57429d605c6e3dbd80e3f771a5d8aafe9d84280d29c1a"&&binding==="59260d26afebf2a9af110039aa807fed677ecee9a26c649902e23462d7874657")return morning;
  throw Error("design_evidence_changed");
}
