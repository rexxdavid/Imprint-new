#!/bin/bash
set -euo pipefail
umask 077
# Administrator-only setup. No policy enablement, nginx changes, migrations or app restarts.
test "$(id -u)" = 0
test "$#" = 0
src=$(cd -- "$(dirname -- "$0")" && pwd -P)
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
for command in docker python3 sudo visudo flock curl install runuser; do command -v "$command" >/dev/null; done
id imprint-deploy >/dev/null
exec 7>/run/lock/imprint-qa-install.lock; flock -n 7
exec 8>/run/lock/imprint-release.lock; flock -n 8
exec 9>/run/lock/imprint-qa-deploy.lock; flock -n 9
python3 -I -B - "$src" <<'PY'
import hashlib,pathlib,stat,sys
root=pathlib.Path(sys.argv[1])
for name in ('qa-release-controller.py','client-release-controller.py','release-ssh-gate-e380.sh'):
    data=(root/name).read_bytes()
    if name.endswith('.py'):compile(data,name,'exec')
for name in ('/usr/local/lib','/usr/local/sbin','/etc/imprint','/etc/sudoers.d'):
    s=pathlib.Path(name).lstat()
    assert stat.S_ISDIR(s.st_mode) and s.st_uid==0 and not s.st_mode & 0o022, 'Unsafe install directory'
for name in ('/usr/local/sbin/imprint-qa-ssh','/usr/local/sbin/imprint-qa-backup'):
    s=pathlib.Path(name).lstat()
    assert stat.S_ISREG(s.st_mode) and s.st_uid==0 and not s.st_mode & 0o022, 'Unsafe existing helper'
# Running policy must first be disabled by an administrator, not by this installer.
for name in ('/etc/imprint/qa-automation-enabled','/etc/imprint/client-release-policy.json'):
    p=pathlib.Path(name); assert not p.exists() and not p.is_symlink(), 'Existing policy requires administrator reconciliation'
for name in ('/usr/local/lib/imprint-release-e380','/usr/local/sbin/imprint-client-controller','/etc/sudoers.d/imprint-release-e380'):
    p=pathlib.Path(name);assert not p.exists() and not p.is_symlink(), 'Existing E380 install requires reconciliation; not overwritten'
old=pathlib.Path('/usr/local/sbin/imprint-qa-controller')
if old.exists() or old.is_symlink():
    s=old.lstat();assert stat.S_ISREG(s.st_mode) and s.st_uid==0 and not s.st_mode & 0o022
    expected='#!/bin/bash\nset -euo pipefail\nexec /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin /usr/bin/python3 -I /usr/local/lib/imprint-qa-automation/controller.py "$@"\n'
    assert old.read_text()==expected,'Unknown QA wrapper; not replaced'
for name in ('/var/lib/imprint-qa-automation','/var/lib/imprint-client-automation','/opt/imprint-backups'):
    p=pathlib.Path(name)
    if p.exists() or p.is_symlink():
        s=p.lstat();assert stat.S_ISDIR(s.st_mode) and s.st_uid==0 and stat.S_IMODE(s.st_mode)==0o700,'Unsafe state/backup directory'
PY
bash -n "$src/release-ssh-gate-e380.sh"
# Verify the target roles before granting any additional command.
python3 -I -B - "$src" <<'PY'
import importlib.util,pathlib,sys
p=pathlib.Path(sys.argv[1])/'client-release-controller.py'
s=importlib.util.spec_from_file_location('client',p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
client,qa,db,qdb=m.container_snapshot()
print('{"event":"installer_roles_verified","changes_to_containers":false}')
PY
backup=$(mktemp -d /root/imprint-release-before-e380.XXXXXXXX)
cp -a -- /usr/local/sbin/imprint-qa-ssh "$backup/gate"
qa_existed=0
if [[ -e /usr/local/sbin/imprint-qa-controller ]]; then
  cp -a -- /usr/local/sbin/imprint-qa-controller "$backup/qa-wrapper"; qa_existed=1
fi
mkdir "$backup/new"
lib_created=0; qa_changed=0; client_created=0; sudo_created=0; gate_changed=0
cleanup(){
  rc=$?; trap - EXIT
  if (( rc != 0 )); then
    (( gate_changed == 0 )) || install -o root -g root -m 0755 "$backup/gate" /usr/local/sbin/imprint-qa-ssh
    (( sudo_created == 0 )) || rm -f -- /etc/sudoers.d/imprint-release-e380
    (( client_created == 0 )) || rm -f -- /usr/local/sbin/imprint-client-controller
    if (( qa_changed == 1 )); then
      if (( qa_existed == 1 )); then install -o root -g root -m 0755 "$backup/qa-wrapper" /usr/local/sbin/imprint-qa-controller
      else rm -f -- /usr/local/sbin/imprint-qa-controller; fi
    fi
    if (( lib_created == 1 )); then
      rm -f -- /usr/local/lib/imprint-release-e380/qa-release-controller.py /usr/local/lib/imprint-release-e380/client-release-controller.py
      rmdir -- /usr/local/lib/imprint-release-e380 || true
    fi
    echo 'E380 installation failed; previous gateway restored. Application containers were not changed.' >&2
  fi
  echo "Administrator setup record: $backup"
  exit "$rc"
}
trap cleanup EXIT
cat > "$backup/new/qa" <<'WRAPPER'
#!/bin/bash
set -euo pipefail
exec /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin /usr/bin/python3 -I -B /usr/local/lib/imprint-release-e380/qa-release-controller.py "$@"
WRAPPER
cat > "$backup/new/client" <<'WRAPPER'
#!/bin/bash
set -euo pipefail
exec /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin /usr/bin/python3 -I -B /usr/local/lib/imprint-release-e380/client-release-controller.py "$@"
WRAPPER
cat > "$backup/new/sudoers" <<'SUDOERS'
imprint-deploy ALL=(root) NOPASSWD: /usr/local/sbin/imprint-qa-controller status, /usr/local/sbin/imprint-qa-controller release *, /usr/local/sbin/imprint-client-controller status, /usr/local/sbin/imprint-client-controller release *
SUDOERS
visudo -cf "$backup/new/sudoers"
install -d -o root -g root -m 0755 /usr/local/lib/imprint-release-e380; lib_created=1
install -o root -g root -m 0644 "$src/qa-release-controller.py" "$src/client-release-controller.py" /usr/local/lib/imprint-release-e380/
qa_changed=1; install -o root -g root -m 0755 "$backup/new/qa" /usr/local/sbin/imprint-qa-controller
client_created=1; install -o root -g root -m 0755 "$backup/new/client" /usr/local/sbin/imprint-client-controller
for dir in /var/lib/imprint-qa-automation /var/lib/imprint-client-automation /opt/imprint-backups; do
  install -d -o root -g root -m 0700 "$dir"
done
sudo_created=1; install -o root -g root -m 0440 "$backup/new/sudoers" /etc/sudoers.d/imprint-release-e380
visudo -c
gate_changed=1; install -o root -g root -m 0755 "$src/release-ssh-gate-e380.sh" /usr/local/sbin/imprint-qa-ssh
# Both policies are absent, so no mutation is possible while testing the route.
flock -u 8
runuser -u imprint-deploy -- env SSH_ORIGINAL_COMMAND=status /usr/local/sbin/imprint-qa-ssh
runuser -u imprint-deploy -- env SSH_ORIGINAL_COMMAND=client-status /usr/local/sbin/imprint-qa-ssh
printf '%s\n' 'E380 controllers installed and disabled. No release or public route change performed.'
printf '%s\n' 'Before enablement: reconcile initial client schema, capacity, public route and explicit client-release policy.'
