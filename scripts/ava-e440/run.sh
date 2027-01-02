#!/bin/bash
# Invoke from the checksum-pinned owner command in a fresh private directory.
set -euo pipefail
umask 077
[[ $# == 1 ]] || exit 2
verify_files() {
  sha256sum --strict --check --status <<'CHECKSUMS'
d1729922e8ace8c73fc19467297b387b84314ff64438a7e86a31984e5132c70e  host.py
095bd1046d69598e61fe21a1f9686d26f802fa24292ca9f32fd96aee533e4965  live.mjs
4b387dac002d4ffe91908701ed9a0e2081a53442de9c46cf4a3fdfd8800cfb02  suite.mjs
f8e13006a1158099a314e9edc92923c63881eacccac21b19d6601d0c9d78f651  evaluate.mjs
e5cda24bfab2db29e3e5099163451c7c811d9670b30455e7a450ac565c31a875  scenarios.mjs
CHECKSUMS
}
if [[ $1 != --verify-only ]]; then
  [[ $1 =~ ^[0-9a-f]{40}$ ]] || exit 2
  [[ $EUID == 0 && "$PWD" =~ ^/root/imprint-ava-e440\.[a-zA-Z0-9]{8}$ ]] || exit 2
  for name in host.py live.mjs suite.mjs evaluate.mjs scenarios.mjs; do
    curl -q -fsS --proto '=https' --tlsv1.2 --connect-timeout 15 --max-time 90 \
      "https://raw.githubusercontent.com/rexxdavid/Imprint-new/$1/scripts/ava-e440/$name" -o "$name"
  done
  verify_files || { echo 'Runner checksum failed. Stopped.' >&2; exit 2; }
  exec /usr/bin/python3 -I -B "$PWD/host.py"
fi
verify_files
