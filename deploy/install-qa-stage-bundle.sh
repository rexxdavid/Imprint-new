#!/bin/bash
set -euo pipefail
umask 077
test "$(id -u)" = 0
test "$#" = 0
id imprint-deploy >/dev/null
test -x /usr/local/sbin/imprint-qa-preflight
test -f /usr/local/sbin/imprint-qa-ssh
test ! -L /usr/local/sbin/imprint-qa-ssh
test "$(stat -c %u /usr/local/sbin/imprint-qa-ssh)" = 0
dir=$(mktemp -d)
trap 'rm -rf -- "$dir"' EXIT
cat > "$dir/imprint-qa-stage" <<'IMPRINT_SCRIPT_E364'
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

IMPRINT_SCRIPT_E364
bash -n "$dir/imprint-qa-stage"
cat > "$dir/imprint-qa-ssh" <<'IMPRINT_SCRIPT_E364'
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

IMPRINT_SCRIPT_E364
bash -n "$dir/imprint-qa-ssh"
cat > "$dir/imprint-qa-load-approved" <<'IMPRINT_SCRIPT_E364'
#!/bin/bash
set -euo pipefail
umask 077
test "$(id -u)" = 0
test "$#" = 0
# Local administrator pins the digest independently of the SSH upload.
policy=/etc/imprint/qa-approved-release
test -f "$policy" && test ! -L "$policy"
test "$(stat -c '%u:%a' "$policy")" = 0:600
read -r sha digest bytes extra < "$policy"
test -z "${extra:-}"
[[ "$sha" == a42801a357025254f4ec743450cc612367676c19 ]]
[[ "$digest" =~ ^[a-f0-9]{64}$ ]]
[[ "$bytes" =~ ^[1-9][0-9]{0,8}$ ]]
(( bytes <= 800000000 ))
exec 9>/run/lock/imprint-qa-deploy.lock
flock -n 9
available=$(df -Pk / | awk 'NR==2 {print $4}')
(( available >= 5242880 + (bytes+1023)/1024 ))
tmp=$(mktemp /opt/imprint-approved.XXXXXXXX)
trap 'rm -f -- "$tmp"' EXIT
# Read the upload as the unprivileged account, not root; hash the private copy.
timeout 120 runuser -u imprint-deploy -- head -c "$((bytes+1))" /var/lib/imprint-qa-stage/release.tar.gz > "$tmp"
test "$(stat -c %s "$tmp")" = "$bytes"
test "$(sha256sum "$tmp" | cut -d' ' -f1)" = "$digest"
docker load -i "$tmp"
docker image inspect "imprint-staging:$sha" >/dev/null
echo "Approved image loaded: $sha"

IMPRINT_SCRIPT_E364
bash -n "$dir/imprint-qa-load-approved"
cat > "$dir/imprint-qa-activate" <<'IMPRINT_SCRIPT_E364'
#!/bin/bash
set -euo pipefail
umask 077
test "$(id -u)" = 0
test "$#" = 0
sha=a42801a357025254f4ec743450cc612367676c19
old=imprint-staging:6155ff4120050332c07ba962aa0a4cf0b9e5c141
image=imprint-staging:$sha
backup=imprint-qa-app-auto-backup-${sha:0:12}
exec 9>/run/lock/imprint-qa-deploy.lock
flock -n 9
test "$(docker inspect -f '{{.Config.Image}}' imprint-qa-app)" = "$old"
test "$(docker inspect -f '{{.HostConfig.NetworkMode}}' imprint-qa-app)" = imprint-qa
test "$(docker inspect -f '{{len .Mounts}}' imprint-qa-app)" = 0
! docker container inspect "$backup" >/dev/null 2>&1
curl -fsS --max-time 10 -o /dev/null http://127.0.0.1:3000/
# Administrator must install a root-owned verified image separately.
# Never load an untrusted writable staging file as root.
docker image inspect "$image" >/dev/null
available=$(df -Pk / | awk 'NR==2 {print $4}')
(( available >= 4194304 ))
envfile=$(mktemp)
trap 'rm -f -- "$envfile"' EXIT
docker inspect -f '{{json .Config.Env}}' imprint-qa-app | python3 -c 'import json,sys,urllib.parse as u
env=json.load(sys.stdin)
d=dict(x.split("=",1) for x in env)
for k in ("DATABASE_URL","DATABASE_URL_UNPOOLED"):
 p=u.urlparse(d[k])
 assert p.hostname=="imprint-qa-db" and p.path=="/imprint_qa"
assert all("\n" not in x and "\r" not in x for x in env)
print("\n".join(env))' > "$envfile"
/usr/local/sbin/imprint-qa-backup
docker stop imprint-qa-app
if ! docker rename imprint-qa-app "$backup"; then
 docker start imprint-qa-app
 exit 1
fi
rollback(){
 if docker container inspect imprint-qa-app >/dev/null 2>&1; then
  docker stop imprint-qa-app >/dev/null 2>&1 || true
  docker rename imprint-qa-app "imprint-qa-app-failed-$(date +%s)"
 fi
 docker rename "$backup" imprint-qa-app
 docker start imprint-qa-app
}
if ! docker run -d --name imprint-qa-app --network imprint-qa --env-file "$envfile" --restart=no --memory 384m --memory-swap 768m -p 127.0.0.1:3002:3000 "$image"; then
 rollback
 exit 1
fi
for i in {1..30}; do
 if curl -fsS --max-time 3 -o /dev/null http://127.0.0.1:3002/ && curl -fsS --max-time 3 -o /dev/null http://127.0.0.1:3000/; then
  echo "QA release active: $sha"
  exit 0
 fi
 sleep 2
done
rollback
echo 'QA activation failed; previous container restarted' >&2
exit 1

IMPRINT_SCRIPT_E364
bash -n "$dir/imprint-qa-activate"
cat > "$dir/imprint-qa-backup" <<'IMPRINT_SCRIPT_E364'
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

IMPRINT_SCRIPT_E364
bash -n "$dir/imprint-qa-backup"
install -d -o imprint-deploy -g "$(id -gn imprint-deploy)" -m 0700 /var/lib/imprint-qa-stage
install -d -o root -g root -m 0755 /etc/imprint
backup=$(mktemp /root/imprint-qa-gate-backup.XXXXXXXX)
cp /usr/local/sbin/imprint-qa-ssh "$backup"
for name in imprint-qa-stage imprint-qa-load-approved imprint-qa-activate imprint-qa-backup; do
 install -o root -g root -m 0755 "$dir/$name" "/usr/local/sbin/$name"
done
install -o root -g root -m 0755 "$dir/imprint-qa-ssh" /usr/local/sbin/imprint-qa-ssh
echo "Receiver installed; loader and activation remain administrator-only."
df -Pk / /var/lib/imprint-qa-stage
