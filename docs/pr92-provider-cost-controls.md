# Runtime providers, Studio access and operational costs

This change closes the PR #92 founder-journey blockers. It does not authorize a
deployment, paid generation, or a production database migration.

## Admin settings

The authenticated admin workspace has **Settings** and **Costs** tabs. Settings
selects **OpenAI** (the default) or **OpenRouter** and stores each provider's model
map on the server. The map covers Ava, summaries, Naming, critic, Studio planning,
copy, vision, image generation, transcription, speech and realtime. The defaults
for text are `gpt-4.1` and `gpt-5.4`; an admin can change them independently.

Each operation resolves the current settings without a redeploy. An in-flight
approved operation keeps its settings snapshot. New Ava/Logo transfers require
consent matching the recipient and settings revision. A missing selected key or
failed selected provider is a named error; another provider is never substituted.

Every settings change records the authenticated admin-session identifier, time,
revision and before/after values. The existing admin login uses a shared secret,
so the audit identifies a session rather than claiming a named human identity.
Keys stay in server environment variables and are not returned to the browser.

## Search and Naming recovery

Search uses Firecrawl only. A missing key produces `firecrawl_key_missing`;
rate-limited attempts wait at least 60 seconds before the bounded retry. The
former OpenRouter/Exa adapter is retired and cannot dispatch.

Naming budgets searches across the whole candidate pool, reserving enough for
the model and critic work. The target remains ten names with critic score at
least five. If a run exhausts its budget, previously qualified names remain
available rather than being discarded. The system does not fabricate ten names
when fewer have actually qualified. **Keep my existing name** remains available
in Closing Review and Naming recovery, and a kept name can continue to Identity
and Studio using the reviewed shared brief.

## Core, inspection and access

Core elements is an explicit founder step. The founder can approve the proposed
set or choose **none**. Neither the absence of graphics nor an unchanged proposal
implicitly approves the step. Later boards bind to the approved Core snapshot.

All generated artwork, including unselected boards, has a no-device instruction
and a structured visual check for phones, laptops, tablets and screen frames.
Visible text is checked against explicit approved lexical exclusions. OCR that
cannot run or errors creates a repair hold; an empty failed reading is never a
pass. A repair hold is not an automatic paid retry.

Studio requires a server-confirmed payment in addition to identity approval and
the existing run allowance. Admin Settings can record a verified payment
reference after the operator has checked the receipt. This is an entitlement
record, not a payment processor, charge or refund operation. A receipt cannot be
reused for another session. Future lifetime top-up/refund caps are marked in code
but no such caps are introduced here.

The founder can see the four operator-dependent steps: artwork review,
typography check, Studio access and final-file review. Their status comes from
the current saved identity, payment and delivery records. Pending manual work is
visible and is not represented as completed automation.

## Cost estimates

The Costs page is admin-only and contains operational metadata, not interview
answers, prompts, completions, audio or private error bodies. It provides session
and run lists, brand/date/engine filters and sorting, per-engine/step detail,
daily/monthly totals and CSV export. Failed calls and retry attempts remain in
the ledger.

The recorder writes a running event before dispatch and updates that same event
with provider/model, measured usage, status, retry attempt and timing. A failure
to create the usage record prevents the unrecorded dispatch. Known consumed
voice usage is retained when a response is interrupted. Local render/check and
repair-hold events are recorded too.

All monetary totals are **estimates** calculated from recorded units and the
editable price table. Token, audio, image and Firecrawl-credit units stay
separate. A configured flat image or audio rate is an alternative estimate basis,
not an extra charge on top of token costs. Image variants use `size:quality`,
for example `1536x1024:high`.

The initial text/media rates are recorded in migration 046. Firecrawl's
account-specific price and alternative-provider media rates require admin
configuration. Missing rates or unavailable paid usage remain explicitly
unpriced. Sessions predating usage recording say **No recorded usage**; historic
costs are not reconstructed from guesses. Editing a price recalculates estimates
and records an audit event without changing the usage history.

## Local verification and rollout boundary

Migrations 045–047 add provider settings/audit, usage/prices/audit and payment
confirmation/audit tables. Local tests apply them only to isolated test stores.
Production migration and deployment remain separate release actions.

Provider/search responses in the regression suite are mocked. The test evidence
shows routing, recipient consent, accounting, failure handling and saved-artifact
replay; it is not a claim of live provider compatibility or a new creative score.
The PR #93 case-study price policy remains separate from the general copy gate.
