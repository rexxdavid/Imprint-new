# E450 · Ava on existing interview storage

The owner approved the joint application release after successful checks. The two-table design from [E449](ava-e449-release-review.md) was never installed. The [paired controller](https://github.com/rexxdavid/Imprint-new/blob/aa6039f43058354d035e01f4bd666c0e17dfabcc/deploy/paired-release-e404.py) compares migration files and the live ledger. Keep the runner and migrations 001–016 identical to the release at `ea5d460d`. No database administration, configuration changes or manual migration are part of E450.

## Isolation and recovery

- The existing session owns the [checkpoints](../migrations/016_assessment_groups.sql). Legacy assessments still use SHA-256 keys. Ava stores one `ava:v1:state` checkpoint in group 1 and one `ava:v1:receipt:<uuid>` in group 2 per attempt. Reads and updates check both the key and group for the selected session. No scan imports old answers. No audio bytes or credentials belong in receipts.
- The server locks the session before the checkpoint. Consent withdrawal cancels the lease, including withdrawal from a second tab. A unique receipt prevents replay. The server clock and spend limits remain authoritative. On a rollback keep the rows. Older versions can read their own assessments without interpreting Ava keys. Pause new QA interviews until recovery is verified. Deleting a session still removes all its checkpoints.
- The same code goes to both sites. QA and client keep separate databases. Only [eligible fictional QA invitations](../src/lib/ava-gate.ts) qualify. Preserve scoped consent, server configuration, paired deployment and client AI off. No client invitations, transcripts or files are authorized for AI.

## Verification

[The isolated checks](../.github/workflows/ava-e441.yml) compare Git and image migration contents, resume a legacy interview with AI off, and test the running API and browser against synthetic providers. [Guard tests](../scripts/ava-e441/guards.cjs) place old assessment keys alongside Ava keys and check preservation, disclosure, revocation, duplicate attempts, spending and session deletion. A passing workflow alone does not prove publication.

After the integration checks, verify the paired release receipt for both sites. Only then run the bounded fictional QA suite. Distinguish simulated browser audio from live provider usage and from a human microphone test. Record failures before retrying. Do not invite a real client until privacy and quality acceptance are complete.
