#!/bin/bash
set -euo pipefail
umask 077
# Local administrator only. Installation never enables releases or changes containers.
test "$(id -u)" = 0
test "$#" = 0
src=$(cd -- "$(dirname -- "$0")" && pwd -P)
for tool in docker python3 sudo visudo timeout flock curl install runuser; do command -v "$tool" >/dev/null; done
python3 -I -c 'import sys; assert sys.version_info >= (3, 11), "Python 3.11+ required"'
exec 8>/run/lock/imprint-qa-install.lock
flock -n 8
id imprint-deploy >/dev/null
python3 -I - <<'PY'
import os, pathlib, stat
for name in ('/usr/local/lib','/usr/local/sbin','/etc/imprint'):
    s=pathlib.Path(name).lstat()
    assert stat.S_ISDIR(s.st_mode) and s.st_uid==0 and not s.st_mode&0o022, 'Unsafe installation directory'
for name in ('/usr/local/sbin/imprint-qa-ssh','/usr/local/sbin/imprint-qa-backup'):
    s=pathlib.Path(name).lstat()
    assert stat.S_ISREG(s.st_mode) and s.st_uid==0 and not s.st_mode&0o022, 'Unsafe existing helper'
    assert os.access(name,os.X_OK), 'Existing helper is not executable'
PY
# Never overwrite an existing controller or pre-enable a new installation.
for p in /usr/local/sbin/imprint-qa-controller /usr/local/lib/imprint-qa-automation /etc/sudoers.d/imprint-qa-automation /etc/imprint/qa-automation-enabled; do
  if [[ -e "$p" || -L "$p" ]]; then
    echo 'Existing automation path or policy found; administrator reconciliation required.' >&2
    exit 1
  fi
done
python3 -I -m py_compile "$src/qa-release-controller.py"
bash -n "$src/qa-ssh-gate-v3.sh"
dir=$(mktemp -d)
backup=$(mktemp /root/imprint-qa-gate-before-e375.XXXXXXXX)
cp -- /usr/local/sbin/imprint-qa-ssh "$backup"
lib_created=0
wrapper_created=0
sudoers_created=0
gate_changed=0
cleanup(){
  rc=$?
  trap - EXIT
  if (( rc != 0 )); then
    (( gate_changed == 0 )) || install -o root -g root -m 0755 "$backup" /usr/local/sbin/imprint-qa-ssh
    (( sudoers_created == 0 )) || rm -f -- /etc/sudoers.d/imprint-qa-automation
    (( wrapper_created == 0 )) || rm -f -- /usr/local/sbin/imprint-qa-controller
    if (( lib_created == 1 )); then
      rm -f -- /usr/local/lib/imprint-qa-automation/controller.py
      rmdir -- /usr/local/lib/imprint-qa-automation || true
    fi
    echo 'Installation did not complete. Previous SSH gateway restored; containers unchanged.' >&2
  fi
  rm -rf -- "$dir"
  exit "$rc"
}
trap cleanup EXIT
cat > "$dir/controller" <<'WRAPPER'
#!/bin/bash
set -euo pipefail
exec /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin /usr/bin/python3 -I /usr/local/lib/imprint-qa-automation/controller.py "$@"
WRAPPER
cat > "$dir/sudoers" <<'SUDOERS'
imprint-deploy ALL=(root) NOPASSWD: /usr/local/sbin/imprint-qa-controller status, /usr/local/sbin/imprint-qa-controller release *
SUDOERS
visudo -cf "$dir/sudoers"
install -d -o root -g root -m 0755 /usr/local/lib/imprint-qa-automation
lib_created=1
install -o root -g root -m 0644 "$src/qa-release-controller.py" /usr/local/lib/imprint-qa-automation/controller.py
wrapper_created=1
install -o root -g root -m 0755 "$dir/controller" /usr/local/sbin/imprint-qa-controller
install -d -o root -g root -m 0700 /var/lib/imprint-qa-automation
# Read-only runtime checks before adding remote access.
/usr/local/sbin/imprint-qa-controller status
sudoers_created=1
install -o root -g root -m 0440 "$dir/sudoers" /etc/sudoers.d/imprint-qa-automation
visudo -c
gate_changed=1
install -o root -g root -m 0755 "$src/qa-ssh-gate-v3.sh" /usr/local/sbin/imprint-qa-ssh
# Exercise the actual forced-command route as the unprivileged deploy account.
runuser -u imprint-deploy -- env SSH_ORIGINAL_COMMAND=status /usr/local/sbin/imprint-qa-ssh
printf '%s\n' 'E375 installed and status verified in DISABLED mode. QA/client containers unchanged.'
printf '%s\n' 'Current disk information is in the status receipt. No files, images or backups were pruned.'
printf '%s\n' "Previous SSH gateway retained at $backup"
