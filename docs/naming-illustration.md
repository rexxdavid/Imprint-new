# N06 illustration contract and research events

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
- Validated artwork is cached privately by session evidence, approved brief version, direction and renderer version `n06.1`.
- Edits change the brief version and invalidate the cache.
- If validation fails or evidence is missing, the UI shows the neutral animated IMPRINT fingerprint. It never substitutes an unrelated coffee cup.
- Default approval makes no extra paid call. At most one repair may use a leftover model slot. No new image provider.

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
Progress follows real server checkpoints. The client never advances the stages on a clock.
