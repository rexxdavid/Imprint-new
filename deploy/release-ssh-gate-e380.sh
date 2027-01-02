#!/bin/bash
set -euo pipefail
# Installed by the administrator, never replaceable by the deployment identity.
command=${SSH_ORIGINAL_COMMAND:-}
if [[ "$command" == preflight ]]; then
  exec /usr/bin/sudo -n /usr/local/sbin/imprint-qa-preflight
elif [[ "$command" == status ]]; then
  exec /usr/bin/timeout 90 /usr/bin/sudo -n /usr/local/sbin/imprint-qa-controller status
elif [[ "$command" =~ ^release\ ([a-f0-9]{40})$ ]]; then
  exec /usr/bin/timeout 1200 /usr/bin/sudo -n /usr/local/sbin/imprint-qa-controller release "${BASH_REMATCH[1]}"
elif [[ "$command" == client-status ]]; then
  exec /usr/bin/timeout 90 /usr/bin/sudo -n /usr/local/sbin/imprint-client-controller status
elif [[ "$command" =~ ^client-release\ ([a-f0-9]{40})$ ]]; then
  exec /usr/bin/timeout 600 /usr/bin/sudo -n /usr/local/sbin/imprint-client-controller release "${BASH_REMATCH[1]}"
elif [[ "$command" =~ ^stage\ ([a-f0-9]{40})\ ([a-f0-9]{64})\ ([1-9][0-9]{0,8})$ ]]; then
  exec /usr/local/sbin/imprint-qa-stage "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" "${BASH_REMATCH[3]}"
fi
printf '%s\n' 'Denied: command is outside the IMPRINT release allowlist' >&2
exit 1
