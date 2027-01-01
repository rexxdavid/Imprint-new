import {lookupCatalogueFont} from "./font-catalogue";

export type ApprovedFallbackFamily="Noto Sans"|"Noto Serif";

// Classification is an explicit catalogue decision, not an inference from a
// role name, contrast, or whether a family happens to contain the word Serif.
const serif=new Set([
  "Newsreader","Source Serif 4","Fraunces","Literata","IBM Plex Serif",
  "Lora","Merriweather","Playfair Display","Noto Serif",
]);
const sans=new Set([
  "Bricolage Grotesque","DM Sans","Inter","Source Sans 3","Libre Franklin",
  "IBM Plex Sans","Nunito Sans","Outfit","Manrope","Space Grotesk","Work Sans",
  "Karla","Atkinson Hyperlegible","Plus Jakarta Sans","Figtree","Noto Sans",
  "Recursive","Instrument Sans","Roboto",
]);

/** A single approved family; numeric weight and byte pins are resolved locally. */
export function approvedFontFallbackFamily(request:string):ApprovedFallbackFamily{
  const face=lookupCatalogueFont(request);
  if(!face||face.commercial||!face.licence.verified||!face.licence.redistribution_allowed)
    throw Error("publication_missing_approved_font");
  if(serif.has(face.family))return "Noto Serif";
  if(sans.has(face.family))return "Noto Sans";
  // A future catalogue addition needs an explicit classification before it
  // can silently inherit a fallback with different visual characteristics.
  throw Error("publication_fallback_class_unknown");
}
