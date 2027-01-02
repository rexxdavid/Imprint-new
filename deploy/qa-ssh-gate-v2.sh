#!/bin/bash
set -euo pipefail
command=${SSH_ORIGINAL_COMMAND:-}
if [[ "$command" == preflight ]]; then
 exec /usr/bin/sudo -n /usr/local/sbin/imprint-qa-preflight
fi
if [[ "$command" =~ ^stage\ ([a-f0-9]{40})\ ([a-f0-9]{64})\ ([1-9][0-9]{0,8})$ ]]; then
 exec /usr/local/sbin/imprint-qa-stage "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" "${BASH_REMATCH[3]}"
fi
exit 1
