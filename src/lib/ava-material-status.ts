import { emptyStatus, type BrandStatus, type Disposition } from "./status";
import type { AvaMaterials } from "./ava-materials";

// Feed only explicit inventory choices to the existing route builder. Missing
// assets are not proof of approval. A conflicting set of instructions needs
// consultant review, never an automatic replacement of a protected asset.
export function materialStatus(materials: AvaMaterials): BrandStatus {
  const status = emptyStatus();
  const all = [...materials.assets, ...materials.uploads];
  for (const asset of status.assets) {
    const matches = all.filter(item => (item.kind === "photography" ? "photos" : item.kind) === asset.key);
    if (!matches.length) continue;
    const decisions = new Set(matches.map(x => x.disposition ?? "undecided"));
    let choice: Disposition | null = null;
    if (decisions.size === 1) {
      const first = matches[0].disposition;
      if (first === "keep" || first === "refine" || first === "replace") choice = first;
    }
    asset.exists = true;
    asset.approved = choice === "keep";
    asset.disposition = choice;
    asset.detail = [...new Set(matches.map(x => x.note))].join(" · ").slice(0,500);
  }
  return status;
}
