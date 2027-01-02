import { versionRef } from "./digest";
import { VISUAL_LANGUAGE_VERSION, type IdentityVisualLanguageProfile } from "./types";

export function emptyVisualLanguageProfile(version = 1): IdentityVisualLanguageProfile {
  const body = {
    supporting_graphic_devices: { optional: true as const, devices: [] as string[], rationale: "Supporting graphics are optional and used only when they belong to this brand." },
    photography_imagery_direction: "",
    composition_layout_principles: [] as string[],
    shapes_patterns_textures: [] as string[],
    whitespace_visual_density: "",
    visual_rhythm_hierarchy: [] as string[],
    treatment: "restrained" as const,
    permitted_decorative_elements: [] as string[],
    prohibited_decorative_elements: [] as string[],
    brand_specific_visual_rules: [] as string[],
  };
  return {
    schema: VISUAL_LANGUAGE_VERSION,
    profile: versionRef("visual-language", version, body),
    ...body,
  };
}

export function buildVisualLanguageProfile(
  input: Partial<Omit<IdentityVisualLanguageProfile, "schema" | "profile">> & { version?: number } = {},
): IdentityVisualLanguageProfile {
  const blank = emptyVisualLanguageProfile(input.version ?? 1);
  const body = {
    supporting_graphic_devices: {
      optional: true as const,
      devices: input.supporting_graphic_devices?.devices ?? blank.supporting_graphic_devices.devices,
      rationale: input.supporting_graphic_devices?.rationale ?? blank.supporting_graphic_devices.rationale,
    },
    photography_imagery_direction: input.photography_imagery_direction ?? blank.photography_imagery_direction,
    composition_layout_principles: input.composition_layout_principles ?? blank.composition_layout_principles,
    shapes_patterns_textures: input.shapes_patterns_textures ?? blank.shapes_patterns_textures,
    whitespace_visual_density: input.whitespace_visual_density ?? blank.whitespace_visual_density,
    visual_rhythm_hierarchy: input.visual_rhythm_hierarchy ?? blank.visual_rhythm_hierarchy,
    treatment: input.treatment ?? blank.treatment,
    permitted_decorative_elements: input.permitted_decorative_elements ?? blank.permitted_decorative_elements,
    prohibited_decorative_elements: input.prohibited_decorative_elements ?? blank.prohibited_decorative_elements,
    brand_specific_visual_rules: input.brand_specific_visual_rules ?? blank.brand_specific_visual_rules,
  };
  return {
    schema: VISUAL_LANGUAGE_VERSION,
    profile: versionRef("visual-language", input.version ?? 1, body),
    ...body,
  };
}

export function validateVisualLanguageProfile(profile: IdentityVisualLanguageProfile): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (profile.schema !== VISUAL_LANGUAGE_VERSION) errors.push("visual_language_schema");
  if (profile.supporting_graphic_devices.optional !== true) errors.push("supporting_graphics_must_be_optional");
  if (!["expressive", "restrained", "mixed"].includes(profile.treatment)) errors.push("treatment");
  if (!profile.profile.digest) errors.push("visual_language_digest");
  return { ok: errors.length === 0, errors };
}
