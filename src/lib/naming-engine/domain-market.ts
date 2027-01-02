import {domainToASCII,domainToUnicode} from "node:url";

// Use only the customer-approved public market. Do not infer location from
// the spelling of the proposed name, language preference or interview.
const local:Record<string,string[]> = {
  ng:["ng","com.ng"], gh:["gh","com.gh"], br:["com.br"], jp:["jp"], ke:["ke","co.ke"],
  ca:["ca"], in:["in","co.in"], ma:["ma","co.ma"], mx:["mx","com.mx"], za:["co.za"],
  nz:["nz","co.nz"], tr:["tr","com.tr"], de:["de"], eg:["eg","com.eg"], id:["id","co.id"],
  th:["co.th"], kr:["kr","co.kr"], nc:["nc"], fr:["fr"], gb:["uk","co.uk"], ph:["ph","com.ph"], sn:["sn"], us:["us"], au:["au","com.au"],
  es:["es"], it:["it"], pt:["pt"], ch:["ch"], nl:["nl"], ae:["ae"], ie:["ie"], pl:["pl"],
  se:["se"], at:["at"], be:["be"], fi:["fi"], no:["no"], dk:["dk"], cl:["cl"], ar:["com.ar"],
  cn:["cn","com.cn"], sg:["sg","com.sg"], hk:["hk","com.hk"],
};
const alias:Record<string,string>={
  lagos:"ng",abuja:"ng",accra:"gh",kumasi:"gh","sao paulo":"br",tokyo:"jp",kisumu:"ke",nairobi:"ke",
  montreal:"ca",pune:"in",mumbai:"in",delhi:"in","مراكش":"ma",marrakech:"ma","ciudad de mexico":"mx",
  "cape town":"za",otautahi:"nz",christchurch:"nz",izmir:"tr",munchen:"de",munich:"de",cairo:"eg",
  bandung:"id","saint-etienne":"fr",paris:"fr",cardiff:"gb",london:"gb","cebu city":"ph",dakar:"sn",
  auckland:"nz",noumea:"nc",casablanca:"ma",madrid:"es",honolulu:"us",bangkok:"th",busan:"kr",seoul:"kr",
  beijing:"cn",shenzhen:"cn",toronto:"ca",england:"gb",wales:"gb",scotland:"gb",uk:"gb",usa:"us","new york":"us",dubai:"ae",uae:"ae",
  "hong kong":"hk",brasil:"br",deutschland:"de",mexico:"mx",
};
const fold=(s:string)=>s.trim().normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
const regions=new Intl.DisplayNames(["en"],{type:"region"});
for(const key of Object.keys(local)){
  const name=regions.of(key.toUpperCase());
  if(name)alias[fold(name)]=key;
}
export function marketDomains(market:string){
  const region=fold(market.split(",").at(-1)??"");
  const key=Object.hasOwn(alias,region)?alias[region]:"";
  return ["com",...(local[key]??[]),"net","org"].slice(0,3).concat("co");
}
const suffixes=new Set(["com","co","org","net",...Object.values(local).flat()]);
export function encodedDomain(domain:string){
  const [label,...parts]=domain.split(".");
  if(!suffixes.has(parts.join(".")) || !/^[\p{L}\p{N}][\p{L}\p{N}\p{M}-]*$/u.test(label))return "";
  const ascii=domainToASCII(domain);
  if(!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\./.test(ascii) ||
     domainToUnicode(ascii).normalize("NFC")!==domain.normalize("NFC"))return "";
  return ascii;
}
export function allowedRegistryInput(domain:string){
  if(!/^[a-z0-9.-]+$/.test(domain))return false;
  return !!domain && encodedDomain(domainToUnicode(domain))===domain;
}

