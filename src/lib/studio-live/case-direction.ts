// Reduce the director's private evidence to layout decisions. Source words,
// citations and assessments never enter a JPEG, the manifest or the reading UI.
import {coreForRun,type Project,type RunData} from "./project";
import {similarity,type CaseDirection} from "./case-sequence";

const percent=(n:number)=>Math.max(0,Math.min(100,Math.round(n)));
const matches=(s:string,re:RegExp)=>new Set(s.toLowerCase().match(re)).size;
const socialWork=(title:string,purpose:string)=>
  /\b(?:social (?:campaign|posts?|media|profile)|instagram (?:posts?|profile|campaign|feed)|feed posts?)\b/i.test(title+" "+purpose);

// Estimate points of interest only for existing shoots whose receipts predate
// focal coordinates. A full application never uses this hint to crop artwork.
function focus(composition:string,low:RegExp,high:RegExp){
  return 50+16*(Number(high.test(composition))-Number(low.test(composition)));
}
export function bookDirection(project:Project,data:RunData):CaseDirection{
  const {edition,state,features}=data;
  const board=state?.boards.find(b=>b.id===state.selectedBoardId);
  if(!state?.applications||!state.plan||!board||!edition||edition.boardDigest!==board.asset.digest||
     edition.approvalRevision!==state.approvalRevision)throw Error("stale_case_direction");
  const {applicationOrder,mediaOrder,editorial,storyboard}=edition;
  const apps=applicationOrder.map(i=>state.applications![i]);
  if(apps.length!==state.applications.length||apps.some(a=>!a)||new Set(applicationOrder).size!==apps.length)
    throw Error("invalid_case_sequence");
  const core=coreForRun(project,data.coreLead,data.developedCore);
  const idea=[core,board.story].join(" ");
  const story=data.reviewedStory??edition.story;
  const occasion=[board.title,board.story,board.feeling,story].join(" ");
  const evidence=editorial?.shots.map(s=>editorial.benchmarks[s.benchmark].lesson)??[];
  // For a pre-storyboard edition use the actual reading cadence, the founder's
  // point of view and the attention demands of the linked references. None of
  // these rules selects a category, page count or sequence.
  const sentences=Array.from(new Intl.Segmenter("en",{granularity:"sentence"}).segment(occasion));
  const averageLength=Array.from(occasion).length/Math.max(1,sentences.length);
  const urgency=matches(occasion+" "+evidence.join(" "),/\b(?:urgent|before|fast|speed|rush|seconds?|quick\w*|instant\w*|deadline|hurry|motion|commut\w*)\b/gu);
  const pause=matches(occasion,/\b(?:gentle|slow\w*|quiet\w*|still|ritual|rest|calm\w*|reflection|tradition|leisure|together)\b/gu);
  const memory=matches(story,/\b(?:i|my|our|remember\w*|childhood|grew|family|home|care|feel\w*|love\w*)\b/gu);
  const pace=storyboard?.pace??percent(50+(48-averageLength)*.3+8*(urgency-pause));
  const intimacy=storyboard?.intimacy??percent(18+memory*8+pause*6+(features?.photos.length?10:0));
  const social=apps.flatMap((a,i)=>socialWork(a.title,a.purpose)?[i]:[]);
  const connections=apps.map((app,i)=>{
    const original=applicationOrder[i];
    const beat=storyboard?.beats.find(b=>b.asset==="application"&&b.index===original);
    const shot=editorial?.shots.find(s=>s.role==="application"&&s.application===original);
    const affinity=similarity(core,app.title+" "+app.purpose)+similarity(idea,shot?.composition??"");
    const proof=shot?similarity(core,editorial!.benchmarks[shot.benchmark].lesson):0;
    return {i,score:beat?(beat.core?1+beat.weight/100+affinity:0):affinity+proof};
  }).filter(c=>c.score>0).sort((x,y)=>y.score-x.score).map(c=>c.i);

  const anchor:number[]=[];
  const frames=mediaOrder.map(index=>{
    const shot=editorial?.shots[index]??edition.shoot?.shots.find(s=>s.index===index);
    const entry=state.plan!.media[index];
    const existing=entry?.existing;
    const related=shot?applicationOrder.indexOf(shot.application):
      existing?apps.findIndex(a=>a.asset.digest===existing.digest):-1;
    const editorialShot=editorial?.shots[index];
    const application=editorialShot?.role==="application";
    const beat=storyboard?.beats.find(b=>application?b.asset==="application"&&b.index===shot!.application:
      b.asset==="visual"&&b.index===index);
    if(beat){
      anchor.push(beat.anchor);
      return {related,weight:beat.weight,contrast:beat.contrast,focusX:beat.focusX,focusY:beat.focusY};
    }
    if(storyboard)throw Error("missing_storyboard_beat");

    const intent=shot?.composition??entry?.purpose??"";
    const lesson=evidence[index]??"";
    const purpose=editorialShot?.purpose??entry?.purpose??"";
    const prominence=similarity(idea,purpose)+similarity(intent,lesson);
    const customer=similarity(story,purpose);
    const labels=editorialShot?.lettering.length??0;
    const offer=editorialShot?.shown.length??Number(!!shot);
    const weight=percent(36+28*prominence+26*customer+Math.min(18,labels*3)+7*offer);
    const strength=matches(intent+" "+lesson,/\b(?:contrast|bold|sharp|tight\w*|macro|dramatic|clean|isolate|clear\w*|quick\w*|obvious)\b/gu);
    const softness=matches(intent+" "+lesson,/\b(?:soft\w*|calm|subtle|gentle|lightly|quiet\w*|pale|faint\w*|muted)\b/gu);
    return {related,weight,contrast:percent(42+.15*pace+10*(strength-softness)),
      focusX:focus(intent,/\bleft\b/i,/\bright\b/i),
      focusY:focus(intent,/\b(?:top|upper)\b/i,/\b(?:bottom|lower)\b/i)};
  });
  // The portrait belongs with the founder. Pair a sensory detail with the
  // use that best supports the audience's need. No match is a valid result.
  const selection=project.shared?.naming?.selection??[];
  const audience=project.shared?.provenance?.filter((f,i)=>f.field==="audience"&&selection.includes(i))
    .map(f=>f.value).join(" ")??"";
  const action=Array.from(new Intl.Segmenter("en",{granularity:"sentence"}).segment(story),s=>s.segment)
    .map(line=>({line,fit:similarity(audience,line)})).sort((a,b)=>b.fit-a.fit)[0];
  const match=action?.fit?apps.map((app,i)=>({i,fit:similarity(action.line,app.purpose+" "+app.title)+
    similarity(action.line,app.title)})).sort((a,b)=>b.fit-a.fit)[0]:undefined;
  const use=storyboard?applicationOrder.indexOf(storyboard.experience):match&&match.fit>.12?match.i:-1;
  for(const [i] of (features?.photos??[]).entries()){
    frames.push({related:i?use:-1,focusX:50,focusY:50,
      weight:percent(35+(i?pace:intimacy)*.6),contrast:percent(35+(i?intimacy:pace)*.55)});
    if(storyboard){
      const moment=storyboard.beats.find(b=>b.asset==="application"&&b.index===storyboard.experience);
      anchor.push(percent(i?(moment?.anchor??(80-pace*.4))+5:36-intimacy*.3));
    }
  }
  // Non-photographic applications also carry the director's priorities,
  // even if the book needs no supplemental visuals at all.
  const applications=storyboard&&!editorial?applicationOrder.map((index,related)=>{
    const beat=storyboard.beats.find(b=>b.asset==="application"&&b.index===index);
    if(!beat)throw Error("missing_storyboard_beat");
    const {anchor,weight,contrast,focusX,focusY}=beat;
    return {anchor,weight,contrast,focusX,focusY,related};
  }):undefined;
  return {frames,pace,intimacy,connections,social,...(storyboard?{anchor}:{}),...(applications?{applications}:{})};
}
