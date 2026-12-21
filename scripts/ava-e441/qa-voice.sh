#!/bin/bash
# QA operator only. With --trial, six fixed STT phrases plus one Morrow turn.
# Requires one settings handshake and renewed route checks. No access to the application database or microphone.
set -euo pipefail
umask 077
verify() {
  sha256sum --check --strict <<'SOURCES'
58bb61e8fca5c5c6850339b4243a000cd6a7fcedc7d0b2b4b9b0829a37a778bc  phrase1.b64
33352dd69ef8d20987727ce0e3503e0e6c8fca3400832c4ed022fdd5eb871df0  phrase2.b64
6fd4be036c875202521b789d9f8104c8faaf2fe419cb4a61b3162d28e0234344  phrase3.b64
2a6a1b27fb19201b7b3ef1679e98708587f03df5cc61507b91c52bc3165bb004  phrase4.b64
51185f87cab7b734917cdf87dc60401a7847a0251f75564be5ef11b189fcb8d1  phrase5.b64
88987e3446b6ebb0bb0abef792cb547112b9c15e3ecc38dfbae967413b236d83  phrase6.b64
5ac345eba005ac42ff81aaba74311f4df406565bdc2e33c7eedf180b18f2f756  grade448.mjs
1cd687b2c83651dde7ccbc0f0ec874f110d4cdcea91df9f72ccc7a29f805e1f2  samples448.mjs
5f829d953dc469df754aed914be33d653f74cbfe7c051e3b03cdd27e225ca645  access.mjs
f81184aadaaff003b8485e37ede14e5ad7702067990a5ecda4a48901ad1b02fe  voice-smoke.mjs
4e555a7523ec29af3d9e7479479ff857d4a6737266111af3a90f3eeb6dd39347  morrow.b64
40ce4bb3d4a695f49fc8632d2ec51b1e0cfe7cfac72b5b9ad8a1a1c04ac1fcbd  ava-runtime.ts
5e6bc45072505cbdadae2be3057fb0677f53dc036cbe8acd28090fcfdaa54452  ava-realtime.ts
SOURCES
}
bundle() {
  cat voice-smoke.mjs samples448.mjs grade448.mjs ava-runtime.ts
  sed '1d' ava-realtime.ts
  printf '\nfunction phraseFixtures(){return ['
  for i in 1 2 3 4 5 6; do printf '"%s",' "$(cat "phrase$i.b64")"; done
  printf ']}\n'
  printf '\nfunction syntheticFixture(){return "%s"}\n' "$(cat morrow.b64)"
}
files=(scripts/ava-e441/phrase1.b64 scripts/ava-e441/phrase2.b64 scripts/ava-e441/phrase3.b64 scripts/ava-e441/phrase4.b64 scripts/ava-e441/phrase5.b64 scripts/ava-e441/phrase6.b64 scripts/ava-e441/grade448.mjs scripts/ava-e441/samples448.mjs scripts/ava-e441/access.mjs scripts/ava-e441/voice-smoke.mjs scripts/ava-e441/morrow.b64 src/lib/ava-runtime.ts src/lib/ava-realtime.ts)
if [[ $# == 1 && "$1" == --verify-only ]]; then
  tmp=$(mktemp -d)
  for path in "${files[@]}"; do cp "$path" "$tmp/"; done
  cd "$tmp"
  verify
  bundle | node --experimental-strip-types --input-type=module-typescript - check
  exit 0
fi
[[ $# == 1 || ( $# == 2 && "$2" =~ ^--(catalog-only|trial)$ ) ]] || exit 2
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
if [[ $# == 2 && $2 == --catalog-only ]]; then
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
mode=false
if [[ $# == 2 ]]; then mode=true; fi
{ bundle; echo "await runSyntheticVoice(false,$mode);"; } | "${run[@]}" --experimental-strip-types --input-type=module-typescript - >voice.json || rc=$?
test -s voice.json
cat voice.json
sha256sum "$PWD/voice.json"
exit "$rc"
