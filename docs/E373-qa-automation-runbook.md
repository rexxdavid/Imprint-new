# IMPRINT E373 — automated QA release runbook

Date: 19 December 2026. Exact owner instruction: “create the automated process”.
Scope: QA release automation only. This is not production-launch approval or creative approval.

## State and evidence

The E372 checkpoint records a successful administrator-triggered E353 QA activation, with QA and client HTTP 200 reported by the owner's terminal. It does not establish unattended activation, a tested database restore, or a live rollback drill. E373 replaces repeated manual staging/loading/activation with an event-driven workflow and a separately installed, restricted server broker. Installation and live acceptance have not been performed in the authoring session. The existing application and all client data remain untouched by authoring.

Local evidence: 40 Python unit/integration-style tests passed. Docker, GitHub API and rollback transitions in these tests are mocked. Shell syntax and both workflow YAML documents were checked locally. These are not independent security certification, real server tests, full application regression, microphone tests, or a database restore test. GitHub execution results belong in the checkpoint receipt, not inferred from these tests.

## Release sequence

1. An update on `feature/integrated-discovery-e229` triggers the existing isolated CI and cloud-image build. The new default-branch workflow responds to either completed workflow, then requires the newest trusted run of BOTH workflows to be successful for the same current branch-head commit. Stale commits, forks, pull-request events and unsuccessful newer attempts do not qualify.
2. The workflow uses the existing `imprint-qa` environment and dedicated SSH key with strict host-key checking. No triggering-branch code is checked out or executed by this privileged workflow. The server receives a command from an exact allowlist and a short-lived, read-only GitHub token over encrypted standard input; it never receives an arbitrary shell command.
3. The root-owned broker independently rechecks repository, branch, forward ancestry, CI runs, artifact provenance, expiry and the GitHub artifact digest. The archive must contain only the expected image and checksum. Docker image references must belong to the exact release; traversal, links and extra image tags are rejected before loading.
4. The broker blocks automatic changes to migration files or the migration runner. It verifies QA/client isolation and health, checks storage, downloads privately and verifies checksums before loading. It rechecks branch and CI state after the slow transfer/load.
5. Before switching QA, it invokes the existing QA-only backup script, which checks the backup checksum and PostgreSQL restore catalogue. It preserves the old container, starts the new isolated QA container, verifies image identity and both QA/client health, and verifies that the client container ID is unchanged.
6. Application startup/health failures trigger a best-effort return to the retained previous QA container. Failed and previous containers are retained. The broker records whether rollback actually passed; an unverified rollback requires administrator intervention. It does not restore or overwrite database data automatically.
7. The server writes fsynced JSONL events and the workflow retains non-secret request/outcome/receipt artifacts for 90 days. CI success is not activation evidence. A repeated request for an already-active healthy SHA is a no-op rather than a duplicate-upload failure.

## Hard boundaries

- No production target, client-container replacement, unrestricted SSH, Docker-group membership for the deploy account, or arbitrary remote command.
- No paid AI API calls, TinyFish, model changes, credentials in chat, publication or creative-asset changes.
- No database migration, automatic database restore, Docker prune, backup deletion or silent storage cleanup.
- No automatic installation or replacement of the privileged broker from a repository update. Broker upgrades remain administrator-reviewed and pinned.
- Existing environment protection/approval settings remain in force; this task does not remove them.
- Not a general guarantee against all faults: power loss, SIGKILL, Docker/host failure or failed rollback can still require intervention.

## Capacity policy

Before downloading, free space must cover 4 GiB reserve + twice the artifact ZIP size + 2 GiB image expansion. After loading, at least 4 GiB must remain. The maximum compressed image is 800 MB, artifact ZIP 850 MB, and inspected image-archive content 2 GiB. These are deliberately conservative limits, not measured requirements for every future build. E372 last reported roughly 4.6 GiB free; that historical value would not satisfy the new-release budget for the earlier approximately 433 MB package. Current free space has not been read in E373. Capacity must be verified and addressed by an administrator without unapproved deletion. A blocked release is not a deployment failure to bypass.

## One-time installation and live acceptance

Existing remote credentials only permit preflight and staging. They cannot install this broker or expand their own privileges. An authenticated administrator must install the reviewed bundle once on the existing QA host. Do not paste private keys or passwords into ChatGPT.

From a verified, extracted E373 bundle, run:

```bash
sudo bash deploy/install-qa-automation.sh
```

The installer requires Python 3.11+, Docker, sudo/visudo, timeout, flock and curl; existing `imprint-deploy`, the restricted gateway and the QA backup script must already exist. It fails rather than overwrite an existing automation installation. It preserves the original gateway, validates sudoers, and checks the currently running QA/client state before adding the new allowlisted commands. It installs in DISABLED mode and does not replace application containers.

Run the GitHub workflow **IMPRINT automated QA release** manually with `mode=status`. Check the E373 broker receipt, expected active image, isolation and current storage. A missing-broker rejection is expected until installation; do not mark it as a successful health check. Inspect the actual environment configuration if a strict isolation check blocks: do not relax checks blindly.

Before authorizing recurring activation, perform supervised acceptance: a healthy active-SHA retry, an intentionally invalid request, a controlled same-schema release, and startup/health failure recovery on disposable or authorized QA infrastructure. Verify the backup and a separate restore drill; preserve the client application and existing data. Actual microphone acceptance, paired written/synthetic-voice regression and all unrelated release gates remain open.

After administrator review and appropriate live acceptance, enable the QA-only policy locally:

```bash
printf 'qa-only\n' | sudo install -o root -g root -m 0600 /dev/stdin /etc/imprint/qa-automation-enabled
```

The policy is independent of GitHub pushes. Disable future release attempts by removing ONLY this policy file through the administrator session; that does not stop the currently running application. Do not remove backups, staged images or containers as part of disabling automation.

After enablement, qualifying same-schema commits can progress without repeated staging/activation terminal commands, subject to GitHub environment protection and all server gates. Schema changes, broker changes, capacity problems, failed recovery and production promotion continue to require review.

## Continuity and sources

Read `IMPRINT_READ_FIRST_and_Update_Protocol.md`, E372/E366, the E344 engineering review/training overlay, and the preserved V229 master/training before subsequent work. Preserve the 55 scenario fixtures and historical creative approvals. Treat this runbook as an engineering procedure, not a new creative prompt or user score. Record exact commit/run IDs, observed test outcomes, actual server receipts and unresolved installation/acceptance status in the next checkpoint. Persist updated master/training/experiment/feedback/manifest/checkpoint records to `/IMPRINT - Master Archive`; direct Project attachment is a separate operation and unavailable to the current Library tool.

Primary technical references consulted: GitHub Actions workflow_run event documentation, Secure Use reference, REST Actions artifacts documentation and artifact digest documentation. These support the default-branch event, privilege, provenance and digest checks; they do not prove this deployment has run.
