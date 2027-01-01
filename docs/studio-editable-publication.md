# Studio editable publication

## Problem and scope

A case study needs consistent identity and varied editorial decisions. Rendering
whole pages as images makes copy difficult to correct and can redraw the master;
forcing every page into one composition makes otherwise distinct brands repeat.
The native publication path separates the editor's placements from rendering.
It preserves approved artwork, sets actual text and archives the resulting
composition for inspection and correction.

This changes case-study production. It does not establish autonomous creative
quality, replace moodboard approval or guarantee lettering inside AI-generated
photography.

## From manuscript to reviewed edition

1. **Plan.** `case-notes.ts` accepts a version-two public manuscript and
   `publication-plan.ts` accepts positioned text, image and colour-field layers.
   Text references validated source tokens; images reference the master,
   selected board, approved applications or commissioned visuals. The model
   cannot supply file paths, font files or replacement logo geometry. Page kind
   describes its purpose, not a layout template.
2. **Preflight.** `studio-director.ts` checks reference inventories, master
   placement, required essay coverage and complete application/photo views
   before an optional photographic commission. The layout still determines
   hierarchy, pacing and whether technical labels earn space. Every public
   manuscript field and native text layer also passes the local copy gate;
   rejected directions return `publication_copy_rejected` with structural
   page/layer/source references instead of entering a PDF.
3. **Compile.** `case-publication.ts` resolves tokens into one canonical
   `PublicationDocument` for publication version three, binding approved inputs
   and image bytes. The
   canonical document contains public copy, placements, palette and resource
   digests; private research and provider instructions stay outside it.
4. **Render and archive.** `publication-render.ts` derives the native PDF,
   previews and portable SVG pages from that document. The kit carries
   `Publication/Document.json`, `Publication/Pages/`, original font files and
   licences, alongside the approved source artwork. SVG text stays text; original
   image data remains embedded without substituting a newly generated master.
5. **Inspect and release.** `studio-kit.ts` and `inspect-delivery.ts` validate the
   inventory and replay the exact document, fonts and derived outputs. Mobile
   reading projections bind to those previews. The worker holds the edition for
   visual review; successful rendering cannot approve delivery. Review continuity
   with the chosen board, the sequence, applications, lettering and recognition
   with the logo covered.

## Preservation rules

Fonts require the approved family and numeric weight. Used font bytes and
licences are pinned in the archive; replay does not replace them with an
installed namesake. Font selection, registration and approval check exact cuts
against available real brand, founder, currency and location/launch copy; an
unsupported new choice returns `font_copy_unsupported` before it is queued.
Missing cuts and text overflow fail instead of substituting or shrinking.

New native editions and local corrections may explicitly provision one approved
Noto Sans fallback per role at the same numeric weight. Only missing Latin/
Yorùbá/currency graphemes or detached combining-mark clusters use it; supported
text stays in the primary face. A scalar reference points to its pinned font
entry. The archive retains exact bytes/licences, while `fallbackFor` records
the actual graphemes and reason (`missing-glyph` or `unsupported-shaping`).
Merely approved, unused fallbacks do not claim painted text in the manifest.
Replay never provisions new metadata, uses OS fonts or silently repairs missing
font files. A correction may add only a newly needed controlled fallback while
preserving every existing font pin and byte.

WOFF2 decompression supplies TrueType bytes
for PDF embedding while retaining the original WOFF2 bytes and digest. PDF text
is selectable, embedded and Unicode-mapped, including accents.

Master placements use the original approved raster bytes with `contain`.
Nonuniform distortion and page/ancestor clipping are rejected. At least 95% of
the master's painted area must remain visible. Later rectangles, paths, text
and image alpha contribute to coverage; the 0.9 blocking threshold applies
after compositing, so stacked translucent images cannot evade it. More than
256 visibility fragments is a hard failure, never a visibility reset.
Full application evidence must remain complete;
an incidental crop does not satisfy coverage. These structural checks do not
certify visual prominence or the correctness of marks already painted inside
a photographic asset. The original SVG remains part of the identity archive.

## Copy rejection and planner repair

The strict gate rejects camera/lens/lighting directions, model imperatives,
schema/field names, JSON/braces, generation length instructions and internal
words such as prompt, brief and placeholder. It checks nested native text,
titles and manuscript fields before rendering. Ordinary brand communication,
including “Drop. Dab. Done.”, “A promise, kept daily.” and the approved reference's
observations about its three words, passes unchanged. Private shot/revision
instructions retain their own privacy and evidence checks; they are not printed
copy and do not receive the strict display-text vocabulary filter.

The worker records a private `plannerRepair` hold with the named error, a static
reason and validated structural coordinates. It preserves the edition, master,
images and existing receipts, including a photograph-repair hold. Rejected text
is not echoed into that request or the founder screen. Ordinary retry/local
assembly is blocked while the request is unresolved. This is an explicit repair
hold for the planner; it is not an automatic rewrite, paid retry or newly added
repair API. A corrected manuscript must be validated through the private
planning workflow before publishing can resume. No files are released by the
hold. Exact archive names remain independently allowlisted; filenames such as
`Identity/Identity.json` are structural metadata, not display copy.

## Social and corrections

Version-three review supports independent social pieces with distinct jobs and
an optional profile. It does not require a triptych, continuous panorama or phone
mockup. Approved social applications must still be covered; omission needs an
explanation when no social application is required. Earlier editions retain
their historical review contract.

The existing copy-correction action exposes only manuscript fields actually
placed in the native edition. It verifies the prior version and text, reprints
locally with archived fonts, and preserves layout, source images, guide and
unaffected previews. A correction changing more than one page is rejected.
The revised edition returns to review; an earlier approval cannot release it.

## Calibration and regression checks

The generic importer replays the saved 10/10 Ìlérí composition. That score belongs
to the approved reference, not the engine. Replaying it tests production fidelity;
it does not show that live planning can independently create comparable work.
Keep calibration brand assets, fonts and populated configurations outside Git.

From the repository root with locked dependencies installed:

```sh
node --import tsx scripts/studio-publication/replay-reference.ts \
  --source /absolute/path/design.json \
  --fonts /absolute/path/fonts.json \
  --assets /absolute/path/assets.json \
  --outdir /absolute/path/new-proof-directory --contact-sheet

node --import tsx --test \
  tests/studio-publication-copy-gate.test.ts \
  tests/studio-planner-repair.test.ts \
  tests/studio-publication-native-render.test.ts \
  tests/studio-publication-reference.test.ts \
  tests/studio-native-publication.test.ts

node --import tsx --test \
  --test-name-pattern='The live case planner|New commissions require page direction' \
  tests/studio-director.test.ts
```

These checks cover named copy rejection, planner holds, pinned fallback fonts,
actual combining-mark attachment, overflow, master clipping/occlusion,
archive tampering, copy corrections and rejection before photo dispatch. See
[the harness README](../scripts/studio-publication/README.md) for configuration.
Compare extracted text and independently render the actual PDF; renderer previews
alone do not prove what a PDF viewer displays.

## Compatibility and remaining limits

Older editions remain readable under their original rules. The companion guide
and layout sketches remain raster outputs; independent replay of those legacy
components still uses the current font catalogue. Native case fonts are pinned.
The existing five/seven-photo commissioning contract is unchanged. Generated
in-scene labels, object geometry and creative judgement still need inspection.
No calibration asset or brand-specific composition is a production template.
