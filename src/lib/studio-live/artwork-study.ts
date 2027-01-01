import {fullStudy,responsibilities,type Role} from "./case-commission";
import {directFromBrief} from "./board-strategy";
import {boardCopy,checkRoutes} from "./moodboard";
import {artworkBrief,printDigest,fullBoardPrompt} from "./artwork-direction";
import {printLabels,type Label} from "./package-print";
import type {StudioBrief} from "./studio-director";
import {digestOf} from "../identity-engine/digest";
import {typeBroadside} from "./type-broadside";
import {deliveryCopyIssue,privateStudioCopy} from "./publication";
import sharp from "sharp";

export type StoryEvidence=Readonly<{meaning:string;mark:string[];campaign:string;headline:string;beats:readonly string[];caption:string;detail:string}>;
type Reading=Readonly<{source:string;id:string;route:string;stock:string}>;
export type Impression={digest:string;labels:Label[]};
export type Exposure={id:string;role:Role;prompt:string;request:string};
export function selectedArtwork(b:StudioBrief,id:string){
  const choices=directFromBrief(b).concepts;
  checkRoutes(choices,b);
  const choice=choices.find((_,i)=>id==="board-"+(i+1));
  if(!choice)throw Error("missing_selected_route");
  const {scene,art}=choice;
  return {id,title:choice.title,route:digestOf(choice),facts:artworkBrief(b,art),
    prompt:fullBoardPrompt(b,scene,art,true)};
}

// Spatial registration is production metadata. It never supplies a word,
// a picture, a colour or a design. Moving it to another frame is forbidden.
export async function registerArtwork(b:StudioBrief,master:Uint8Array,pixels:Uint8Array,ink:Impression){
  if(printDigest(master)!==b.logo.digest||printDigest(pixels)!==ink.digest)throw Error("artwork_source_changed");
  const metadata=await sharp(pixels,{limitInputPixels:16777216}).metadata();
  if(metadata.width!==1536||metadata.height!==1024||metadata.format!=="png")throw Error("wrong_artwork_size");
  return printLabels(pixels,master,ink.labels);
}

// Roles determine editorial responsibility, never coordinates or a grid.
// The artist works to trim, designing scale, rhythm and lettering alongside
// the actual subject. Campaign copy travels from the decision to social.
const studies:Record<Exclude<Role,"signature">,string>={
  opening:"Hero product portrait. Bring every confirmed article unboxed and upright, side by side in sharp focus, close to camera. Both fronts unobstructed. Sculpture through hard directional sunlight and one deep moving shadow. Low angle. Cast the signature gesture as a reflection in the surface. Leave a completely clear pale field on the left for the original wordmark. No box, no people, no marks of any kind.",
  origin:"Tell the story of the name and the offer with a single photograph of hands, the point of connection between generations. Fill the frame with the exchange as fingers pass over the pale fabric, the edge of an older sleeve, no faces or products. Let quiet space carry a short editorial title in display type. Explain the meaning of the name and the two actual offers in two sentences.",
  lettering:"The wordmark study. Design a near-minimalist full-page spread on pale fine paper lit by a striking slanted shaft of light. A single very fine continuous physical thread emerging from the grain leads across the bottom edge and casts an infinitesimal shadow. Keep most of the image as an elegantly lit quiet surface. Keep the writing tucked along the lower edge. Empty upper 70 percent for the original wordmark. Do not render any logo or title, do not invent a symbol.",
  colour:"A physical duet of the two dominant colours. Extreme macro. Give the actual colours material weight. Explore their contrast through texture and negative space in shapes borrowed from the photographs. Label all approved pigments with exact names and HEX typeset beautifully into the image. Include one short design observation explaining the difference between ink and the colours of the actual materials. No grid or palette strip. No product labels.",
  typography:"An expressive typographic broadside made with the approved faces. Let the largest letterforms fill the frame, using the rhythm of the gesture in the reference. Contrast a giant short piece of campaign poetry and a small practical piece of typesetting. Include the two correct family names and weights as restrained specimen credits. Explain in one short sentence per family how each visibly works. No spec boxes, no alphabet chart, no product.",
  elements:"Discover a material connection between the smallest detail of the logo and the signature detail in use. Abstract it through an extraordinary macro photograph. Let the gesture become a physical edge or material crossing the whole composition. No legible product fronts. One punchy headline and one concise design sentence on how the signature works across two uses.",
  packaging:"A museum-quality commissioned photograph of the actual OPEN presentation box from the reference. Very close overhead. Perfectly engineered fitted tray holding the confirmed pair, both lying flat in their own recesses, full fronts visible, realistic edges, raw weave, the band at the foot and open lid to the side. Surface of packaging is entirely unprinted. A single short sentence OUTSIDE the box explains a decision about the contrasting proportions. No headline.",
  experience:"Go to the actual purchase moment. The younger customer in profile, holding the same tall article to the light at a real shop counter. Lower the camera beside the counter, light refracted on the wood, sunlight and verdant blur beyond. One package in her hands, the label facing the camera, uncropped. No duplicates and no posters or signage. Only the younger customer in this frame.",
  campaign:"The campaign key visual. A decisive new, single, full-bleed photograph at very close range of a human detail that tells the story without a pack. Print only the campaign line, visually monumental in the display face. Weave the message through scale and image. No products, no logo. No additional words.",
  social:"A single flat social feed. Three equally sized vertical posts form one large continuous panoramic triptych photograph with two very fine vertical gutters. One uninterrupted film still seen horizontally across the three posts, one continuous underlying line, three related beats of copy at a common baseline in a large expressive italic display face, one phrase in each third. Include a quiet flat profile with avatar and brand name. No likes, UI buttons, follower stats, handles or screen frames. Show the whole campaign at scale, edge to edge.",
  showcase:"The family together. Arrange the two individual unboxed articles, the tall bottle and the low open jar front-facing, to the left of the matching CLOSED presentation box. A single woven ivory band wraps the box. A folded tent card on the counter. One of each item. Entirely unprinted. Beautifully lit, strong amber refractions, wood and linen, setting sun. A cohesive, carefully balanced full bleed group portrait.",
};
type Facts=ReturnType<typeof artworkBrief>;
const packaged=(facts:Facts)=>facts.offers.filter(o=>/\b(?:bottle|jar)\b/i.test(o.construction));
function task(role:Exclude<Role,"signature">,facts:Facts){
  // The touchpoints determine the subject. In particular the packaging
  // commission doubles as an encounter for work with no physical package.
  const pair=facts.offers.length===2;
  const pumpAndJar=pair&&facts.offers.some(o=>/pump/.test(o.construction))&&facts.offers.some(o=>/jar/.test(o.construction));
  const wrapped=pumpAndJar&&facts.box&&/linen/i.test(facts.core)&&/amber/i.test(facts.core);
  if(role==="social"&&!facts.social)return "A second encounter at a real confirmed touchpoint. Show the brand in use at an entirely new scale. No digital or social material.";
  if(role==="colour"&&facts.colours.length!==2)return responsibilities.colour+" Use all and only the approved pigments with their precise names and HEX.";
  if(role==="origin"&&(!facts.relationship||!pair||!wrapped))return responsibilities.origin;
  if(role==="lettering"&&!/linen|thread|weave|textile/i.test(facts.core))return responsibilities.lettering+" Keep a clean area for the real mark. No added motifs.";
  if(role==="packaging"&&!wrapped)return responsibilities.packaging;
  if(role==="experience"&&!(wrapped&&facts.relationship&&/counter card/i.test(facts.core)))return responsibilities.experience;
  if(role==="showcase"&&!(wrapped&&/counter card/i.test(facts.core)))return responsibilities.showcase;
  if(role==="opening"&&!packaged(facts).length)return responsibilities.opening+" Keep the mark area blank.";
  return studies[role];
}
export function studyRequests(b:StudioBrief,selected:Reading,notes:StoryEvidence){
  const choice=selectedArtwork(b,selected.id);
  if(choice.route!==selected.route||![selected.source,selected.stock].every(s=>/^[a-f0-9]{64}$/.test(s))||deliveryCopyIssue(notes))throw Error("invalid_study_selection");
  const {facts}=choice;
  const {campaign,headline,beats}=notes;
  if(!Array.isArray(beats)||beats.length!==(facts.social?3:0)||new Set(beats).size!==beats.length||notes.mark.length<2)throw Error("invalid_study_copy");
  for(const s of [notes.meaning,...notes.mark,campaign,headline,...beats,notes.detail,notes.caption]){
    if(!s.trim()||s.length>360||/\b(?:capture the|my family|inspired this business|our founder|I started|I launched|launching|stockists)\b/i.test(s))
      throw Error("invalid_study_copy");
    boardCopy(s,b);
  }
  const roles=fullStudy.slice(0,-1) as Exclude<Role,"signature">[];
  return roles.map((role,i):Exposure=>{
    const silent=role==="showcase"||role==="experience"||role==="opening"||(role==="social"&&!facts.social);
    const human=["origin","experience","campaign","social"].includes(role);
    const products=["opening","packaging","showcase","experience"].includes(role);
    const physical=facts.box||packaged(facts).length>0;
    const art={brand:b.name,approvedMaterials:facts.core,
      offers:products?facts.offers:facts.offers.map(o=>o.name),
      lettering:role==="lettering"?notes.mark.slice(0,2):undefined,
      meaning:role==="origin"?notes.meaning:undefined,relationship:human?facts.relationship:undefined,
      typefaces:silent?undefined:facts.fonts.filter((f:{role:string})=>/^(display|body)$/i.test(f.role)),
      approvedInk:role==="colour"?facts.colours:undefined,light:facts.light};
    const prompt=[
      "NEW PHOTOGRAPHIC ART DIRECTION. A single finished landscape 1536 × 1024 composition with no border. The input image is only a style and casting reference. Change the camera position, subject scale, visual balance, arrangement and action entirely. Never repeat the reference layout or its lettering.",
      silent?"This is a pure photographic plate. Zero characters, zero writing, zero drawings anywhere on the entire image.":"Identity case study. Art direct this subject with a striking new idea from its own material. Use dramatic contrast of scale, expressive editorial type at a professional typographic standard. One subject per spread. Keep a clean, precise edge. No heading labels, page numbers, footer, template, UI, cards, icons, borders, fake symbols or invented ornament.",
      human||(!physical&&products)?"Any people must be the exact same individuals as the reference, once each, in a different moment. Honest texture, convincing anatomy.":"A tactile still life commission. No people, portraits or faces. No extra props.",
      "NEVER reproduce the reference as a whole. Make this single new composition only: "+task(role,facts),
      products&&!physical?"No invented package or product. Follow the confirmed offer in the reference.":products?"Use only the exact construction, silhouette, proportions, materials and closures in the supplied photograph. Completely BLANK label bands. No lettering anywhere on boxes, lids or products. Leave the pale wraps unprinted so the master is applied separately.":"Keep packages out of view unless the subject requires an abstract cropped material detail. Do not draw a new wordmark.",
      "Context only. Never print the following notes: "+JSON.stringify(art),
      silent?"Absolutely no words, symbols, logo, tagline, line graphics, cards or montage. The new photograph must fill the frame.":role==="campaign"?"Only lettering: “"+campaign+"”":role==="social"?"Make the ONE sentence “"+beats.join(" ")+"” across the three posts, one phrase per image: "+JSON.stringify(beats)+". Profile bio: “"+headline+"”.":role==="lettering"?"Print the two supplied observations about lettering verbatim. Leave a broad, clean light area for the original mark. No other words.":"Write only the short copy called for above. Use a fresh distinct headline of at most five words. Use precise tactile English about a design decision, under 30 words. Never copy the reference headline. No first person, founder testimony, launch, geography, performance claim or description of the design process. Respect all accents. No other words.",
    ].join("\n");
    return {id:"p"+String(i+1).padStart(2,"0"),role,prompt,request:digestOf({prompt,selected,master:b.logo.digest})};
  });
}

export type MountedArtwork={request:string;data:Uint8Array;registration:Impression};
export type ArtworkReader=(job:Exposure,refs:readonly Uint8Array[])=>Promise<MountedArtwork>;

// The selected mood is immutable. Every page is derived again on import.
// This proof has no entitlement to update a customer order or sign a kit.
export async function makeArtworkStudy(b:StudioBrief,master:Uint8Array,id:string,board:Uint8Array,
  evidence:StoryEvidence,read:ArtworkReader,stock:Uint8Array=board){
  const {proofFromArtwork}=await import("./studio-export");
  if(printDigest(master)!==b.logo.digest)throw Error("changed_study_master");
  const mode=selectedArtwork(b,id),source=printDigest(board);
  const selected={id,route:mode.route,source,stock:printDigest(stock)};
  const jobs=studyRequests(b,selected,evidence);
  const boardMeta=await sharp(board,{limitInputPixels:16777216}).metadata();
  if(boardMeta.format!=="png"||boardMeta.width!==1536||boardMeta.height!==1024)throw Error("invalid_study_board");
  const palette=mode.facts.colours as {hex:string;role:string}[];
  const paper=b.boardPaper??palette.find(c=>/^(canvas|background|paper)$/i.test(c.role))?.hex;
  if(!paper||!palette.some(c=>c.hex.toLowerCase()===paper.toLowerCase()))throw Error("unapproved_study_paper");
  const seen=new Set<string>();
  const pages:Buffer[]=[],records=[];
  const pixelKey=async(src:Uint8Array)=>printDigest(await sharp(src,{limitInputPixels:16777216})
    .toColourspace("srgb").ensureAlpha().raw().toBuffer());
  seen.add(await pixelKey(board));
  seen.add(await pixelKey(stock));
  const packs=packaged(mode.facts);
  for(const job of jobs){
    const native=job.role==="typography"?await typeBroadside(b,{
      headline:evidence.campaign,detail:evidence.detail,caption:evidence.caption
    },stock):undefined;
    const {data,registration,request}=native?
      {data:native,registration:{digest:printDigest(native),labels:[]},request:job.request}:
      await read({...job},[new Uint8Array(stock)]);
    if(request!==job.request||printDigest(data)!==registration.digest)throw Error("stale_study_artwork");
    const hash=await pixelKey(data);
    if(seen.has(hash))throw Error("repeated_study_exposure");
    seen.add(hash);
    if(["opening","packaging","showcase"].includes(job.role)&&registration.labels.length<packs.length)
      throw Error("missing_package_print");
    if((job.role==="lettering"&&registration.labels.length!==1)||
      (job.role==="experience"&&packs.length&&!registration.labels.length)||
      (!["opening","packaging","showcase","lettering","experience"].includes(job.role)&&registration.labels.length))
      throw Error("invalid_mark_count");
    const page=await registerArtwork(b,master,data,registration);
    pages.push(page);
    records.push({id:job.id,role:job.role,request,negative:registration.digest,
      registration:digestOf(registration),plate:printDigest(page)});
  }
  const proof=await proofFromArtwork({pages,logo:master,paper});
  return {...proof,receipt:{selected,master:b.logo.digest,records,pages:proof.pages.map(printDigest),
    pdf:printDigest(proof.pdf),release:false}};
}

// Resolve panoramas by commissioning missing image area. Never stretch,
// crop away a post or add empty bars to reach the publication trim.
export function extendSocialPrompt(){
  return "Extend the attached photograph vertically to create a FULL landscape 1536 × 1024 image (aspect 3:2). The original panorama should occupy the middle HALF of the finished image, all the way from left to right. Outpaint the missing space above and below with more of this same genuine scene, continuing the subjects, clothes, background, light and two faint vertical seams. Keep all three panels and every original word, spelling, accent and gesture in their same order and position relative to one another. Only extend the photograph vertically. No new text, no bars, no borders, no new subjects or objects, no duplicate faces. The result should be twice as tall as the original in relation to its width.";
}
