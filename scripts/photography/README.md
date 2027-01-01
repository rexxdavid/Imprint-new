# Internal photography checks

## Live Studio studies

The server can commission a photographic case study after application approval. The director researches published work for the approved category and market, checks at least two relevant sources, and connects each planned view to a cited design decision. The director and critic see the selected board, master artwork and three approved applications. Each photograph uses its own approved application. Views of the same set of products also reference the cover for consistency. Only confirmed products can lead. The editor can keep the original presentation for work that does not benefit from a product shoot.

When chosen, this treatment uses a cover, a close-up and a view of each approved application. A separate visual check compares the set to the original art before assembly. Only the case presentation and corresponding mobile views use those photographs in place of illustrated applications. The signed applications, sketches, board and guide stay intact in the kit. Human release review is still mandatory. These newly photographed views cannot guarantee pixel identity with the originals. Operators can select the original pixel-preserving method with `IMPRINT_STUDIO_PHOTOGRAPHY=protected`. Existing editions retain their original method.

To test on the existing signed local handoffs, use Node 24 and run the following from the repository root. The first two commands are offline.

```sh
node --import tsx scripts/photography/live.ts --check ileri
node --import tsx scripts/photography/live.ts --check dawnfold
```

Only run the following with authorization for paid calls, a local OCR worker and the admin-selected provider configuration and its server key, plus `FIRECRAWL_API_KEY`. The command reads the same server-side provider/model settings as the app; there is no alternate provider or search fallback. Keep all credentials outside the repository.

```sh
node --import tsx scripts/photography/live.ts --live ileri
node --import tsx scripts/photography/live.ts --live dawnfold
```

Both use the production worker and configured provider. They start at the approved application handoff and preserve the reviewed story. The local store replaces the hosted database, with no customer session or publication. It holds the research, image outputs and receipts in a private directory under `../work/engine-live/`. Only an automatically checked case study waiting for private release review is written to the brand folder as `case.pdf`.

The local default is ten dispatches per brand. Set `IMPRINT_LOCAL_CASE_CALLS` to a value from 1 to 15 within the authorization for that run. A full set with a correction to each frame and a second review takes 14 calls. Interrupted dispatches also count. The limit counts requests and does not estimate price. Repeating the same command resumes saved work. A request with an uncertain outcome blocks further spending until reconciled. Do not erase a journal to retry it. Production uses its own operator grant.

For a new photographic edition, all five views must pass together. Each application uses its own checked photograph. A failed view stops assembly. An existing book made under the earlier partial selection rule can still be inspected against its original records. Its partial selection cannot be used to generate another book.

If there are too few verified views, the worker stops before assembly. For an operator-authorized local retouch only, use `--retouch` in place of `--live` and set the cumulative call limit explicitly. This mode requires the held project, its exact photographs and the saved review. It permits one targeted edit per outstanding frame and one fresh evaluation of the complete set, up to six additional dispatches and 21 total. It cannot start another shoot, accept a substitute file, repeat an edit or approve a delivery. A further hold requires operator attention.

### Revising a private edition

Each paid mode requires specific operator authorization. Replace `--live` in the commands above with the appropriate flag and set `IMPRINT_LOCAL_CASE_CALLS` within the cumulative limit. Every earlier request on the journal counts towards the limit. Each mode stops before assembly and leaves release approval to a person.

| Mode | Required inputs and scope | Maximum new requests | Cumulative ceiling per brand |
| --- | --- | ---: | ---: |
| `--reshoot` | One private edition with one or two unresolved views. Preserve every passed frame. Replace only those views requested by the saved assessment, then check all five together. | 3 | 24 |
| `--review` | A completed pair of replacements with a composition-only dispute or an invalid assessment response. Request a second opinion on exactly the same five image digests. Preserve the previous decision. Any new failure keeps the edition on hold. | 1 | 28 |
| `--story` | An evaluated photographic set. Create two additional story photographs in order and assess the pair. These cannot replace a product photograph or clear a hold. Once started the pair and its check must be complete before assembly. | 3 | 28 |
| `--story-fit` | The original two story photographs passed every check except fit to the scene. Check the exact same pair once against the commissioned scenes. This cannot change the images or the product review. | 1 | 29 |

The local journal binds each revision to the original handoff, models and parent project. It retains prior decisions, image bytes and request receipts. Repeating a mode cannot reset its allowance. A new edition goes in the brand's `v2/` directory, preserving the earlier PDF.

In the production worker, set `IMPRINT_STUDIO_STORY_PHOTOS=1` only when the grant covers two additional images and their inspection. The environmental portrait and sensory detail are commissioned before layout. Inspection uses the two scene briefs. Private interview copy stays local. The default photographic edition uses the five required product views.

### Owner review of a held shoot

The offline owner review reuses the two local test handoffs and the photographs from their held second editions. Run from the repository root with Node 24.

```sh
node --import tsx scripts/photography/book-proof.ts ileri
node --import tsx scripts/photography/book-proof.ts dawnfold
```

Each command opens the original journal read-only and checks the signed artwork, research, application order, photograph receipts and story requests. These historical commissions predate the new storyboard. The worker derives composition priorities from the selected board, story, audience, benchmark lessons and shot directions already on file. It uses the same adaptive planner and PDF renderer as new Studio books. It verifies the archive by recomposing the pages, checks each application's photograph by digest independently of page order and matches the reading view to each PDF page.

These historical shoots predate the design manuscript. For this offline review, an editor wrote the copy and marked details on the existing photographs in `proof-manuscripts.ts`. Each record requires the exact master and commission. Both go through the Studio export, archive inspection and page checks. This checks layout and packaging. It cannot measure the quality of a fresh provider response. During a new run the case editor receives the selected design evidence and writes its own manuscript before the shoot. Photo details are optional and require existing images.

The proof is written once to `../work/engine-live/<brand>/v4/owner-proof.pdf`, preserving earlier editions. The separate JSON summary reports outstanding checks. This command has no provider access and cannot change the journal, replace a PDF, finish a missing inspection or approve delivery. A proof can show a disputed photograph for owner review. The original hold stays in force.

### Customer delivery checks

Use `--assemble` to assemble a fully evaluated local shoot without provider access. Supply only the two original model identifiers for the journal binding and configure the local OCR worker. The provider is disabled and the existing journal is reopened with zero dispatches allowed.

For a private visual inspection of a disputed price reading on a photograph, `--proof` rechecks the complete edition, then reads the affected images with the independent classic Tesseract model. It requires recognizable product words and no confirmed amount or contradictory claim. Only the existing internal reviewer PDF can be copied to `private-proof.pdf`. The recorded issue stays in place. The command cannot approve a delivery, remove a hold or call a provider.

## Offline tests of original artwork preservation

Run from the repository root with the project dependencies installed. Use the two local Studio fixtures from [the journey instructions](../ileri/README.md). Each of `../work/studio/` and `../work/dawnfold/studio/` must contain `Logo.svg`, `verified.zip`, `verification.json` and `fixtures.json`. The replay verifies the input hashes. It never contacts a provider, reads a key or approves delivery.

```sh
node --import tsx --test scripts/photography/live-store.test.ts tests/studio-director.test.ts tests/studio-exposure.test.ts tests/studio-photo-plate.test.ts tests/studio-inspection.test.ts tests/ileri-delivery.test.ts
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

## Offline checks of the new direction

Run the local integration check only where the signed handoffs and the original photographic journals are present.

```sh
node --import tsx scripts/photography/verify-direction.ts
```

This opens both historical shoots read-only. It checks the original exposure receipts and maps existing placement fields to new composition controls as test data. It exercises both the commissioned book and the customer edition in memory. It makes no provider requests, grants no approvals and leaves the previous files untouched. See [the creative process and evidence](../../docs/creative-direction.md).

## Connected photographic studies

The internal page worker commissions a sequence for an approved set of hero products. The director receives the existing research, original mark, selected moodboard image and its direction, approved applications, selected design decisions and photographs. It plans the story before any new exposure. Each shot inherits the art direction, the relevant approved reference and context from the sequence. The closing signature always uses the master. A confirmed offer can have proposed extensions in the brief. Keep those ideas separate. The press refuses to represent them as photographed inventory. The print worker assembles a private review ZIP, mobile pages and a PDF using Studio’s export and independent inspection functions. It cannot grant release or replace a customer kit.

The server functions accept a project commission. The local operator scripts below are limited to the two existing private handoffs and the twelve subjects requested for this comparison. The original shoot journal, approved assets, research and locked models must be available locally. No credentials or photography belong in Git. Use Node 24 from the repository root. Replace `ileri` with `dawnfold` to use the second handoff.

```sh
node --import tsx scripts/photography/pages.ts --check ileri
node --import tsx scripts/photography/print-pages.ts --offline ileri /private/path/to/registration.json
```

The first command validates the source material. The second requires a completed photographic run. It replays the recorded requests with network access and reservations blocked, then writes a private PDF, twelve JPEG pages, the corresponding mobile reading, guide, review ZIP, a profile and three separate posts. The optional registration file maps zero-based page numbers to the SHA-256 digest of that exposure, a type area, crop focus or type size. On a specimen or showcase it can also locate the master, a planned title or a confirmed product name in a photographed print area. Coordinates use the 1800 by 1200 page. Recheck fit and contrast on the printed proof. A changed exposure invalidates its placement.

Only with explicit authorization for the configured paid provider and a fresh allowance can an operator start a new commission. Preserve the configured network settings. Load the three private Studio variables described above. The following commands can incur charges.

```sh
node --import tsx scripts/photography/pages.ts --commission ileri 11
node --import tsx scripts/photography/print-pages.ts --review ileri /private/path/to/registration.json
```

Each private pages-v2 journal permits a plan, eleven new exposures, a proof inspection and a final review. Operations are reserved before dispatch. Any unresolved operation stops new spending. Only after separately authorized reconciliation of an interrupted first plan can an operator count its exact request digest as spent with `pages.ts --reconcile-plan ileri DIGEST`. One replacement plan then consumes the intermediate inspection slot. The last review covers the complete book. Neither mode permits automatic paid retries. A changed layout can be reprinted offline but cannot be sent for a second paid review on this journal.

These files are private design proofs. A photograph can vary from approved artwork and the visual review is advisory. Keep notes, model responses, usage and provider credentials out of the finished book. Only a separately approved production workflow can publish a kit.
