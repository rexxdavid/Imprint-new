import {FONT_CATALOGUE,lookupCatalogueFont} from "./font-catalogue";
import {evaluateFontAntiHabit} from "./anti-habit";
import type {LogoBrief, SketchConcept} from "./logo-contract";
import type {CaseRecord,Choice} from "./logo-case";
import type {CatalogueFont} from "./types";

export type Optics={ink:number;aspect:number;roundness:number;sampled:boolean};
export type FontMeasure={family:string;weight:number;nameAspect:number;xHeight:number;copyWidth:number;stroke:number};
export type Proposal={display:string;weight:number;body:string;reason:string;support:string;angle:string};
export const studyFonts=FONT_CATALOGUE.filter(font=>font.availability==="catalogue_verified" &&
  font.licence.verified && font.licence.redistribution_allowed && !font.commercial &&
  [400,700].every(weight=>font.weights.includes(weight)));

// Only catalogue family names (letters, spaces and digits) are used here.
const mentions=(text:string,family:string)=>new RegExp("\\b"+family+"\\b","i").test(text);
const serif=new Set(["Newsreader","Source Serif 4","Fraunces","Literata","IBM Plex Serif","Lora",
  "Merriweather","Playfair Display","Noto Serif"]);
const style=(f:CatalogueFont)=>serif.has(f.family)?"serif":f.optical_traits.terminals==="rounded"?"rounded":
  f.optical_traits.terminals==="sharp"?"angular":"sans";
const aesthetic=[
  {cue:/\b(warm|friendly|community|relaxed|round(ed)?|soft|playful|welcoming|curv\w+|shoulders?)\b/i,
    traits:["rounded","friendly","warm","approachable","soft-serif"],title:"a warmer voice"},
  {cue:/\b(edition\w*|handmade|tactile|luxury|considered|serif|culture|heritage|story|refined|book\w*|printed|fashion|editorial|elegant|craft\w*)\b/i,
    traits:["editorial","literary","calligraphic","serif","display-serif","fashion"],title:"an editorial voice"},
  {cue:/\b(system\w*|precise|functional|engineer\w*|technical|industrial|architect\w*|sharp|digital|angular|square|geometric|grid)\b/i,
    traits:["technical","geometric","functional","grotesque","ui"],title:"precise forms"},
  {cue:/\b(bold|vibrant|contrast|expressive|quirky|loud|art\w*|unconventional|lively|unexpected)\b/i,
    traits:["expressive","quirky","bold","soft-serif","high-contrast"],title:"expressive headlines"},
  {cue:/\b(quiet|calm|simple|restrained|minimal\w*|timeless|understated|clean|modern|confident|contemporary)\b/i,
    traits:["contemporary","neutral","quiet","grotesque","geometric"],title:"a quieter voice"},
];
export function studyInputs(record:CaseRecord,choice:Choice){
  const b=record.brief,study=record.study!,direction=study.directions[choice.index];
  const hints=record.source?.styleEvidence;
  const design=[direction.title,direction.idea,direction.construction,record.book[choice.index][choice.version].feedback].join(" ");
  const market=[...study.findings,...study.sources.flatMap(r=>[r.title,r.description]),...(hints?.research??[]),b.research].join(" ");
  const brand=[b.personality,b.positioning,b.audience,b.business,b.meaning,b.use].join(" ");
  const signals=hints?.typeSignals??[];
  const avoid=[b.avoid,...signals.filter(t=>t.startsWith("avoid "))].join(" ").toLowerCase();
  const wishes=signals.filter(t=>!t.startsWith("avoid ")).join(" ").toLowerCase();
  const scores=aesthetic.map(a=>({...a,value:(a.cue.test(wishes)?5:0)+(a.cue.test(design)?3:0)+
    (a.cue.test(brand)?2:0)+(a.cue.test(market)?1:0)})).sort((a,b)=>b.value-a.value);
  const uses=[b.use,b.audience,b.business].join(" ");
  const need=/\b(screen|website|digital|app|mobile|online|instagram|social)\b/i.test(uses)?"screen":
    /\b(sign\w*|label\w*|pack\w*|stamp\w*|spine|card\w*|cup\w*)\b/i.test(uses)?"compact":"text";
  return {scores,market,avoid,wishes,need,design,brief:b};
}

export function rankType(record:CaseRecord,choice:Choice,measurements:FontMeasure[],optics:Optics) {
  const {scores,market,avoid,wishes,need,brief}=studyInputs(record,choice);
  const priority=scores.find(a=>a.value>0);
  const name=brief.name;
  const multi=/[^\x00-\x7F]/.test(name);
  const possible=measurements.flatMap(m=>{
    const f=lookupCatalogueFont(m.family);
    if(![m.stroke,m.nameAspect,m.xHeight,m.copyWidth].every(v=>Number.isFinite(v)&&v>0))return [];
    if(!f || !studyFonts.includes(f)|| !f.weights.includes(m.weight) || ![700,800].includes(m.weight))return [];
    const family=f.family.toLowerCase(),traits=f.optical_traits,kind=style(f);
    if(mentions(avoid,family) || (serif.has(f.family)?/\bserifs?\b/.test(avoid.replace(/\bsans[- ]?serifs?\b/g,"")):
        /\bsans(?:[- ]serifs?)?\b/.test(avoid)) || (kind==="rounded" && /\brounded\b/.test(avoid)))return [];
    const attributes=[kind,...traits.personality];
    const intent=scores.reduce((n,c)=>n+(c.traits.some(t=>attributes.includes(t))?c.value:0),0);
    const preferred=mentions(wishes,family)?12:0;
    const competing=mentions(market,family)?4:0;
    const aspect=optics.sampled?Math.abs(Math.log(m.nameAspect/optics.aspect)):0;
    const density=optics.sampled?Math.abs(m.stroke-optics.ink):0;
    const rhythm=optics.sampled && optics.roundness>.72 && (kind==="rounded"||traits.terminals==="mixed")?1.2:0;
    const language=multi && attributes.includes("multilingual")?1:0;
    const heading=preferred+intent+rhythm+language-competing-
      Math.min(5,aspect*3+density*8)-Math.max(0,m.nameAspect-8)*.28;
    const reading=preferred+language+Math.min(intent,4)*.34+(attributes.includes("readable")?2:0)
      +(attributes.includes("accessible")?1:0)+(need==="screen"&&attributes.includes("ui")?3:0)
      +(need==="text"&&kind==="serif"?1:0)-(traits.contrast==="high"?3:0)
      -Math.abs(m.xHeight-.53)*18-Math.abs(m.copyWidth-(need==="compact"?.47:.5))*14;
    return [{...m,f,kind,heading,reading,aspect,density}];
  });
  const candidates=possible.flatMap(h=>possible.filter(b=>h.family!==b.family).map(b=>{
    const similar=h.kind===b.kind;
    const relief=h.f.optical_traits.contrast!==b.f.optical_traits.contrast;
    const score=h.heading+b.reading+(similar?-1.5:1)+(relief?1:0)-Math.max(0,.08-Math.abs(h.stroke-b.stroke))*8;
    return {h,b,score};
  })).filter(row=>Number.isFinite(row.score));
  const options:Proposal[]=[];
  const used=new Set<string>();
  const saved=record.typography;
  // Different design goals. Never fill empty places with substitutes or reuse a family.
  for(const angle of ["Balance","Contrast","Clarity"]){
    const eligible=candidates.filter(({h,b})=>!used.has(h.family)&&!used.has(b.family));
    const merit=({h,b,score}:typeof candidates[number])=>angle==="Balance"?score:
      angle==="Contrast"?score+5*Number(serif.has(h.family)!==serif.has(options[0]?.display))+
        (h.f.optical_traits.contrast==="high"?2:0):score*.55+b.reading+2*Number(h.kind!=="serif");
    const best=eligible.sort((a,b)=>merit(b)-merit(a))[0];
    if(!best)break;
    const {h,b}=best;
    const character=h.kind==="serif"?"serifs":h.kind==="rounded"?"rounded strokes":
      h.kind==="angular"?"sharply cut ends":"plain, open strokes";
    const geometry=optics.sampled?(h.aspect<.23?"tracks the proportions of":"changes the rhythm of"):"sets a different tone beside";
    const voice=priority?" The brief points to "+priority.title+".":"";
    const reason=h.family+" "+geometry+" the "+record.study!.directions[choice.index].title+
      " sketch. Its "+character+" give "+name+" a distinct headline shape."+voice;
    const use=need==="compact"?"short labels and tight spaces":need==="screen"?"captions and small screens":"longer passages";
    const support=b.family+" "+(b.xHeight>=.51?"has a tall lowercase that keeps words clear in ":
      "leaves extra space above lowercase letters in ")+use+".";
    if(evaluateFontAntiHabit({brand:name,families:[h.family,b.family],history:[],
        justifications:{[h.family]:reason,[b.family]:support}}).flagged)continue;
    options.push({angle,display:h.family,body:b.family,weight:h.weight,reason,support});
    used.add(h.family);used.add(b.family);
  }
  // An existing preference survives a new catalogue release if both files are available.
  if(saved && !options.some(p=>p.display===saved.display&&p.body===saved.body&&p.weight===saved.weight) &&
    possible.some(h=>h.family===saved.display && h.weight===saved.weight) && possible.some(b=>b.family===saved.body)){
    options.unshift({display:saved.display,body:saved.body,weight:saved.weight,angle:"Saved",
      reason:saved.rationale,support:saved.body+" is the supporting face saved with this version."});
    options.splice(3);
  }
  return {options,pairs:candidates.length,families:possible.length};
}

// Brief fields are joined excerpts, clipped to fit the research request.
// Never display the clipped end as if it were a finished piece of copy.
export function typeSampleText(brief:LogoBrief, direction:SketchConcept) {
  const name=brief.name.toLocaleLowerCase();
  const passages=[brief.meaning,brief.positioning,brief.business,direction.idea].flatMap(value=>
    value.split(/\s+·\s+/).map(part=>part.trim()).filter(Boolean));
  const sentences=passages.flatMap(part=>{
    if(part.length<=180 && /[.!?。！？]["'’”)]?$/.test(part))return [part];
    if(typeof Intl.Segmenter==="undefined")return [];
    return Array.from(new Intl.Segmenter(undefined,{granularity:"sentence"}).segment(part),
      item=>item.segment.trim()).filter(item=>item.length<=180 && /[.!?。！？]["'’”)]?$/.test(item));
  });
  return sentences.find(item=>item.toLocaleLowerCase().includes(name)) ?? sentences[0] ?? brief.name;
}
