#!/bin/bash
# QA only. --trial 6 STT or --comparison 12 STT, then one Morrow turn.
# --context-turn runs just the single Morrow turn with the controlled glossary.
# Requires one settings handshake and renewed route checks. No access to the application database or microphone.
set -euo pipefail
umask 077
verify() {
  sha256sum --check --strict <<'SOURCES'
1e489ef034096f1a03dc53cdb025f2d3016007d0616023cd34a54200d29c914c  nigeria1.b64
9a9465877ab1ac4585684cc4f0e401b86e30b63ee14680a9a58c0f2a45377a81  nigeria2.b64
63176facd35d8e02bf41b5c890c10424558ed24f046823bd162ddfaa41fb290e  nigeria3.b64
96a4c2e3a935a289c007545697da7a50fbc9265b46d8f0dd2992ff9ddb76fbdf  nigeria4.b64
dbc6dd387edc12e0928253e123eeec69aa5a5d1b3e0302017fadeeec76742774  nigeria5.b64
96d1a2ead3eb792f4d312025ffdb684768a04e50789039d064d1b4e816ae0a4a  nigeria6.b64
58bb61e8fca5c5c6850339b4243a000cd6a7fcedc7d0b2b4b9b0829a37a778bc  phrase1.b64
33352dd69ef8d20987727ce0e3503e0e6c8fca3400832c4ed022fdd5eb871df0  phrase2.b64
6fd4be036c875202521b789d9f8104c8faaf2fe419cb4a61b3162d28e0234344  phrase3.b64
2a6a1b27fb19201b7b3ef1679e98708587f03df5cc61507b91c52bc3165bb004  phrase4.b64
51185f87cab7b734917cdf87dc60401a7847a0251f75564be5ef11b189fcb8d1  phrase5.b64
88987e3446b6ebb0bb0abef792cb547112b9c15e3ecc38dfbae967413b236d83  phrase6.b64
5ac345eba005ac42ff81aaba74311f4df406565bdc2e33c7eedf180b18f2f756  grade448.mjs
ca479957ca2878c17319429997250567fbeecdb9e356a598aa24a380b9e842d9  samples448.mjs
5f829d953dc469df754aed914be33d653f74cbfe7c051e3b03cdd27e225ca645  access.mjs
649330601be6bca91777901f255c2ddf089bea70e3b2cef37009767085f5d5e2  voice-smoke.mjs
4e555a7523ec29af3d9e7479479ff857d4a6737266111af3a90f3eeb6dd39347  morrow.b64
cb992a2696079f01e3ce50e1b13071168348fca4187dbd0f09c80d306b87f1b6  ava-runtime.ts
15fc5752b6062d76632b9f4c9af9c59198f8e9993d2122a46b66554e3075b619  ava-realtime.ts
SOURCES
}
bundle() {
  cat voice-smoke.mjs samples448.mjs grade448.mjs ava-runtime.ts
  sed '1d' ava-realtime.ts
  printf '\nfunction phraseFixtures(){return ['
  for i in 1 2 3 4 5 6; do printf '"%s",' "$(cat "phrase$i.b64")"; done
  printf ']}\n'
  printf '\nfunction nigeriaFixtures(){return ['
  for i in 1 2 3 4 5 6; do printf '"%s",' "$(cat "nigeria$i.b64")"; done
  printf ']}\n'
  printf '\nfunction syntheticFixture(){return "%s"}\n' "$(cat morrow.b64)"
}
files=(scripts/ava-e441/nigeria1.b64 scripts/ava-e441/nigeria2.b64 scripts/ava-e441/nigeria3.b64 scripts/ava-e441/nigeria4.b64 scripts/ava-e441/nigeria5.b64 scripts/ava-e441/nigeria6.b64 scripts/ava-e441/phrase1.b64 scripts/ava-e441/phrase2.b64 scripts/ava-e441/phrase3.b64 scripts/ava-e441/phrase4.b64 scripts/ava-e441/phrase5.b64 scripts/ava-e441/phrase6.b64 scripts/ava-e441/grade448.mjs scripts/ava-e441/samples448.mjs scripts/ava-e441/access.mjs scripts/ava-e441/voice-smoke.mjs scripts/ava-e441/morrow.b64 src/lib/ava-runtime.ts src/lib/ava-realtime.ts)
if [[ $# == 1 && "$1" == --verify-only ]]; then
  tmp=$(mktemp -d)
  for path in "${files[@]}"; do cp "$path" "$tmp/"; done
  cd "$tmp"
  verify
  bundle | node --experimental-strip-types --input-type=module-typescript - check
  exit 0
fi
[[ $# == 1 || ( $# == 2 && "$2" =~ ^--(catalog-only|trial|comparison|context|context-turn)$ ) ]] || exit 2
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
compare=false
if [[ $# == 2 && $2 != --context-turn ]]; then mode=true; fi
context=false
if [[ $# == 2 && ( $2 == --comparison || $2 == --context ) ]]; then compare=true; fi
if [[ $# == 2 && ( $2 == --context || $2 == --context-turn ) ]]; then context=true; fi
{ bundle; echo "await runSyntheticVoice(false,$mode,$compare,$context);"; } | "${run[@]}" --experimental-strip-types --input-type=module-typescript - >voice.json || rc=$?
test -s voice.json
if [[ $compare == true ]]; then
  # A compact console view, only the fixed test outputs. Full record stays on QA.
  python3 -I - <<'PY'
import json
d=json.load(open("voice.json"))
for row in d.pop("samples", []):
    bad=",".join(k for k,v in row['checks'].items() if not v)
    print("            ",row['id'], row['ms'], int(round(row['cost']*1e9)) if row['cost'] is not None else None, row['seconds'], row['provider'], "ok" if row['match'] else "miss", bad, "|", ascii(row['text']))
    if any(row[k] is not None for k in ('tokens','input','output')):
        print("tokens",row['id'],row['tokens'],row['input'],row['output'])
print(json.dumps(d,separators=(',',':')))
PY
else
  cat voice.json
fi
sha256sum "$PWD/voice.json"
exit "$rc"
