// Helpers for private admin reports. Render extracted text as plain text.
export function reportUrl(value:unknown):string{
  if(typeof value!=="string"||value.length>2048||!URL.canParse(value))return "";
  const u=new URL(value);
  if(!["https:","http:"].includes(u.protocol)||u.username||u.password||u.port||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)||/\.(?:local|internal)$/i.test(u.hostname))return "";
  try{if(/(?:token|password|secret|credentials?|api[_-]?key|sk-|fc-|gh[pousr]_|github_pat_|[a-z0-9_+-]{64,})/i.test(decodeURIComponent(u.pathname)))return "";}
  catch{return "";}
  return u.origin+u.pathname;
}
// No provider replies, headers, URLs with credentials or inline image data.
// All rich text (including the stored prompt) is untrusted data for export.
export function reportText(value:unknown,max=1_048_576):string{
  if(typeof value!=="string")return "";
  return value.replace(/data:[^\s,]+,[^\s"']*/gi,"[inline data omitted]")
    .replace(/https?:\/\/[^\s<>"']+/gi,s=>reportUrl(s)||"[URL omitted]")
    .replace(/\b(?:sk-(?:proj-)?|fc-|gh[pousr]_|github_pat_)[\w.-]{8,}|\bBearer\s+[^\s"']+|\b(?:postgres(?:ql)?|redis):\/\/[^\s"']+/gi,"[redacted]")
    .replace(/\b(?:api[_ -]?key|access[_ -]?token|authorization|password|secret|cookie|resume[_ -]?token|token|ticket|credentials?|imprint[_-](?:resume|admin))["']?\s*[:=]\s*["']?[^"'\s,}]+/gi,"[redacted]")
    .replace(/\beyJ[\w-]{8,}\.[\w.-]+/g,"[redacted]")
    .replace(/[A-Za-z0-9+/_=-]{128,}/g,"[encoded data omitted]")
    .replace(/[\u0000-\u0008\u000b-\u001f]/g,"").slice(0,max);
}
