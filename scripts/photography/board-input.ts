// Offline replay from the two saved identity approvals. Unlike live.handoff,
// this stops before the first board. Never pass the kit or a replay scene to Studio.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import type {StudioBrief} from "../../src/lib/studio-live/studio-director";
import {readStudioKit} from "../../src/lib/studio-live/studio-export";

const sha=(data:string|Uint8Array)=>createHash("sha256").update(data).digest("hex");
const kits={
  ileri:{folder:"../work",category:"Skincare",digest:"d895c8bba268deb471099e97e0c47dace93f6a3f6a641b5a064b894ec5975f8b"},
  dawnfold:{folder:"../work/dawnfold",category:"Coffee",digest:"514e709143a0a0965af4ed4af43e37bed729358006f6e8908b0be0ff9294525b"},
};

// Read just the interview literals and the final saved edits. Never import
// the simulation's naming options, proposals, moodboards or art responses.
async function answers(key:keyof typeof kits){
  const [source,play]=await Promise.all(["discovery.tsx","discovery-play.ts"].map(
    file=>readFile("scripts/"+key+"/"+file,"utf8")));
  const rows=source.match(/^export const interview = \[\s*([\s\S]+?),\s*\];/m);
  assert(rows);
  const interview:string[][]=JSON.parse("["+rows[1]+"]");
  const answer=(field:string)=>{
    const value=interview.find(([id])=>id===field)?.[2];
    assert(value);
    return value;
  };
  const channels=[...play.matchAll(/fill\('\[data-field="channels"\]',"([^"]+)"\)/g)].at(-1)?.[1];
  const job=play.match(/\bjob:"([^"]+)"/)?.[1];
  const avoid=play.match(/fill\(id\("naming-avoid"\),"([^"]+)"\)/)?.[1];
  assert(channels&&play.includes('channels:"'+channels+'"')&&job&&avoid);
  const heroes=[...play.matchAll(/fill\(range\+" input","([^"]+)"/g)].map(m=>m[1]);
  const offer=answer("offer");
  assert(heroes.length===2&&heroes.every(h=>offer.toLowerCase().includes(h.toLowerCase())));
  return {offer,audience:answer("audience"),difference:answer("difference"),origin:answer("origin"),
    launch:answer("launch"),reach:answer("reach"),channels,job,heroes,excludedWords:avoid.split(/,\s*/)};
}

export async function boardInput(key:"ileri"|"dawnfold"):Promise<{brief:StudioBrief;master:Uint8Array}>{
  const {folder,category,digest}=kits[key];
  const base=folder+"/studio/";
  const [kit,svg,record,answersForBrand]=await Promise.all([readFile(base+"verified.zip"),
    readFile(base+"Logo.svg","utf8"),readFile(base+"verification.json","utf8"),answers(key)]);
  const signed=JSON.parse(record);
  assert.equal(sha(kit),digest);
  assert.equal(signed.zipDigest,digest);
  assert.equal(sha(svg),signed.vector);
  const {name,logo:master,core,colours,fonts,story,namingCulture}=readStudioKit(kit,svg).input;
  assert.equal(sha(master),signed.approvedLogo);
  assert.equal(name,signed.name);
  assert.equal(story,signed.story);
  assert.deepEqual(fonts,signed.fonts);

  // Only the two roles with a matching weight in both saved type approvals
  // receive a numeric weight. The kit itself records families for six roles.
  const proofs=await Promise.all([390,1366].map(width=>
    readFile(folder+"/compare/identity-"+width+"/identity-saved-type.html","utf8")));
  const approvedFonts=fonts.map(font=>{
    const label=font.role==="display"?"Headlines":font.role==="body"?"Body text":undefined;
    if(!label)return font;
    const weights=proofs.map(html=>{
      const part=html.split(">"+label+"</dt><dd>"+font.family+"<small> · ")[1];
      const weight=Number(part?.split("</small>")[0]);
      assert(Number.isInteger(weight)&&weight>=100&&weight<=900);
      return weight;
    });
    assert.equal(weights[0],weights[1]);
    return {...font,weight:weights[0]};
  });
  const {offer,audience,difference,origin,launch,reach,channels,job,heroes,excludedWords}=answersForBrand;
  for(const value of [origin,difference,launch,reach])assert(story.includes(value));
  const market=launch.match(/^We are launching in (.+)\.$/)?.[1];
  assert(market);
  const facts=Object.entries({offer,audience,difference,channels,launch,"Future reach":reach})
    .map(([field,value])=>field+" · "+value);
  const brief:StudioBrief={name,core,excludedWords,publicTopic:category+" "+market,
    lock:{projectId:key,sessionId:"local-"+key,identityDigest:sha(svg),coreDigest:sha(core)},
    logo:{id:sha(master),digest:sha(master)},
    story:JSON.stringify({offer,audience,difference}),boardContext:{origin,job,channels:[channels]},
    identity:JSON.stringify({colours,fonts:approvedFonts,namingCulture,decision:{heroes}}),
    photoEvidence:{range:{heroes,proposals:[]},facts}};
  return {brief,master};
}
