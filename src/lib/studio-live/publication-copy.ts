// Public copy is not a place for production directions. Keep this lexical gate
// deterministic and local: an uncertain match returns to the planner, never to
// a model-based override, silent redaction or an automatic paid retry.
export type PublicationCopyLocation={pageId?:string;layerId?:string;source?:string};
export class PublicationCopyRejected extends Error {
  readonly code="publication_copy_rejected";
  readonly returnTo="planner";
  constructor(readonly reason:string,readonly location:PublicationCopyLocation={}){
    super("publication_copy_rejected");
    this.name="PublicationCopyRejected";
  }
}

/** `strict` is for actual displayed text, not schema enums or private notes. */
export function productionCopyIssue(value:string,strict=true):string|undefined {
  const source=value.normalize("NFKC").replace(/\p{Cf}/gu,"");
  const text=source.replace(/\p{Cc}/gu," ").replace(/\s+/gu," ");
  if(/\b(?:camera|lens(?:es)?|lighting|bokeh|aperture|shutter(?: speed)?|depth of field|focal length|photorealistic|softbox|rim[- ]light|backlight(?:ing|ed)?|key light|fill light|studio light(?:ing)?|diffused light|soft (?:afternoon|morning|natural|directional|window) light)\b|\b\d+(?:\.\d+)?\s*mm\b|\bf\s*\/\s*\d+(?:\.\d+)?\b/iu.test(text))
    return "camera or lighting directions";
  // Preserve ordinary brand verbs in a sentence ("we create", "handwritten").
  // Reject direct instructions at the beginning of a caption or sentence.
  if(/(?:^|[.!?\r\n:;])\s*(?:(?:[-*•]|\d+[.)])\s*)?(?:please\s+)?(?:write\b|generate\b|create\s+(?:a|an|the)\b|author\s+(?:the\s+)?layout\b)/iu.test(source)||
      /\bauthor\s+(?:the\s+)?layout\s+as\b/iu.test(text))
    return "model instructions";
  if(/\b(?:design\s*\.\s*version|layout\s*\.\s*pages|art\s*\.\s*(?:subject|specimen|contour|lenses)|sourceDigest|lineHeight|focusX|focusY|fontAssets|textModel|max_output_tokens|json(?:[_ -]?schema)?)\b|\b(?:kind|layers|nodes|font|fill|align|role|source|type)\s*:|[{}]/iu.test(text)||
      strict&&/\blayers?\b/iu.test(text))
    return "schema or field names";
  const number="(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|twenty|fifty|hundred)";
  if(/\bword\s*count\b|\b\d+\s+(?:words|sentences|paragraphs)\b/iu.test(text)||
      new RegExp("\\b"+number+"[ -](?:word|sentence|paragraph)\\b","iu").test(text)||
      new RegExp("\\b(?:in|within|exactly|under|about|approximately|at (?:most|least)|no (?:more|less) than|limit(?:ed)? to|keep.{0,30}? to)\\s+"+number+"\\s+(?:words|sentences|paragraphs)\\b","iu").test(text)||
      new RegExp("\\b(?:use|limit|keep|maximum|minimum|max|min)[^.!?;]{0,40}?\\b"+number+"\\s+(?:words|sentences|paragraphs)\\b","iu").test(text)||
      new RegExp("\\b"+number+"\\s+(?:words|sentences|paragraphs)\\s+(?:only|maximum|minimum|max|min)\\b","iu").test(text))
    return "generation length instruction";
  // A manuscript's internal kind may be "brief". Only rendered copy gets
  // this strict vocabulary check, otherwise valid documents reject themselves.
  if(strict&&/\b(?:prompts?|briefs?|placeholders?)\b/iu.test(text))return "internal production wording";
}
