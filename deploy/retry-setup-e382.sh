#!/bin/bash
# E382: corrected disabled installer. This is not publication or enablement.
set -euo pipefail
umask 077
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
test "$(id -u)" = 0
test "$#" = 0
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
base='https://raw.githubusercontent.com/rexxdavid/Imprint-new/87c9ff984966581e493cf5e24789c0f03bc303e5/deploy'
while read -r checksum name; do
  curl --fail --silent --show-error --proto '=https' --tlsv1.2 --max-time 60 "$base/$name" -o "$work/$name"
  printf '%s  %s\n' "$checksum" "$work/$name" | sha256sum -c -
done <<'PINNED_FILES'
67c52896eb213863baf2d4dff5e2606de81befaec50f19550b84d2f1022c563b qa-release-controller.py
cc7f15b5e311cbe2d23c320b883f29675a7374716accf04606c3d7dd20809c50 client-release-controller.py
e5d27ed7c4e880d9f02c59b460feaab276e804d4f6251fc1bc40d3e191a4e902 install-release-control-e380.sh
4b08c920d857c3a89f0af43a459dc88069a11ed19db52ab6c5131aab4ad007d7 release-ssh-gate-e380.sh
PINNED_FILES
curl --fail --silent --show-error --proto '=https' --tlsv1.2 --max-time 60 \
  'https://raw.githubusercontent.com/rexxdavid/Imprint-new/b8ce60fe5981c979c084d92733fdf336c67bdc15/deploy/client-route-check-e378.py' \
  -o "$work/preflight.py"
printf '%s  %s\n' '9f93bf428d9ee4c7c8bc94818820254635a26ee83245730240fa3480b5611eee' "$work/preflight.py" | sha256sum -c -
python3 -I -B "$work/preflight.py"
bash "$work/install-release-control-e380.sh"
printf '%s\n' 'E382 duplicate-setting fix installed. Both release policies remain disabled; no public-route or application change was performed.'
