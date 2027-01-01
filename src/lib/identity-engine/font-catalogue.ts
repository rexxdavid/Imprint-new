// Verified open-licence font catalogue for Engine 22. Commercial and restricted
// faces are recorded with an explicit clearance flag and are never marked open.

import { FONT_CATALOGUE_VERSION, type CatalogueFont, type FontAvailability, type TypefaceChoice } from "./types";

const OFL = "https://openfontlicense.org";
const APACHE = "https://www.apache.org/licenses/LICENSE-2.0";

function openFont(input: {
  family: string;
  aliases?: string[];
  foundry: string;
  weights: number[];
  contrast: CatalogueFont["optical_traits"]["contrast"];
  width?: CatalogueFont["optical_traits"]["width"];
  terminals: CatalogueFont["optical_traits"]["terminals"];
  personality: string[];
  licence?: "OFL" | "Apache";
  source: string;
}): CatalogueFont {
  const type = input.licence ?? "OFL";
  return {
    family: input.family,
    aliases: input.aliases ?? [],
    foundry: input.foundry,
    weights: input.weights,
    optical_traits: {
      contrast: input.contrast,
      width: input.width ?? "normal",
      terminals: input.terminals,
      personality: input.personality,
    },
    licence: {
      type,
      verified: true,
      source: input.source,
      redistribution_allowed: true,
      commercial_clearance_required: false,
    },
    availability: "catalogue_verified",
    commercial: false,
  };
}

function commercialFont(input: {
  family: string;
  foundry: string;
  weights: number[];
  contrast: CatalogueFont["optical_traits"]["contrast"];
  terminals: CatalogueFont["optical_traits"]["terminals"];
  personality: string[];
  source: string;
}): CatalogueFont {
  return {
    family: input.family,
    aliases: [],
    foundry: input.foundry,
    weights: input.weights,
    optical_traits: {
      contrast: input.contrast,
      width: "normal",
      terminals: input.terminals,
      personality: input.personality,
    },
    licence: {
      type: "commercial",
      verified: true,
      source: input.source,
      redistribution_allowed: false,
      commercial_clearance_required: true,
    },
    availability: "commercial_licence_required",
    commercial: true,
  };
}

export const FONT_CATALOGUE: CatalogueFont[] = [
  openFont({
    family: "Bricolage Grotesque",
    aliases: ["Bricolage Grotesque ExtraBold", "Bricolage Grotesque Extra Bold"],
    foundry: "Mathieu Triay",
    weights: [200, 300, 400, 500, 600, 700, 800],
    contrast: "medium",
    terminals: "rounded",
    personality: ["friendly", "expressive", "bold", "approachable"],
    source: OFL + " ; Google Fonts: Bricolage Grotesque (SIL OFL 1.1)",
  }),
  openFont({
    family: "DM Sans",
    foundry: "Colophon Foundry",
    weights: [400, 500, 700],
    contrast: "low",
    terminals: "rounded",
    personality: ["quiet", "functional", "readable", "supporting"],
    source: OFL + " ; Google Fonts: DM Sans (SIL OFL 1.1)",
  }),
  openFont({
    family: "Newsreader",
    foundry: "Production Type",
    weights: [400, 500, 600, 700],
    contrast: "high",
    terminals: "sharp",
    personality: ["editorial", "literary", "serif"],
    source: OFL + " ; Google Fonts: Newsreader (SIL OFL 1.1)",
  }),
  openFont({
    family: "Inter",
    foundry: "Rasmus Andersson",
    weights: [400, 500, 600, 700],
    contrast: "low",
    terminals: "mixed",
    personality: ["neutral", "ui", "generic-habit-risk"],
    source: OFL + " ; Google Fonts: Inter (SIL OFL 1.1)",
  }),
  openFont({
    family: "Source Sans 3",
    aliases: ["Source Sans Pro"],
    foundry: "Adobe",
    weights: [400, 600, 700],
    contrast: "low",
    terminals: "mixed",
    personality: ["functional", "readable"],
    source: OFL + " ; Adobe Source Sans 3 (SIL OFL 1.1)",
  }),
  openFont({
    family: "Source Serif 4",
    foundry: "Adobe",
    weights: [400, 600, 700],
    contrast: "medium",
    terminals: "sharp",
    personality: ["editorial", "readable"],
    source: OFL + " ; Adobe Source Serif 4 (SIL OFL 1.1)",
  }),
  openFont({
    family: "Libre Franklin",
    foundry: "Impallari Type",
    weights: [400, 600, 700, 800],
    contrast: "low",
    terminals: "mixed",
    personality: ["grotesque", "sturdy"],
    source: OFL + " ; Google Fonts: Libre Franklin (SIL OFL 1.1)",
  }),
  openFont({
    family: "Fraunces",
    foundry: "Undercase Type",
    weights: [400, 600, 700, 800],
    contrast: "high",
    terminals: "mixed",
    personality: ["soft-serif", "expressive", "warm"],
    source: OFL + " ; Google Fonts: Fraunces (SIL OFL 1.1)",
  }),
  openFont({
    family: "Literata",
    foundry: "TypeTogether",
    weights: [400, 600, 700],
    contrast: "medium",
    terminals: "mixed",
    personality: ["literary", "readable"],
    source: OFL + " ; Google Fonts: Literata (SIL OFL 1.1)",
  }),
  openFont({
    family: "IBM Plex Sans",
    foundry: "IBM / Bold Monday",
    weights: [400, 500, 600, 700],
    contrast: "low",
    terminals: "mixed",
    personality: ["technical", "neutral", "ui"],
    source: OFL + " ; IBM Plex (SIL OFL 1.1)",
  }),
  openFont({
    family: "IBM Plex Serif",
    foundry: "IBM / Bold Monday",
    weights: [400, 600, 700],
    contrast: "medium",
    terminals: "sharp",
    personality: ["technical", "editorial"],
    source: OFL + " ; IBM Plex (SIL OFL 1.1)",
  }),
  openFont({
    family: "Nunito Sans",
    foundry: "Vernon Adams / Jacques Le Bailly",
    weights: [400, 600, 700, 800],
    contrast: "low",
    terminals: "rounded",
    personality: ["friendly", "rounded", "approachable"],
    source: OFL + " ; Google Fonts: Nunito Sans (SIL OFL 1.1)",
  }),
  openFont({
    family: "Outfit",
    foundry: "Rodrigo Fuenzalida / Outfitio",
    weights: [400, 500, 600, 700, 800],
    contrast: "low",
    terminals: "rounded",
    personality: ["geometric", "contemporary"],
    source: OFL + " ; Google Fonts: Outfit (SIL OFL 1.1)",
  }),
  openFont({
    family: "Manrope",
    foundry: "Mikhail Sharanda",
    weights: [400, 500, 600, 700, 800],
    contrast: "low",
    terminals: "mixed",
    personality: ["contemporary", "semi-rounded"],
    source: OFL + " ; Google Fonts: Manrope (SIL OFL 1.1)",
  }),
  openFont({
    family: "Space Grotesk",
    foundry: "Florian Karsten",
    weights: [400, 500, 600, 700],
    contrast: "low",
    terminals: "sharp",
    personality: ["technical", "contemporary"],
    source: OFL + " ; Google Fonts: Space Grotesk (SIL OFL 1.1)",
  }),
  openFont({
    family: "Work Sans",
    foundry: "Wei Huang",
    weights: [400, 500, 600, 700],
    contrast: "low",
    terminals: "mixed",
    personality: ["grotesque", "functional"],
    source: OFL + " ; Google Fonts: Work Sans (SIL OFL 1.1)",
  }),
  openFont({
    family: "Karla",
    foundry: "Jonny Pinhorn",
    weights: [400, 500, 700],
    contrast: "low",
    terminals: "mixed",
    personality: ["grotesque", "quirky"],
    source: OFL + " ; Google Fonts: Karla (SIL OFL 1.1)",
  }),
  openFont({
    family: "Lora",
    foundry: "Cyreal",
    weights: [400, 500, 600, 700],
    contrast: "medium",
    terminals: "mixed",
    personality: ["calligraphic", "readable"],
    source: OFL + " ; Google Fonts: Lora (SIL OFL 1.1)",
  }),
  openFont({
    family: "Merriweather",
    foundry: "Sorkin Type",
    weights: [400, 700, 900],
    contrast: "medium",
    terminals: "mixed",
    personality: ["sturdy-serif", "readable"],
    source: OFL + " ; Google Fonts: Merriweather (SIL OFL 1.1)",
  }),
  openFont({
    family: "Playfair Display",
    foundry: "Claus Eggers Sørensen",
    weights: [400, 600, 700, 800],
    contrast: "high",
    terminals: "sharp",
    personality: ["display-serif", "fashion", "high-contrast"],
    source: OFL + " ; Google Fonts: Playfair Display (SIL OFL 1.1)",
  }),
  openFont({
    family: "Atkinson Hyperlegible",
    foundry: "Braille Institute",
    weights: [400, 700],
    contrast: "low",
    terminals: "mixed",
    personality: ["accessible", "readable", "ui"],
    source: OFL + " ; Braille Institute Atkinson Hyperlegible (SIL OFL 1.1)",
  }),
  openFont({
    family: "Plus Jakarta Sans",
    foundry: "Tokotype",
    weights: [400, 500, 600, 700, 800],
    contrast: "low",
    terminals: "mixed",
    personality: ["contemporary", "friendly"],
    source: OFL + " ; Google Fonts: Plus Jakarta Sans (SIL OFL 1.1)",
  }),
  openFont({
    family: "Figtree",
    foundry: "Erik Kennedy",
    weights: [400, 500, 600, 700, 800],
    contrast: "low",
    terminals: "rounded",
    personality: ["friendly", "geometric"],
    source: OFL + " ; Google Fonts: Figtree (SIL OFL 1.1)",
  }),
  openFont({
    family: "Noto Sans",
    foundry: "Google",
    // Installed OFL normal cuts cover every approved primary numeric weight;
    // controlled publication fallbacks never approximate or synthesize a cut.
    weights: [200, 300, 400, 500, 600, 700, 800, 900],
    contrast: "low",
    terminals: "mixed",
    personality: ["neutral", "multilingual"],
    source: OFL + " ; Google Noto (SIL OFL 1.1)",
  }),
  openFont({
    family: "Noto Serif",
    foundry: "Google",
    // The installed OFL cuts provide the same exact-weight coverage for serif
    // fallback roles as Noto Sans does for sans roles.
    weights: [200, 300, 400, 500, 600, 700, 800, 900],
    contrast: "medium",
    terminals: "sharp",
    personality: ["neutral-serif", "multilingual"],
    source: OFL + " ; Google Noto (SIL OFL 1.1)",
  }),
  openFont({
    family: "Recursive",
    foundry: "Arrow Type",
    weights: [400, 600, 700, 800],
    contrast: "low",
    terminals: "mixed",
    personality: ["variable", "casual-to-linear"],
    source: OFL + " ; Google Fonts: Recursive (SIL OFL 1.1)",
  }),
  openFont({
    family: "Instrument Sans",
    foundry: "Instrument",
    weights: [400, 500, 600, 700],
    contrast: "low",
    terminals: "mixed",
    personality: ["contemporary", "quiet"],
    source: OFL + " ; Google Fonts: Instrument Sans (SIL OFL 1.1)",
  }),
  openFont({
    family: "Roboto",
    foundry: "Christian Robertson",
    weights: [400, 500, 700],
    contrast: "low",
    terminals: "mixed",
    personality: ["neo-grotesque", "ui"],
    licence: "Apache",
    source: APACHE + " ; Google Fonts: Roboto (Apache-2.0)",
  }),
  commercialFont({
    family: "Helvetica Neue",
    foundry: "Linotype / Monotype",
    weights: [400, 500, 700],
    contrast: "low",
    terminals: "sharp",
    personality: ["neo-grotesque", "commercial"],
    source: "Monotype / Linotype commercial licence; not an open-licence face",
  }),
  commercialFont({
    family: "Gotham",
    foundry: "Hoefler&Co",
    weights: [400, 500, 700],
    contrast: "low",
    terminals: "mixed",
    personality: ["geometric", "commercial"],
    source: "Hoefler&Co commercial licence; not an open-licence face",
  }),
  commercialFont({
    family: "Futura PT",
    foundry: "ParaType",
    weights: [400, 500, 700],
    contrast: "low",
    terminals: "sharp",
    personality: ["geometric", "commercial"],
    source: "ParaType commercial licence; not an open-licence face",
  }),
  commercialFont({
    family: "Proxima Nova",
    foundry: "Mark Simonson Studio",
    weights: [400, 600, 700],
    contrast: "low",
    terminals: "mixed",
    personality: ["geometric", "commercial"],
    source: "Mark Simonson Studio commercial licence; not an open-licence face",
  }),
  commercialFont({
    family: "Avenir Next",
    foundry: "Linotype",
    weights: [400, 500, 700],
    contrast: "low",
    terminals: "mixed",
    personality: ["geometric", "commercial"],
    source: "Linotype commercial licence; not an open-licence face",
  }),
];

function normalizeFamily(value: string): string {
  return value.trim().toLowerCase().replace(/["']/g, "").replace(/\s+/g, " ");
}

export function catalogueVersion(): typeof FONT_CATALOGUE_VERSION {
  return FONT_CATALOGUE_VERSION;
}

export function lookupCatalogueFont(family: string): CatalogueFont | undefined {
  const needle = normalizeFamily(family);
  return FONT_CATALOGUE.find((font) => {
    if (normalizeFamily(font.family) === needle) return true;
    return font.aliases.some((alias) => normalizeFamily(alias) === needle);
  });
}

export function assertNeverMarksCommercialAsOpen(font: CatalogueFont): boolean {
  if (!font.commercial) return font.licence.type !== "commercial" && font.availability !== "commercial_licence_required";
  return font.licence.type === "commercial"
    && font.availability === "commercial_licence_required"
    && font.licence.commercial_clearance_required === true
    && font.licence.redistribution_allowed === false;
}

export function resolveTypefaceChoice(input: {
  family: string;
  weights_used: number[];
  justification: string;
  allow_commercial?: boolean;
}): TypefaceChoice {
  const found = lookupCatalogueFont(input.family);
  if (!found) {
    return {
      family: input.family,
      weights_used: input.weights_used,
      licence: { type: "commercial", verified: false, source: "unlisted_family", redistribution_allowed: false },
      availability: "unavailable",
      commercial_clearance_required: true,
      justification: input.justification,
    };
  }
  if (found.commercial && !input.allow_commercial) {
    return {
      family: found.family,
      foundry: found.foundry,
      weights_used: input.weights_used,
      licence: {
        type: "commercial",
        verified: found.licence.verified,
        source: found.licence.source,
        redistribution_allowed: false,
      },
      availability: "commercial_licence_required",
      commercial_clearance_required: true,
      justification: input.justification,
    };
  }
  const availability: FontAvailability = found.commercial ? "commercial_licence_required" : "catalogue_verified";
  return {
    family: input.family,
    foundry: found.foundry,
    weights_used: input.weights_used,
    licence: {
      type: found.licence.type,
      verified: found.licence.verified,
      source: found.licence.source,
      redistribution_allowed: found.licence.redistribution_allowed,
    },
    availability,
    commercial_clearance_required: found.licence.commercial_clearance_required,
    justification: input.justification,
  };
}

export function catalogueIntegrity(): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  for (const font of FONT_CATALOGUE) {
    if (!assertNeverMarksCommercialAsOpen(font)) errors.push("commercial_marked_open:" + font.family);
    if (!font.licence.verified || !font.licence.source.trim()) errors.push("licence_unverified:" + font.family);
    if (!font.commercial && font.licence.type === "commercial") errors.push("open_font_marked_commercial:" + font.family);
    if (font.commercial && (font.licence.type === "OFL" || font.licence.type === "Apache" || font.licence.type === "other_open")) {
      errors.push("commercial_false_open:" + font.family);
    }
  }
  return { ok: errors.length === 0, errors };
}
