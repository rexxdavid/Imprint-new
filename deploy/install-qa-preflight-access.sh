#!/bin/bash
set -euo pipefail
umask 077
test "$(id -u)" = 0
test "$#" = 1
pub="$1"
[[ "$pub" =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+$ ]]
printf '%s\n' "$pub" | ssh-keygen -lf /dev/stdin >/dev/null
command -v visudo >/dev/null
command -v sudo >/dev/null
# Fail closed on an existing account; never overwrite prior access.
! getent passwd imprint-deploy >/dev/null
test ! -e /etc/sudoers.d/imprint-qa-preflight
test ! -e /usr/local/sbin/imprint-qa-preflight
test ! -e /usr/local/sbin/imprint-qa-ssh
install -d -m 0755 /usr/local/sbin
cat > /usr/local/sbin/imprint-qa-preflight <<'PREFLIGHT'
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
PREFLIGHT
cat > /usr/local/sbin/imprint-qa-ssh <<'GATE'
#!/bin/bash
set -euo pipefail
test "${SSH_ORIGINAL_COMMAND:-}" = preflight
exec /usr/bin/sudo -n /usr/local/sbin/imprint-qa-preflight
GATE
chmod 0755 /usr/local/sbin/imprint-qa-preflight /usr/local/sbin/imprint-qa-ssh
chown root:root /usr/local/sbin/imprint-qa-preflight /usr/local/sbin/imprint-qa-ssh
useradd --create-home --shell /bin/bash imprint-deploy
install -d -o root -g root -m 0755 /home/imprint-deploy/.ssh
chown root:root /home/imprint-deploy
chmod 0755 /home/imprint-deploy
printf 'restrict,command="/usr/local/sbin/imprint-qa-ssh" %s\n' "$pub" > /home/imprint-deploy/.ssh/authorized_keys
chmod 0644 /home/imprint-deploy/.ssh/authorized_keys
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
printf 'imprint-deploy ALL=(root) NOPASSWD: /usr/local/sbin/imprint-qa-preflight ""\n' > "$tmp"
visudo -cf "$tmp"
install -o root -g root -m 0440 "$tmp" /etc/sudoers.d/imprint-qa-preflight
visudo -c
echo 'Restricted preflight identity installed. No deployment performed.'
