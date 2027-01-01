# IMPRINT case study engine

## How Studio builds the three moodboards

Studio starts with one approved identity. The server reads the current offer, audience, difference, selected public origin and confirmed channels. It ranks possible encounters using evidence such as a customer constraint, a material, movement or a relationship. A shared source counts once before the planner considers another interpretation of the same fact. Each direction needs a traceable phrase, a customer encounter, light, composition and a detail someone could recognise with the mark covered. Withheld answers, unselected rounds and earlier boards cannot supply a direction.

The local planner uses explicit rules and English language cues. It has no text model and performs no web research. In configured Studio runs the research and text stages receive the ranked directions for refinement. Both paths validate the plan against its sources. The artist receives approved visual inputs and one scene at a time. When packaging needs continuity, the first completed board also serves as a construction reference for later options. The channel rationale, private notes and research dossier stay with Studio.

A moment records a subject, a customer need and a visible use of the recurring detail. A single photograph can serve several moments. A bakery can show the same check on a bag closure and an awning. A clothing collection might carry recognition through fit, a seam and a label without any extra ornament. A service can show the work, the setting and a result. The planner sets the scale and reading order for each direction.

Where the approved channels support social, the artist composes one photograph and one line of copy across three posts. Each post carries a beat of that sentence. Otherwise leave that set empty. Use real headlines and practical copy to demonstrate the typography. Protect the confirmed offers. A clearly labelled proposal can appear in supporting text. Only established offers belong in the shoot.

Before the first image request, Studio checks all three plans, prompt sizes, font cuts, glyphs, logo contrast and glyph coverage. Repeated compositions, recycled sets of subjects, incomplete social sets and unsupported source phrases stop the run. Excluded terms from a shareable, reviewed naming round stay out of public board copy. Earlier signed decisions that contain only a digest remain readable.

With a structured identity, the default commission is a finished image. The artist writes new public copy and designs the photograph, type, colour samples, physical application and any social work together. The photographer can use a family relationship as a subject without printing the interview. The confirmed products and approved material determine whether there is a box, an individual pack or an experience. Studio keeps the returned image intact. It rejects duplicates using decoded pixels, including on cached replies. The earlier separate photograph and typesetting path remains available for historical replay through `boardRendering: "press"`.

Review the rendered work at full size. Check which details survive when the name is covered, the actual master lettering, colour chips, typography, the products or service and each planned use. Confirm a flat profile and three finished pieces whenever social was planned. Passing a plan and the local image checks alone cannot establish that every requested element appears in the pixels.

### Replaying a saved identity locally

The historical separate-press worker deliberately preserves the original requests. The two private trials require their verified kit, logo, verification record and saved mobile and desktop type approvals in the adjacent work directory. Run the following from the repository root, substituting `dawnfold` for the second trial.

```sh
node --import tsx scripts/photography/board-proof.ts ileri plan
node --import tsx scripts/photography/board-proof.ts ileri proof
```

The first command writes a master and three requests keyed by the prompt and master digest. An image renderer must supply a matching 1536 × 1024 PNG for each request alongside its text file. The second command derives the same requests again, verifies the saved inputs and produces three boards and a private manifest. Neither command contacts a provider. The manifest records the source and output bytes for replay. It cannot prove that a renderer followed the prompt or that text inside a photographed object matches the master. Inspect that lettering, product construction and continuity before accepting a direction.

### Private proof of a selected direction

The private worker reads an approved identity and the signed local editorial records for the two trials. It requires the same working directory as the earlier experiments. The following commands run at different points in the proof. The worker makes no provider calls.

```sh
node --import tsx scripts/photography/artwork-proof.ts ileri board-3 folio03 board
node --import tsx scripts/photography/artwork-proof.ts ileri board-3 folio03 plan
node --import tsx scripts/photography/artwork-proof.ts ileri board-3 folio03 proof
```

1. The board step writes the master and commission under `../work/folio03`. Give the renderer the master and the chosen visual reference in that order. Ask for clean stock if the renderer printed a substitute mark. Keep the complete design in `clean.png` with unprinted package surfaces. Measure the ink locations in `clean.json`. Each registration names the PNG digest and an array of labels with centre coordinates `cx` and `cy`, width, angle in degrees and optional curvature in pixels. The press uses the real translucent artwork and preserves the surface underneath.
2. The plan step prints `selected.png`. Transcribe the selected campaign in `reading.json` with the selected PNG digest in `source`, its headline and the array of social beats. Repeat the plan step to produce the requests. Each request binds the selected route, board, clean photographic reference and approved master. The previous interview stays out of page copy.
3. Render the ten photographic requests with the clean board as reference. Save matching PNGs and registration JSON by page ID. A page without ink has an empty label array. The fifth page uses the actual type cuts and the twelfth uses the original master alone. A wider social panorama can be expanded with the exported extension request. Keep both the original and the extended image. Never stretch the posts.
4. Configure local OCR and run the proof. Repeated plates, wrong dimensions, clipped or overlapping marks and unsupported copy can stop the run. Inspect noise flags on the full plate and record the digest and visible transcription in the corresponding private `reading-N.json`. The receipt keeps the checks. The PDF contains only the twelve finished pages.

The renderer and registration measurements are external inputs. A digest establishes which bytes the press used. It cannot certify a likeness, the spelling of a generated caption, the geometry of a bottle or the accuracy of the transcription. Inspect each page before sharing. This proof cannot grant an order, approve a customer delivery or update a live project.

## What the selected board controls

A founder choosing another board should see a different treatment of the same identity. The logo master, approved spelling, actual font cuts, palette and confirmed offers stay fixed. The board controls the light, styling, material, scale, editorial pacing and relationship between type and image. Its sample copy, mock products and layout are references. They cannot override the approved identity.

## The seven checks

| Step | Decision that must survive | Where to check |
| --- | --- | --- |
| 1 · Handoff | Keep the selected customer example and trade-off. Separate shareable evidence from original interview wording, corrections and withheld facts. Preserve approved role weights, colour proportions, mark use and size evidence. | Shared brief, naming, logo project, registration and Studio project |
| 2 · Moodboard | Match the chosen board to the current identity, approval and image bytes. Send those pixels into planning, applications, photography and inspection. Later applications see earlier siblings. | Studio director, photography binding and page commission |
| 3 · Creative concept | Attribute findings only where the citation supports them. Keep hypotheses and open language questions identifiable. Compare possible stories and give each application a distinct job. | Strategy, research records, name intelligence and storyboards |
| 4 · Page direction | Assign a composition to the opening, each essay and the close. Set type prominence, placement, focus, colour and any approved recurring detail. Use real messages as type specimens. | Case notes, design book, commission and press |
| 5 · Review | Inspect the selected board alongside the book, read the sequence at a distance, then check the lettering and objects at full size. Record how the board carries through and what remains recognisable with the logo covered. | Private delivery inspection |
| 6 · Edition | Verify the PDF page streams, matching mobile composites, guide, original artwork and ZIP together. Recompose from the archived inputs before signing. | Studio export, archive reader and delivery policy |
| 7 · Regression | Test products and services, a single offer and an optional proposal, older approvals and new directed publications. | Local test suite and offline photographic replay |

## One page earns one decision

In the Ìlérí fixture, the board suggests a quiet ritual. A useful test is whether the note and linen lead into a moment of personal care. A second view explaining the same counter card adds little. In Dawnfold, the paper wings and the commuter have different jobs. One explains how the filter works and the other explains why someone would carry it. These are review questions for the two examples. No production branch selects a layout by either name.

The customer editor chooses the sequence and may omit irrelevant subjects. The private photographic exercise explicitly requests an opening, origin, lettering, colour, typography, core elements, primary application, experience, campaign, social, showcase and signature. The service test demonstrates a book without supplementary product photography. The brief may contain one or several confirmed heroes. Proposals cannot exceed or replace those heroes. A study of actual stock keeps proposed products out of photographic scenes.

An approved graphic has a job, an allowed variation and a limit. A board can also rely on typography and photography alone. Never infer a production vector from descriptive copy. Keep supplied artwork intact.

## Correction and release

In the existing admin delivery review, choose the current wording and edit a single field before sign-off. The server verifies the current version and prior text. It reprints locally, checks every page and refuses an edit that changes more than one page or changes the guide. Repeated corrections are recorded privately. Review the neighbours of the changed page as well as the full sequence. The earlier verdict cannot release the revision. An issued book cannot be rewritten through this action.

An image change requires a new assessment of that artwork and its dependent pages. Legacy signed books retain the rendering rules that produced them. New commissions have their own journals. An earlier proof, internally generated review ZIP or visual assessment cannot be promoted to an approved delivery. A commissioned review requires its private sources for independent reprinting. It has no authority to overwrite a customer edition.

## Scope of the evidence

The offline tests exercise validation and rendering. The two existing studies use saved photographs, signed fixture inputs and historical manuscripts. They do not establish how a provider would interpret a new brief. The unseen service example uses synthetic artwork. Human inspection is still required for art direction, resemblance to actual products, label accuracy and any unresolved cultural interpretation. No model training or external generation is part of this change.
