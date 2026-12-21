# E439 QA-only configuration update

## Tested scope
Source `8096427d7ea7ff8690553e400dc5f321816345b4` on `ops/qa-config-e439`. SHA256 `f5bf07d791cea94d61af85bc1a73e4f9c8608510a56c5682f5a8b5256c1826c1`.
Only `IMPRINT_OPENROUTER_RETENTION=approved_safety_retention` and `IMPRINT_OPENROUTER_MODELS=openai/gpt-6.2-sol` change, in `imprint-qa-app` only. Reuses the identical QA image. No client AI enablement; no client/DB container update, stop or recreation; no migrations, restores, provider calls, prune, routing changes, E380 helper replacement or E391 policy change.

All163 regression methods passed (40 new configuration,43 existing QA,80 existing client). GitHub run50863581271/attempt1 at this exact source also passed real Docker/PostgreSQL/Nginx acceptance with fictional data: apply, no-op repeat, explicit rollback, injected-failure automatic rollback, E391 boundary compatibility, both fictional DB rows and final health. Completed2026-12-21T18:00:23Z. Artifact hashes are recorded in `docs/qa-config-e439-evidence.json`. This does not prove current Vultr health or model availability. No live host activation has been executed.

## Activation — established Vultr administrator terminal
The command performs a checksum-pinned download, default preflight, then the approved transaction. No release-workflow or staging action is needed. QA may briefly stop while being replaced; the client is not restarted. Keep private snapshot/receipt files on the host. It refuses unrecognized installed helpers, a busy/nonautomatic paired state, unmatched provenance, unsafe settings, or health failures; do not bypass those gates.

```bash
sudo /usr/bin/env -i PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin /bin/bash --noprofile --norc <<'IMPRINT_E439'
set -euo pipefail
umask 077
d="$(mktemp -d /root/imprint-qa-config-e439.XXXXXXXX)"
curl --fail --silent --show-error --proto '=https' --tlsv1.2   --connect-timeout 15 --max-time 60   'https://raw.githubusercontent.com/rexxdavid/Imprint-new/8096427d7ea7ff8690553e400dc5f321816345b4/scripts/qa-config-e439.py'   -o "$d/qa-config-e439.py"
printf '%s  %s\n' 'f5bf07d791cea94d61af85bc1a73e4f9c8608510a56c5682f5a8b5256c1826c1' "$d/qa-config-e439.py" | sha256sum --check --status
printf 'Retained utility for recovery: %s\n' "$d/qa-config-e439.py"
/usr/bin/python3 -I -B "$d/qa-config-e439.py" --check
/usr/bin/python3 -I -B "$d/qa-config-e439.py" --apply-approved-qa-config
IMPRINT_E439
```

## Expected result and recovery
Success prints `qa_config_updated`, `health_verified: true`, `client_unchanged: true`, `databases_unchanged: true`, `controllers_unchanged: true`, `paired_policy_unchanged: true`, and a transaction ID. An identical repeated request returns `qa_config_already_matches` without replacement. The preceding check prints `qa_config_check_passed`.

The command prints the retained root-owned utility path before activation. Explicit rollback is `/usr/bin/python3 -I -B <that-retained-path> --rollback <the-returned-transaction-id>` under sudo, not this fixture's transaction ID. The program accepts only the latest matching transaction and refuses rollback over a newer release/receipt. It restores the exact original QA container/restart policy/environment and original receipt bytes, then verifies health. Original and failed candidates are retained, not deleted. A `rollback_unverified_administrator_required` result requires operator review; do not restart an unrelated container or force a new apply. SIGKILL/power interruption leaves the durable journal for this explicit recovery path.

The configuration change does not refresh CI provenance. E391's top-level policy environment pin belongs to CLIENT and remains byte-identical. The QA receipt records the new container ID and E391-compatible QA environment digest, preserving artifact IDs/digest, run IDs/attempts and original verified_at. The previous paired confirmation is historical evidence, not rewritten approval of this configuration.

## Test commands (isolated environments only)
Run `sudo python3 -B -m unittest discover -s tests -p test_qa_config_e439.py -v` for unit tests. Existing QA/client tests remain unchanged. The real fixture is **GitHub disposable runner only**, refuses existing IMPRINT paths/containers, and requires `GITHUB_ACTIONS=true IMPRINT_DISPOSABLE_CONFIG_E439=1`. Never run that fixture on Vultr.

## Preserved failure history
R1 had a fixture readiness failure; its exact original cause was not established. R2 identified a PostgreSQL creation race, corrected by querying the final TCP database. R3–R5 caught Docker clone metadata normalization and a pre-switch recovery classification problem. R6 compares through one Engine API, allows only the benign null-to-false OOM default normalization, verifies allocated running network identity and handles pre-switch rejection without changing the original. The other HostConfig/security comparisons are not relaxed. Full failed evidence is retained privately in the IMPRINT Master Archive.
