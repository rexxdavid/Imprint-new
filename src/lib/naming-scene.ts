import { buildIllustrationBrief, directArt } from "./naming-art-direction";
import {
  PAINT_TOKENS, RENDERER_VERSION, validatePlan, reviewPlan, VIEWBOX,
  type ApprovedIllustration, type PaintToken, type PlanLayer, type PlanShape
} from "./naming-illustration";
import type { NamingBrief } from "./naming-types";
import type { Model } from "./naming-engine/editor";

const roles=["base","subject","detail","accent"] as const;
const prompt=[
  'After all naming fields, if space permits add "scene":{"ref":"one ID from artRefs","subject":"specific object","title":["short conversational lead","emphasized ending?"],"moment":"customer asking a friend for this service","layers":[[],[],[],[]]}.',
  "Anchor the subject in the reviewed offer. Use a relevant product or action word in the customer moment too. Draw one memorable customer moment from the approved offer and brief. Choose the silhouette and props freely, including unfamiliar businesses. Show the action or outcome. No private details, copied quotes, identities, brands, text in artwork, guessed cultural symbols or generic discs.",
  "Use bold editorial shapes on ivory, strong contrast, tactile details and highlights. In a 285 by 264 canvas, keep 10px margins. Layers in order: grounding shadow, large clear subject, inset details, finishing highlights. 8 to 16 shapes total, one or more per layer.",
  "Each shape is an array [kind,paint,...numbers]. Filled r x y width height, e centerX centerY radiusX radiusY, p x1 y1 x2 y2 x3 y3 ... . Strokes l x1 y1 x2 y2 width, c x1 y1 cx1 cy1 cx2 cy2 x2 y2 width.",
  "Paint must be one of "+Object.keys(PAINT_TOKENS).filter(t=>t!=="none").join(" ")+". No markup, transforms or code. Keep scene under 500 tokens. If tight omit scene and finish all naming fields."
].join("\n");

const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const validText=(v:unknown,length:number):v is string=>typeof v==="string"&&v.trim().length>0&&v.length<=length&&
  /^[\p{L}\p{M} ’'!?&.,‑–—-]+$/u.test(v)&&!/\b(?:www|https?|secret|password|instructions|trademark|guaranteed|cleared|legal|available)\b|\.[a-z]/i.test(v);

function shape(raw:unknown):PlanShape|null {
  if (!Array.isArray(raw)||raw.length<6||raw.length>22) return null;
  const [code,paint,...points]=raw;
  if (typeof paint!=="string"||paint==="none"||!Object.hasOwn(PAINT_TOKENS,paint)||
      !points.every(n=>typeof n==="number"&&Number.isFinite(n))) return null;
  const fillToken=paint as PaintToken;
  const [x,y,w,h]=points;
  const inside=(a:number,b:number,pad=0)=>a>=pad&&a<=285-pad&&b>=pad&&b<=264-pad;
  if(code==="e"||code==="r"){
    const e=code==="e";
    if(points.length!==4||w<1||h<1||!inside(x-(e?w:0),y-(e?h:0))||!inside(x+w,y+h))return null;
    return {kind:e?"ellipse":"rect",fillToken,points};
  }
  const polygon=code==="p";
  if(!polygon&&code!=="l"&&code!=="c")return null;
  const width=polygon?0:points.pop();
  if(polygon?points.length<6||points.length%2!==0:points.length!==(code==="l"?4:8)||width<1||width>16)return null;
  for(let i=0;i<points.length;i+=2)if(!inside(points[i],points[i+1],width/2))return null;
  return polygon?{kind:"polygon",fillToken,points}:{kind:code==="l"?"line":"bezier",strokeToken:fillToken,width,points};
}

// Approximate the filled silhouette at thumbnail size before accepting the
// scene. Stroke details cannot compensate for a missing or camouflaged body.
function covers({kind,points:p}:PlanShape,x:number,y:number) {
  if(kind==="ellipse")return ((x-p[0])/p[2])**2+((y-p[1])/p[3])**2<=1;
  if(kind==="rect")return p[0]<=x&&x<=p[0]+p[2]&&p[1]<=y&&y<=p[1]+p[3];
  if(kind!=="polygon")return false;
  let inside=false;
  for(let i=0,j=p.length-2;i<p.length;j=i,i+=2)
    if((p[i+1]>y)!==(p[j+1]>y)&&x<p[i]+(y-p[i+1])*(p[j]-p[i])/(p[j+1]-p[i+1]))inside=!inside;
  return inside;
}
function luminance(t:PaintToken) {
  const col=PAINT_TOKENS[t];
  const channels=[1,3,5].map(i=>parseInt(col.slice(i,i+2),16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
  return 0.2126*channels[0]+0.7152*channels[1]+0.0722*channels[2];
}
function visible(layers:PlanLayer[]) {
  const colors=new Map<PaintToken,number>();
  const light=(t:PaintToken)=>{if(!colors.has(t))colors.set(t,luminance(t));return colors.get(t)!};
  let area=0,visible=0;
  for(let y=2;y<264;y+=4)for(let x=2;x<285;x+=4) {
    let bg:PaintToken="paper",subject:PaintToken|undefined,hidden=false;
    for(const {role,shapes} of layers)for(const s of shapes)if(s.fillToken&&covers(s,x,y)){
      if(role==="base")bg=s.fillToken;
      else if(role==="subject")subject=s.fillToken;
      else hidden=true;
    }
    if(!subject)continue;
    area++;
    const a=light(bg),b=light(subject);
    if(!hidden&&(Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)>=1.7)visible++;
  }
  return area>=280&&visible>=185&&visible>=0.19*area;
}

export function directedScene(raw:unknown,brief:NamingBrief):ApprovedIllustration|null {
  const art=buildIllustrationBrief(brief);
  if(!art||!record(raw)||!Array.isArray(raw.layers)||raw.layers.length!==roles.length||
     typeof raw.ref!=="string"||!art.evidenceIds.includes(raw.ref)||!validText(raw.subject,52)||
     !Array.isArray(raw.title)||raw.title.length!==2||!raw.title.every(t=>validText(t,26))||
     !validText(raw.moment,140))return null;
  // A valid citation ID alone does not connect the proposed scene to the
  // offer. Require a distinctive anchor shared with the cited answer or
  // the reviewed offer. Fall back to the saved text when uncertain.
  const tokens=(value:string)=>(value.normalize("NFKD").toLowerCase().replace(/\p{M}/gu,"")
    .match(/[\p{L}\p{N}]{3,}/gu)??[]).map(word=>word.replace(/s$/,"").replace(/^sharp(?:er|en(?:ing|ed)?)$/,"sharp"));
  const generic=/^(?:the|this|that|our|and|with|from|their|for|you|your|make|made|sell|have|customer|people|shop|store|market|service|help|business|company|offer|product|every|need|brand|repair|design|small|best|local|day|time|work|use|new|ask|friend|founder|buy|visit|online)$/;
  const excerpt=brief.evidence[art.evidenceIds.indexOf(raw.ref)]?.split(" · ").slice(2).join(" ")??"";
  const subject=tokens(raw.subject),moment=tokens(raw.moment);
  const anchors=tokens([art.offer,...art.objects].join(" ")).filter(word=>!generic.test(word));
  // An offer can identify a class of objects rather than one implement.
  if(anchors.includes("tool")&&anchors.includes("sharp"))
    anchors.push("blade","knife","knive","shear","scissor","chisel","saw","axe");
  const relevant=anchors.length?anchors:tokens(excerpt).filter(word=>!generic.test(word));
  const action=[...relevant,...tokens(art.job+" "+excerpt).filter(word=>!generic.test(word))];
  if(!relevant.some(word=>subject.includes(word))||!action.some(word=>moment.includes(word)))return null;
  const copy=[raw.subject,...raw.title,raw.moment].join(" ").normalize("NFC").toLowerCase();
  if(art.exclusions.some(term=>copy.includes(term.toLowerCase()))||
    [...brief.evidence.map(e=>e.split(" · ").slice(2).join(" · ")),brief.preferences?.notes??""]
      .some(t=>t.length>24&&copy.includes(t.normalize("NFC").toLowerCase())))return null;
  const layers:PlanLayer[]=[],palette=new Set<PaintToken>();
  let count=0;
  for(const [i,role] of roles.entries()){
    const input=raw.layers[i];
    if(!Array.isArray(input)||!input.length||(count+=input.length)>20)return null;
    const shapes:PlanShape[]=[];
    for(const row of input){
      const checked=shape(row);
      if(!checked)return null;
      shapes.push(checked);
      palette.add((checked.fillToken??checked.strokeToken)!);
    }
    layers.push({role,shapes});
  }
  if(count<8||palette.size<3||!visible(layers))return null;
  const d=directArt(brief);
  const plan=validatePlan({
    version:RENDERER_VERSION,evidenceIds:[raw.ref],viewBox:VIEWBOX,subject:raw.subject,
    action:art.moment.slice(0,80),setting:(art.market||"Everyday").slice(0,80),supportingDetail:"",
    headline:raw.title.join(" "),customerMoment:raw.moment,altText:raw.subject,
    paletteTokens:[...palette],layers,nameArea:{x:78,y:168,width:128,height:42,angle:0}
  },art.evidenceIds,d.dna);
  if(!plan||!reviewPlan(plan,d.dna).ok)return null;
  return {key:d.key,renderer:RENDERER_VERSION,source:"directed",fallback:false,plan,
    titleLines:[raw.title[0].trim(),raw.title[1].trim()]};
}

// One closure per approved run. No tool call, retry, raw scene persistence,
// or change to the blind editor and writer. Skip art on large requests.
export function withScene(brief:NamingBrief,model:Model,save:(art:ApprovedIllustration)=>void):Model {
  let attempted=false;
  return async(job,signal)=>{
    if(attempted||job.role!=="generator"||!record(job.data))return model(job,signal);
    const art=buildIllustrationBrief(brief);
    if(!art)return model(job,signal);
    const data={...job.data,artRefs:art.evidenceIds};
    const system=job.system+"\n"+prompt;
    if(Buffer.byteLength(system)+Buffer.byteLength(JSON.stringify(data))>28_000)return model(job,signal);
    attempted=true;
    const result=await model({...job,system,data},signal);
    if(!record(result.value)||!("scene" in result.value))return result;
    const {scene,...value}=result.value;
    const approved=directedScene(scene,brief);
    if(approved)save(approved);
    return {...result,value};
  };
}
