# Internal photography checks

## Live Studio studies

The server can commission a photographic case study after application approval. The director researches published work for the approved category and market, checks at least two relevant sources, and connects each planned view to a cited design decision. The director and critic see the selected board, master artwork and three approved applications. Each photograph uses its own approved application. Views of the same set of products also reference the cover for consistency. Only confirmed products can lead. The editor can keep the original presentation for work that does not benefit from a product shoot.

When chosen, this treatment uses a cover, a close-up and a view of each approved application. A separate visual check compares the set to the original art before assembly. Only the case presentation and corresponding mobile views use those photographs in place of illustrated applications. The signed applications, sketches, board and guide stay intact in the kit. Human release review is still mandatory. These newly photographed views cannot guarantee pixel identity with the originals. Operators can select the original pixel-preserving method with `IMPRINT_STUDIO_PHOTOGRAPHY=protected`. Existing editions retain their original method.

To test on the existing signed local handoffs, use Node 24 and run the following from the repository root. The first two commands are offline.

```sh
node --import tsx scripts/photography/live.ts --check ileri
node --import tsx scripts/photography/live.ts --check dawnfold
```

Only run the following with authorization for paid calls, a local OCR worker and the three Studio settings supplied privately to the process. These are `IMPRINT_STUDIO_OPENAI_KEY`, `IMPRINT_STUDIO_TEXT_MODEL` and `IMPRINT_STUDIO_IMAGE_MODEL`. Keep all credentials outside the repository.

```sh
node --import tsx scripts/photography/live.ts --live ileri
node --import tsx scripts/photography/live.ts --live dawnfold
```

Both use the production worker and configured provider. They start at the approved application handoff and preserve the reviewed story. The local store replaces the hosted database, with no customer session or publication. It holds the research, image outputs and receipts in a private directory under `../work/engine-live/`. Only an automatically checked case study waiting for private release review is written to the brand folder as `case.pdf`.

The local default is ten dispatches per brand. Set `IMPRINT_LOCAL_CASE_CALLS` to a value from 1 to 15 within the authorization for that run. A full set with a correction to each frame and a second review takes 14 calls. Interrupted dispatches also count. The limit counts requests and does not estimate price. Repeating the same command resumes saved work. A request with an uncertain outcome blocks further spending until reconciled. Do not erase a journal to retry it. Production uses its own operator grant.

When three or four views pass and together show every confirmed hero, the editor can use the original application layout. The best available product view opens the case, a supporting photograph accompanies the core elements, and the remaining photographs close it. All three approved applications retain their original artwork. Only views that passed every criterion enter the PDF, mobile spreads or archive. The selection is recomputed from the signed-off application inputs and the provider's bound report at assembly and inspection. The human release check remains mandatory.

If there are too few verified views, the worker stops before assembly. For an operator-authorized local retouch only, use `--retouch` in place of `--live` and set the cumulative call limit explicitly. This mode requires the held project, its exact photographs and the saved review. It permits one targeted edit per outstanding frame and one fresh evaluation of the complete set, up to six additional dispatches and 21 total. It cannot start another shoot, accept a substitute file, repeat an edit or approve a delivery. A further hold requires operator attention.

Use `--assemble` to apply the same selection to a fully evaluated local shoot without provider access. Supply only the two original model identifiers for the journal binding and configure the local OCR worker. The provider is disabled and reservations are refused.

For a private visual inspection of a disputed price reading on a photograph, `--proof` rechecks the complete edition, then reads the affected images with the independent classic Tesseract model. It requires recognizable product words and no confirmed amount or contradictory claim. Only the existing internal reviewer PDF can be copied to `private-proof.pdf`. The recorded issue stays in place. The command cannot approve a delivery, remove a hold or call a provider.

## Offline tests of original artwork preservation

Run from the repository root with the project dependencies installed. Use the two local Studio fixtures from [the journey instructions](../ileri/README.md). Each of `../work/studio/` and `../work/dawnfold/studio/` must contain `Logo.svg`, `verified.zip`, `verification.json` and `fixtures.json`. The replay verifies the input hashes. It never contacts a provider, reads a key or approves delivery.

```sh
node --import tsx --test tests/studio-director.test.ts tests/studio-photo-plate.test.ts tests/studio-inspection.test.ts tests/ileri-delivery.test.ts
node --import tsx scripts/photography/trial.ts
```

For local text recognition, use an installed Tesseract executable or set `IMPRINT_LOCAL_OCR_MODULES` to the absolute path of the offline modules described in [the worker](../local-proof-ocr.cjs). Check `localOCR` in each report. Without a reader the pixel checks still run. Missing or inconclusive OCR never counts as visual approval.

The replay processes Ìlérí and then Dawnfold. It starts with their existing test applications and uses simulated research, editorial decisions and image responses. Each response deliberately covers the product with a magenta rectangle. Review the following in `../work/photography/{ileri,dawnfold}/`.

- `comparison.jpg` shows the approved application, damaged response and saved frame from left to right.
- `trial.json` records worker steps, reference hashes, protected areas, application assignments, output hashes and inspection results.
- `shot-*.png`, `pages.jpg`, `case.pdf`, `guide.pdf` and `kit.zip` are private test outputs. Rerunning replaces them.

### Review of protected views

The private editor selects useful views from approved applications. A single lighting, palette, setting and lens brief applies across the selected photographs. A confirmed product must lead. The number of photographs is an editorial choice and can be zero. Each selected photo preserves the complete approved view at its native resolution in the central 80% of each axis. Only the surrounding set can change. The PDF can resize and compress a checked image.

Each saved frame has a receipt tied to its approval and source. A known visual failure permits one correction within the existing authorization and budget. If both visuals fail, the original application goes to private review. Uncertain requests and storage failures stop the job. The worker rechecks the complete set before assembling the PDF, then inspects the packaged files.

In the existing private delivery review, compare each scene with its source. Confirm the same lead and products, the correct packaging, materials and lettering, natural edges and shadows, and a consistent light and grade across the set. Reject unintended additions or misleading crops. New viewpoints require approved source views. The illustrated fixtures test preservation and sequencing. Photographic realism needs a separate visual review using suitable source photographs.
