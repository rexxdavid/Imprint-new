#!/bin/bash
# E443. Run as a checksum-verified script on the existing QA host only.
set -euo pipefail
export PATH=/usr/bin:/bin
umask 077
[[ $EUID == 0 && $# == 0 ]] || exit 2
cd "$(mktemp -d /root/imprint-ava-e443.XXXXXXXX)"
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
    'https://raw.githubusercontent.com/rexxdavid/Imprint-new/7f1be56107bfad29c2827ba2c567057ee6ead2b0/scripts/ava-e441/access.mjs' -o access.mjs
fi
echo '2cda9d8ec4aeb6e7bc9c1e7f150f54dd82250b6db15215dc96afd75740d03709  access.mjs' | sha256sum --check --strict
suite=0
if "${qa[@]}" "$id" test -f scripts/ava-e441/live.mjs; then
  "${qa[@]}" "$id" cat scripts/ava-e441/live.mjs >suite.mjs
  echo 'd908aa35aaf2644adddb5e260425820e48ada4b40f36d16fd62b6448162ad595  suite.mjs' | sha256sum --check --strict
  suite=1
fi
rc=0
"${run[@]}" <access.mjs >access.json || rc=$?
test -s access.json
cat access.json
sha256sum "$PWD/access.json"
[[ "$rc" == 0 ]] || exit "$rc"
if [[ "$suite" != 1 ]]; then
  echo 'Access check only. E443 is not installed. No interviews started.'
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
