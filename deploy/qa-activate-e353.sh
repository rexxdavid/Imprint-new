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
