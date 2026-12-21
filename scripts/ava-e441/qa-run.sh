#!/bin/bash
# E444. Run as a checksum-verified script on the existing QA host only.
set -euo pipefail
export PATH=/usr/bin:/bin
umask 077
[[ $EUID == 0 && $# == 0 ]] || exit 2
cd "$(mktemp -d /root/imprint-ava-e444.XXXXXXXX)"
id="$(docker inspect --type container --format '{{.Id}}' imprint-qa-app)"
[[ "$id" =~ ^[a-f0-9]{64}$ ]] || exit 2
qa=(docker exec -u node -w /app)
run=(docker exec -i -u node -w /app -e NODE_OPTIONS= -e NODE_PATH= -e NODE_DEBUG= -e NODE_DEBUG_NATIVE= "$id" node --input-type=module -)
# Only use the installed application. Older QA images can check access with
# this immutable, settings-only probe without installing or modifying anything.
if "${qa[@]}" "$id" test -f scripts/ava-e441/access.mjs; then
  "${qa[@]}" "$id" cat scripts/ava-e441/access.mjs >access.mjs
else
  curl -qfsS --proto '=https' --connect-timeout 10 --max-time 30 --max-filesize 16384 \
    'https://raw.githubusercontent.com/rexxdavid/Imprint-new/qa/ava-conversation-e441/scripts/ava-e441/access.mjs' -o access.mjs
fi
echo '306da72af6efa0286c6680fdc922f21311d496d36a4f4d4f2d01a7516ec4fbac  access.mjs' | sha256sum --check --strict
suite=0
if "${qa[@]}" "$id" test -f scripts/ava-e441/live.mjs; then
  "${qa[@]}" "$id" cat scripts/ava-e441/live.mjs >suite.mjs
  echo '4218e8f6923ea94496997026a5df71be799b0d64199b114321d5a75b073d5d68  suite.mjs' | sha256sum --check --strict
  suite=1
fi
rc=0
"${run[@]}" <access.mjs >access.json || rc=$?
test -s access.json
cat access.json
sha256sum "$PWD/access.json"
[[ "$rc" == 0 ]] || exit "$rc"
if [[ "$suite" != 1 ]]; then
  echo 'Access check only. E444 is not installed. No interviews started.'
  exit 3
fi
[[ "$(docker inspect --type container --format '{{.Id}}' imprint-qa-app)" == "$id" ]] || exit 2
"${run[@]}" <suite.mjs >report.json || rc=$?
test -s report.json
sha256sum "$PWD/report.json"
if [[ "$rc" == 0 ]]; then
  echo 'Automation complete. Strategist review is still required.'
else
  echo 'Stopped. Review the restricted report before any retry.'
fi
exit "$rc"
