# Historical E449 joint release review

The [E450 release record](ava-e450-release.md) supersedes this request. The proposed tables were removed before rollout.

**Decision requested from the release reviewer — hold both sites.** The owner authorized preparation of this review only. The candidate is `qa/ava-conversation-e441`. The integration target is `feature/integrated-discovery-e229`. No merge, dispatch, site change, database operation or provider call is authorized by this document.

## Why the hold applies

The [paired workflow](https://github.com/rexxdavid/Imprint-new/blob/8916600d6da52ef2f87899e5023e73b52f614938/.github/workflows/paired-release-e391.yml) updates QA and client together. The [standalone QA workflow](https://github.com/rexxdavid/Imprint-new/blob/8916600d6da52ef2f87899e5023e73b52f614938/.github/workflows/qa-automated-release.yml) provides status only. Migration 017 changes the fingerprint checked by the [paired controller](https://github.com/rexxdavid/Imprint-new/blob/aa6039f43058354d035e01f4bd666c0e17dfabcc/deploy/paired-release-e404.py). The [QA application controller](https://github.com/rexxdavid/Imprint-new/blob/ea5d460d592e4ce2397b8c415b8bf5e5ed9a62a0/deploy/qa-release-controller.py) requires separate administrator review for schema changes. Applying 017 to QA alone risks leaving the pair inconsistent. Preserve both controllers, the fingerprint check and automatic release policy.

## Exposure by environment

| Environment | What the candidate changes |
| --- | --- |
| Existing QA | The [server gate](../src/lib/ava-gate.ts) checks the QA runtime and both database bindings. A non-repeat fictional invitation and matching synthetic profile are required. [Session checks](../src/lib/ava-api.ts) exclude legacy answers and unrelated files. Semantic consent, scoped audio consent and each file review grant are distinct. Only fictional inputs are permitted. Identity checks cannot detect real details entered in an answer. |
| Client | A joint release would deliver shared code, Studio changes and the new schema to the client site too. The Ava gate rejects the client database. The client AI setting must remain off. Verify legacy invitations, resume, exports and Studio independently. Do not copy QA settings, repeat E439 or use any client data for provider testing. |

## Evidence and limits

[Migration 017](https://github.com/rexxdavid/Imprint-new/blob/9fd79a38aa4c58bb233e3a1053818b1853311c13/migrations/017_ava_consultations.sql) creates `ava_consultations` and `ava_receipts`. It contains no updates, backfill or enrollment of prior sessions. Deleting a parent session later cascades to its new consultation and receipts. That deletion behavior matters for recovery.

[R1 Actions run 50929988127](https://github.com/rexxdavid/Imprint-new/actions/runs/50929988127) passed four jobs at `ff335fb81a8db9dee99397c5128175b9b71ec100`, including 244 application tests, 84 Chromium checks and 26 safety groups. Browser providers were simulated. A separate real supervisor test stopped at `no_safe_question` after nine saved turns and ten verified calls. A later revision needs its own retest.

The [disposable production-image rehearsal](../.github/workflows/ava-e441.yml) compared the migration runner and first 16 files against the baseline. It checked two migration passes, one ledger entry for 017, empty Ava tables and matching snapshots of a fictional invitation, session, answer, revision, assessment evidence and prior ledger. It verified authenticated legacy resume, anonymous denial and Ava denial with AI disabled. These checks cover selected fixtures. They establish neither live database state nor live voice quality.

## Required review record

- Tie the candidate SHA and image digest to the reviewed CI results. Reconcile the pinned controller references above with the current authorized revisions. Record any differences.
- Identify an existing authorized joint migration procedure, evidence of recoverable backups for both databases, compatible application rollback and a response to partial failure. Preserve new records during recovery. If the controller still refuses the change, keep both sites on hold.
- Document the separate owner decision needed before any release. Reserve live QA acceptance for fictional interviews after a separately authorized release. Client AI, real interviews and provider retention clearance remain outside this review.
