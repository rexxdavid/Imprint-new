export const STATUS_HEADING = "Let's see what you've already created.";
export const STATUS_SUB = "You don't have to start from scratch. Tell me what your brand already has.";
export const STATUS_SPOKEN =
  "Let's see what you've already created. You don't have to start from scratch. Tell me what your brand already has.";
export const ROUTE_NOTE = "Final routing depends on the asset audit and client confirmation.";

export const ASSET_DEFS = [
  { key: "name", label: "Brand name", detail: "name" as const },
  { key: "logo", label: "Logo or symbol", detail: "upload" as const },
  { key: "colours", label: "Brand colours", detail: "none" as const },
  { key: "typography", label: "Typography", detail: "none" as const },
  { key: "guidelines", label: "Brand guidelines", detail: "upload" as const },
  { key: "photos", label: "Product photographs", detail: "upload" as const },
  { key: "website", label: "Website", detail: "url" as const },
  { key: "social", label: "Social media accounts", detail: "url" as const },
] as const;

export type AssetKey = (typeof ASSET_DEFS)[number]["key"];
export type Disposition = "keep" | "refine" | "replace";

export type AssetState = {
  key: AssetKey;
  label: string;
  exists: boolean;
  approved: boolean;
  disposition: Disposition | null;
  detail: string;
};

export type BrandStatus = {
  startingFromScratch: boolean;
  assets: AssetState[];
};

export type RouteStep = { id: string; label: string };

const DISPOSITIONS = new Set<Disposition>(["keep", "refine", "replace"]);

export function emptyStatus(): BrandStatus {
  return {
    startingFromScratch: false,
    assets: ASSET_DEFS.map((item) => ({
      key: item.key,
      label: item.label,
      exists: false,
      approved: false,
      disposition: null,
      detail: "",
    })),
  };
}

export function assetOf(status: BrandStatus, key: AssetKey): AssetState {
  return status.assets.find((item) => item.key === key) ?? emptyStatus().assets.find((item) => item.key === key)!;
}

export function normalizeStatus(input: unknown): BrandStatus {
  const base = emptyStatus();
  if (!input || typeof input !== "object") return base;
  const raw = input as { startingFromScratch?: unknown; assets?: unknown };
  if (raw.startingFromScratch === true) return { ...base, startingFromScratch: true };
  if (!Array.isArray(raw.assets)) return base;
  const byKey = new Map<string, unknown>();
  for (const item of raw.assets) {
    if (item && typeof item === "object" && "key" in item) byKey.set(String((item as { key: unknown }).key), item);
  }
  return {
    startingFromScratch: false,
    assets: base.assets.map((item) => {
      const found = byKey.get(item.key) as
        | { exists?: unknown; disposition?: unknown; detail?: unknown }
        | undefined;
      if (!found || found.exists !== true) return item;
      const disposition = DISPOSITIONS.has(found.disposition as Disposition)
        ? (found.disposition as Disposition)
        : null;
      return {
        ...item,
        exists: true,
        disposition,
        approved: disposition === "keep",
        detail: typeof found.detail === "string" ? found.detail.trim().slice(0, 500) : "",
      };
    }),
  };
}

type Presence = "absent" | "undecided" | Disposition;

function presence(status: BrandStatus, key: AssetKey): Presence {
  if (status.startingFromScratch) return "absent";
  const item = assetOf(status, key);
  if (!item.exists) return "absent";
  return item.disposition ?? "undecided";
}

function held(status: BrandStatus, key: AssetKey): boolean {
  const value = presence(status, key);
  return value === "keep" || value === "refine" || value === "undecided";
}

export function proposeRoute(status: BrandStatus, extras?: { alsoNaming?: boolean }): { steps: RouteStep[]; note: string } {
  const name = presence(status, "name");
  const logo = presence(status, "logo");
  const nameKept = name === "keep";
  const noName = name === "absent" || name === "replace";
  const noLogo = logo === "absent" || logo === "replace";
  const steps: RouteStep[] = [{ id: "discovery", label: "Brand Discovery & DNA" }];

  if (noName && noLogo) {
    steps.push(
      { id: "naming", label: "Naming exploration" },
      { id: "logo", label: "Logo development" },
      { id: "identity", label: "Complete missing identity components" },
      { id: "studio", label: "Studio & Marketing as required" },
    );
    return { steps, note: ROUTE_NOTE };
  }

  if (extras?.alsoNaming || name === "replace" || name === "absent") {
    steps.push({ id: "naming", label: "Naming exploration" });
  } else if (name === "refine" || name === "undecided") {
    steps.push({ id: "naming", label: "Naming review" });
  }

  if (logo === "replace" || logo === "absent") steps.push({ id: "logo", label: "Logo development" });
  else steps.push({ id: "logo", label: "Logo review" });

  const colours = presence(status, "colours");
  const type = presence(status, "typography");
  const guidelines = presence(status, "guidelines");
  const identityGap = [colours, type, guidelines].some((item) => item === "absent" || item === "replace" || item === "refine" || item === "undecided");
  if (identityGap || (nameKept && held(status, "logo") && (colours !== "keep" || type !== "keep"))) {
    steps.push({ id: "identity", label: "Complete missing identity components" });
  }

  const marketingGap = [presence(status, "photos"), presence(status, "website"), presence(status, "social")].some(
    (item) => item !== "keep",
  );
  if (marketingGap) steps.push({ id: "studio", label: "Studio & Marketing as required" });

  return { steps, note: ROUTE_NOTE };
}

export function nameIsKept(status: BrandStatus): boolean {
  return presence(status, "name") === "keep";
}

export function wantsNewName(status: BrandStatus): boolean {
  const name = presence(status, "name");
  return status.startingFromScratch || name === "absent" || name === "replace";
}
