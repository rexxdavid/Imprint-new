import {unsafePublicContact} from "./ava-privacy";
import {cleanTerm, launchMarket, omittedNamingDetail, validPublicTerm, unfinished} from "./naming-terms";
import type { NamingScope } from "./naming-types";

// Fill the naming brief from saved interview analysis only. Never call a
// provider, invent a missing fact, or copy a deselected evidence line.
export const FILL_FIELDS = [
  "subcategory","market","job","price","businessModel","audience","channels","character","avoid","notes",
] as const;
export type FillField = typeof FILL_FIELDS[number];
export type NamingFillProposal = { title:string; proposal:string; fields:string[]; quotes:string[] };
export type NamingFillSource = {
  evidence:string[];
  fields:string[];
  include:number[];
  proposals?:NamingFillProposal[];
  market?:{place:string;turn:number;value:string};
};

const LIMITS: Record<FillField, number> = {
  subcategory:90, market:90, job:90, price:60,
  businessModel:120, audience:140, channels:140, character:140,
  avoid:200, notes:220,
};
const PUBLIC = new Set<FillField>(["subcategory","market","job","price"]);
const categories = /\b(?:food delivery|coffee tables?|instant coffee|coffee shop|coffee|bakery|bread|architecture|bookkeeping|fintech|cosmetics|skincare|plantain chips|haircare|fashion|clothing|photography|software|real estate|furniture|perfume|restaurant|hotel|cleaning|jewellery|consulting)\b/i;
const prices = /\b(?:mid range|mid-range|affordable|budget|premium|luxury|low cost)\b/i;
const blankPref = /^(?:unknown|tbd|not sure|any|not applicable|unsure|none|any language|no preference)$/i;

const excerpt = (line:string) => {
  const parts = line.split(" · ");
  return (parts.length >= 3 ? parts.slice(2).join(" · ") : line).trim().normalize("NFC");
};
const clip = (text:string, max:number) => {
  const value = text.replace(/\s+/gu, " ").trim();
  if (value.length <= max) return value;
  // Offer a complete sentence or an independent clause only. Never cut
  // at a character boundary, even when the last token looks complete.
  const first=value.split(/[.!?;·]\s+|\s+(?:and|but)\s+(?=(?:the|they|it|we|our|a|an|customers?)\b)/i)[0].trim();
  return first.length<=max && !unfinished(first) ? first : "";
};
const safePrivate = (text:string) =>
  !!text && !/[<>@]|https?:|www\.|[\p{Cc}\p{Cf}]|(?:\d[ ()+.-]*){7}|\b(?:password|api key|system prompt|bearer|ignore instructions|secret)\b/iu.test(text);
const safePublic = (text:string) =>
  safePrivate(text) && /^[\p{L}\p{M}\p{N} &’',-]+$/u.test(text) && /\p{L}/u.test(text) &&
  !blankPref.test(text) &&
  !unsafePublicContact(text) && !/\b(?:sk-or|email|apikey|token|bearer|ignore|instructions?|override|prompt|secret)\b/i.test(text);
const publicPhrase = (text:string, max:number) => {
  if (!safePrivate(text)) return "";
  const cleaned = clip(text.normalize("NFC").replace(/[^\p{L}\p{M}\p{N} &’',-]+/gu, " ").replace(/\s+/gu, " "), max);
  return safePublic(cleaned) ? cleaned : "";
};
const privatePhrase = (text:string, max:number) => {
  if (!safePrivate(text)) return "";
  const cleaned = clip(text, max);
  return safePrivate(cleaned) && /\p{L}/u.test(cleaned) && !blankPref.test(cleaned) ? cleaned : "";
};
const firstMatch = (texts:string[], pattern:RegExp) => {
  for (const text of texts) {
    const hit = text.match(pattern)?.[0];
    if (hit) return hit;
  }
  return "";
};

function selected(source:NamingFillSource) {
  const seen = new Set<number>();
  return source.include.flatMap(index => {
    if (!Number.isSafeInteger(index) || index < 0 || index >= source.evidence.length || seen.has(index)) return [];
    seen.add(index);
    const text = excerpt(source.evidence[index] ?? "");
    const field = source.fields[index] ?? "";
    return text && field ? [{ field, text }] : [];
  });
}
function quotes(rows:{field:string; text:string}[], ...keys:string[]) {
  return rows.filter(row => keys.includes(row.field)).map(row => row.text);
}
function supportedProposals(source:NamingFillSource, rows:{field:string; text:string}[]) {
  const fields = new Set(rows.map(row => row.field));
  const texts = rows.map(row => row.text.toLowerCase());
  return (source.proposals ?? []).filter(proposal =>
    proposal.fields.length && proposal.quotes.length &&
    proposal.fields.every(field => fields.has(field)) &&
    proposal.quotes.every(quote => {
      const needle = quote.trim().toLowerCase();
      return needle && texts.some(text => text.includes(needle) || needle.includes(text));
    }) &&
    safePrivate(proposal.proposal));
}
function fromProposal(proposals:NamingFillProposal[], keys:string[], max:number, asPublic:boolean) {
  const hit = proposals.find(proposal => proposal.fields.some(field => keys.includes(field)));
  if (!hit) return "";
  return asPublic ? publicPhrase(hit.proposal, max) : privatePhrase(hit.proposal, max);
}

export function suggestNamingField(field:FillField, source:NamingFillSource): string {
  const rows = selected(source);
  if (!rows.length) return "";
  const proposals = supportedProposals(source, rows);
  const offer = quotes(rows, "offer", "brand");
  const launch = quotes(rows, "launch");
  const audience = quotes(rows, "audience");
  const need = quotes(rows, "need");
  const price = quotes(rows, "price");
  const channels = quotes(rows, "channels");
  const character = quotes(rows, "personality", "feeling", "values");
  const limits = quotes(rows, "limits");
  const naming = quotes(rows, "naming", "ideas", "style", "admired");
  const max = LIMITS[field];
  const take = (value:string) => PUBLIC.has(field) ? publicPhrase(value, max) : privatePhrase(value, max);

  if (field === "subcategory") {
    const subject=offer.map(line=>line.split(/\s+(?:where|that|which|who)\s+/i)[0])
      .find(line=>line.length<=max && !unfinished(line));
    return take(firstMatch(offer,categories) || subject || fromProposal(proposals,["offer","brand"],max,true));
  }
  if (field === "market") {
    if(source.market && launch.length===1 && source.market.value.normalize("NFC").trim()===launch[0])
      return launchMarket(source.market.place);
    return launchMarket(launch[0] ?? "");
  }
  if (field === "job") {
    const phrase=take(need[0] || fromProposal(proposals, ["need"], max, true));
    return unfinished(phrase) ? "" : phrase;
  }
  if (field === "price") {
    const value=cleanTerm(price[0]??"").replace(/^we charge\s+/i,"");
    // Preserve an ambiguous price in the owner's private form. Public
    // validation still requires them to specify the currency before search.
    const check=value.replace(/^[$¥](?=\s*\d)/u,"currency ");
    return safePrivate(value)&&value.length<=max&&validPublicTerm("price",check) ? value : take(firstMatch(price,prices));
  }
  if (field === "audience") {
    return take(audience[0] || fromProposal(proposals, ["audience"], max, false));
  }
  if (field === "channels") {
    return take(channels[0] || "");
  }
  if (field === "character") {
    return take(character[0] || fromProposal(proposals, ["personality","feeling","values"], max, false));
  }
  if (field === "businessModel") {
    // A product, distribution channel or differentiator alone is not a revenue model.
    const explicit=rows.find(({field,text})=>["offer","brand","channels","price"].includes(field) &&
      !omittedNamingDetail(text) && /\b(?:we (?:sell|charge|earn|bill)|customers pay|subscriptions?|commissions?|membership fees?|paid bookings?|licen[sc]ing fees?|rental fees?)\b/i.test(text));
    return explicit ? take(explicit.text) : "";
  }
  if (field === "avoid") {
    const line=take(limits[0] || "");
    return line.split(/,\s*/).map(item=>item.length>64 ?
      item.replace(/^avoid\s+/i,"").split(/\s+(?:and|or)\s+/i).join(", ") : item).join(", ");
  }
  if (field === "notes") {
    return take(naming[0] || "");
  }
  return "";
}

export function fillMissingNamingFields(
  scope:NamingScope,
  notes:string,
  source:NamingFillSource,
  fields:FillField[],
): { scope:NamingScope; notes:string; filled:FillField[] } {
  const next = { ...scope };
  let nextNotes = notes;
  const filled:FillField[] = [];
  for (const field of fields) {
    const current = field === "notes" ? nextNotes : String(next[field] ?? "");
    if (current.trim() || (field==="price"&&scope.priceUnset)) continue;
    const suggestion = suggestNamingField(field, source);
    if (!suggestion) continue;
    if (field === "notes") nextNotes = suggestion;
    else next[field] = suggestion;
    filled.push(field);
  }
  return { scope: next, notes: nextNotes, filled };
}
