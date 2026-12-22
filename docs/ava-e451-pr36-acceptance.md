# IMPRINT E451 · Voice answer recovery in PR #36

## Scope of this record

The candidate passed isolated checks on 22 December 2026. This record covers the source and test evidence for [PR #36](https://github.com/rexxdavid/Imprint-new/pull/36). Deployment, production data preservation and microphone acceptance require separate evidence.

| Source | Revision |
| --- | --- |
| Integrated base | `eabd4ac8c191f668ca2c823644c0f78525ec802b` |
| Tested head | `4810a65acf123ee667497fc1f1734e930467d959` |
| Source tree | `733ea6c0ac35b3d9b869a3d6b13c8f9b464c2328` |
| Pinned supervisor SHA-256 | `e1a762696c7e09382c9a93527d3bf8bfb0a8eac0dd39a52480bbd014095b5483` |

The [acceptance run](https://github.com/rexxdavid/Imprint-new/actions/runs/51160415356) used a separate acceptance branch at the same commit as the PR. The GitHub test merge against the listed base produced the same source tree. Recheck the actual integration commit after merging. The patch changes the supervisor, the Studio report, the supervisor tests and the verification pin. It adds no migration.

## What the correction protects

A spoken answer can contain a valid quote even when the proposed next question fails validation or the closing recommendation introduces a claim the founder never made. The live supervisor now handles that spoken answer like a typed answer. It can use a vetted question about an unasked gap. When no safe option remains, it can keep the answer in an unapproved draft, omit the unsupported recommendation and leave open details for review. Unsupported quotes still fail validation.

The fallback is enabled by the approved client runtime. QA retains its strict failure signal. Identical images in QA and live therefore do not imply identical behavior. The audio path still checks the spoken script. If speech drifts, the API can close the voice connection while passing the assessed turn to storage. This change does not guarantee uninterrupted playback or reconstruct previously rejected answers.

## Acceptance evidence

| Check | Result | Scope |
| --- | --- | --- |
| [Regression](https://github.com/rexxdavid/Imprint-new/actions/runs/51160415356/job/158003905662) | 522 passed | Seven suites, including three new voice cases |
| [Interview](https://github.com/rexxdavid/Imprint-new/actions/runs/51160415356/job/158003905557) | 27 server checks and 165 Chromium checks, zero page errors | Disposable database, virtual microphone, simulated providers |
| Fictional follow-through | 15/15 Morrow Skin and 14/14 Parcel Relay | Written scenarios with simulated responses |
| [Storage](https://github.com/rexxdavid/Imprint-new/actions/runs/51160415356/job/158003905752) | Passed | Production image on unchanged migration 016 storage, fictional legacy interview resume |
| [Speech fixture](https://github.com/rexxdavid/Imprint-new/actions/runs/51160415356/job/158003905245) | Passed | Optional additional synthetic voice generation was skipped |

An independent offline comparison used the same 56 supervisor and report tests against the base supervisor and the candidate. The base passed 53. Two new checks failed with `no_safe_question` and one with `ungrounded_strategy`. The candidate passed all 56 and all 72 realtime tests. These figures overlap the CI suites.

Six additional checks used fictional answers and mocked services. Five independent submissions from the same starting point produced five rejected strategy attempts on the base. The candidate kept each answer in an unapproved draft, dropped the unsupported number and made one mock request per attempt. Another sequence kept five successive voice answers followed by a typed answer. QA still rejected the ungrounded proposal. Three combined realtime and supervisor checks exercised a safe question, a review draft and a script mismatch. These were in-memory checks without physical audio or a production database.

## Studio interpretation

[Studio](../components/AvaAdminReport.tsx) groups customer, need, difference and competitors into Audience & positioning. When all four apply, each covered topic contributes 25 percentage points. Confirmed or corrected evidence and documented plans need a matching quote. A partial quote remains visible under **Partial evidence** and earns no coverage. Two partials and two missing topics can still display 0 of 4. The report reads saved evidence without a retroactive assessment.

[Brief readiness](../src/lib/ava-report.ts) answers a different question. It gives half credit for documented plans across nine essentials, and competitor research is outside that score. A founder can cover customer, need and difference and still see 75% in the section while being ready for review.

## Recommended next tests

These are proposals for the next iteration. They do not change the scoring or storage rules in PR #36.

1. Preserve a confirmed audience when a later statement introduces an additional hypothesis. After “Our customers are night-shift nurses” and “We might also try students”, the nurses should remain confirmed and students should remain a hypothesis. An explicit correction must still replace stale evidence.
2. Reassess complementary details across turns with each quote tied to its own source. Two vague statements alone should never promote a claim. Ask one specific clarification if the buyer or need remains unclear.
3. Track the three core answers separately from optional competitor research. Show the number of topics with partial evidence beside the coverage figure. Keep plans distinct from proven facts.
4. Test a mismatched spoken response after a valid assessment. Verify the stored answer, receipt outcome, visible next question and resume behavior after reconnecting. Check for duplicated turns and extra provider calls.
5. For the paired release, verify both activation receipts, the actual external checks, the confirmation step and the final image in both environments. Compare before-and-after fingerprints of pre-existing sessions and their saved Ava state. Keep transcript text and credentials out of release records.
