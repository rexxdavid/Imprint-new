# N07 illustration contract and research events

## IllustrationBrief

Built only from the selected, approved Brand DNA:

- offer, audience, job, market, outcome
- distinctive objects or materials found in the approved text
- personality, confirmed cultural permission, exclusions
- internal evidence IDs
- one customer moment, one recognisable subject, one supporting detail, one surface

Private interview quotes are not copied into the illustration.

## IllustrationPlan

```
{
  version, evidenceIds, subject, action, setting, supportingDetail,
  headline, customerMoment, altText, paletteTokens,
  viewBox: [0,0,285,264],
  layers: [{ role, transform, shapes: [{ kind, points, fillToken, strokeToken, width }] }],
  nameArea: { x, y, width, height, angle }
}
```

Allowed shapes: `rect`, `ellipse`, `polygon`, `line`, `bezier`.
Paint uses approved tokens only. Arbitrary SVG, markup, URLs and scripts are rejected.
Evidence IDs must belong to the approved session.

## Validation, cache and fallback

- Strict schema, finite bounded coordinates, layer and point limits, safe transforms.
- Visual review checks subject match, palette and name area. A schema pass alone is not treated as visual quality.
- Validated artwork is cached privately by session evidence, approved brief version, direction and renderer version `n07.1`.
- Edits change the brief version and invalidate the cache.
- If validation fails or evidence is missing, the UI shows the neutral animated IMPRINT fingerprint. It never substitutes an unrelated coffee cup.
- The first eligible generation response may include a compact scene. The adapter strips it before the naming pipeline processes the response. Oversize inputs skip art direction. The visual layer adds no model requests, search calls, retries, new recipient or separate reservation.
- The renderer uses the original N06 coffee art and carefully drawn object studies for known customer moments. New subjects can use a validated scene with four layers. Bounds, colour separation and visible area are checked before display. A person must still assess whether a scene is recognisable.

## Research event mapping

| Worker event | Stage | Label |
| --- | --- | --- |
| start | 0 | Reading your Brand DNA |
| research | 1 | Exploring the market |
| pool | 2 | Trying different directions |
| gates / preliminary | 3 | Checking for overlaps |
| critic | 4 | Saying the names aloud |
| stories | 5 | Writing the stories |

The spoken test is described as a conversation check because no audio runs.
The fingerprint uses the N06 2.85s trace loop, 80ms ridge stagger and 2.4s seal pulse.
Progress follows real server checkpoints. Only the isolated fixture preview advances stages on a timer.

## Handoff and evidence

A single fingerprint stays mounted outside the conditional screens. The motion begins only after a new run is published. It uses the actual geometry of the print slot and the hero, while the illustration builds up in layers, the marker draws and the first five rows enter. Opening a saved round, a hold or a cancelled job skips the success sequence. Reduced motion leaves the result visible immediately. A viewport resize ends a reveal safely.

In development open /naming-preview?industry=coffee&screen=research. Try telescope, mushroom, bakery, weddingbakery, piano, sensor and yoruba. The replay control reuses sample data. This route stays disabled in production by default.

The disposable acceptance job watches the actual node, tracks movement and captures a phone sequence for a fictional bakery plus a desktop resume. It uses simulated providers. Provider quality and actual customer sessions remain separate checks.
