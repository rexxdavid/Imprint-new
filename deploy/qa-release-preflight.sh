#!/usr/bin/env bash
set -euo pipefail
# Read-only preflight. No credentials or environment values are printed.
test "$(docker inspect -f '{{.State.Running}}' imprint-qa-app)" = true
test "$(docker inspect -f '{{.State.Running}}' imprint-test-app)" = true
test "$(docker inspect -f '{{.State.Running}}' imprint-qa-db)" = true
test "$(docker inspect -f '{{.State.Running}}' imprint-test-db)" = true
test "$(docker inspect -f '{{.HostConfig.NetworkMode}}' imprint-qa-app)" = imprint-qa
test "$(docker inspect -f '{{.HostConfig.NetworkMode}}' imprint-test-app)" = imprint-test
available=$(df -Pk / | awk 'NR==2 {print $4}')
printf 'Available KiB: %s\n' "$available"
test "$available" -ge 5242880
curl -fsS --max-time 10 -o /dev/null http://127.0.0.1:3002/
curl -fsS --max-time 10 -o /dev/null http://127.0.0.1:3000/
echo 'QA preflight passed'
