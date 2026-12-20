# E422 — Atomic archive batches and private original-source acceptance

20 December 2026. Continues E421; implementation candidate on feature/core-foundation-e408.
Exact owner request: "continue building". No new creative rating or approval.

## Implementation
One source/authorized-brand batch is fully validated before any database work. Each batch
contains 1–500 entries and must preserve the exact source digest, excerpt, status and
approval reference. All inserts occur in one transaction. A late existing-ID conflict
rolls back earlier rows; no historical entry is overwritten. The original single-record
API delegates to the same batch implementation. Caller authorization remains mandatory.

Nine regression tests cover round-trip preservation, late conflicts, brand isolation,
fabricated excerpts, changed bytes, mismatched digests, duplicate IDs, missing approval
evidence, bounds, snapshot ownership and concurrent conflicting batches. The same tests
run against disposable PGlite and the CI job's explicitly local PostgreSQL database.

## Private acceptance package
CI builds a pinned-dependency offline runner with only public code, the existing candidate
manifest, migration 017 and PGlite 0.2.17. Private V220 source bytes must not enter GitHub,
CI logs or this package. A synthetic smoke test must pass before artifact publication.
The original private file is verified locally against its recorded byte count and SHA256.

## Boundaries
No new endpoints, live imports, schema changes, production data writes, provider calls,
merge, live release or changes to creative assets. Archive provenance IDs are references
to historical records, not independently signed client approval receipts. Synthetic
package smoke tests are not evidence of original-source acceptance. CI and private
acceptance results must be recorded separately after execution.
