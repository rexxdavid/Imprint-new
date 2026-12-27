// Server only. The caller supplies the current, consented Exa results, never
// URLs from a form, a model response or an uploaded document. A search hit is
// a citation, not network authorization. Re-admit each page and image here.
import { createHash } from "node:crypto";
import { Resolver } from "node:dns/promises";
import type { IncomingMessage } from "node:http";
import https from "node:https";
import { BlockList, isIPv4 } from "node:net";
import { networkInterfaces } from "node:os";
import sharp from "sharp";

type Source = {url:string;title:string;description:string};
export type LogoReference = {source:number;image:string;digest:string};

const pageBytes=512*1024, imageBytes=3*1024*1024;
const blocked = new BlockList();
// Only public A records. This also excludes IPv6 transition mechanisms,
// private/metadata ranges, special-purpose, documentation and multicast IPs.
for (const [ip,bits] of [
  ["0.0.0.0",8],["10.0.0.0",8],["100.64.0.0",10],["127.0.0.0",8],
  ["168.63.129.16",32],["169.254.0.0",16],["172.16.0.0",12],
  ["192.0.0.0",24],["192.0.2.0",24],["192.31.196.0",24],["192.52.193.0",24],
  ["192.88.99.0",24],["192.168.0.0",16],["192.175.48.0",24],
  ["198.18.0.0",15],["198.51.100.0",24],["203.0.113.0",24],["224.0.0.0",3],
] as const) blocked.addSubnet(ip,bits);

const cdns = [
  "behance.net","squarespace-cdn.com","wixstatic.com","images.ctfassets.net","cdn.sanity.io",
  "imgix.net","website-files.com","framerusercontent.com","cargo.site","cargocollective.com",
  "cdn.shopify.com","images.unsplash.com","res.cloudinary.com","wp.com","images.prismic.io",
];
const forbidden=/(?:^|\.)(?:localhost|local|localdomain|lan|home|internal|corp|arpa|test|invalid|example|onion|svc|cluster|duckdns\.org|nip\.io|sslip\.io|example\.(?:org|com|net)|openai\.com|openrouter\.ai|exa\.ai)$/i;
const canonical=(url:URL)=>url.hostname.replace(/^www\./,"");
function admit(value:string, page?:URL, unwrapped=false):URL|undefined {
  if (!value || value.length>1600 || /[\s\\@<>"\x00-\x1f]|%(?:0[ad]|00|40|5c)/i.test(value)) return;
  let url:URL;
  try { url=new URL(value,page); } catch { return; }
  const host=url.hostname;
  if (url.protocol!=="https:" || url.port || url.username || url.password || host.length>253 ||
      !/^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/i.test(host) ||
      forbidden.test(host) || /(?:^|\/)(?:api|admin|auth|login|webhooks?|logout|unsubscribe|token)(?:\/|$)/i.test(url.pathname)) return;
  if (page) {
    const base=canonical(page);
    if (host!==base && !host.endsWith("."+base) &&
        !cdns.some(d=>host===d || host.endsWith("."+d))) return;
    // Do not call a proxy on the publisher's behalf. Unwrap one same-origin
    // Next image URL, then independently check the actual media destination.
    if (url.pathname==="/_next/image") {
      const inner=url.searchParams.getAll("url");
      if (unwrapped || url.origin!==page.origin || inner.length!==1 ||
          [...url.searchParams.keys()].some(k=>!["url","w","q"].includes(k))) return;
      return admit(inner[0],page,true);
    }
  }
  url.hash="";
  // No signatures, session arguments or tracking parameters. On public image
  // CDNs retain only inert resizing and format values.
  const keep=new URLSearchParams();
  for (const [k,v] of url.searchParams) {
    if (/token|signature|credential|password|secret|key|auth|session|^sig$|^s$|^x-amz/i.test(k)) return;
    if (page && /^(?:w|h|width|height|q|quality|fit|dpr|crop|format|fm|auto)$/i.test(k) &&
        /^[a-z0-9,.-]{1,25}$/i.test(v)) keep.set(k,v);
  }
  url.search=keep.toString();
  return url;
}

async function pin(host:string,signal:AbortSignal) {
  signal.throwIfAborted();
  const resolver=new Resolver({timeout:1800,tries:1});
  const cancel=()=>resolver.cancel();
  signal.addEventListener("abort",cancel,{once:true});
  try {
    const ips=await resolver.resolve4(host);
    const local=new Set(Object.values(networkInterfaces()).flat().map(i=>i?.address));
    if (!ips.length || ips.some(ip=>!isIPv4(ip)||blocked.check(ip)||local.has(ip))) throw Error("unsafe_reference");
    return ips[0];
  } finally {signal.removeEventListener("abort",cancel);}
}

// Numeric destination prevents DNS re-resolution. Preserve the original DNS
// name for certificate verification and HTTP routing. No redirects or cookies.
async function read(url:URL, page:boolean, parent:AbortSignal) {
  const signal=AbortSignal.any([parent,AbortSignal.timeout(3500)]);
  const address=await pin(url.hostname,signal);
  signal.throwIfAborted();
  const res = await new Promise<IncomingMessage>((resolve,reject)=>{
    https.get({
      hostname:address,port:443,servername:url.hostname,agent:false,rejectUnauthorized:true,
      path:url.pathname+url.search,signal,maxHeaderSize:24*1024,
      headers:{host:url.hostname,accept:page?"text/html":"image/jpeg,image/png,image/webp",
        "accept-encoding":"identity","user-agent":"IMPRINT-LogoResearch/1.0"},
    },resolve).on("error",reject);
  });
  try {
    const mime=res.headers["content-type"]?.split(";")[0].trim().toLowerCase();
    const html=page && mime==="text/html";
    if (res.statusCode!==200 || res.socket.remoteAddress!==address ||
        (res.headers["content-encoding"]??"identity")!=="identity" ||
        (!html && mime!=="image/jpeg" && mime!=="image/png" && mime!=="image/webp")) return;
    const limit=html?pageBytes:imageBytes;
    if (!html && Number(res.headers["content-length"])>limit) return;
    let length=0;
    const parts:Buffer[]=[];
    for await(const part of res) {
      signal.throwIfAborted();
      if (length+part.length>limit) {
        if (!html) return;
        parts.push(part.subarray(0,limit-length));
        break;
      }
      length+=part.length;
      parts.push(part);
    }
    signal.throwIfAborted();
    return {html,bytes:Buffer.concat(parts)};
  } finally {res.destroy();}
}

// Prefer a medium raster candidate to a 1px placeholder or huge original.
// Skip malformed lists and inline data. URL admission still applies.
function responsive(set?:string) {
  if (!set || /data:/i.test(set)) return;
  let chosen:string|undefined, distance=Infinity;
  for (const item of set.split(/,\s+/).slice(0,12)) {
    const match=/^(\S+)\s+(\d{2,5})w$/.exec(item.trim());
    if (!match || +match[2]<240 || +match[2]>2400) continue;
    const delta=Math.abs(+match[2]-760);
    if (delta<distance) { chosen=match[1];distance=delta; }
  }
  return chosen;
}

// Inspect static markup only. Do not execute scripts, load tracking pixels,
// follow links, or treat any of the reference HTML as prompt instructions.
function candidates(html:string,page:URL) {
  const scored = new Map<string,{url:URL;rank:number}>();
  let skip="";
  for (const match of html.matchAll(/<!--|-->|<\/?script\b|<(?:meta|img)\b[^<>]{1,4096}>/gi)) {
    const tag=match[0];
    if (skip) {if (tag.toLowerCase()===skip) skip=""; continue;}
    if (tag==="<!--") {skip="-->";continue;}
    if (tag.toLowerCase()==="<script") {skip="</script";continue;}
    const attr=new Map<string,string>();
    for(const m of tag.matchAll(/\s([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+))/g)) {
      attr.set(m[1].toLowerCase(),(m[2]??m[3]??m[4]).replace(/&(?:amp|#38|#x26);/gi,"&"));
    }
    const meta=/^<meta/i.test(tag);
    if (meta && !/^(?:og:image(?::secure_url|:url)?|twitter:image(?::src)?)$/i.test(attr.get("property")||attr.get("name")||"")) continue;
    const raw=meta?attr.get("content"):responsive(attr.get("data-srcset")||attr.get("srcset"))||
      attr.get("data-src")||attr.get("data-lazy-src")||attr.get("src");
    if (!raw || /(?:favicon|spacer|avatar|gravatar|tracker|pixel\.gif|\.(?:gif|svg|ico|mp4)(?:\?|$))/i.test(raw)) continue;
    const url=admit(raw,page);
    if (!url || url.href===page.href) continue;
    const visual=/brand|identit|packag|lettering|wordmark|signage|typograph|label|logo/i.test(raw+" "+(attr.get("alt")??""));
    const rank=(meta?4:0)+(visual?2:0);
    if (rank>(scored.get(url.href)?.rank??-1)) scored.set(url.href,{url,rank});
    if (scored.size>=40) break;
  }
  return [...scored.values()].sort((a,b)=>b.rank-a.rank).slice(0,2);
}

async function normalize(bytes:Buffer,source:number):Promise<LogoReference|undefined> {
  // Reject active and vector media before invoking a native decoder. Bound
  // dimensions as well as compressed bytes. Re-encoding drops all metadata.
  if (!(bytes[0]===255 && bytes[1]===216 && bytes[2]===255) &&
      !bytes.subarray(0,8).equals(Buffer.from("89504e470d0a1a0a","hex")) &&
      !(bytes.toString("latin1",0,4)==="RIFF" && bytes.toString("latin1",8,12)==="WEBP")) return;
  const input=sharp(bytes,{limitInputPixels:14_000_000,failOn:"warning"});
  const info=await input.metadata();
  if (!["jpeg","png","webp"].includes(info.format??"") || (info.pages??1)!==1 ||
      !info.width || !info.height || Math.min(info.width,info.height)<80 ||
      Math.max(info.width,info.height)<200 || Math.max(info.width,info.height)>8192) return;
  const jpeg=await input.rotate().resize(512,512,{fit:"inside",withoutEnlargement:true})
    .flatten({background:"#ffffff"}).toColourspace("srgb").jpeg({quality:78}).timeout({seconds:2}).toBuffer();
  if (jpeg.length>180_000) return;
  const {channels}=await sharp(jpeg).stats();
  if (channels.every(c=>c.stdev<3)) return;
  return {source,image:"data:image/jpeg;base64,"+jpeg.toString("base64"),
    digest:createHash("sha256").update(jpeg).digest("hex")};
}

async function visit(url:URL,id:number,signal:AbortSignal) {
  const page=await read(url,true,signal);
  if (!page) return;
  if (!page.html) return normalize(page.bytes,id);
  for (const candidate of candidates(page.bytes.toString("utf8"),url)) {
    signal.throwIfAborted();
    try {
      const asset=await read(candidate.url,false,signal);
      if (asset) {
        const result=await normalize(asset.bytes,id);
        if (result) return result;
      }
    } catch { /* A broken reference cannot stand in for a real picture. */ }
  }
}

// One visual per publisher. Prioritize case studies. Keep the original
// one-based source ID through filtering, concurrent loads and de-duplication.
// These transient pixels belong in the vision request only, never a ticket.
export async function collectLogoReferences(sources:readonly Source[],signal:AbortSignal):Promise<LogoReference[]> {
  if (typeof window!=="undefined" || signal.aborted) return [];
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(12_000)]);
  const queue=sources.slice(0,8).map((s,i)=>({
    id:i+1,url:admit(s.url),design:/brand|design|visual|identit|packag|logo|work\/|case study/i.test(s.title+" "+s.description+" "+s.url),
  })).sort((a,b)=>Number(b.design)-Number(a.design));
  const hosts=new Set<string>(), unique=new Map<string,LogoReference>();
  const jobs:{id:number;url:URL}[]=[];
  for(const {id,url} of queue) {
    if(!url || hosts.has(canonical(url))) continue;
    hosts.add(canonical(url));
    jobs.push({id,url});
  }
  while(jobs.length && !deadline.aborted && unique.size<4) {
    const batch=jobs.splice(0,Math.min(3,4-unique.size));
    const rows=await Promise.all(batch.map(({id,url})=>visit(url,id,deadline).catch(()=>undefined)));
    for (const row of rows) if(row && !unique.has(row.digest)) unique.set(row.digest,row);
  }
  return signal.aborted?[]:[...unique.values()];
}
