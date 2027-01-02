# Replay an existing approved reference

This local calibration harness translates a supplied composition into the same
`PublicationDocument` and native PDF/SVG renderer used by the editable publication
work. It does not develop a new identity, call an AI provider, enable a feature,
or approve the resulting artwork. A reference's historic score belongs in its
calibration record; it is not a score for the engine or the replay.

Keep the reference JSON, original pictures, approved master images, font files,
licences and populated configs outside Git. No brand-specific file, layout,
palette or copy is included in this script.

## Run

Run from the repository root, with the existing locked dependencies installed:

```sh
node --import tsx scripts/studio-publication/replay-reference.ts \
  --source /absolute/path/design.json \
  --fonts /absolute/path/fonts.json \
  --assets /absolute/path/assets.json \
  --outdir /absolute/path/new-proof-directory \
  --contact-sheet
```

Use `--prepare-only` to produce the canonical document and import evidence
without rendering. Use a fresh output directory for each reviewed edition.
Reusing a directory overwrites the harness's named output files.

## Source format

The source is `{title, width, height, pages: [{number, section, elements}]}`.
Coordinates are in page units, measured from the top-left. Supported elements:

- `text`: `text`, `font`, `x`, `y`, `size`, `leading`, `fill`, `align`. Its `y`
  is the **first baseline**, following the supplied reference format. Explicit
  line breaks and blank-line spacing are retained; the importer does not reflow
  paragraphs. It measures the exact pinned font, turns each nonblank line into
  a bounded native text node, and preserves its baseline and alignment anchor.
- `image`: `src`, `x`, `y`, `w`, `h`, `fit`, `ax`, `ay`, `zoom`. Cover/contain,
  focus and zoom are preserved. Zoom uses a clipped group containing the full
  original image bytes; it never creates a new cropped image master.
- `rect`: `x`, `y`, `w`, `h`, `fill`.
- `group`: a six-value affine `matrix` and `children`. The production contract
  permits uniform scale/rotation/translation, preserving master proportions.
- `path`: an existing filled vector's `commands` (`M`, `L`, `C`, `Z`) and `fill`.
  The original native path survives the import. Stroke and opacity variants
  outside the current contract fail instead of being silently flattened.

## Font config

`fonts.json` has `version: 1` and a `fonts` object keyed by each source font alias.
Each item explicitly identifies its original file and licence:

```json
{
  "version": 1,
  "fonts": {
    "body": {
      "family": "Approved family",
      "weight": 400,
      "role": "body",
      "file": "fonts/approved-regular.ttf",
      "digest": "REPLACE_WITH_THE_64_CHARACTER_SHA256",
      "format": "truetype",
      "licence": "OFL-1.1",
      "licenceFile": "fonts/OFL.txt",
      "licenceDigest": "REPLACE_WITH_THE_64_CHARACTER_SHA256"
    }
  }
}
```

Paths are relative to the config file or absolute. All digests are required and
checked before rendering. Supported pinned formats are TrueType, OpenType and
WOFF2; supported licence identifiers are `OFL-1.1` and `Apache-2.0`. The renderer
validates the parsed family, weight and glyph coverage. A same-named installed
face is not a substitute for these approved bytes. The supplied licence texts
are included in the editable ZIP.

## Asset config

`assets.json` contains an explicit image allowlist. A master is identified by
this config, never guessed from its filename or its appearance.

```json
{
  "version": 1,
  "background": "#FFFFFF",
  "assets": [
    {
      "source": "assets/approved-mark.png",
      "id": "master-primary",
      "kind": "master",
      "digest": "REPLACE_WITH_THE_64_CHARACTER_SHA256"
    },
    {
      "source": "assets/photograph.png",
      "id": "visual-one",
      "kind": "visual",
      "digest": "REPLACE_WITH_THE_64_CHARACTER_SHA256"
    }
  ],
  "pages": {
    "1": {"kind": "cover"},
    "2": {"kind": "story"}
  }
}
```

`source` resolves relative to the design JSON. An optional `file` explicitly
remaps the source to a local file relative to the asset config. The importer
accepts PNG/JPEG originals, verifies their digests and reads dimensions without
re-encoding their bytes. It rejects missing, duplicate and unused allowlist
entries. At least one explicitly approved master is required. Masters must use
`contain`, without zoom; clipping/distortion checks remain active in the renderer.

The optional page map adds editorial metadata; it does not change composition.
Unspecified pages use `media`. The background must be supplied rather than
borrowed from another reference. Colours used by the source are collected into
the canonical palette.

## Outputs and review

- `publication.json`: canonical, path-free composition with asset/font digests.
- `reference-import.json`: source/config hashes and conversion counts.
- `Reference_Case_Study.pdf`: native text and exact original artwork.
- `source/` and `Reference_Editable_Source.zip`: portable SVG pages, exact fonts,
  original image data, licences and the canonical document.
- `previews/`: renderer previews with filenames matching their actual formats.
- `contact-sheet.jpg`: optional overview for rhythm and continuity checks.
- `replay-manifest.json`: output/source digests and font proof inventory.

Before accepting a replay, compare its PDF-extracted text with the reference,
render the **actual PDF** with an independent viewer, inspect accents and master
placements at use size, and compare the full sequence. The renderer's previews
are useful, but cannot alone prove that a PDF viewer paints the same glyphs.
Opening the editable sources is a separate portability check. Keep differences
from the reference explicit: the native renderer shapes text using the actual
font rather than inheriting another PDF tool's spacing implementation.

The harness proves that an existing composition can pass through the production
renderer. It does not prove that the creative engine can independently invent
an equally strong composition from a new brief.
