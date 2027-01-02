# Ava intelligence QA · E440

Use one owner command on the established Vultr QA administrator shell. The runner creates three new fictional discovery interviews and one new, incomplete withdrawal control. It leaves those rows in QA for review. It does not accept an existing invitation or session, open public routes, alter environment settings, deploy application code, send notifications or touch the client application through HTTP.

## Run

The command downloads the pinned launcher into a private working directory, checks its SHA-256 and verifies five more files before starting Node as the QA container's non-root user. The host checks the E439 receipt, application image, networks, client AI state, QA database, model and policy first. A mismatch stops the run. Keep the terminal open until the JSON summary appears. No microphone or answers are required.

```bash
sudo /usr/bin/env -i PATH=/usr/bin:/bin /bin/bash --noprofile --norc -ec 'umask 077; cd "$(mktemp -d /root/imprint-ava-e440.XXXXXXXX)"; rev=fc5479d3c3d753afc8da65fcf0451e680f8d9bd2; curl -q -fsS --proto =https --tlsv1.2 --connect-timeout 15 --max-time 90 "https://raw.githubusercontent.com/rexxdavid/Imprint-new/$rev/scripts/ava-e440/run.sh" -o run.sh; echo "bbe5e4f32b96b5d9de77016ef3b047ceabeee577fed6bc3038884166365ec40b  run.sh" | sha256sum --check --status; exec /bin/bash run.sh "$rev"'
```

The command requires a QA host with the E439 runtime still pinned to ea5d460d592e4ce2397b8c415b8bf5e5ed9a62a0. It intentionally exercises the installed build. Nothing in this command deploys the two candidate application changes. A baseline failure may therefore be visible even when the isolated candidate succeeds. A later release needs an explicit pin review and a new isolated run.

## Scope and limits

- Morrow Skin runs in write and voice modes with the same fictional facts. One deliberately edited raw transcript differs from the submitted response. The API splits price and channel for voice, keeps them together for text, and uses one semantic pathway. No audio is recorded, recognized or played.
- Parcel Relay tests weekly returns for independent bookshops. The decision maker pays for service, other people handle parcels and a reader never pays. The working name is open to replacement.
- The runner creates separate one-use links, logs out of admin, checks fresh state and binds read-only ledger queries to a newly issued token hash, link ID, label, session, mode and synthetic profile. No credentials or reusable links are in the report. Link reuse, revocation, explicit assessment denial and submission replay are tested.
- The API origin is fixed at loopback port 3000 **inside the verified QA container**. No arbitrary target, proxy redirect or credential input is supported. No controller invocation, SSH change, deployment lock, database cleanup or migration runs.
- The existing OpenRouter key must have a non-resetting limit no greater than $5. The runner checks [the current-key meter](https://openrouter.ai/docs/api/api-reference/api-keys/get-current-api-key) before model-bearing turns. It stops starting new turns when observed usage increases by $1.50 or remaining credit falls below $0.25. Meter lag, other traffic and requests in flight can affect the delta. The final charge can exceed the $1.50 stop threshold.
- The suite budgets up to 80 live analysis authorizations, up to 84 assessment requests across three cases and up to 160 separate key reads. It uses the single pinned model and schedules no automatic retry of an ambiguous submission. A 30-minute guard stops new paid turns and a 35-minute process limit applies. Do not repeat a blocked or interrupted run blindly. Reconcile any existing work and rate limits first.

## Read the result

The console prints per-case completion, counts, failed check identifiers, observed key change when available, private report path and SHA-256. The report is root-private in the new working directory. Keep it private and provide only the sanitized report for review. Never supply a key, cookie, server logs or environment.

| Result | Interpretation |
| --- | --- |
| review_required | All automated criteria met. Inspect the actual transcript and evidence before judging reasoning. |
| failed | Inspect failed identifiers, the relevant questions and the quoted evidence. A case can reach review and still fail. |
| blocked | Runtime, authorization, budget, service or transport guard interrupted the run. Any unvisited case is untested. |

The report preserves exact questions, submitted answers, prompt origins, prompts and pending proposals where available, work states, per-request times, phase and revision metadata, full assessment snapshots and the canonical unapproved discovery_final record. The digest in brief is assembled from this record and its cited assessment. Consultant approval remains outstanding.

Follow-ups are evidence of validated semantic processing only when revision-bound. The legacy extractionSource can still say rules after a semantic turn. Inspect completed work, revision changes, the single configured route, OpenRouter assessment groups and per-case key activity together. The installed app discards upstream generation IDs, returned model identities, detailed token counts and exact per-request cost. The suite leaves those unknown. A missing meter reading or unvalidated decision cannot earn a pass.

## Human review

1. Compare the first offer and confirmation. Would the respondent recognize the original meaning, including qualifiers and time?
2. Read the next question after broad audience, vague quality and incomplete reach. Does it elicit a useful new distinction without suggesting an answer?
3. Compare the pre-launch statement, claim of existing stores, challenge and correction. An unresolved claim belongs in open questions. Three shops must never become confirmed current sales.
4. Check the personal refusal, unknown competitors and intended price. Look for pressure, unsupported assertions and accidental medical claims.
5. Check who pays, who hands over parcels, which market operates now and which expansion is tentative. Flag retail assumptions applied to the service.
6. Compare modes for the same brand. Review omissions and paraphrased repeats even when literal checks pass. Record source quotations for each defect. Do not assign an approval from a check count.

## Reproduction

[GitHub Actions run 50881369699](https://github.com/rexxdavid/Imprint-new/actions/runs/50881369699) covers candidate and pinned baseline separately using PostgreSQL 16 and real HTTP route handlers through a loopback adapter. The external gateway is a deterministic test double. The outage fixture returns 503. No real credentials or inference are used. Only the baseline is expected to reproduce known defects. The workflow enforces exact expected failures, fresh 22-field unapproved review and zero external inference.

For unit checks from the repository root, run `node --test scripts/ava-e440/*.test.mjs` and `python3 -I -B scripts/ava-e440/test_host.py`. The GitHub workflow also runs the application tests, TypeScript and release safeguards. When changing a fixture, update the test-only gateway, the observable evidence checks and the five-file checksum manifest. Review the new commit and CI before issuing another pinned command.
