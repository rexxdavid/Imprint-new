import {exactContrast,hexToRgb,preserveHex} from "./colour-math";
import {lookupCatalogueFont} from "./font-catalogue";
import type {CaseRecord} from "./logo-case";

// A local comparison for the sketchbook. The original drawing, protected
// colours and production approvals are deliberately outside this model.
export type PaletteStudy={
  custom?:CustomColours;
  conflict?:string;
  id:string; title:string; rationale:string; contrast:number;
  roles:{role:string;name:string;hex:string;proportion:number}[];
};

// Colour words describe hue ranges. The actual pigments are mixed below
// using the selected letterforms, their scale and the brief's tone.
type Family=[RegExp,number,string,string,string];
const families:Family[]=[
  [/\b(red|reds|scarlet|crimson|burgundy|vermilion|wine|maroon|cherry|ruby)\b/i,355,"Petal","Oxblood","Vermilion"],
  [/\b(orange|oranges|terracotta|rust|copper|coral|peach|brown|umber|tan)\b/i,21,"Bisque","Umber","Copper"],
  [/\b(yellow|yellows|gold|mustard|amber|cream|beige|ochre|sand)\b/i,44,"Vellum","Bronze","Ochre"],
  [/\b(lime|olive|chartreuse|citron)\b/i,77,"Chalk","Olive","Citron"],
  [/\b(green|greens|emerald|sage|mint|forest|moss|khaki)\b/i,143,"Celadon","Pine","Jade"],
  [/\b(teal|aqua|turquoise|cyan|seafoam)\b/i,177,"Sea mist","Petrol","Lagoon"],
  [/\b(blue|blues|navy|azure|cobalt|cerulean|sapphire)\b/i,214,"Ice","Midnight","Cobalt"],
  [/\b(purple|purples|violet|lavender|plum|lilac|indigo|mauve)\b/i,267,"Lilac","Aubergine","Iris"],
  [/\b(pink|pinks|rose|magenta|fuchsia|blush|raspberry)\b/i,326,"Blush","Damson","Orchid"],
];

// Interpret a specific material or action, never quote research snippets
// or use the names of reference brands as the names of suggested colours.
const motifs:[RegExp,number,string][]=[
  [/\b(stitch\w*|sewn|seam|thread\w*|embroidery)\b/i,355,"a single strand of dyed thread"],
  [/\b(coffee|roast\w*|espresso|cocoa|cacao)\b/i,21,"the warm edge of a roast"],
  [/\b(clay|kiln|ceramic\w*|pottery|brick\w*)\b/i,21,"the surface of fired clay"],
  [/\b(fold\w*|book\w*|binding|paper|pages?|sheets?|editions?|print\w*)\b/i,44,"light across a sheet of paper"],
  [/\b(linen|cotton|woven|weav\w*|textiles?|cloth|fabrics?)\b/i,44,"the grain of unbleached cloth"],
  [/\b(sun\w*|dawn|honey|glow|flame\w*|golden|wheat)\b/i,44,"low sunlight"],
  [/\b(speed|fast|run\w*|stride|sport\w*|motion|energy|kinetic)\b/i,77,"a flash of movement"],
  [/\b(herb\w*|garden\w*|botanic\w*|seed\w*|forest|tea|trees?|nature|plant\w*|leaf)\b/i,143,"the shaded side of a leaf"],
  [/\b(sea|marine|water|river\w*|wave\w*|tide\w*|ocean\w*|coast\w*|sail\w*)\b/i,177,"light breaking on water"],
  [/\b(steel|metal\w*|engineer\w*|tools?|architect\w*|industrial|grid\w*)\b/i,214,"the cool edge of steel"],
  [/\b(sky|air|horizon|clouds?|flight|wind|wings?)\b/i,214,"a clear horizon"],
  [/\b(dusk|night\w*|moon\w*|orbit\w*|star\w*|cosmos|eclipse)\b/i,267,"the last light at dusk"],
  [/\b(rose\w*|petal\w*|flor\w*|bloom\w*|flower\w*)\b/i,326,"the saturated centre of a flower"],
];

const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v));
function mix(hue:number,saturation:number,lightness:number){
  const l=lightness/100,a=saturation/100*Math.min(l,1-l);
  return "#"+[0,8,4].map(n=>{
    const k=(n+(hue+360)/30)%12;
    return Math.round(255*(l-a*clamp(Math.min(k-3,9-k),-1,1))).toString(16).padStart(2,"0");
  }).join("").toUpperCase();
}
function distance(a:number,b:number){return Math.min(Math.abs(a-b),360-Math.abs(a-b));}
function familyOf(hex:string){
  const [r,g,b]=hexToRgb(hex),hi=Math.max(r,g,b),lo=Math.min(r,g,b),range=hi-lo;
  if(range<9)return;
  const h=(360+60*(hi===r?(g-b)/range:hi===g?2+(b-r)/range:4+(r-g)/range))%360;
  return families.reduce((a,b)=>distance(h,a[1])<distance(h,b[1])?a:b);
}

const hexes=(text:string)=>text.match(/#[0-9a-f]{6}\b/gi)??[];
function preferences(lines:string[],avoid:string){
  const include:string[]=[],exclude=[avoid];
  for(const line of lines){
    for(const part of line.split(/(?:[.;·\n]|\bbut\b)/i)){
      const split=part.search(/\b(avoid|exclude|excluding|dislike|never|no|not|without|reject|hate|don't|don’t)\b/i);
      if(split<0)include.push(part);
      else {include.push(part.slice(0,split));exclude.push(part.slice(split));}
    }
  }
  const positive=include.join(" "),negative=exclude.join(" ");
  const forbidden=new Set(hexes(negative).map(h=>h.toLowerCase()));
  if(/\bblack\b/i.test(negative))forbidden.add("#000000");
  if(/\bwhite\b/i.test(negative))forbidden.add("#ffffff");
  const blocked=families.filter(([pattern,h])=>pattern.test(negative)
    || (/\bgreen(s)?\b/i.test(negative)&&[77,177].includes(h))
    || (/\bblue(s)?\b/i.test(negative)&&[177,267].includes(h))
    || (/\bwarm\b/i.test(negative)&&(h<70||h>310))
    || (/\bcool\b/i.test(negative)&&h>=140&&h<=280));
  const allowed=families.filter(f=>!blocked.includes(f));
  const fixed=hexes(positive).map(preserveHex).filter((hex,i,list)=>{
    const family=familyOf(hex);
    return !forbidden.has(hex.toLowerCase())&&(!family||allowed.includes(family))&&list.findIndex(h=>h.toLowerCase()===hex.toLowerCase())===i;
  });
  return {allowed,forbidden,exact:fixed[0],fixed,positive,negative};
}

// Middle greys sometimes need near-black or near-white to support body
// text. Use the smallest adjustment that still permits a distinct tint.
function partner(exact:string,onDark:boolean,forbidden:Set<string>,tint:boolean){
  const endpoint=onDark?0:255;
  for(let step=0;step<=48;step++){
    const n=tint?48-step:step;
    const byte=Math.abs(endpoint-n).toString(16).padStart(2,"0");
    const hex="#"+byte.repeat(3);
    if(!forbidden.has(hex)&&exactContrast(exact,hex)>=4.501)return hex.toUpperCase();
  }
}

export function paletteStudies(record:CaseRecord):PaletteStudy[]{
  const {brief,study,choice,typography:type}=record,style=record.source?.styleEvidence;
  if(!record.clientStudy||!choice||!type||choice.index!==type.logo.index||choice.version!==type.logo.version||
     (style&&style.colourLock!=="open"))return [];
  const idea=study?.directions[choice.index],sketch=record.book[choice.index]?.[choice.version];
  if(!study||!idea||!sketch)return [];
  const reference=idea.source?study.sources[idea.source-1]:undefined;
  const {allowed,forbidden,exact,fixed,positive,negative}=preferences([
    ...(style?.colourSignals??[]),sketch.feedback??"",brief.personality,brief.research,
  ],brief.avoid);
  const named=allowed.filter(([pattern])=>pattern.test(positive))
    .sort(([a],[b])=>positive.search(a)-positive.search(b))[0];
  const preferred=exact?familyOf(exact):named;
  const neutral=!allowed.length||/\b(gr[ae]yscale|monochrome|achromatic|neutral only)\b/i.test(positive)
    ||(!preferred&&(/\bgr[ae]y\b/i.test(positive)||(/\bblack\b/i.test(positive)&&/\bwhite\b/i.test(positive))))
    ||/\b(all colou?rs?|chromatic|accents?|saturation)\b/i.test(negative);
  const quiet=neutral||/\b(minimal(ist)?|quiet|restrained|restraint|understated|two colou?rs?)\b/i.test(positive)
    ||/\b(bright|vivid|saturated|loud|busy|colourful|colorful)\b/i.test(negative);
  const expressive=!quiet&&/\b(kinetic|playful|joyful|loud|vivid|bold|energetic|bright|vibrant)\b/i.test(positive);
  const soft=/\b(soft|pastel|gentle|muted|calm|subtle|neutral)\b/i.test(positive);
  const display=lookupCatalogueFont(type.display)?.optical_traits;
  const body=lookupCatalogueFont(type.body)?.optical_traits;
  const optics=type.optics?.sampled?type.optics:undefined;
  const ink=clamp(optics?.ink??.22,0,1),roundness=clamp(optics?.roundness??.5,0,1);
  const span=clamp(optics?.aspect??2,1,6);
  const delicate=display?.contrast==="high"||body?.contrast==="high"||(type.bodyWeight??400)<400;
  const warm=/\b(warm|earthy|welcoming|friendly|handmade|tactile)\b/i.test(positive);
  const cool=/\b(cool|precise|technical|geometric|clean)\b/i.test(positive);
  const fallback=warm?28:cool?211:display?.terminals==="rounded"?17:display?.contrast==="high"?42:175;

  // Keep the cited source attached to its own selected direction. A random
  // rejected sketch or the project's database ID cannot seed a colour.
  const sources=[
    [idea.construction,idea.idea,idea.notes?.origin,idea.process?.source,sketch.feedback],
    [reference?.title,reference?.description],
    (style?.research??[]).filter(cue=>!/^avoid /i.test(cue)),
    [brief.name,brief.meaning,brief.research],
    [...study.findings],
    [brief.business,brief.positioning,brief.use,brief.audience],
  ];
  const matches=sources.map(parts=>{
    const text=parts.join(" ");
    return motifs.filter(([re,h])=>re.test(text)&&allowed.some(f=>f[1]===h));
  });
  const cues=[...new Set([...matches.flatMap(row=>row.slice(0,1)),...matches.flat()])];
  const intensity=clamp((quiet?23:soft?35:expressive?72:56)+Math.round(8*roundness-13*ink)
    +(display?.terminals==="rounded"?5:0)+(body?.terminals==="rounded"?3:0)-(delicate?5:0),12,82);
  const textShare=clamp(Math.round(15+10*ink+span+(type.weight-500)/85+((type.bodyWeight??400)-400)/100),16,30);
  const hueShift=Math.round((roundness-.5)*10+(span-2)*1.4+(warm?-3:cool?3:0));

  const usedPartners=new Set(forbidden);
  return ["light","reverse","tint"].map((mode,i)=>{
    const cue=cues.length?cues[i%cues.length]:undefined;
    const target=preferred?.[1]??cue?.[1]??[fallback,(fallback+150)%360,(fallback+42)%360][i];
    const family=allowed.slice().sort((a,b)=>distance(a[1],target)-distance(b[1],target))[0];
    const hue=(360+(preferred?.[1]??family?.[1]??0)+hueShift+[0,-7,6][i])%360;
    function tone(s:number,l:number,h=hue){
      const colour=mix(h,neutral?0:s,l);
      const actual=familyOf(colour);
      if(!forbidden.has(colour.toLowerCase())&&(!actual||allowed.includes(actual)))return colour;
      // A tonal shift can cross the edge of an excluded hue family.
      for(let step=0;step<100;step++){
        const adjusted=mix(family?.[1]??0,neutral?0:s,l>50?Math.abs(l-step):100-Math.abs(100-l-step));
        if(!forbidden.has(adjusted.toLowerCase()))return adjusted;
      }
      return mix(0,0,l);
    }
    const reverse=mode==="reverse",two=quiet||(!expressive&&mode==="tint");
    let light=tone(intensity*(mode==="tint"?1:.62),[96,95,83][i]+(delicate?1:0));
    let dark=tone(intensity*(reverse ? .92 : .58),[13,17,10][i]-(delicate?3:0));
    // Keep a requested swatch byte for byte. Move the neighbouring colour,
    // never the supplied value, until normal-size text has an AA pairing.
    const onDark=!!exact&&exactContrast(exact,"#000000")>=exactContrast(exact,"#FFFFFF");
    if(exact&&two){if(onDark)light=exact;else dark=exact;}
    if(exact&&Math.max(exactContrast(exact,light),exactContrast(exact,dark))<4.51){
      const opposite=partner(exact,onDark,mode==="tint"?usedPartners:forbidden,mode==="tint");
      if(onDark)dark=opposite??dark;else light=opposite??light;
    }
    if(exact&&two&&i===0)usedPartners.add((onDark?dark:light).toLowerCase());
    let conflict:string|undefined;
    let retained:string[]=[];
    if(fixed.length>1){
      // Try the supplied pair first. A neutral partner may be needed when both
      // pigments are close in value. Every detail must work on a main colour.
      const candidates=[...fixed,light,dark,"#FFFFFF","#000000"].filter(c=>!forbidden.has(c.toLowerCase()));
      const pairs=candidates.flatMap(a=>candidates.filter(b=>exactContrast(a,b)>=4.501).map(b=>[a,b]));
      const pair=pairs.find(([a,b])=>fixed.filter(c=>c!==a&&c!==b).length<=2&&
        fixed.every(c=>Math.max(exactContrast(c,a),exactContrast(c,b))>=4.501));
      if(pair){
        [light,dark]=exactContrast(pair[0],"#000000")>exactContrast(pair[1],"#000000")?pair:[pair[1],pair[0]];
        retained=fixed.filter(c=>c!==light&&c!==dark);
      }else conflict="These colours can’t share a readable palette of up to four swatches. Use your own colours to choose which to keep.";
    }
    const canvas=reverse?dark:light,letter=reverse?light:dark;
    const swatches=[canvas,letter,...retained];
    function extra(value:string){
      const usable=(hex:string)=>Math.max(exactContrast(hex,dark),exactContrast(hex,light))>=4.501;
      const hex=usable(value)?value:tone(intensity,69);
      if(usable(hex)&&!swatches.some(s=>s.toLowerCase()===hex.toLowerCase()))swatches.push(hex);
    }
    if(!two&&fixed.length<2){
      extra(exact??tone(intensity,reverse?69:45));
      if(expressive&&mode==="tint")extra(tone(intensity*.75,34,(hue+145)%360));
    }
    const accentShare=swatches.length>2?(expressive?14:8):0;
    const supportShare=swatches.length>3?6:0;
    const letters=textShare+[0,-2,3][i];
    const shares=[100-letters-accentShare-supportShare,letters,accentShare,supportShare];
    const roles=swatches.map((hex,j)=>{
      const f=familyOf(hex);
      const mid=hex===exact&&Math.max(...hexToRgb(hex))<212&&Math.min(...hexToRgb(hex))>58;
      const name=mid?(f?.[4]??"Stone"):hex===light?(f?.[2]??"Porcelain"):hex===dark?(f?.[3]??"Graphite"):(f?.[4]??"Stone");
      return {role:["canvas","ink","accent","support"][j],name,hex,proportion:shares[j]};
    });
    const [ground,text,accent]=roles;
    const subject=cue&&!neutral&&!preferred?["Think of "+cue[2]+". ","Take the contrast from "+cue[2]+". ",
      "This tint draws on "+cue[2]+". "][i]:i===0&&optics&&span>3.5?
      "The wide lettering needs room on either side. ":i===1&&optics&&ink>.3?
      "The sketch already carries a lot of dark ink. ":i===2&&delicate?"Fine strokes benefit from strong contrast. ":"";
    const rationale=subject+[
      accent?"For "+brief.name+", keep "+ground.name+" across the page and reserve "+(exact??accent.name)+" for a small detail near the headline.":
        "Keep "+ground.proportion+"% of the page open so the shape of "+brief.name+" and the strokes of "+type.display+" carry the design.",
      "Give "+brief.name+" a dark "+ground.name+" background. Set "+type.display+" headlines and "+type.body+" text in "+text.name+".",
      roles[3]?"Give "+brief.name+" a broader field of colour. Use "+(exact??accent.name)+" for emphasis and "+roles[3].name+" to pick out a second detail.":
        accent?"Try a larger area of "+ground.name+" for "+brief.name+". Keep "+(exact??accent.name)+" for small details.":
        "With just two colours, a switch from "+type.display+" to "+type.body+" sets the pace for "+brief.name+". Use scale to mark a new section.",
    ][i];
    const title=[ground.name+" & "+text.name,ground.name+" reverse",ground.name+" wash"][i];
    return {id:mode+"-"+swatches.join("").replace(/#/g,""),title,
      conflict,rationale:fixed.length>1&&!conflict?
        "Set "+type.body+" in "+letter+" on "+canvas+". "+(retained.length?"Keep "+retained.join(" and ")+" for details.":"Use only the supplied pair."):
        rationale,roles,contrast:exactContrast(canvas,letter)};
  }).filter(p=>p.contrast>=4.501&&(!exact||p.roles.some(r=>r.hex===exact)));
}

// A customer can set just the logo colour. Automatic partners may change, but
// no chosen pigment is silently lightened, darkened or replaced to reach AA.
export type CustomColours={base:string; primary:string; secondary:string; accent:string;
  accentMode?:"auto"|"none"; confirmedColours?:string[]};
type CustomResult={palette:PaletteStudy;error?:never;field?:never}|
  {palette?:never;error:string;conflict?:string;field:"primary"|"secondary"|"accent"};

export function customPalette(record:CaseRecord, input:CustomColours):CustomResult {
  // Use a current suggestion, never a client-supplied/stale set of roles.
  const suggested=paletteStudies(record).find(p=>p.id===input.base);
  if(!suggested)return {field:"primary",error:"Return to your current colour suggestions first."};
  function hex(v:string) {
    const digits=v.trim().replace(/^#/,"");
    if(!/^(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(digits))return "";
    return "#"+(digits.length===3?digits.split("").map(c=>c+c).join(""):digits);
  }
  const ink=hex(input.primary),paper=hex(input.secondary),detail=input.accentMode==="none"?"":hex(input.accent);
  const error="Enter a three or six digit hex code, like #2E1F14.";
  if(!ink)return {field:"primary",error};
  if(input.secondary.trim()&&!paper)return {field:"secondary",error};
  if(input.accentMode!=="none"&&input.accent.trim()&&!detail)return {field:"accent",error};
  const distinct=(a:string,b:string)=>a.toUpperCase()!==b.toUpperCase();
  if(detail&&(!distinct(ink,detail)||!distinct(paper,detail)))
    return {field:"accent",error:"Choose a different accent or leave it blank."};
  const readable=(a:string,b:string)=>exactContrast(a,b)>=4.501;
  if(paper&&!readable(ink,paper))
    return {field:"secondary",error:"Try a lighter or darker secondary colour, or leave it blank for a readable pairing."};

  const {brief,choice}=record;
  const {forbidden,allowed,positive}=preferences([...(record.source?.styleEvidence?.colourSignals??[]),
    choice&&record.book[choice.index]?.[choice.version]?.feedback||"",brief.personality,brief.research],brief.avoid);
  const confirmedColours:string[]=[];
  for(const [field,code] of [["primary",ink],["secondary",paper],["accent",detail]] as const){
    if(!code)continue;
    const family=familyOf(code);
    if(!forbidden.has(code.toLowerCase())&&(!family||allowed.includes(family)))continue;
    if(!input.confirmedColours?.includes(code.toUpperCase()))
      return {field,conflict:code.toUpperCase(),error:"You previously ruled out "+code+". Use it for this palette?"};
    confirmedColours.push(code.toUpperCase());
  }
  const suggestedHex=suggested.roles.map(r=>r.hex);
  // Try the suggested paper first. Scan neutrals for difficult midtones.
  const dark=exactContrast(ink,"#000000")>=exactContrast(ink,"#FFFFFF");
  const neutrals=Array.from({length:256},(_,i)=>"#"+(dark?i:255-i).toString(16).padStart(2,"0").repeat(3).toUpperCase());
  const canvas=(paper?[paper]:[...suggestedHex,...neutrals]).find(c=>
    (paper||!forbidden.has(c.toLowerCase())) && readable(c,ink) &&
    (!detail||distinct(c,detail)&&(readable(detail,c)||readable(detail,ink))));
  if(!canvas)return detail?{field:"accent",error:"Try an accent with more contrast or leave it blank."}:
    {field:"secondary",error:"Enter a contrasting secondary colour to match your brief."};
  const accentMode=input.accentMode??(!detail&&/\b(restrained|quiet|minimal|two (?:inks?|colou?rs?)|monochrome)\b/i.test(positive)?"none":"auto");
  const accent=accentMode==="none"?"":detail||[...suggestedHex.slice(2),...suggestedHex.slice(0,2),...neutrals.slice().reverse()].find(c=>
    !forbidden.has(c.toLowerCase())&&distinct(c,canvas)&&distinct(c,ink)&&(readable(c,canvas)||readable(c,ink)));
  const roles=[
    {role:"canvas",name:"Secondary",hex:canvas,proportion:accent?65:75},
    {role:"ink",name:"Primary",hex:ink,proportion:25},
    ...(accent?[{role:"accent",name:"Accent",hex:accent,proportion:10}]:[]),
  ];
  return {palette:{
    id:"custom-"+[input.base,ink,paper||"auto",detail||accentMode,canvas,accent].join("-").toLowerCase(),
    custom:{base:input.base,primary:ink,secondary:paper,accent:detail,accentMode,confirmedColours},
    title:"Your colours",roles,contrast:exactContrast(canvas,ink),
    rationale:"Your primary colour leads on the logo. The secondary colour is the background."+
      (accent?" Use the accent for small details.":""),
  }};
}
