import {logoInitials, type LogoBrief, type SketchConcept} from "./logo-contract";
import type {LogoCrop} from "./logo-crop";

type Focus={boxes:LogoCrop[];detail:string;confident:boolean};
type Group={start:number;length:number};
const letters=(s:string)=>s.normalize("NFC").match(/[\p{L}\p{N}]\p{M}*/gu)??[];
const key=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toUpperCase();

function innerPair(name:string[],concept:SketchConcept){
  const p=concept.process;
  const text=[concept.construction,p?.application,concept.title,concept.idea,p?.extraction,p?.source].join(". ").normalize("NFC");
  if(!/\b(?:counters?|openings?|apertures?|negative space|(?:enclosed|inside|inner) (?:forms?|spaces?|shapes?))\b/i.test(text))return;
  // Keep the two source shapes independent, even if their names are given
  // in reverse order. Never infer the pair from a title alone.
  const pair=/(?:^|[^\p{L}\p{N}])([\p{L}]\p{M}*)[’”"']?(?:[’']?s?\s+(?:counter|opening))?\s*(?:\band\b|\bwith\b|&|,|\+|\/)\s*(?:the\s+)?(?:(?:counter|opening) (?:in|of) (?:the )?)?(?:lowercase\s+)?[‘“"']?([\p{L}]\p{M}*)(?![\p{L}\p{N}])/giu;
  for(const match of text.matchAll(pair)){
    const first=name.findIndex(c=>key(c)===key(match[1]));
    const second=name.findIndex((c,i)=>i!==first&&key(c)===key(match[2]));
    if(first>=0&&second>=0&&Math.abs(first-second)>1)return [first,second].sort((a,b)=>a-b);
  }
}

// These are hints about the intended construction, never evidence of what
// the renderer actually drew. Only consider sequences present in the name.
function motif(name:string[],concept:SketchConcept){
  const keys=name.map(key);
  const doubles=keys.flatMap((letter,i)=>letter===keys[i+1]?[i]:[]);
  let best={start:0,length:1,score:0,reason:""};
  const consider=(start:number,length:number,score:number,reason:string)=>{
    if(score>best.score)best={start,length,score,reason};
  };
  const p=concept.process;
  for(const line of [concept.construction,p?.application,concept.title,concept.idea,p?.extraction,p?.source]){
    if(!line)continue;
    const text=line.normalize("NFC");
    const twin=/\b(?:double|paired|twin|two|repeated)\s+(?:crests?|arch(?:es)?|curves?|waves?|letters?|strokes?)\b/i.exec(text);
    if(twin&&doubles.length===1)consider(doubles[0],2,2,twin[0].toLowerCase());
    const joint=/(?:join|link|connect|between|merge|ligature|counters? of)\s+(?:the )?([\p{L}])\s+(?:and|to|with)\s+(?:the )?([\p{L}])(?!\p{L})/iu.exec(text);
    if(joint){
      const start=keys.findIndex((c,i)=>c===key(joint[1])&&keys[i+1]===key(joint[2]));
      if(start>=0)consider(start,2,6,/counter/i.test(joint[0])?"counters":"letter junction");
    }
    for(const token of text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)){
      const raw=token[0], sequence=letters(raw).map(key);
      if(!sequence.length||sequence.length>3)continue;
      const left=text.slice(0,token.index),right=text.slice((token.index??0)+raw.length);
      const pair=sequence.length===1&&(/\b(?:double|twin|paired|two|repeated)[\s-]+[‘“"']?$/i.test(left)||/^[’']s\b/.test(right)&&/\bboth\s+$/i.test(left));
      if(pair)sequence.push(sequence[0]);
      const uppercase=raw===raw.toUpperCase()&&raw!==raw.toLowerCase();
      const explicit=/\b(?:letters?|capital|lowercase|uppercase|initial|glyph|the|of)\s+[‘“"']?$/i.test(left)||/^[’']s\b/.test(right)||/[‘“"']$/.test(left);
      const feature=/^[-’'s\s]*(notch|joint|crest|curve|counter|stem|tail|leg|join|bar|bowl|loop|fold|stroke|ligature|arch)\b/i.exec(right);
      if(!explicit&&!pair&&/^[ai]$/i.test(raw))continue;
      if(!pair&&!explicit&&!feature&&(!uppercase||/^(A|I|IN|ON|TO|OF|THE|AND)$/.test(raw)))continue;
      if(sequence.length>1&&!pair&&!uppercase&&!feature&&!/\b(?:letters?|pair)\s+$/i.test(left)&&sequence[0]!==sequence[1])continue;
      const start=keys.findIndex((_,i)=>sequence.every((c,j)=>c===keys[i+j]));
      if(start===-1)continue;
      const score=pair||sequence.length>1?6:feature?5:explicit?4:3;
      const before=/(notch|fold|loop|joint|counter|stroke|tail|crest)\s+(?:in|on|of|at)\s+(?:the )?$/i.exec(left);
      consider(start,sequence.length,score,feature?.[1].toLowerCase()??before?.[1].toLowerCase()??"");
    }
  }
  return best;
}

// All coordinates are in the supplied wordmark crop. A clean projection can
// support a position estimate. It cannot identify a glyph or approve a mark.
export function suggestMarkFocus(data:Uint8ClampedArray,width:number,height:number,brief:LogoBrief,concept:SketchConcept):Focus{
  const unsure=(boxes:LogoCrop[]):Focus=>({boxes,confident:false,detail:"Check the crop. The letter boundaries are unclear. Adjust the frame before tracing."});
  if(!(data instanceof Uint8ClampedArray)||!Number.isInteger(width)||!Number.isInteger(height)||
    Math.min(width,height)<1||Math.max(width,height)>8192||data.length!==width*height*4)return unsure([]);
  const name=letters(brief.name);
  const full={x:0,y:0,width,height};
  if(!name.length||name.length>width)return unsure([full]);
  const ink=new Uint16Array(width),top=new Uint16Array(width).fill(height),bottom=new Uint16Array(width);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=4*(y*width+x);
    // Composite translucent pixels against paper. Ignore isolated pencil dust.
    const value=(data[i]*3+data[i+1]*6+data[i+2])/10;
    if((255-value)*data[i+3]<110*255)continue;
    ink[x]++;
    top[x]=Math.min(top[x],y);
    bottom[x]=y+1;
  }
  type Run={left:number;right:number};
  const runs:Run[]=[];
  const threshold=Math.max(2,Math.round(Math.max(...ink)*.04));
  for(let x=0;x<width;x++){
    if(ink[x]<threshold)continue;
    const run=runs[runs.length-1];
    if(run&&run.right===x)run.right++;
    else runs.push({left:x,right:x+1});
  }
  if(!runs.length)return unsure([full]);
  const left=runs[0].left,right=runs[runs.length-1].right;
  const advance=(right-left)/name.length;
  if(advance<1)return unsure([full]);
  const edges=[left];
  const clean=runs.length===name.length;
  for(let i=1;i<name.length;i++){
    if(clean){
      edges.push(Math.floor((runs[i-1].right+runs[i].left)/2));
      continue;
    }
    // Joined strokes, punctuation or a detached accent may change the run
    // count. Prefer a shallow ink valley near each expected boundary.
    const at=left+advance*i;
    const lo=Math.max(edges[i-1]+1,Math.ceil(at-advance*.46));
    const hi=Math.min(right-(name.length-i),Math.floor(at+advance*.46));
    let cut=lo,best=Infinity;
    for(let x=lo;x<=hi;x++){
      const cost=(ink[x-1]+ink[x])/height+.12*Math.abs(x-at)/advance;
      if(cost<best){cut=x;best=cost;}
    }
    edges.push(cut);
  }
  edges.push(right);
  let confident=clean&&runs.every(r=>r.right-r.left<=advance*1.92)&&
    !/[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(brief.name);
  const groups:Group[]=[];
  const monogram=brief.secondary==="monogram";
  const openings=monogram?undefined:innerPair(name,concept);
  const missing:string[]=[];
  let reason="";
  if(monogram){
    const initials=letters(brief.initials?.trim()||logoInitials(brief.name));
    const words=brief.name.normalize("NFC").match(/[\p{L}\p{N}\p{M}]+/gu)??[];
    let offset=0;
    const starts=words.map(w=>{const i=offset;offset+=letters(w).length;return i;});
    if(!initials.length||initials.length>3)confident=false;
    for(const initial of initials.slice(0,3)){
      const matches=name.flatMap((c,i)=>key(c)===key(initial)&&!groups.some(g=>g.start===i)?[i]:[]);
      const heads=matches.filter(i=>starts.includes(i));
      if(!matches.length){confident=false;missing.push(initial);continue;}
      if(!heads.length&&matches.length>1)confident=false;
      groups.push({start:heads[0]??matches[0],length:1});
    }
    reason="the requested initials";
  }else if(openings){
    for(const start of openings)groups.push({start,length:1});
    reason="the inner openings described in the design notes";
  }else{
    const proposal=motif(name,concept);
    if(proposal.score<3)confident=false;
    groups.push(proposal);
    reason=proposal.reason?"the "+proposal.reason+" in the design notes":proposal.score?"the lettering in the design notes":"the opening letter";
  }
  if(!groups.length)return {boxes:[full],confident:false,detail:"The requested initials don’t match the name. Check the letters before tracing."};
  const boxes=groups.map(({start,length})=>{
    const from=edges[start],to=edges[start+length];
    let x=to,end=from,y=height,base=0;
    for(let col=from;col<to;col++){
      if(ink[col]<threshold)continue;
      x=Math.min(x,col);end=col+1;
      y=Math.min(y,top[col]);base=Math.max(base,bottom[col]);
    }
    if(end<=x){confident=false;return {x:from,y:0,width:to-from,height};}
    if(base-y<height*.18||base-y===height&&end-x===width)confident=false;
    const pad=Math.max(1,Math.round((base-y)*.035));
    x=Math.max(start===0?0:from,x-pad);y=Math.max(0,y-pad);
    return {x,y,width:Math.min(start+length===name.length?width:to,end+pad)-x,height:Math.min(height,base+pad)-y};
  });
  const label=groups.map(({start,length})=>name.slice(start,start+length).join("")).join(" + ");
  const detail=missing.length?
    "Only "+label+" matched the name. Check "+missing.join(" + ")+" before tracing.":confident?
    "Suggested "+label+" for "+reason+". Check the edges before tracing.":
    "Start near "+label+". "+(monogram?"Check the initials and their positions. ":openings?"Check the inner openings. ":"")+"Adjust the frame to the lettering before tracing.";
  return {boxes,detail,confident};
}
