#!/usr/bin/env bash
set -euo pipefail
# Local administrator only. Do not expose as an arbitrary SSH command.
test "$(id -u)" = 0
test "$#" = 1
backup="$1"
[[ "$backup" =~ ^imprint-qa-app-auto-backup-[a-f0-9]{12}$ ]]
exec 9>/run/lock/imprint-qa-deploy.lock
flock -n 9
test "$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$backup")" = imprint-qa
test "$(docker inspect -f '{{.State.Running}}' "$backup")" = false
test "$(docker inspect -f '{{.HostConfig.NetworkMode}}' imprint-qa-app)" = imprint-qa
test "$(docker inspect -f '{{.State.Running}}' imprint-test-app)" = true
failed="imprint-qa-app-failed-$(date +%s)"
docker stop imprint-qa-app
docker rename imprint-qa-app "$failed"
if ! docker rename "$backup" imprint-qa-app; then
  docker rename "$failed" imprint-qa-app
  docker start imprint-qa-app
  exit 1
fi
docker start imprint-qa-app
for i in {1..30}; do
  if curl -fsS --max-time 3 -o /dev/null http://127.0.0.1:3002/; then
    curl -fsS --max-time 5 -o /dev/null http://127.0.0.1:3000/
    echo 'QA rollback healthy; failed container retained'
    exit 0
  fi
  sleep 2
done
echo 'Rollback health failed; administrator intervention required' >&2
exit 1
