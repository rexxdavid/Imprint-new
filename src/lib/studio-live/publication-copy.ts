// Match recognizable production phrases, not ordinary brand vocabulary.
// Ambiguous, imperative and poetic copy remains available to the designer.
// Runtime context comes from approved brand information, never page text.
export type PublicationCopyContext={brandName?:string;category?:string;brief?:string};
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
const placeholder=String.raw`(?:brand[\s_-]*name|tagline|headline|caption|founder[\s_-]+quote|(?:your\s+)?(?:text|copy|content)(?:\s+here)?|insert\b[^\]{}]{0,100}|TODO|TBD)`;
const bracketPlaceholder=new RegExp(String.raw`\[\s*${placeholder}\s*\]|\{\s*${placeholder}\s*\}|\{\{[^{}\r\n]{1,120}\}\}`,"iu");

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
  const phrase=plain(source);
  const ownedName=!!context.brandName&&plain(context.brandName).toLocaleLowerCase("en")===phrase.toLocaleLowerCase("en");
  const brandLanguage=brandPhotoCopy(text,context);

  // Reserved unfinished markers are not a ban on "placeholder" or "brief".
  if(!ownedName&&/\b(?:TODO|TBD)\b/u.test(text)||/\blorem\s+ipsum\b/iu.test(text)||
     bracketPlaceholder.test(source)||
     /\byour\s+(?:headline|tagline|caption|brand\s+name|copy|text)(?:\s+goes)?\s+here\b/iu.test(text)||
     /\bplaceholder\s+(?:copy|text|caption|headline)\b/iu.test(text)||
     instruction(String.raw`(?:insert|replace|add)\s+(?:(?:the|your|a)\s+)?(?:text|logo|image|name)\s+here\b`).test(source)||
     instruction(String.raw`(?:insert|replace|add)\s+(?:with\s+)?${modifiers}${target}\b`).test(source))
    return "unfinished placeholder";

  if(/(?:^|[.!?\r\n])\s*(?:as\s+an?\s+AI(?:\s+language\s+model|\s+model|\s+assistant|\s+chatbot)?(?:\s*[,;:]|\s+(?:I|we|my)\b|\s*$)|here(?:\s+is|['’]s|\s+are)\s+(?:(?:a|the|your|some|requested|revised|final|possible|proposed|updated)\s+){0,3}(?:copy|caption|headline|tagline|brand\s+story)\b)/iu.test(source)||
     /^\s*(?:sure|certainly|absolutely)[!.,:]\s*(?:(?:here|below|I(?:['’]ll|\s+will|\s+can))\b|$)/iu.test(source))
    return "AI response preamble";

  if(/\b(?:ignore|disregard|forget|override)\s+(?:all\s+)?(?:the\s+)?(?:previous|prior|above|earlier|system)\s+(?:instructions?|prompts?|rules?)\b/iu.test(phrase)||
     /\b(?:system\s+prompt|developer\s+message|ignore\s+the\s+system|reveal\s+(?:the\s+)?(?:system\s+prompt|hidden\s+instructions))\b/iu.test(phrase))
    return "instruction override";

  const unstyled=source.replace(/\*{1,2}/g,"");
  // A scene-production instruction needs the command, the depicted object
  // and its rendering treatment. "Show the receipt" and descriptions of what
  // pictures show remain ordinary copy, including after a sentence break.
  if(instruction(String.raw`(?:show|depict|portray)\s+(?:the|a|an)\s+(?:[\p{L}\p{N}-]+\s+){0,6}(?:moment|scene|unboxing|packaging|page|website|screen)\s+(?:in\s+(?:a|an)\s+(?:realistic|photorealistic|natural)\s+(?:[\p{L}\p{N}-]+\s+){0,3}setting\b|as\s+(?:a|an)\s+(?:functional|digital|realistic)\s+(?:[\p{L}\p{N}-]+\s+){0,3}(?:touchpoint|page|website|screen)\b)`).test(source))
    return "production instructions";
  if(/\b(?:negative\s+prompt|prompt\s+instructions?|(?:use|edit|match)\s+(?:the\s+|this\s+)?(?:attached|provided|reference|supplied|last)\s+(?:reference\s+)?(?:image|logo|artwork)|no\s+(?:other|additional|extra)\s+text|leave\s+(?:the\s+)?.{0,25}blank\s+for\s+(?:the\s+)?logo)\b/iu.test(text))
    return "production instructions";
  if(/(?:^|[.!?\r\n;])\s*(?:tone|style|lighting|camera|lens|aperture|angle|word\s*count|negative\s*prompt|system\s*prompt)(?:\s*:|[ \t]+[—–-][ \t]+)/iu.test(unstyled)||
     instruction(String.raw`(?:use|adopt|maintain|keep)\s+(?!(?:your|our|my|their|his|her)\b)(?:(?:a|an|the)\s+)?(?:[\p{L}-]+[,\s]+){0,7}(?:tone|writing\s+style|voice)\b`).test(source))
    return "model instructions";

  if(/\{\s*["'][\p{L}_][\p{L}\p{N}_-]*["']\s*:/u.test(text)||
     /\b(?:design\s*\.\s*version|layout\s*\.\s*pages|art\s*\.\s*(?:subject|specimen|contour|lenses))\b/iu.test(text)||
     /\b(?:sourceDigest|lineHeight|focusX|focusY|fontAssets|textModel|max_output_tokens)\s*(?::|=|\s+(?:to\s+)?\d)/u.test(text)||
     /\b(?:kind|type)\s*:\s*["']?(?:text|image|group|rect|path|story)\b|\b(?:layers|nodes)\s*:\s*\[/iu.test(text)||
     /\b(?:return|output|emit|produce)\s+(?:only\s+|valid\s+)?JSON\b/iu.test(text))
    return "schema or field names";

  // It is the production object that matters, not an imperative verb alone.
  if(instruction(String.raw`(?:write|generate|rewrite|draft)\s+${modifiers}${target}\b`).test(source)||
     instruction(String.raw`(?:generate|render)\s+(?:(?:a|an|the|new|realistic|photorealistic)\s+){0,5}(?:page|image|mockup|scene|illustration)\b`).test(source)||
     instruction(String.raw`(?:create|author|compose|set)\s+(?:(?:a|an|the|new)\s+){0,3}(?:publication|layout|text\s+layer|positioned\s+layers)\b`).test(source)||
     /\bauthor\s+(?:the\s+)?layout\s+as\b/iu.test(text))
    return "model instructions";

  const count=String.raw`(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twenty|fifty|hundred)`;
  if(instruction(String.raw`(?:write|use|return|limit|keep)\b[^.!?\r\n]{0,55}\b${count}[ -](?:words?|sentences?|paragraphs?)\b`).test(source)||
     instruction(String.raw`(?:maximum|minimum|max|min|exactly|within|under|no more than|at most)\s+${count}\s+(?:words|sentences|paragraphs)\b`).test(source))
    return "generation length instruction";

  if(photoSignals(text)>=2&&!ownedName){
    const setup=instruction(String.raw`(?:use|shoot|render|photograph|frame|compose)\b`).test(source)||
      /\b(?:editorial\s+photography|photorealistic\s+(?:image|scene|render)|camera\s+settings)\b/iu.test(text);
    if(setup||!brandLanguage&&!descriptivePhotoCopy(text))return "camera or lighting directions";
  }
}
