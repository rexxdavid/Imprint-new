// Adaptive publication planning. Media positions are *source* roles in the
// verified commission. No position below is a page number. The same plan is
// produced in the worker and during a disconnected inspection of an archive.
import type {StudioExportInput} from "./studio-export";
import {deliveryCopyIssue} from "./publication";
import {headingRole} from "./studio-type";

export type FrameDirection={
  focusX:number;focusY:number;weight:number;related:number;contrast:number;
};
export type CaseDirection={
  frames:FrameDirection[];
  pace:number;intimacy:number;connections:number[];social:number[];
  anchor?:number[];applications?:(FrameDirection&{anchor:number})[];
};
function requireValid(v:unknown):asserts v{
  if(!v)throw Error("invalid_case_direction");
}
const percent=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=100;
const exact=(v:object,keys:string[])=>v&&typeof v==="object"&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));

// No strings from research, private prompts or computed review scores can
// travel through this channel. Reconstruct a canonical plain object.
export function validateDirection(input:StudioExportInput):CaseDirection|undefined{
  const d=input.direction;
  if(d===undefined)return;
  requireValid(input.publication===2&&exact(d,["frames","pace","intimacy","connections","social",
    ...(d?.anchor===undefined?[]:["anchor"]),...(d?.applications===undefined?[]:["applications"])])&&percent(d.pace)&&percent(d.intimacy));
  const validApp=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<input.applications.length;
  for(const list of [d.connections,d.social]){
    requireValid(Array.isArray(list)&&list.length<=input.applications.length&&new Set(list).size===list.length&&
      Array.from(list).every(validApp));
  }
  const count=input.media.length;
  requireValid(Array.isArray(d.frames)&&d.frames.length===count);
  if(d.anchor!==undefined)requireValid(Array.isArray(d.anchor)&&d.anchor.length===count&&Array.from(d.anchor).every(percent));
  const frames=Array.from(d.frames,f=>{
    requireValid(exact(f,["focusX","focusY","weight","related","contrast"])&&
      [f.focusX,f.focusY,f.weight,f.contrast].every(percent)&&(f.related===-1||validApp(f.related)));
    return {focusX:f.focusX,focusY:f.focusY,weight:f.weight,related:f.related,contrast:f.contrast};
  });
  if(d.applications!==undefined)requireValid(!input.casePhotos&&Array.isArray(d.applications)&&
    d.applications.length===input.applications.length&&Array.from(d.applications).every((f,i)=>
      exact(f,["anchor","weight","contrast","focusX","focusY","related"])&&f.related===i&&
      [f.anchor,f.weight,f.contrast,f.focusX,f.focusY].every(percent)));
  const applications=d.applications?.map(({anchor,weight,contrast,focusX,focusY,related})=>
    ({anchor,weight,contrast,focusX,focusY,related}));
  return {frames,pace:d.pace,intimacy:d.intimacy,connections:[...d.connections],social:[...d.social],
    ...(d.anchor?{anchor:[...d.anchor]}:{}),...(applications?{applications}:{})};
}

const languages=(s:string)=>s.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]+/gu)??[];
const stop=new Set("and the that this these those when where which from they your our with for each have will were are through than there across while here same between".split(" "));
function terms(s:string){
  return new Set(languages(s).filter(w=>w.length>2&&!stop.has(w)).map(w=>w.length>4?w.replace(/s$/u,""):w));
}
const compact=(s:string)=>s.replace(/\s+/gu," ").trim();
const sentences=(s:string)=>Array.from(new Intl.Segmenter("en",{granularity:"sentence"}).segment(s),x=>x.segment.trim()).filter(Boolean);
const shared=(a:Set<string>,b:Set<string>)=>[...a].filter(x=>b.has(x)).length;
export function similarity(a:string,b:string){
  const left=terms(a),right=terms(b);
  return shared(left,right)/Math.max(1,Math.sqrt(left.size*right.size));
}

// Explanations for a reviewer, staging directions and typography instructions
// belong in the work record. No rephrasing or attribution of generated copy.
export function publicLine(line:string){
  const s=compact(line);
  if(!s||s.length>200||deliveryCopyIssue(s)||
    /^(?:\d+\s*[/|]|(?:application|wordmark|colour|typography|core elements|in use|identity|brand identity|the form in use)(?:\s*[/|]|\s*$)|(?:replace|correct|display|add|draw|keep|place|render|generate|frame|crop|use|show|create|set|avoid|enlarge|increase|reduce|remove|ensure|photograph|shoot|check|position)\s)/iu.test(s)||
    /\b(?:larger|smaller|easier to|more legible|legibility|readability|original approved|mockup|proofing|revised|correction|approved design|photo review|test render|layout sketch|text size|font size|reference image|prompt|placeholder)\b/iu.test(s))return "";
  return s;
}

export function typeGroups(input:StudioExportInput){
  const groups=new Map<string,{family:string;bold:boolean;weight?:number}>();
  for(const {family,role,weight} of input.fonts){
    const key=JSON.stringify([family,weight]);
    const bold=headingRole(role)||!!groups.get(key)?.bold;
    groups.set(key,{family,bold,...(weight===undefined?{}:{weight})});
  }
  return [...groups.values()];
}

// Let the reader compare parallel offers in the brand's own words. Only
// emphasise subjects that appear verbatim in a second, approved source.
// Text is split for typesetting only. Even conjunctions stay on the page.
export function parallelOffers(copy:string,story:string){
  const clauses=copy.split(/(?<=[,;.])\s+/u);
  if(clauses.length<2||clauses.length>4)return;
  const evidence=" "+story.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu," ")+" ";
  const subjects=new Set<string>();
  const rows:{label:string;description:string}[]=[];
  for(const clause of clauses){
    const part=/^((?:and |or )?(.{2,32}?)) ((?:for|to|with|at|on|from|in|by) .{3,78})$/iu.exec(clause);
    if(!part)return;
    const key=part[2].toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu," ").trim();
    if(!key||subjects.has(key)||!evidence.includes(" "+key+" "))return;
    subjects.add(key);
    rows.push({label:part[1],description:part[3]});
  }
  return rows;
}

export type Plate={
  aspect:number;energy:number;centreX:number;centreY:number;
  // Small luma sample used to measure repetition and choose negative space.
  luma:number[];
};
export type Scene={
  kind:"cover"|"story"|"application"|"core"|"type"|"colour"|"feature"|"logo"|"media";
  source?:number; // media index, or -(application index+1) for approved artwork
  application?:number; companion?:number; title:string;copy:string;
  start?:number; colours?:number; faces?:number;
  mark?:boolean; close?:boolean; intimate?:boolean;
  comparisons?:{label:string;description:string}[];
  priority:number; strength:number; near?:number;
  // Evidence for testing/critique, never used as customer-facing copy.
  job:"opening"|"origin"|"voice"|"signature"|"material"|"experience"|"use"|"palette"|"resolution"|"continuation";
};
export const viewOf=(x:StudioExportInput,source:number)=>source<0?x.applications[-1-source]:x.media[source];
export type Survey={art:Map<number,Plate>;markAspect:number};
export function repetition(x:Plate,y:Plate){
  const error=x.luma.reduce((s,v,i)=>s+Math.abs(v-y.luma[i]),0)/(255*x.luma.length);
  return Math.max(0,1-error*3.4);
}
const empty={title:"",copy:""};
function lead(text:string){
  const [first,...rest]=sentences(text);
  if(!first||first.length>150)return {title:"",copy:text};
  return {title:first,copy:rest.join(" ")};
}
// Give a brief paragraph its own voice. Keep long passages together and
// never separate a correction, a qualification or a future market from it.
function paragraphs(value:string,split:(s:string)=>string[]){
  return split(value).flatMap(part=>part.split(/\n\s*\n/u).map(compact).filter(Boolean))
    .reduce<string[]>((out,p)=>{
      if(out.length&&out.at(-1)!.length+p.length<200&&out.length>6)out[out.length-1]+="\n\n"+p;
      else out.push(p);
      return out;
    },[]);
}
const clamp=(n:number,lo=0,hi=1)=>Math.max(lo,Math.min(hi,n));

export function planCase(input:StudioExportInput,survey:Survey,split:(s:string)=>string[]){
  const d=validateDirection(input);
  const {applications,casePhotos,story,media,board}=input;
  const {art,markAspect}=survey;
  const pace=(d?.pace??50)/100;
  const intimacy=(d?.intimacy??50)/100;
  const opening=publicLine(board.title);
  const narrative=paragraphs(story,split);
  const start=narrative.shift()!;
  const ending=narrative.length&&narrative.at(-1)!.length<=215&&
    (narrative.length>1||/\b(?:launch|stockists?|later|plan to|next|future|tomorrow|one day)\b/iu.test(narrative.at(-1)!))?
    narrative.pop()!:"";
  const details=split(input.core);
  const main=details.shift()!;
  const pages:Scene[]=[];
  const frame=(n:number)=>n<0?d?.applications?.[-n-1]:d?.frames[n];
  const strength=(n:number)=>clamp(.22+(frame(n)?.weight??50)/220+(frame(n)?.contrast??50)/380+(art.get(n)?.energy??0)*.12);
  const timing=(n:number,t:number)=>{
    const pos=n<0?d?.applications?.[-n-1].anchor:d?.anchor?.[n];
    return pos===undefined?t:t*.25+.75*pos/100;
  };
  const photo=!!casePhotos;
  const primary=media.length?0:-(1+(d?.connections[0]??0));
  const macro=media.length>1?1:undefined;
  const portrait=photo&&media.length>5?5:undefined;
  const action=photo&&media.length>6?6:undefined;
  const subjects=applications.map((a,i)=>({
    i,source:photo?2+i:-1-i,title:publicLine(a.title),context:a.title+" "+a.purpose
  }));
  const context=(index:number)=>subjects[index].context;
  const affinity=(i:number,s:string)=>similarity(context(i),s);
  const material=similarity(main,story);
  const single=sentences(main);
  const offer=narrative.flatMap(p=>p.length<=350?sentences(p):[p]);
  // In a story about a specific use, a second, independent action or
  // constraint can earn its own feature. Match the customer's actual words
  // to the artefact that can demonstrate them.

  const byApp=new Map<number,{at:number;line:string}>();
  let coreLine="",coreAt=0;
  const extras:Scene[]=[];
  // Solve competing claims on an image together. A broad range statement
  // must not steal a photograph needed by a later, more specific sentence.
  // The offer and application set are small. A matching over their
  // bit masks can optimise all assignments, unlike a greedy first match.
  const scores=offer.map(line=>{
    const link=similarity(main,line);
    return [link>.33?link*1.7:0,...subjects.map(a=>{
      const label=similarity(line,a.title);
      const context=publicLine(applications[a.i].purpose);
      const exactTitle=a.title.length>3&&line.toLocaleLowerCase("en").includes(a.title.toLocaleLowerCase("en"));
      return .85*similarity(line,context)+label*.9+(exactTitle?.2:0);
    })];
  });
  const matches=new Map<number,{total:number;assignments:Map<number,number>}>();
  matches.set(0,{total:0,assignments:new Map()});
  for(const [index,row] of scores.entries()){
    for(const [mask,prefix] of [...matches])for(const [slot,score] of row.entries()){
      const bit=1<<slot;
      if((mask&bit)||score<=.12)continue;
      const total=prefix.total+score;
      if((matches.get(mask|bit)?.total??0)<total){
        matches.set(mask|bit,{total,assignments:new Map(prefix.assignments).set(index,slot-1)});
      }
    }
  }
  const {assignments}=[...matches.values()].sort((a,b)=>b.total-a.total)[0];
  let continuation="";
  const flush=(at:number)=>{
    if(continuation)extras.push({job:"voice",kind:"story",...lead(continuation),priority:at,strength:.5});
    continuation="";
  };
  for(const [i,line] of offer.entries()){
    const at=.24+(i+.4)/(offer.length+.6)*.52;
    const key=assignments.get(i);
    if(key===undefined){
      if(continuation.length+line.length>510)flush(at-.001);
      continuation=continuation?continuation+" "+line:line;
    }else{
      flush(at-.001);
      if(key===-1){coreLine=line;coreAt=at;}
      else byApp.set(key,{at,line});
    }
  }
  flush(.76);

  // Context sets the pull, not a generic section heading. The full text
  // remains in reading order including the original founder's attribution.
  const personal=sentences(start).some(s=>/\b(i|my|our|we)\b/iu.test(s));
  const origin=lead(start);
  pages.push({job:"opening",kind:"cover",mark:true,source:primary,
    title:opening,copy:"",priority:-1,strength:1});
  const originAt=personal?.07:.22-.08*intimacy;
  pages.push({job:"origin",kind:"story",...origin,source:portrait,priority:originAt,
    intimate:portrait!==undefined,strength:portrait===undefined?.37:strength(portrait)});
  pages.push(...extras);

  // Route real applications through the story. The distance between similar
  // exposures earns space for a contrasting use. Weight and association help
  // choose which application explains the idea rather than repeating a caption.
  for(const {i,source,title,context:description} of subjects){
    const text=byApp.get(i);
    const rank=d?.connections.indexOf(i)??-1;
    const near=repetition(art.get(primary)!,art.get(source)!);
    const attraction=affinity(i,main)+Math.max(0,rank===-1?0:.3-rank*.09);
    const where=timing(source,clamp(.52+.39*(i+.5)/subjects.length-.22*attraction+.09*near,.2,.93));
    const priority=text?text.at:where;
    const evidence=publicLine(applications[i].purpose);
    const note=evidence&&similarity(description,story+" "+main)<.13&&
      similarity(evidence,title)<.54&&evidence.length<=122?evidence:"";
    const copy=text?.line??note;
    // A substrate name adds nothing where the customer can already see
    // it on the complete photograph. Let it breathe at full scale.
    const standAlone=photo&&!copy&&(!evidence||strength(source)>.77);
    pages.push({job:"use",kind:"application",source,application:i,priority,near,
      title:standAlone||copy&&compact(copy)===title?"":title,copy,
      strength:clamp(strength(source)+(d?.social.includes(i)?.22:0)-near*.35,.3,1)});
  }

  // Don't repeat near-identical statements from an approved brief and an
  // approved story. Keep both in their original sources for the guidelines.
  const coreBody=coreLine?single.filter(s=>similarity(s,coreLine)<.66).join(" "):main;
  const explanation=coreLine?{title:coreLine,copy:coreBody}:lead(coreBody);
  const closest=[...pages].filter(p=>p.application!==undefined).sort((a,b)=>
    affinity(b.application!,main)-affinity(a.application!,main))[0];
  const detailAt=coreAt||timing(1,clamp(closest.priority-.085+material*.16,.18,.68));
  pages.push({job:"material",kind:"core",source:macro,...explanation,priority:detailAt,
    strength:macro===undefined?.5:strength(macro)});
  for(const [i,copy] of details.entries())pages.push({job:"continuation",kind:"core",
    ...lead(copy),priority:detailAt+(i+1)*.001,strength:.45});

  // The human gesture sits next to its closest narrative match. When there
  // is no strong textual link it resolves the most object-heavy section.
  if(action!==undefined){
    const related=frame(action)?.related??-1;
    const focus=pages.find(p=>p.application===related);
    const at=timing(action,focus?focus.priority+.016:.88-.34*intimacy);
    if(focus&&(focus.near??0)>.62&&focus.copy&&focus.title&&
       focus.copy.length<150&&focus.title.length<48&&Math.abs(art.get(focus.source!)!.aspect-1.5)<.12){
      focus.companion=action;
    }else pages.push({job:"experience",kind:"feature",...empty,source:action,
      intimate:true,priority:at,strength:strength(action)});
  }
  for(let i=photo?7:2;i<media.length;i++){
    pages.push({job:"experience",kind:"media",title:"",copy:publicLine(media[i].purpose),
      source:i,strength:strength(i),priority:timing(i,(i+1)/(media.length+1))});
  }

  // A concise palette can live with a signature. Long names, larger ranges
  // and deep marks need independent room, measured from the actual artwork.
  const palette=input.colours;
  const together=palette.length<=3&&markAspect>1.35&&palette.every(c=>c.name.length<=28);
  const markAt=clamp(detailAt-pace*.32+intimacy*.06,.125,.77);
  pages.push({job:"signature",kind:"logo",mark:true,...empty,priority:markAt,
    ...(together?{colours:0}:{}),strength:.62});
  if(!together)for(let i=0;i<palette.length;i+=5)pages.push({job:"palette",kind:"colour",start:i,colours:i,
    ...empty,priority:clamp(detailAt+.13,.22,.82)+i*.001,strength:.43});

  const families=typeGroups(input);
  // A type proof needs real messages at more than one scale. Never put
  // font labels on the founder, a package or an otherwise unrelated page.
  const words=publicLine(board.story);
  const salesLine=media.length?publicLine(media[0].purpose):"";
  const samples=[words,salesLine,...subjects.map(s=>s.title)].filter((s,i,arr)=>s&&arr.indexOf(s)===i);
  if(families.length>1&&samples.length){
    const focus=pages.find(p=>p.job==="voice"&&p.title.length>0&&p.title.length<=125&&p.copy.length<=150);
    for(let i=0;i<families.length;i+=3){
      if(i===0&&focus){
        focus.faces=0;
        if(!focus.copy)focus.copy=samples.find(x=>similarity(focus.title,x)<.25)??"";
        continue;
      }
      const candidates=samples.slice().sort((a,b)=>similarity(a,main)-similarity(b,main));
      const short=candidates.filter(x=>x.length<=40);
      const title=(i===0?opening:short[i%Math.max(1,short.length)])||input.name;
      const copy=candidates.find(x=>x!==title&&x.length>35&&similarity(x,title)<.4)??"";
      const pos=markAt+clamp(.36-pace*.25,.12,.28)+i*.001;
      const comparisons=families.length===2?parallelOffers(copy,story):undefined;
      pages.push({job:"voice",kind:"type",start:i,faces:i,title:comparisons?"":title,copy,comparisons,
        priority:clamp(pos,.16,.82),strength:.4});
    }
  }
  // If an approved touchpoint names the actual launch market, let the
  // location live with that encounter and reserve the close for the idea.
  const market=ending?pages.find(p=>p.application!==undefined&&!p.copy&&
    similarity(applications[p.application].purpose,ending)>.08):undefined;
  if(market){
    const message=lead(ending);
    market.title=message.title;
    market.copy=message.copy;
    market.priority=1.2;
  }
  pages.push({job:"resolution",kind:"logo",mark:true,
    ...(market?{title:opening,copy:""}:lead(ending)),close:true,priority:2,strength:.25});
  // Narrative assignments already occupy ascending positions. Unassigned
  // photographs and identity subjects can interleave without reordering them.
  return pages.sort((a,b)=>a.priority-b.priority);
}
