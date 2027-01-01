// An editor chooses placements, not a template. Tokens refer to already
// validated manuscript/identity content; the model cannot author file paths,
// font files, logo geometry or extra customer copy through this interface.
export type LayoutBox={x:number;y:number;width:number;height:number};
export type LayoutText=LayoutBox&{type:"text";source:string;font:number;size:number;lineHeight:number;colour:number;align:"left"|"center"|"right"};
export type LayoutImage=LayoutBox&{type:"image";source:string;fit:"contain"|"cover";focusX:number;focusY:number;
  wordmarkRole?:"official"|"graphic"|"none";opacity?:number};
export type LayoutField=LayoutBox&{type:"field";colour:number};
export type LayoutNode=LayoutText|LayoutImage|LayoutField;
export type LayoutPage={
  kind:"cover"|"story"|"logo"|"colour"|"type"|"core"|"application"|"media"|"feature";
  title:string;background:number;subject:string;full:boolean;nodes:LayoutNode[];
};
export type PublicationLayout={version:1;pages:LayoutPage[]};
const strict=(properties:Record<string,unknown>)=>({type:"object",additionalProperties:false,required:Object.keys(properties),properties});
const integer=(minimum:number,maximum:number)=>({type:"integer",minimum,maximum});
const source={type:"string",maxLength:80};
const box={x:integer(-250,1250),y:integer(-250,1250),width:integer(1,2000),height:integer(1,2000)};
const imageBox={x:integer(-4000,4000),y:integer(-4000,4000),width:integer(1,4000),height:integer(1,4000)};
const kinds=["cover","story","logo","colour","type","core","application","media","feature"] as const;
export const publicationLayoutSchema=strict({version:{type:"integer",enum:[1]},pages:{
  type:"array",minItems:3,maxItems:24,items:strict({kind:{type:"string",enum:kinds},title:source,
    background:integer(0,15),subject:source,full:{type:"boolean"},nodes:{type:"array",minItems:1,maxItems:32,items:{anyOf:[
      strict({type:{type:"string",enum:["text"]},...box,source,font:integer(0,7),size:integer(5,250),lineHeight:integer(5,400),
        colour:integer(0,15),align:{type:"string",enum:["left","center","right"]}}),
      strict({type:{type:"string",enum:["image"]},...imageBox,source,fit:{type:"string",enum:["contain","cover"]},
        focusX:integer(0,1000),focusY:integer(0,1000),wordmarkRole:{type:"string",enum:["official","graphic","none"]},opacity:integer(0,1000)}),
      strict({type:{type:"string",enum:["field"]},...box,colour:integer(0,15)})
    ]}}})
}});
export const publicationLayoutBrief=[
  "For design.version 2, author layout as positioned layers, not a named template. Each page is a 1000 by 1000 proportional canvas; x/width use page width and y/height use page height. Text size and lineHeight use thousandths of page WIDTH. Preserve intentional line breaks already in the manuscript. Reserve enough height for measured text; never rely on automatic shrinking.",
  "Invent the reading sequence from this brand and chosen moodboard. Use overlap, open space, full-bleed encounters, material details, large type or multiple unequal images where the idea calls for them. A palette field is a flat use of an approved colour, not permission for new ornaments. Do not repeat a two-panel geometry throughout. Every page must add understanding or a new encounter. No quota beyond the material earning its space.",
  "Only reference exact source tokens: headline, close, name, story, core; essay-N-title, essay-N-body, essay-N-detail-M (N/M zero-based); specimen-N; font-N-family or font-N-role; colour-N-name, colour-N-value or colour-N-role; application-N-title or application-N-purpose (N is the original approved application index). Do not type a new caption into source. Use each required essay's title or body somewhere, but omit unnecessary commentary and labels. A title can do its job within a larger image-led composition.",
  "For images use master, board, application-N (original approved application index), visual-N (position in the final mediaOrder), or mark only when a separate approved mark is supplied. The board is direction evidence, never a substitute for applications. Give every master/mark placement a wordmarkRole: official for a master showcase, sign-off, closing or lockup; graphic for expressive uses of its exact approved artwork. Include at least one complete official primary master in the case. Official placements use fit contain and stay uncropped, fully inside the page and clear of covering artwork. Graphic placements may crop, bleed, overlap, scale uniformly, tone or be partly hidden; fit contain or cover is available. Never redraw or stretch either role. Use wordmarkRole none for other images. Opacity is 0–1000 and must be 1000 except for a graphic master/mark. FocusX/Y are 0–1000. Show every approved application complete at least once using its approved photo when one is commissioned; declare that image as page subject with full true and a contained uncropped placement. Subject is empty for a type-only page. Do not treat a graphic logo crop as the official master or an incidental photograph crop as complete proof.",
  "Use font and colour as zero-based indices into the approved arrays. Make the actual typefaces and palette visible in the work; technical names/codes are optional only where they explain a system decision. Typography and colour need not share a page. Keep the original wordmark independently placed, including every accent and proportion. Never redraw it as text.",
  "Page title is a text source token actually visible on that page, or empty. kind describes the main job for reading/review; it does not choose geometry. Social is an approved application where relevant; decide its number of examples and composition from the available approved work. Never mandate a triptych, phone, profile strip, circles or equal cards.",
  "Connect adjacent pages through the approved identity and direction while varying hierarchy and scale. The ending should resolve the opening without repeating the same shot. Judge the sequence with logos mentally covered. Never copy the composition of a calibration brand."
].join(" ");

function check(v:unknown):asserts v{if(!v)throw Error("invalid_publication_layout");}
function exact(v:unknown,keys:string[]):v is Record<string,unknown>{return !!v&&typeof v==="object"&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));}
function n(v:unknown,min:number,max:number){check(typeof v==="number"&&Number.isInteger(v)&&v>=min&&v<=max);return v;}
function token(v:unknown,empty=false){check(typeof v==="string"&&v.length<=80&&(empty&&v===""||/^[a-z][a-z0-9-]*$/.test(v)));return v;}
export function readPublicationLayout(value:unknown):PublicationLayout{
  check(exact(value,["version","pages"])&&value.version===1&&Array.isArray(value.pages)&&value.pages.length>=3&&value.pages.length<=24);
  let count=0;
  const pages=value.pages.map((p):LayoutPage=>{
    check(exact(p,["kind","title","background","subject","full","nodes"])&&kinds.includes(p.kind as LayoutPage["kind"])&&
      typeof p.full==="boolean"&&Array.isArray(p.nodes)&&p.nodes.length>0&&p.nodes.length<=32);
    const title=token(p.title,true),subject=token(p.subject,true);
    check(!p.full||!!subject);
    const nodes=p.nodes.map((v):LayoutNode=>{
      check(++count<=500&&v&&typeof v==="object");const a=v as Record<string,unknown>;
      const b=a.type==="image"?{x:n(a.x,-4000,4000),y:n(a.y,-4000,4000),width:n(a.width,1,4000),height:n(a.height,1,4000)}:
        {x:n(a.x,-250,1250),y:n(a.y,-250,1250),width:n(a.width,1,2000),height:n(a.height,1,2000)};
      if(a.type==="text"){
        check(exact(a,["type","x","y","width","height","source","font","size","lineHeight","colour","align"])&&
          ["left","center","right"].includes(a.align as string)&&b.x>=0&&b.y>=0&&b.x+b.width<=1000&&b.y+b.height<=1000);
        const size=n(a.size,5,250),lineHeight=n(a.lineHeight,5,400);check(lineHeight>=size*.75&&lineHeight<=size*4);
        return {type:"text",...b,source:token(a.source),font:n(a.font,0,7),size,lineHeight,colour:n(a.colour,0,15),align:a.align as LayoutText["align"]};
      }
      if(a.type==="image"){
        check(exact(a,["type","x","y","width","height","source","fit","focusX","focusY",...("wordmarkRole" in a?["wordmarkRole"]:[]),...("opacity" in a?["opacity"]:[])])&&(a.fit==="contain"||a.fit==="cover"));
        const source=token(a.source),wordmark=source==="master"||source==="mark";
        if(a.wordmarkRole!==undefined)check(wordmark?a.wordmarkRole==="official"||a.wordmarkRole==="graphic":a.wordmarkRole==="none");
        const role=wordmark?(a.wordmarkRole??"official"):"none";
        if(wordmark&&role==="official")check(a.fit==="contain");
        if(a.opacity!==undefined){n(a.opacity,0,1000);check(role==="graphic"||a.opacity===1000);}
        return {type:"image",...b,source,fit:a.fit,focusX:n(a.focusX,0,1000),focusY:n(a.focusY,0,1000),
          ...(a.wordmarkRole===undefined?{}:{wordmarkRole:a.wordmarkRole as LayoutImage["wordmarkRole"]}),
          ...(a.opacity===undefined?{}:{opacity:a.opacity as number})};
      }
      check(a.type==="field"&&exact(a,["type","x","y","width","height","colour"]));
      return {type:"field",...b,colour:n(a.colour,0,15)};
    });
    if(title)check(nodes.some(a=>a.type==="text"&&a.source===title));
    if(subject)check(nodes.some(a=>a.type==="image"&&a.source===subject));
    if(p.full)check(nodes.some(a=>a.type==="image"&&a.source===subject&&a.fit==="contain"&&a.wordmarkRole!=="graphic"&&
      a.x>=0&&a.y>=0&&a.x+a.width<=1000&&a.y+a.height<=1000));
    return {kind:p.kind as LayoutPage["kind"],title,background:n(p.background,0,15),subject,full:p.full,nodes};
  });
  return {version:1,pages};
}

// Validate references before any optional photograph is commissioned, not
// only after provider work has already been paid for.
export function checkLayoutSources(notes:{layout?:PublicationLayout;essays:{title:string;body:string;details:string[]}[];art?:{specimen:string[]}},
  applications:number[],visualCount:number,fontCount:number,colourCount:number,markAvailable=false){
  check(notes.layout&&Number.isSafeInteger(visualCount)&&visualCount>=0&&visualCount<=32);
  const text=new Set(["name","headline","close","story","core"]);
  notes.essays.forEach((e,i)=>{text.add(`essay-${i}-title`);text.add(`essay-${i}-body`);e.details.forEach((_,j)=>text.add(`essay-${i}-detail-${j}`));});
  notes.art?.specimen.forEach((_,i)=>text.add(`specimen-${i}`));
  for(let i=0;i<fontCount;i++){text.add(`font-${i}-family`);text.add(`font-${i}-role`);}
  for(let i=0;i<colourCount;i++){text.add(`colour-${i}-name`);text.add(`colour-${i}-role`);text.add(`colour-${i}-value`);}
  for(const i of applications){text.add(`application-${i}-title`);text.add(`application-${i}-purpose`);}
  const images=new Set(["master","board",...(markAvailable?["mark"]:[]),...applications.map(i=>`application-${i}`),...Array.from({length:visualCount},(_,i)=>`visual-${i}`)]);
  check(notes.layout.pages.some(page=>page.nodes.some(node=>node.type==="image"&&node.source==="master"&&node.wordmarkRole!=="graphic")));
  for(const page of notes.layout.pages){
    check(page.background<colourCount&&(!page.title||text.has(page.title))&&(!page.subject||images.has(page.subject)));
    for(const node of page.nodes){
      if(node.type==="text")check(text.has(node.source)&&node.font<fontCount&&node.colour<colourCount);
      else if(node.type==="field")check(node.colour<colourCount);
      else check(images.has(node.source));
    }
  }
}
