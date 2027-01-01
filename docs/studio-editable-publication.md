# Studio editable publication

## Problem and scope

A case study needs consistent identity and varied editorial decisions. Rendering
whole pages as images makes copy difficult to correct and can redraw the master;
forcing every page into one composition makes otherwise distinct brands repeat.
The native publication path separates the editor's placements from rendering.
It preserves approved artwork, sets actual text and archives the resulting
composition for inspection and correction.

Guardrails catch recognizable production errors while leaving expressive
decisions to the planner and founder. Ambiguous, poetic and imperative brand
copy is allowed. Graphic uses of the exact master may crop, bleed and overlap;
they are distinct from the official placements that prove the identity.

This changes case-study production. It does not establish autonomous creative
quality, replace moodboard approval or guarantee lettering inside AI-generated
photography.

## From manuscript to reviewed edition

1. **Plan.** `case-notes.ts` accepts a version-two public manuscript and
   `publication-plan.ts` accepts positioned text, image and colour-field layers.
   Text references validated source tokens; images reference the master,
   supplied approved secondary mark, selected board, approved applications or commissioned visuals. The model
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
against available real brand, founder, currency and location/launch copy,
including its approved controlled fallback route. Atkinson is not rejected
merely because Naira or Yorùbá requires that fallback. Text unsupported by both
faces returns `font_copy_unsupported` before it is queued.
Missing cuts and text overflow fail instead of substituting or shrinking.

New native editions and local corrections may explicitly provision one approved
fallback per role at the same numeric weight. An explicit catalogue family
classification chooses Noto Serif for serif primaries and Noto Sans for sans
primaries; it does not guess from a role name such as display or body. New links
record `fallbackPolicy: "class-matched-v1"`. Previously pinned links without
that marker retain their original Noto Sans route unchanged. Only missing Latin/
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

The planner chooses a wordmark role for each master or approved secondary-mark
image. Every case study needs at least one **official primary master**; an
official secondary mark or graphic-only treatment cannot satisfy that rule.

- **Official:** Master showcase, sign-off, closing or lockup. Original approved
  bytes use `contain`; page/ancestor clipping is rejected and at least 95% of
  painted ink must stay visible. Rectangles, paths, text and image alpha count.
  A cumulative veil of 0.85 or more blocks, including a single alpha-229 PNG.
  More than 256 visibility fragments fails closed.
- **Graphic:** The exact master or supplied approved mark may use `contain` or
  `cover`, crop, bleed, overlap, scale uniformly, have reduced opacity or be
  partly hidden. Native bounds permit oversized uses up to four page widths.
  These uses do not claim to be the official logo proof.

Both roles retain exact asset bytes and reject nonuniform transforms. No
image-model redraw, invented derived mark or replacement geometry is allowed.
Role and opacity are recorded per page/layer in the manifest. Historical
omitted roles mean official, without adding fields to an archived document or
changing its PDF/SVG bytes. Graphic opacity changes the placement, not the asset.
Full application evidence must remain complete;
an incidental crop does not satisfy coverage. These structural checks do not
certify visual prominence or the correctness of marks already painted inside
a photographic asset. The original SVG remains part of the identity archive.

## Copy rejection and planner repair

One phrase classifier checks nested native text, titles and manuscript fields
before rendering. It recognizes unfinished placeholders, AI-response preambles,
label/value production directives, instruction overrides, concrete schema
fragments, explicit copy-writing requests and technical photo-direction
clusters. Classification handles ordinary punctuation, line breaks and obvious
quote/bold wrappers without changing the displayed text.

Production labels are recognized at the start of a line, followed by a colon;
the final allow-leaning set is Caption, Headline, Subhead, CTA, Prompt, Alt,
Alt text, Image, Brand voice, Tone and Note to designer/editor/client. Ordinary
Note, Body, Label, Copy, Voice, Style and numbered option labels remain usable.
Whole unfinished markers, generic template wrappers and noun-here slots are
checked separately. TK only rejects alone or beside Copy; “TK Maxx of oils”
remains usable. “Copy/Text/Image to come” is unfinished. Editorial brackets
such as [sic], [sic.], [ed.], years/numbers, dated stamps and the approved brand
name remain usable. Literal “<3”, “A < B” and “B > A” pass native validation:
SVG escapes XML entities and PDF encodes native glyph text. Paired comparisons
such as “A < B & B > C.” use operators, not template slots; a genuine slot
such as <tagline> or <insert …> elsewhere in the same line still rejects.
TODO/TBD checks recognize unfinished tasks/fields while
allowing wordplay such as “TODO: nothing.” and “Less TODO. More done.”.

Assistant framing uses punctuation and grammatical patterns: acknowledgements,
“As an AI” preambles, offered versions/drafts/copy with arbitrary descriptors,
and assistant-style closings. Bare “Certainly!”, “Certainly, always.” and
“Sure — always.” pass without requiring a brand-name exception. Acknowledgements
reject only when followed by here is/here's, I can, I'd or let me. “Certainly!
Here's a revised draft:” still contains a production introduction. “Feel free
to make yourself at home.” passes; only let me know/reach out/ask/adjust/change
continuations reject. Offers of another version/option/draft and “Would you
like me to…” reject as assistant follow-ups.
“Insert yourself here.” and “Here's to a better version of you.” remain copy.

There are no bare bans on brief, prompt, placeholder, layers, camera, lens,
write or create. “Write your own story.”, “Create a ritual.”, “Prompt delivery”
and “Use your voice.” pass. Editorial brackets such as “THE EDIT [01]” are
not unresolved template fields. Complete descriptive copy about light is not
treated as a camera setup merely because it uses photographic vocabulary.

Runtime context comes from the approved name/category/public story, never
generated essays or page text. Camera and lighting businesses can describe
their own products and benefits. Context cannot waive an explicit setup or
injection instruction. It is not serialized into the publication document.
An imported document title cannot establish this approval for itself: absent
caller-supplied context, validation uses no approved-name exception.
Repeated planning, export, archive, review and correction checks use the same
public-copy decision, rather than falling through to older broad filters.
Private shot/revision instructions retain their own privacy/evidence checks.

Case studies never display prices or currency amounts. Planner instructions
reserve pricing for positioning in the brief; manuscript, nested native text,
case reading views, archives and corrections enforce the same publication
boundary. A price returns `PublicationCopyRejected` with the static reason
`case study price` and the existing planner repair hold. The brief is preserved.
Native publication defaults to the case-study purpose; only trusted runtime
callers can choose `brand-guidelines` or `font-proof`, and an imported JSON
field cannot exempt itself. The case manuscript always forces case-study
purpose. Currency glyphs, fallback coverage and other deliverables retain
their existing support. Ordinary quantities, years and bare currency symbols
are not currency amounts. This final pass closes copy-gate iteration; no
creative direction or typography is constrained beyond these stated checks.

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
  tests/studio-publication-copy-patterns.test.ts \
  tests/studio-publication-copy-context.test.ts \
  tests/studio-publication-literal-text.test.ts \
  tests/studio-case-price-policy.test.ts \
  tests/studio-planner-repair.test.ts \
  tests/studio-publication-native-render.test.ts \
  tests/studio-publication-wordmark-roles.test.ts \
  tests/studio-publication-reference.test.ts \
  tests/studio-native-publication.test.ts

node --import tsx --test \
  --test-name-pattern='The live case planner|New commissions require page direction' \
  tests/studio-director.test.ts
```

These checks cover all supplied leak/real-copy examples, trusted context,
planner holds, class-matched pinned fallback fonts, actual combining-mark
attachment, overflow, official master protection and expressive graphic uses,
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
