# Internal photography checks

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

## How review works

The private editor selects useful views from approved applications. A single lighting, palette, setting and lens brief applies across the selected photographs. A confirmed product must lead. The number of photographs is an editorial choice and can be zero. Each selected photo preserves the complete approved view at its native resolution in the central 80% of each axis. Only the surrounding set can change. The PDF can resize and compress a checked image.

Each saved frame has a receipt tied to its approval and source. A known visual failure permits one correction within the existing authorization and budget. If both visuals fail, the original application goes to private review. Uncertain requests and storage failures stop the job. The worker rechecks the complete set before assembling the PDF, then inspects the packaged files.

In the existing private delivery review, compare each scene with its source. Confirm the same lead and products, the correct packaging, materials and lettering, natural edges and shadows, and a consistent light and grade across the set. Reject unintended additions or misleading crops. New viewpoints require approved source views. The illustrated fixtures test preservation and sequencing. Photographic realism needs a separate visual review using suitable source photographs.
