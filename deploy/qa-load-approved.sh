#!/bin/bash
set -euo pipefail
umask 077
test "$(id -u)" = 0
test "$#" = 0
# Local administrator pins the digest independently of the SSH upload.
policy=/etc/imprint/qa-approved-release
test -f "$policy" && test ! -L "$policy"
test "$(stat -c '%u:%a' "$policy")" = 0:600
read -r sha digest bytes extra < "$policy"
test -z "${extra:-}"
[[ "$sha" == a42801a357025254f4ec743450cc612367676c19 ]]
[[ "$digest" =~ ^[a-f0-9]{64}$ ]]
[[ "$bytes" =~ ^[1-9][0-9]{0,8}$ ]]
(( bytes <= 800000000 ))
exec 9>/run/lock/imprint-qa-deploy.lock
flock -n 9
available=$(df -Pk / | awk 'NR==2 {print $4}')
(( available >= 5242880 + (bytes+1023)/1024 ))
tmp=$(mktemp /opt/imprint-approved.XXXXXXXX)
trap 'rm -f -- "$tmp"' EXIT
# Read the upload as the unprivileged account, not root; hash the private copy.
timeout 120 runuser -u imprint-deploy -- head -c "$((bytes+1))" /var/lib/imprint-qa-stage/release.tar.gz > "$tmp"
test "$(stat -c %s "$tmp")" = "$bytes"
test "$(sha256sum "$tmp" | cut -d' ' -f1)" = "$digest"
docker load -i "$tmp"
docker image inspect "imprint-staging:$sha" >/dev/null
echo "Approved image loaded: $sha"
