#!/bin/bash
# E449. Pinned synthetic QA probe with an ephemeral in-memory interview.
# No migrations, admin actions, application HTTP requests, session writes or files inside Docker.
set -euo pipefail
umask 077
files=(scripts/ava-e441/strategy.mjs scripts/ava-e441/live.mjs src/lib/ava-runtime.ts src/lib/ava-materials.ts src/lib/questions.ts src/lib/llm.ts src/lib/ava-examples.ts src/lib/ava-supervisor.ts)
verify() {
  python3 -I - <<'PY'
from hashlib import sha256
from pathlib import Path
pins = """
e5c935b20ce079b29451b5ebff1e784b7fe9da02ee011c9baf17e29c50efc159  src/lib/ava-examples.ts
e84970b10f5223cc9451375c7594b31e0d3a82c128a478b3a44c6235736ba887  scripts/ava-e441/strategy.mjs
0d9484394a244d665171dbe68c89b8210e2afd0064d13690573af38080333e52  scripts/ava-e441/live.mjs
c45ae4f7bbb7664d767fd98a95de56e4920b082562807dd62b1df194a38dd055  src/lib/ava-runtime.ts
9594dc4339a856c212072d745b2ec32c37d1fd98f78c8ccad967b131ba9b91bc  src/lib/ava-materials.ts
997c2a2452f9d1485778d204ff9b17b8c9e7a77c6cb332c55fb03e84fc3c62b9  src/lib/questions.ts
680c0ce08d3b9b8c7bd7c7f8f1551f15b79d10f8a32410b2a0e8b954a8737bb3  src/lib/llm.ts
ffe48a57eb6d52b63b88d8699f3c1100afe0211eb93dd6e1085bda342e493b3a  src/lib/ava-supervisor.ts
""".strip().splitlines()
if len(pins)!=8: raise SystemExit("Incomplete manifest")
for pin in pins:
    expected,path=pin.split()
    if sha256(Path(path).read_bytes()).hexdigest()!=expected:
        raise SystemExit("Source digest mismatch: "+path)
PY
}
bundle() {
  python3 -I - <<'PY'
from pathlib import Path
def read(name):
    return Path(name).read_text(encoding="utf-8")
def block(text,first,last):
    assert text.count(first)==1
    return text[text.index(first):text.index(last,text.index(first))]
def plain(source):
    return "\n".join(line.removeprefix("export ") for line in source.splitlines() if not line.startswith("import "))
live=read("scripts/ava-e441/live.mjs")
story=block(live,'const refusal =','function http(row)')+block(live,'function evaluate(row)','async function interview(id, bank)')
print(plain(read("src/lib/ava-runtime.ts")))
print('function makeSupervisor(fetch) {')
for source in ['questions','ava-materials','ava-examples']:
    print(plain(read("src/lib/"+source+".ts")))
llm=read("src/lib/llm.ts")
for name in ['openRouterKey','openRouterProviderPolicy']:
    print(plain(block(llm,'export function '+name+'()', '\n}\n')+'\n}'))
print(plain(read("src/lib/ava-supervisor.ts")))
print('return { initialMemory, supervise }; }')
s=read("scripts/ava-e441/strategy.mjs")
hook='  const same = process.getBuiltinModule'
assert s.count(hook)==1
print(s.replace(hook,story+"\n"+hook))
PY
}
if [[ $# == 1 && ( $1 == --verify-only || $1 == --test-source ) ]]; then
  verify
  if [[ $1 == --test-source ]]; then bundle; else
    bundle | node --experimental-strip-types --input-type=module-typescript - check
  fi
  exit 0
fi
export PATH=/usr/bin:/bin
[[ $EUID == 0 && ( $# == 1 || ( $# == 2 && ( $2 == --both || $2 == --catalog-only ) ) ) && $1 =~ ^[0-9a-f]{40}$ ]] || exit 2
rev=$1
both=false
catalogue=false
if [[ ${2-} == --both ]]; then both=true; fi
if [[ ${2-} == --catalog-only ]]; then catalogue=true; fi
cd "$(mktemp -d /root/imprint-ava-strategy.XXXXXXXX)"
exec 9>/run/imprint-ava-voice.lock
flock -n 9 || exit 2
mkdir -p scripts/ava-e441 src/lib
for path in "${files[@]}"; do
  curl -qfsS --proto '=https' --tlsv1.2 --connect-timeout 10 --max-time 30 --max-filesize 98304 \
    "https://raw.githubusercontent.com/rexxdavid/Imprint-new/$rev/$path" -o "$path"
done
verify
id=$(docker inspect --type container --format '{{.Id}}' imprint-qa-app)
[[ "$id" =~ ^[a-f0-9]{64}$ ]] || exit 2
run=(docker exec -i -u node -w /app -e NODE_OPTIONS= -e NODE_PATH= -e NODE_DEBUG= -e NODE_DEBUG_NATIVE= "$id" node --experimental-strip-types --input-type=module-typescript -)
bundle | "${run[@]}" check
[[ $(docker inspect --type container --format '{{.Id}}' imprint-qa-app) == "$id" ]] || exit 2
rc=0
{ bundle && echo "await runStrategy($both,$catalogue);"; } | "${run[@]}" >strategy.json || rc=$?
test -s strategy.json
# No participant text, model output, raw errors, key details, credentials or IDs on stdout.
python3 -I - <<'PY'
import json
from pathlib import Path
r=json.loads(Path("strategy.json").read_text())
summary={k:r.get(k) for k in ["suite","status","reason","model","catalogue","meterReads","staleReads","attempts","verified","inputTokens","outputTokens","reportedUSD","elapsedMs","failures"]}
summary["cases"]=[dict(id=c["id"],complete=c["completed"],turns=len(c["turns"]),checks=len(c["assertions"]),proposals=len((c.get("dna") or {}).get("proposals",[]))) for c in r.get("cases",[])]
print(json.dumps(summary,separators=(",",":")))
PY
sha256sum "$PWD/strategy.json"
exit "$rc"
