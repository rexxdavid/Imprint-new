#!/bin/bash
set -euo pipefail
umask 077
# Run locally as root from the reviewed E373 bundle. Does not enable releases.
test "$(id -u)" = 0
test "$#" = 0
src=$(cd -- "$(dirname -- "$0")" && pwd -P)
for tool in docker python3 sudo visudo timeout flock curl; do command -v "$tool" >/dev/null; done
python3 -I -c 'import sys; assert sys.version_info >= (3, 11), "Python 3.11+ required"'
id imprint-deploy >/dev/null
test -f /usr/local/sbin/imprint-qa-ssh
test ! -L /usr/local/sbin/imprint-qa-ssh
test "$(stat -c %u /usr/local/sbin/imprint-qa-ssh)" = 0
test -x /usr/local/sbin/imprint-qa-backup
# Fail rather than silently replace a previously installed automation version.
for p in /usr/local/sbin/imprint-qa-controller /usr/local/lib/imprint-qa-automation /etc/sudoers.d/imprint-qa-automation; do
  test ! -e "$p" && test ! -L "$p"
done
for p in /usr/local/lib /usr/local/sbin /etc/imprint; do
  test -d "$p" && test ! -L "$p"
  test "$(stat -c %u "$p")" = 0
done
python3 -I -m py_compile "$src/qa-release-controller.py"
bash -n "$src/qa-ssh-gate-v3.sh"
dir=$(mktemp -d)
backup=$(mktemp /root/imprint-qa-gate-before-e373.XXXXXXXX)
cp -- /usr/local/sbin/imprint-qa-ssh "$backup"
changed=0
cleanup(){
  rc=$?
  if (( rc != 0 && changed == 1 )); then
    install -o root -g root -m 0755 "$backup" /usr/local/sbin/imprint-qa-ssh
    rm -f /etc/sudoers.d/imprint-qa-automation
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
install -o root -g root -m 0644 "$src/qa-release-controller.py" /usr/local/lib/imprint-qa-automation/controller.py
install -o root -g root -m 0755 "$dir/controller" /usr/local/sbin/imprint-qa-controller
install -d -o root -g root -m 0700 /var/lib/imprint-qa-automation
# Read-only runtime checks before adding access.
/usr/local/sbin/imprint-qa-controller status
changed=1
install -o root -g root -m 0440 "$dir/sudoers" /etc/sudoers.d/imprint-qa-automation
visudo -c
install -o root -g root -m 0755 "$src/qa-ssh-gate-v3.sh" /usr/local/sbin/imprint-qa-ssh
printf '%s\n' 'E373 installed in disabled mode. Existing QA/client containers unchanged.'
printf '%s\n' 'After live acceptance, the administrator can enable QA-only releases with:'
printf '%s\n' "printf 'qa-only\\n' | install -o root -g root -m 0600 /dev/stdin /etc/imprint/qa-automation-enabled"
printf '%s\n' "Original gateway retained at $backup"
