// Match recognizable production phrases, not ordinary brand vocabulary.
// Ambiguous, imperative and poetic copy remains available to the designer.
// Runtime context comes from approved brand information, never page text.
export type PublicationCopyContext={brandName?:string;category?:string;brief?:string;
  purpose?:"case-study"|"brand-guidelines"|"font-proof"};
export type PublicationCopyLocation={pageId?:string;layerId?:string;source?:string};
export class PublicationCopyRejected extends Error {
  readonly code="publication_copy_rejected";
  readonly returnTo="planner";
  constructor(readonly reason:string,readonly location:PublicationCopyLocation={}){
    super("publication_copy_rejected");this.name="PublicationCopyRejected";
  }
}
const normalized=(value:string)=>value.normalize("NFKC").replace(/\p{Cf}/gu,"");
const plain=(value:string)=>normalized(value).replace(/[^\p{L}\p{N}/.]+/gu," ").replace(/\s+/gu," ").trim();
const syntax=(value:string)=>normalized(value).replace(/\*{1,2}/g,"")
  .replace(/(?<![\p{L}\p{N}])_{1,2}|_{1,2}(?![\p{L}\p{N}])/gu,"")
  .replace(/(^|[.!?\r\n])\s*["'“‘]\s*/gu,"$1").replace(/["'”’]\s*$/u,"");
const boundary=String.raw`(?:^|[.!?\r\n;:])\s*(?:(?:[-*•]|\d+[.)])\s*)?(?:please(?:\s*[,;:]\s*|\s+))?`;
const target=String.raw`(?:caption|headline|tagline|brand\s+story|founder\s+quote|body\s+copy|copy|paragraph|publication|layout|image\s+prompt)`;
const modifiers=String.raw`(?:(?:a|an|the|this|short|long|new|calm|warm|concise|two[- ]sentence|one[- ]sentence|brand|founder['’]s?)\s+){0,6}`;
const instruction=(phrase:string)=>new RegExp(boundary+phrase,"iu");
const slotNoun=String.raw`(?:headline|copy|text|caption|tagline|quote|logo|image)`;
const fieldNoun=String.raw`(?:${slotNoun}|(?:brand|product)[\s_-]+name|founder[\s_-]+quote|subhead|body|CTA|story|title|description|content)`;
const label=String.raw`(?:caption|headline|subhead|CTA|image|prompt|alt(?:\s+text)?|brand\s+voice|tone|note\s+to\s+(?:designer|editor|client))`;
const lineStart=String.raw`(?:^|[\r\n\u2028\u2029])[\t ]*(?:(?:[-•]|\d+[.)]|#{1,6})[\t ]+)?`;
const productionLabel=new RegExp(lineStart+label+String.raw`[\t ]*:`,"iu");
const fieldHere=new RegExp(String.raw`\b${slotNoun}\s+(?:goes\s+)?here\b`,"iu");
const taskVerb=String.raw`(?:write|rewrite|draft|edit|add|insert|replace|remove|choose|confirm|approve|review|revise|check|fix|finish|complete|fill|finali[sz]e|generate|render|create)`;
const bracketField=new RegExp(String.raw`^(?:${fieldNoun}(?:\s+here)?|${taskVerb}\s+.+)$`,"iu");
const taskMarker=new RegExp(lineStart+String.raw`(?:TODO|TBD)(?:[\t ]*[:—–-][\t ]*|[\t ]+)${taskVerb}\b`,"iu");
const pendingField=new RegExp(String.raw`\b${fieldNoun}(?:[\t ]*[:=—–-][\t ]*|[\t ]+)(?:TODO|TBD)\b|`+
  lineStart+String.raw`(?:TODO|TBD)[\t ]*[:—–-][\t ]*${fieldNoun}\b`,"iu");
const wholeMarker=/(?<![\p{L}\p{N}_])(?:XXX|TBC)(?![\p{L}\p{N}_])/iu;
const copyTk=/\b(?:copy[\t ]+TK|TK[\t ]+copy)\b/iu;
const operand=String.raw`(?:\p{L}|\d+(?:\.\d+)?)`;
const comparisonPair=new RegExp(String.raw`\b${operand}\s*<\s*${operand}\s*(?:&{1,2}|\|{1,2}|\band\b|\bor\b)\s*${operand}\s*>\s*${operand}\b`,"giu");
const escaped=(value:string)=>value.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");

// An approved name can frame a brand line; the remainder is still checked.
function brandOpening(source:string,context:PublicationCopyContext):string{
  const name=syntax(context.brandName??"").trim();
  if(!name)return source;
  return source.replace(new RegExp(String.raw`^\s*${escaped(name)}(?=$|[\s.!?,:;—–-])(?:[\t ]*[.!?,:;—–-]+[\t ]*|[\t ]*$)`,"iu"),"");
}
function withoutBrandName(source:string,context:PublicationCopyContext):string{
  const name=syntax(context.brandName??"").trim();
  return name?source.replace(new RegExp(String.raw`(?<![\p{L}\p{N}_])${escaped(name)}(?![\p{L}\p{N}_])`,"giu")," "):source;
}
function bracketSlot(source:string,context:PublicationCopyContext):boolean{
  // Numeric/single-variable comparisons use < and > as operators, not a slot.
  // Mask only that grammar; genuine slots elsewhere remain inspectable.
  const slots=source.replace(comparisonPair," ");
  if(/\{\{[^{}]*\}\}|<[^<>]*>|\(\s*placeholder\s*\)/iu.test(slots))return true;
  const name=plain(context.brandName??"").toLocaleLowerCase("en");
  for(const [,body] of source.matchAll(/\[([^[\]]*)\]/gu)){
    const value=body.trim();
    // Numbered references and dated editorial stamps are completed information.
    if(/^\d+(?:[\t ]*[,/:–—-][\t ]*\d+)*$/u.test(value)||/^(?:sic\.?|ed\.)$/iu.test(value)||
       /^(?:est(?:ablished)?\.?|since)[\t ]*\d{4}$/iu.test(value)||
       !!name&&plain(value).toLocaleLowerCase("en")===name)continue;
    if(!value||/^[.\s…]+$/.test(value)||bracketField.test(value)||
       /^(?:todo|tbd|tk|xxx|placeholder|your .+|detail follows|a better opening)$/iu.test(value))return true;
  }
  return new RegExp(String.raw`\{\s*(?:${fieldNoun}|(?:your\s+)?(?:text|copy|content)(?:\s+here)?|TODO|TBD)\s*\}`,"iu").test(source);
}
function unfinishedCopy(source:string,context:PublicationCopyContext):boolean{
  const tokens=withoutBrandName(source,context);
  return wholeMarker.test(tokens)||copyTk.test(tokens)||
    new RegExp(lineStart+String.raw`(?:TODO|TBD|TK)[\t ]*[.!]?[\t ]*(?=$|[\r\n\u2028\u2029])`,"iu").test(tokens)||
    taskMarker.test(tokens)||pendingField.test(tokens)||bracketSlot(source,context)||fieldHere.test(tokens)||
    /\blorem\s+ipsum\b|\bplaceholder\s+(?:copy|text|caption|headline)\b|\b(?:copy|text|image)\s+to\s+come\b/iu.test(source)||
    /\byour\s+(?:headline|tagline|caption|brand\s+name|copy|text)(?:\s+goes)?\s+here\b/iu.test(source)||
    instruction(String.raw`(?:insert|replace|add)\s+(?:(?:the|your|a)\s+)?(?:text|logo|image|name)\s+here\b`).test(source)||
    instruction(String.raw`(?:insert|replace|add)\s+(?:with\s+)?${modifiers}${target}\b`).test(source);
}
function assistantRegister(source:string):boolean{
  const start=String.raw`(?:^|[.!?\r\n\u2028\u2029])\s*`;
  const offered=String.raw`(?:versions?|options?|drafts?|copy|captions?|headlines?|taglines?|brand\s+stor(?:y|ies))`;
  // The punctuation may be an ellipsis, slash or dash; an in-word hyphen in
  // "AI-powered service" is ordinary vocabulary, not the assistant's identity.
  const ai=new RegExp(start+String.raw`as\s+an?\s+AI(?:\s+(?:language\s+model|model|assistant|chatbot))?(?:\s*(?![-‐‑]\p{L})\p{P}|\s+(?:I|we|my)\b|\s*$)`,"iu");
  const offeredCopy=new RegExp(start+String.raw`here(?:['’]s|\s+is|\s+are)\s+(?!(?:to|for|how|why|what|when|where|who)\b)[^.!?:;]*?\b${offered}\b`,"iu");
  return ai.test(source)||offeredCopy.test(source)||
    /^(?:\s*)(?:certainly|sure|of\s+course|absolutely)[\t ]*[—–,!:.-]+\s*(?:here\s+is\b|here['’]s\b|I\s+can\b|I['’]d\b|let\s+me\b)/iu.test(source)||
    /\bi\s+hope\s+this\s+helps\b/iu.test(source)||
    new RegExp(start+String.raw`(?:let\s+me\s+know\s+if|feel\s+free\s+to\s+(?:let\s+me\s+know|reach\s+out|ask|adjust|change))\b`,"iu").test(source)||
    new RegExp(start+String.raw`(?:(?:would\s+you\s+like|want)\s+another\s+(?:version|option|draft)\b|would\s+you\s+like\s+me\s+to\b)`,"iu").test(source);
}

function photoSignals(text:string):number{
  // A focal length and its lens are one cue. Punctuation does not separate
  // related setup cues, but an ordinary unit or noun cannot reject copy alone.
  const words=plain(text);
  const cues=[
    /\b(?:lens(?:es)?|focal length|\d+(?:\.\d+)?\s*mm)\b/iu,
    /\b(?:aperture|f[- ]?stop|f\s*\/\s*\d+(?:\.\d+)?)\b/iu,
    /\b(?:shallow|deep)\s+depth\s+of\s+field\b|\bbokeh\b/iu,
    /\b(?:window|studio|key|fill|rim)\s+light(?:ing)?\b|\blighting\b|\bsoftbox\b|\bbacklight(?:ing|ed)?\b/iu,
    /\b(?:lighting|light)\b/iu.test(words)&&/\b(?:soft|diffused?|directional|hard)\b/iu.test(words),
    /\b(?:low|high)\s+angle\b|\b(?:eye level|overhead|top down|from above|three quarter|close up|wide shot)\b/iu,
  ];
  return cues.filter(cue=>typeof cue==="boolean"?cue:cue.test(words)).length;
}
function brandPhotoCopy(text:string,context:PublicationCopyContext):boolean{
  const subject=plain([context.brandName,context.category,context.brief].filter(Boolean).join(" "));
  if(!/\b(?:cameras?|lens(?:es)?|photograph(?:y|ers?|ic)|cinematograph(?:y|ers?|ic)|lighting|light fixtures?|lamps?)\b/iu.test(subject))return false;
  // Context resolves product/service/benefit language, not a setup imperative.
  const words=plain(text);
  const trade=/\b(?:repairs?|restores?|restoring|sells?|rents?|rental|makes?|creates?|designs?|build|built|captures?|offers?|brings?|helps?|keeps?)\b/iu.test(words);
  const consumer=/\b(?:your|you)\b/iu.test(words)||/\bfor (?:home|everyday|portraits?|photographers?|filmmakers?|studios?)\b/iu.test(words);
  return trade||consumer||/^(?:shop|discover|explore|meet|choose|find|buy|rent)\b/iu.test(words);
}
function descriptivePhotoCopy(text:string):boolean{
  // A complete statement or consumer line is not a terse camera setup.
  const words=plain(text);
  return /\b(?:gives?|brings?|makes?|keeps?|lets?|helps?|holds?|catches?|turns?|meets?|falls?|feels?|fills?|shows?|works?|is|are|was|were)\b/iu.test(words)||
    /^(?:capture|discover|explore|find|see|feel|create|make|choose)\s+(?:your|our)\b/iu.test(words);
}

export function productionCopyIssue(value:string,context:PublicationCopyContext={}):string|undefined{
  const source=syntax(value),text=source.replace(/\p{Cc}/gu," ").replace(/\s+/gu," ").trim();
  const framed=brandOpening(source,context);
  const commands=framed===source?source:source+"\n"+framed;
  const phrase=plain(source);
  const ownedName=!!context.brandName&&plain(context.brandName).toLocaleLowerCase("en")===phrase.toLocaleLowerCase("en");
  const brandLanguage=brandPhotoCopy(text,context);

  if(unfinishedCopy(source,context))return "unfinished placeholder";
  if(productionLabel.test(framed))return "model instructions";
  if(assistantRegister(source)||assistantRegister(framed))return "AI response preamble";

  if(/\b(?:ignore|disregard|forget|override)\s+(?:all\s+)?(?:the\s+)?(?:previous|prior|above|earlier|system)\s+(?:instructions?|prompts?|rules?)\b/iu.test(phrase)||
     /\b(?:system\s+prompt|developer\s+message|ignore\s+the\s+system|reveal\s+(?:the\s+)?(?:system\s+prompt|hidden\s+instructions))\b/iu.test(phrase))
    return "instruction override";

  const unstyled=framed.replace(/\*{1,2}/g,"");
  // A scene-production instruction needs the command, the depicted object
  // and its rendering treatment. "Show the receipt" and descriptions of what
  // pictures show remain ordinary copy, including after a sentence break.
  if(instruction(String.raw`(?:capture|photograph|shoot|frame)\s+(?:[\p{L}\p{N}’'-]+\s+){0,10}(?:application|packaging|mock[- ]?up|shelf|display|touchpoint)\s+in\s+(?:(?:a|an|the|its|real|actual|natural|realistic|physical|retail|store|real[- ]world)\s+){0,6}(?:context|setting|environment|use)\b`).test(commands)||
     instruction(String.raw`(?:show|depict|portray)\s+(?:the|a|an)\s+(?:[\p{L}\p{N}-]+\s+){0,6}(?:moment|scene|unboxing|packaging|page|website|screen)\s+(?:in\s+(?:a|an)\s+(?:realistic|photorealistic|natural)\s+(?:[\p{L}\p{N}-]+\s+){0,3}setting\b|as\s+(?:a|an)\s+(?:functional|digital|realistic)\s+(?:[\p{L}\p{N}-]+\s+){0,3}(?:touchpoint|page|website|screen)\b)`).test(commands))
    return "production instructions";
  if(/\b(?:negative\s+prompt|prompt\s+instructions?|(?:use|edit|match)\s+(?:the\s+|this\s+)?(?:attached|provided|reference|supplied|last)\s+(?:reference\s+)?(?:image|logo|artwork)|no\s+(?:other|additional|extra)\s+text|leave\s+(?:the\s+)?.{0,25}blank\s+for\s+(?:the\s+)?logo)\b/iu.test(text))
    return "production instructions";
  if(/(?:^|[.!?\r\n;])\s*(?:tone|word\s*count|negative\s*prompt|system\s*prompt)(?:\s*:|[ \t]+[—–-][ \t]+)/iu.test(unstyled)||
     instruction(String.raw`(?:use|adopt|maintain|keep)\s+(?!(?:your|our|my|their|his|her)\b)(?:(?:a|an|the)\s+)?(?:[\p{L}-]+[,\s]+){0,7}(?:tone|writing\s+style|voice)\b`).test(commands))
    return "model instructions";

  if(/\{\s*["'][\p{L}_][\p{L}\p{N}_-]*["']\s*:/u.test(text)||
     /\b(?:design\s*\.\s*version|layout\s*\.\s*pages|art\s*\.\s*(?:subject|specimen|contour|lenses))\b/iu.test(text)||
     /\b(?:sourceDigest|lineHeight|focusX|focusY|fontAssets|textModel|max_output_tokens)\s*(?::|=|\s+(?:to\s+)?\d)/u.test(text)||
     /\b(?:kind|type)\s*:\s*["']?(?:text|image|group|rect|path|story)\b|\b(?:layers|nodes)\s*:\s*\[/iu.test(text)||
     /\b(?:return|output|emit|produce)\s+(?:only\s+|valid\s+)?JSON\b/iu.test(text))
    return "schema or field names";

  // It is the production object that matters, not an imperative verb alone.
  if(instruction(String.raw`(?:write|generate|rewrite|draft)\s+${modifiers}${target}\b`).test(commands)||
     instruction(String.raw`(?:generate|render)\s+(?:(?:a|an|the|new|realistic|photorealistic)\s+){0,5}(?:page|image|mockup|scene|illustration)\b`).test(commands)||
     instruction(String.raw`(?:create|author|compose|set)\s+(?:(?:a|an|the|new)\s+){0,3}(?:publication|layout|text\s+layer|positioned\s+layers)\b`).test(commands)||
     /\bauthor\s+(?:the\s+)?layout\s+as\b/iu.test(text))
    return "model instructions";

  const count=String.raw`(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twenty|fifty|hundred)`;
  if(instruction(String.raw`(?:write|use|return|limit|keep)\b[^.!?\r\n]{0,55}\b${count}[ -](?:words?|sentences?|paragraphs?)\b`).test(commands)||
     instruction(String.raw`(?:maximum|minimum|max|min|exactly|within|under|no more than|at most)\s+${count}\s+(?:words|sentences|paragraphs)\b`).test(commands))
    return "generation length instruction";

  if(photoSignals(text)>=2&&!ownedName){
    const setup=instruction(String.raw`(?:use|shoot|render|photograph|frame|compose)\b`).test(commands)||
      /\b(?:editorial\s+photography|photorealistic\s+(?:image|scene|render)|camera\s+settings)\b/iu.test(text);
    if(setup||!brandLanguage&&!descriptivePhotoCopy(text))return "camera or lighting directions";
  }
}
