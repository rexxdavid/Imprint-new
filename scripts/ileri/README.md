# Local Ìlérí journey

Run from the project root on an isolated branch. The replay uses React, esbuild, tsx, Sharp and Fontkit from a local dependency cache. Use Node 24 and Chromium. It writes only to sibling work and outputs directories. No database URL, model, key, microphone, browser profile or running Next server is needed. All routes are local fixtures. A simulated approval here cannot release a real project.

## Prepare a signed test proof

1. Run `python3 scripts/ileri/load-identity.py /path/Ileri_brand_kit_as_delivered.zip /path/Ileri_extras.zip` and `node scripts/ileri/build.cjs`. This prepares the starter directions and isolated Identity and Discovery bundles.
2. Run `node scripts/ileri/server.cjs` and keep it open. Use only its printed loopback origin. Open `/?part=identity` there. Wait for 32 checkpoints at each size. This seed pass deliberately includes the immediate status check, the separate reviewer response and both founder decisions.
3. Run `node --import tsx scripts/ileri/studio-assets.ts`. Both reviewed SVGs must agree. The production exporter prepares and verifies a local test ZIP in `../work/studio/`. The two approved logo files must match the supplied artwork. The 51 production derivatives use the original vector. Packaging and case layouts are local mockups. An optional extension cannot be silently added to the confirmed product range.
4. Run `node scripts/ileri/build.cjs journey studio`. Open the printed origin at `/` for the joined path, including the three download buttons. Wait for 120 checkpoints at each size. These runs check the actual chosen name, original text, price, location, corrected channels, both leads, proposed concept and the signed master. The runner cancels only the final browser file save and verifies the download blobs. The closing action must succeed.
5. Open `/?reduce=1` for the JS reduced-motion path. It preserves the full-motion records. It does not change OS or CSS preferences. Use the same rendering engine for the seed and the connected run. If a master differs, investigate before reseeding. The optional JSDOM runner can exercise individual components with a separate canvas implementation. It cannot certify layout or reuse a browser-signed traced SVG reliably.

## Run Dawnfold after Ìlérí

Use a fresh shell in the same checkout. Keep the server and all build commands for each founder in their own environment. Dawnfold uses locally drawn marks and requires no supplied kit. The approvals, interview replies, name shortlist and image scenes are fixtures. This replay cannot produce a live model score.

1. Set `export IMPRINT_TRIAL=dawnfold` in both the build and server shells. Run `node scripts/dawnfold/marks.cjs` and `node scripts/ileri/build.cjs`.
2. Start `node scripts/ileri/server.cjs`. Open its printed loopback URL at `/?part=identity` and wait for 32 checkpoints at each width.
3. Run `node --import tsx scripts/dawnfold/studio-assets.ts`, then `node --import tsx scripts/dawnfold/check-delivery.ts`. Run `node --import tsx scripts/dawnfold/icon-proof.cjs` for a separate compact icon proposal. It leaves the signed kit intact.
4. Run `node scripts/ileri/build.cjs journey studio`. Follow steps 4 and 5 above at the Dawnfold origin. Its files stay in `../work/dawnfold/`. Unset `IMPRINT_TRIAL` to return to Ìlérí.

## Build and verify the comparison

Optionally set `IMPRINT_COMPARISON_DIR` in both shells before starting the server to keep a new set of portable HTML files separate from a previous run.

Supply three local inputs from the original demo package. Use the 83-scene v3 comparison index, its font notices and the complete Studio fragment. Only the demo side of the index is read for display. Its two split boundaries dropped shared motion styles, restored for three rows from the fragment. The Demo motion control can reveal their unmodified captures.

```sh
node scripts/ileri/pack.cjs "$REFERENCE_INDEX" "$FONT_NOTICES" "$STUDIO_FRAGMENT"
```

Open `/compare?audit=1` at the same origin. After 240 measurements, run `node scripts/ileri/verify.cjs`. It checks the saved bodies, dimensions, motion samples, assets and proof digests and writes the table to `../work/compare/rows.md`. Open `/compare` for playback. The portable output works without the server.

The left side retains the example brands. The right uses connected browser captures. The time slider uses original CSS keyframes, saved Web Animations and a seekable copy of the opening canvas. Research uses a bounded sample of a loop. The comparison checks the multiplicity, timing and resolved frames of each animation. Fingerprints land relative to the measured word or illustration. The logo selection check must be fully gone by 594 ms, before either letter becomes visible. This intentional correction leaves the original demo untouched. The two identical Core references share a transition. The approval action stays separate.

The browser checks use local replies. Reviewer decisions, physical devices, live interviews, external services and native database acceptance are separate. To exercise persisted migration recovery locally, run `node --import tsx --test tests/local-postgres.mjs`. The default uses an isolated disk-backed PGlite database. No caller database URL is used.
