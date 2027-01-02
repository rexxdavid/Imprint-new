# Identity sketch storage and retention proposal

Status: engineering proposal only. No tables, migrations, object-store buckets, or runtime storage changes are introduced in Phase 2.

Phase 3 will generate reconstruction-grade sketches. Compressed previews cannot be the only retained copy: letterform terminals, counters and fine symbol geometry disappear below the detail needed for vector reconstruction. This note compares storage options so the owner can approve one before any rendering starts.

## What must be stored

| Asset | Role | Quality requirement |
|---|---|---|
| Preview thumbnail | QA review in the existing JSONB ledger | WebP, ≤40 KB, temporary, never a reconstruction source |
| Original generated sketch | Reconstruction, OCR spelling, human visual review | Full-resolution raster as produced by the image adapter |
| Vector construction blueprint | How the approved sketch becomes paths | Versioned JSON in `identity:v1:*` |
| Rejected explorations | Critique and elimination record | Temporary; compact metadata plus optional preview |
| Approved identity assets | Customer-approved system | Persistent, versioned; production SVG in the Asset Registry |

Current constraints, unchanged from Phase 1:

- `discovery_assessment_groups` JSONB rows stay within a ~50 KB application budget.
- The interview `files` quota is four uploads and cannot hold a sketch set.
- Naming group-4 cleanup is prefix-scoped and must never delete `identity:v1:*` rows.
- No new database tables or migrations without explicit approval.

## Options

### A. Dedicated identity assets table (migration)

A new table keyed by session, sketch id and version, storing original bytes or an object pointer, digest, mime, retention class and access scope.

- Strengths: reconstruction-grade originals; queryable retention; clear deletion; originals stay out of the 50 KB JSONB budget.
- Costs: schema migration, backup and restore changes, access-control review, and a deploy that Phase 2 is not authorised to make.
- Security: row-level access must follow the existing session/admin boundary. Originals must never be served as production logo assets.

### B. Previews in JSONB, originals only in the QA run workspace

Keep ≤40 KB WebP previews in `identity:v1:preview:*`. Write full-resolution originals to the ephemeral QA workspace disk for the life of the run.

- Strengths: no migration; matches the Phase 1 preview contract; least invasive for a first visual review.
- Costs: originals disappear when the workspace is recycled; reconstruction after the run is impossible; unsuitable once a customer or admin must reopen a sketch.
- Security: workspace files must stay off public URLs and out of the customer interview file quota.

### C. Host disk or object storage

Store originals in a private bucket or host volume. JSONB keeps the digest, byte length, preview and a storage pointer.

- Strengths: reconstruction-grade retention; JSONB stays small; TTL rules can live with the object lifecycle.
- Costs: operational change, credentials, egress, backup, and a deletion path. Needs the same approval bar as a migration because it is permanent raster storage.
- Security: private objects only; signed, short-lived admin/QA reads; no public CDN; digest verified on read.

## Comparison

| Criterion | A. Assets table | B. JSONB preview + QA disk | C. Object / host storage |
|---|---|---|---|
| Original quality preserved | Yes | Only for the life of the QA workspace | Yes |
| Fits current 50 KB JSONB budget | Yes, originals live outside JSONB | Previews yes; originals no | Yes, pointer in JSONB |
| Requires migration | Yes | No | No table, but new infrastructure |
| Suitable after the QA run ends | Yes | No | Yes |
| Retention / TTL control | Explicit columns | Manual / process lifetime | Bucket lifecycle rules |
| Access control | Session + admin, same as other private rows | Process isolation only | Private bucket + signed reads |
| Cost | Database storage and backups | Negligible, but lossy in time | Storage + request cost; originals dominate |
| Phase 2 side effects | None proposed | None proposed | None proposed |

## Recommended path

1. **Until Phase 3 is approved:** keep the Phase 1 contract. Previews, if any, are temporary WebP ≤40 KB in JSONB. Reconstruction, if prototyped later, must read a full-resolution original, never the preview.
2. **Before any Phase 3 rendering:** approve either **A** or **C** for originals. Do not start generation while **B** is the only copy of a sketch.
3. **QA default if a migration is still unapproved:** **C** with a private bucket, 14-day TTL for rejected explorations, and no TTL for customer-approved originals. Previews remain in JSONB and expire with the rejected set.
4. **If durable SQL audit is required:** **A**, storing either bytes or an object pointer, with the same TTL classes.

Option B remains acceptable only as a scratch workspace during a single supervised QA run, and only when the original is also written to the approved durable store.

## Retention and TTL

| Class | Preview | Original | Metadata |
|---|---|---|---|
| In-progress exploration | Keep while the run is open | Keep while the run is open | Keep |
| Rejected exploration | Delete after 14 days | Delete after 14 days | Keep a compact rejected-direction record |
| Selected direction, not yet approved | Keep | Keep | Keep |
| Customer-approved identity | Optional | Keep, versioned | Keep |
| Keep-locked uploaded logo | Not a generated sketch | Original upload retained under existing intake rules | Keep lock record |

Nothing approved is deleted because a later engine failed. Invalidation flags `needs_review` and preserves the asset.

## Security and access

- Sketches are labelled `sketch` and are never served as logo assets.
- Customer interview uploads stay in the existing files path; generated sketches do not consume that four-file quota.
- Reads require the same session or admin authority as other private discovery records.
- Public client links must not receive original sketch bytes.
- Digests are stored with every original so a swapped file cannot silently become the reconstruction source.
- Live image generation stays behind a default-off flag and is not authorised by this proposal.

## Cost notes

A 1024 px PNG sketch is typically hundreds of kilobytes; a reconstruction-grade original can be larger. Twenty explorations per brand therefore do not fit in JSONB. Preview WebP at ≤40 KB is affordable in group 4 for a small QA set, provided originals live elsewhere. Object storage cost is dominated by retained originals, which is why rejected sketches need a TTL.

## Decision needed before Phase 3

Approve A or C for original sketches, the rejected-sketch TTL, and who may read originals during the mandatory human visual review. Phase 2 does not implement that store.
