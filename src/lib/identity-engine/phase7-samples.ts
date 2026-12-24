// Deterministic Phase 7 production proofs for Early Club and SIDESTEP.
// These files are reconstruction and validation artefacts, not original
// approved artwork. Missing originals and unverified values stay marked.

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { requireIdentitySystem } from "./flag";
import { deriveMonochromeVariant, validateProductionSvg, verifyMonochromeVariants } from "./production-validator";
import { evaluateRenderProofs } from "./render-proofs";
import { reconstructLogo, promoteReconstruction } from "./reconstruction";

export async function writePhase7Samples(input: {
  outDir: string;
  env?: Record<string, string | undefined>;
}): Promise<{ files: string[] }> {
  requireIdentitySystem(input.env);
  await mkdir(input.outDir, { recursive: true });
  const files: string[] = [];

  const brands = [
    {
      slug: "early-club",
      name: "Early Club",
      style: "rounded" as const,
      stacked: true,
      fill: "#3B241A",
      provenance: [
        "Reconstruction proof for First Rise. Not original approved artwork.",
        "Original artwork: missing_original_artwork.",
        "HEX #3B241A is proposed and unverified.",
      ],
    },
    {
      slug: "sidestep",
      name: "SIDESTEP",
      style: "kinetic" as const,
      stacked: false,
      fill: "#111111",
      provenance: [
        "Reconstruction proof for The Flow. Not original approved artwork.",
        "Original artwork: missing_original_artwork.",
        "SIDESTEP fonts and colours remain unspecified. #111111 is a capability proof neutral, not a recovered SIDESTEP colour.",
      ],
    },
  ];

  const readme = [
    "# Phase 7 production validation proofs",
    "",
    "These files are deterministic production-validator and render-proof artefacts.",
    "They are **not** the original approved Early Club or SIDESTEP artwork.",
    "Both fixtures mark original artwork as `missing_original_artwork`.",
    "Early Club HEX values remain **unverified**. SIDESTEP fonts and colours remain **unspecified**.",
    "No verified HEX or original artwork has been fabricated.",
    "",
  ];

  for (const brand of brands) {
    const reconstructed = reconstructLogo({
      approved_name: brand.name,
      track: "A",
      source: { kind: "vector_blueprint" },
      style: brand.style,
      stacked: brand.stacked,
      fill: brand.fill,
      env: input.env,
    });
    const production = promoteReconstruction(promoteReconstruction(reconstructed, "reviewed"), "production_ready");
    const validation = validateProductionSvg(production.svg);
    const mono = verifyMonochromeVariants(production.svg);
    const proofs = evaluateRenderProofs(production.svg);
    const black = deriveMonochromeVariant(production.svg, "black_on_white");
    const white = deriveMonochromeVariant(production.svg, "white_on_black");

    const artefacts: [string, string][] = [
      [brand.slug + "-production-full-colour.svg", production.svg],
      [brand.slug + "-production-mono-black.svg", black.svg],
      [brand.slug + "-production-mono-white.svg", white.svg],
      [brand.slug + "-production-validation.json", JSON.stringify({
        brand: brand.name,
        provenance: brand.provenance,
        original_artwork: "missing_original_artwork",
        validation,
        monochrome: { status: mono.status, checks: mono.checks },
      }, null, 2) + "\n"],
      [brand.slug + "-render-proofs.json", JSON.stringify({
        brand: brand.name,
        provenance: brand.provenance,
        original_artwork: "missing_original_artwork",
        proofs,
      }, null, 2) + "\n"],
    ];
    for (const [file, body] of artefacts) {
      await writeFile(path.join(input.outDir, file), body);
      files.push(file);
      readme.push("- `" + file + "` — " + brand.provenance[0]);
    }
  }

  await writeFile(path.join(input.outDir, "README.md"), readme.join("\n") + "\n");
  files.push("README.md");
  return { files };
}
