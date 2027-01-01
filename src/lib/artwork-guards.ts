// Shared by the Identity and Studio image paths. These are delivery constraints,
// not a style prescription: the image can take any expressive form within them.
export const DEVICE_FREE_ARTWORK_INSTRUCTION="Do not show phones, smartphones, laptops, tablets, monitors, televisions, device mockups or screen frames anywhere in the artwork, including secondary details, reflections, backgrounds and unselected directions. Show social and digital designs as independent artwork without a device or screen frame.";

export const ARTWORK_DEVICE_KEYS=["phone","laptop","tablet","screen_frame"] as const;
export type ArtworkDevice=typeof ARTWORK_DEVICE_KEYS[number];
export type ArtworkInspection={inspected:true;devices:Record<ArtworkDevice,boolean>;visibleText:string[]};
export type ArtworkHoldCode="studio_text_reader_unavailable"|"studio_text_reader_failed"|
  "studio_avoid_word_detected"|"studio_device_detected"|"studio_visual_check_unavailable";
export class ArtworkRepairHold extends Error {
  readonly repairHold=true;
  constructor(readonly code:ArtworkHoldCode){super(code);this.name="ArtworkRepairHold";}
}

const normal=(s:string)=>s.normalize("NFKD").toLowerCase().replace(/\p{M}/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
// Match founder-approved words/phrases, never substrings such as Glow in glowworm.
// The list is not inferred from a general creative direction or a product name.
export function assertVisibleArtworkText(text:string,excludedWords:readonly string[]=[]){
  const visible=" "+normal(text)+" ";
  if(excludedWords.some(word=>normal(word)&&visible.includes(" "+normal(word)+" ")))
    throw new ArtworkRepairHold("studio_avoid_word_detected");
}

export const artworkInspectionSchema={type:"object",additionalProperties:false,required:["inspected","devices","visibleText"],properties:{
  inspected:{type:"boolean"},devices:{type:"object",additionalProperties:false,required:[...ARTWORK_DEVICE_KEYS],
    properties:Object.fromEntries(ARTWORK_DEVICE_KEYS.map(key=>[key,{type:"boolean"}]))},
  visibleText:{type:"array",maxItems:80,items:{type:"string",maxLength:400}}
}};
export const artworkInspectionBrief="Inspect the actual supplied image, including all inset panels, backgrounds, reflections and small applications. Do not infer from its prompt or title. Report whether a phone/smartphone, laptop, tablet, or a monitor/television/device screen frame appears anywhere. Plain printed posters or independent campaign artwork without a screen frame are allowed. Transcribe all legible visible text exactly into visibleText. Set inspected=true only if you can inspect the image. If uncertain about an object, inspect it carefully; do not invent a device from a plain rectangle. Return only the requested report.";

// A vision report must explicitly cover each prohibited device category. An OCR
// transcript alone is never proof that an unlabelled device is absent.
export function assertArtworkInspection(value:unknown,excludedWords:readonly string[]=[]):ArtworkInspection {
  if(!value||typeof value!=="object"||Array.isArray(value))throw new ArtworkRepairHold("studio_visual_check_unavailable");
  const report=value as Partial<ArtworkInspection>;
  if(report.inspected!==true||!report.devices||typeof report.devices!=="object"||Array.isArray(report.devices)||
    !ARTWORK_DEVICE_KEYS.every(key=>typeof report.devices?.[key]==="boolean")||!Array.isArray(report.visibleText)||
    report.visibleText.length>80||report.visibleText.some(text=>typeof text!=="string"||text.length>400))
    throw new ArtworkRepairHold("studio_visual_check_unavailable");
  if(ARTWORK_DEVICE_KEYS.some(key=>report.devices?.[key]))throw new ArtworkRepairHold("studio_device_detected");
  assertVisibleArtworkText(report.visibleText.join("\n"),excludedWords);
  return report as ArtworkInspection;
}
