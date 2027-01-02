#!/usr/bin/env bash
set -euo pipefail
umask 077
test "$(id -u)" = 0
test "$(docker inspect -f '{{.HostConfig.NetworkMode}}' imprint-qa-db)" = imprint-qa
test "$(docker inspect -f '{{.State.Running}}' imprint-qa-db)" = true
dir=/opt/imprint-backups
install -d -m 0700 "$dir"
test ! -L "$dir"
file=$(mktemp "$dir/qa-auto-XXXXXXXX.dump")
trap 'rm -f -- "$file" "$file.sha256"' EXIT
docker exec imprint-qa-db sh -ec 'exec pg_dump -U "$POSTGRES_USER" -d imprint_qa -Fc' > "$file"
test -s "$file"
docker exec -i imprint-qa-db pg_restore -l < "$file" >/dev/null
sha256sum "$file" > "$file.sha256"
sha256sum -c "$file.sha256"
trap - EXIT
printf 'QA backup catalog verified: %s\n' "$file"
