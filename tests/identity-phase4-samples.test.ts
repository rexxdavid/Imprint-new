import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { developTypographySystem } from "../src/lib/identity-engine/typography-engine";
import { developColourArchitecture } from "../src/lib/identity-engine/colour-engine";
import { writePhase4Samples } from "../src/lib/identity-engine/phase4-samples";
import { earlyClubFixture, sidestepFixture } from "../src/lib/identity-engine/calibration-fixtures";
import { EARLY_LOGO, ON, SIDE_LOGO, phase4Brand } from "./identity-phase4-helpers";

test("Phase 4 sample proofs are inspectable and preserve calibration provenance", async () => {
  const early = await phase4Brand({ kind: "early", session_id: "phase4-samples-early" });
  const side = await phase4Brand({ kind: "sidestep", session_id: "phase4-samples-side" });
  const earlyType = developTypographySystem({
    context: early.context, profile: early.profile, selected_logo: early.selected_logo, logo: EARLY_LOGO, calibration: earlyClubFixture(), env: ON,
  });
  const earlyColour = developColourArchitecture({
    context: early.context, profile: early.profile, selected_logo: early.selected_logo, calibration: earlyClubFixture(), env: ON,
  });
  const sideType = developTypographySystem({
    context: side.context, profile: side.profile, selected_logo: side.selected_logo, logo: SIDE_LOGO, calibration: sidestepFixture(), env: ON,
  });
  const sideColour = developColourArchitecture({
    context: side.context, profile: side.profile, selected_logo: side.selected_logo, calibration: sidestepFixture(), env: ON,
  });
  const outDir = path.join(process.cwd(), "docs/phase4-samples");
  const written = await writePhase4Samples({
    outDir,
    early: { typography: earlyType, colour: earlyColour },
    sidestep: { typography: sideType, colour: sideColour },
    env: ON,
  });
  assert.ok(written.files.includes("early-club-typography-hierarchy.html"));
  const earlyHtml = await readFile(path.join(outDir, "early-club-typography-hierarchy.html"), "utf8");
  assert.match(earlyHtml, /Bricolage Grotesque ExtraBold/);
  assert.match(earlyHtml, /DM Sans/);
  assert.doesNotMatch(earlyHtml, /font-family: "Newsreader"/);
  assert.doesNotMatch(earlyHtml, /font-family: "Inter"/);
  const earlyColourHtml = await readFile(path.join(outDir, "early-club-colour-architecture.html"), "utf8");
  assert.match(earlyColourHtml, /#3B241A/);
  assert.match(earlyColourHtml, /unverified/);
  assert.match(earlyColourHtml, /approximate: true/);
  const sideHtml = await readFile(path.join(outDir, "sidestep-colour-architecture.html"), "utf8");
  assert.match(sideHtml, /unspecified/);
  assert.doesNotMatch(sideHtml, /#3B241A|#D6530A/);
  const readme = await readFile(path.join(outDir, "README.md"), "utf8");
  assert.match(readme, /unverified/);
  assert.match(readme, /unspecified/);
  assert.match(readme, /not.*original approved/i);
});
