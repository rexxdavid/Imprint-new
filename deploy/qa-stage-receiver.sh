#!/bin/bash
set -euo pipefail
umask 077
# Run as dedicated unprivileged account. Never load or execute received images.
test "$(id -un)" = imprint-deploy
test "$#" = 3
sha="$1"; digest="$2"; bytes="$3"
[[ "$sha" =~ ^[a-f0-9]{40}$ ]]
[[ "$digest" =~ ^[a-f0-9]{64}$ ]]
[[ "$bytes" =~ ^[1-9][0-9]{0,8}$ ]]
(( bytes <= 800000000 ))
dir=/var/lib/imprint-qa-stage
test -d "$dir"
test ! -L "$dir"
exec 9>"$dir/.lock"
flock -n 9
# Preserve 4 GiB after the bounded transfer. Loading has a separate gate.
available=$(df -Pk "$dir" | awk 'NR==2 {print $4}')
(( available >= 4194304 + (bytes+1023)/1024 ))
test ! -e "$dir/release.tar.gz"
test ! -e "$dir/release.manifest"
tmp=$(mktemp "$dir/.incoming.XXXXXXXX")
trap 'rm -f -- "$tmp"' EXIT
timeout 900 head -c "$((bytes+1))" > "$tmp"
test "$(stat -c %s "$tmp")" = "$bytes"
test "$(sha256sum "$tmp" | cut -d' ' -f1)" = "$digest"
mv -- "$tmp" "$dir/release.tar.gz"
printf '%s %s %s\n' "$sha" "$digest" "$bytes" > "$dir/release.manifest"
echo "Verified release staged: $sha"
