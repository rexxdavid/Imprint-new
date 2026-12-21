#!/bin/bash
# QA operator only. One checked model session then at most one pre-recorded
# fictional speech probe. No access to the application database or microphone.
set -euo pipefail
umask 077
verify() {
  sha256sum --check --strict <<'SOURCES'
5f829d953dc469df754aed914be33d653f74cbfe7c051e3b03cdd27e225ca645  access.mjs
c83205789c4d65bff35de1f40a677ab9b7313b09a4af56b69310ba4940c51ac9  voice-smoke.mjs
4e555a7523ec29af3d9e7479479ff857d4a6737266111af3a90f3eeb6dd39347  morrow.b64
40ce4bb3d4a695f49fc8632d2ec51b1e0cfe7cfac72b5b9ad8a1a1c04ac1fcbd  ava-runtime.ts
07629da00c8ed7a3dc87f349a7b1273270748ba2f0bfd68c9b7a62268e63e73a  ava-realtime.ts
SOURCES
}
bundle() {
  cat voice-smoke.mjs ava-runtime.ts
  sed '1d' ava-realtime.ts
  printf '\nfunction syntheticFixture(){return "%s"}\n' "$(cat morrow.b64)"
}
files=(scripts/ava-e441/access.mjs scripts/ava-e441/voice-smoke.mjs scripts/ava-e441/morrow.b64 src/lib/ava-runtime.ts src/lib/ava-realtime.ts)
if [[ $# == 1 && "$1" == --verify-only ]]; then
  tmp=$(mktemp -d)
  for path in "${files[@]}"; do cp "$path" "$tmp/"; done
  cd "$tmp"
  verify
  bundle | node --experimental-strip-types --input-type=module-typescript - check
  exit 0
fi
[[ $# == 1 || ( $# == 2 && "$2" == --catalog-only ) ]] || exit 2
[[ $EUID == 0 && "$1" =~ ^[0-9a-f]{40}$ ]] || exit 2
export PATH=/usr/bin:/bin
cd "$(mktemp -d /root/imprint-ava-voice.XXXXXXXX)"
exec 9>/run/imprint-ava-voice.lock
flock -n 9 || exit 2
for path in "${files[@]}"; do
  curl -qfsS --proto '=https' --tlsv1.2 --connect-timeout 10 --max-time 30 --max-filesize 65536 \
    "https://raw.githubusercontent.com/rexxdavid/Imprint-new/$1/$path" -o "${path##*/}"
done
verify
id=$(docker inspect --type container --format '{{.Id}}' imprint-qa-app)
[[ "$id" =~ ^[a-f0-9]{64}$ ]] || exit 2
run=(docker exec -i -u node -w /app -e NODE_OPTIONS= -e NODE_PATH= -e NODE_DEBUG= -e NODE_DEBUG_NATIVE= "$id" node)
bundle | "${run[@]}" --experimental-strip-types --input-type=module-typescript - check
rc=0
if [[ $# == 2 ]]; then
  { bundle; echo 'await runSyntheticVoice(true);'; } | "${run[@]}" --experimental-strip-types --input-type=module-typescript - >catalog.json || rc=$?
  test -s catalog.json
  cat catalog.json
  sha256sum "$PWD/catalog.json"
  exit "$rc"
fi
"${run[@]}" --input-type=module - <access.mjs >access.json || rc=$?
test -s access.json
cat access.json
sha256sum "$PWD/access.json"
[[ $rc == 0 ]] || exit "$rc"
[[ "$(docker inspect --type container --format '{{.Id}}' imprint-qa-app)" == "$id" ]] || exit 2
{ bundle; echo 'await runSyntheticVoice();'; } | "${run[@]}" --experimental-strip-types --input-type=module-typescript - >voice.json || rc=$?
test -s voice.json
cat voice.json
sha256sum "$PWD/voice.json"
exit "$rc"
