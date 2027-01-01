# IMPRINT case study engine

## How Studio builds the three moodboards

### Start with Ava

The registered story carries the reviewed business, offer, audience and difference. The shared brief adds the selected need, personality, values, intended feeling, current channels and any public origin the founder chose to share. The director checks the source field, status and selected evidence before using an origin or a channel. A correction supersedes earlier wording. A withheld answer, raw transcript, later market or proposed extension cannot anchor a new campaign. Keep the original evidence in its private checkpoint.

The same name, master, approved type cuts, colour roles, materials, confirmed range and core decisions govern all three boards. Strategy and naming observations inform the work. Only the approved facts establish what the business offers. The public search receives the server-approved category and market, never the founder’s story or artwork.

### Decide how to present this brand

Studio prepares three questions from the current evidence. They invite different readings of the brief. They prescribe no campaign, panel count, camera angle or casting. An offline commission uses those questions directly and asks its renderer to develop original copy. It performs no external research. Explicit `boardRendering: "press"` retains the older separate photograph and typesetting workflow for replay.

With a structured identity, the configured director uses the existing research request and the planning request to develop three original campaigns. Each private plan records the following.

- An excerpt from the founder evidence, a premise, a medium and why the medium expresses this quality.
- A written finding, its relevance and the visible decision it informed. Store citation indices only for lines with matching offsets. A pooled observation stays unattributed. Written search results cannot establish that anyone inspected an image.
- Roles for imagery, typography, colour, material and the actual customer encounter. One object can demonstrate several choices. A service may need no physical object at all.
- Two separate questions with the mark covered. What holds the work together? What makes it specific to this brief?
- A comparison with the other directions. Before a later campaign, the server snapshots up to six previously selected, released directions for this session and identity. It carries only hashes of normalised wording for focal placement, application arrangement, gesture, type treatment and social treatment. An overlap prompts scrutiny in the selected review. This comparison detects matching descriptions and can miss paraphrases or visually similar images.

The preflight checks all three plans before reserving an image. It validates source phrases, research excerpts, identity restrictions, approved glyphs, prompt size and duplicate treatments. The artist receives one direction, the approved visual inputs, the campaign wording and the visible decisions. Where packaging needs continuity, board one supplies a construction reference only. Earlier or neighbouring campaign copy has no authority. The complete returned PNG is retained and its decoded pixels checked for duplicates, including during replay.

Show the palette through contrast, surfaces and composition. Use type at a scale and rhythm that carries the message. Keep the technical specifications in the guide. When the founder’s channels support social discovery, develop three pieces each with a message, job and visual that works independently. They may live on physical applications or in a different medium. The campaign has no required panorama, profile mockup or grid.

### Check the selected artwork

The existing application planning request inspects the selected board alongside the master at high detail. It assesses coherence and specificity separately, plus marks, actual offers, typography, palette, material, integration and each planned social piece. A failed or incomplete assessment returns to the existing moodboard choices before any application image is commissioned. A founder can choose a different board or explicitly request another check. No automatic generation retry occurs.

Only the selected campaign reaches the application brief. Its approved words and reference pixels travel together. Revalidate the recorded visual review before producing applications. Earlier editions remain readable under their original checks. Model judgement cannot establish pixel-perfect marks, font files or ink values. The delivery checks still apply.

Run the offline regressions from the repository root with `NODE_ENV=production node --import tsx --test tests/studio-board*.test.ts tests/studio-moodboard.test.ts`. The simulated provider in the tests uses sample campaign concepts. No production code selects a campaign by brand name.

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
