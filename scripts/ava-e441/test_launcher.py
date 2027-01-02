"""No host access. Substitute the Docker engine, file fetch, uid and root tempdir."""
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent


class Launcher(unittest.TestCase):
    def run_sample(self, mode):
        with tempfile.TemporaryDirectory() as name:
            temp = Path(name)
            program = (ROOT / "qa-run.sh").read_text()
            program = program.replace("export PATH=/usr/bin:/bin", "").replace("$EUID", "0")
            program = program.replace("/root/imprint-ava-", name + "/imprint-ava-")
            if sys.platform == "darwin":  # BSD checksum utility in local test only.
                program = program.replace("sha256sum --check --strict", "sha256sum -c -")
            commands = {
                "docker": r"""if [[ $1 == inspect ]]; then
  [[ ${!#} == imprint-qa-app ]] || exit 8
  printf 'a%.0s' {1..64}
elif [[ $1 == exec && $2 == -i ]]; then
  [[ "$*" == *"-u node -w /app"* && "${!#}" == - ]] || exit 8
  cat >received
  if cmp -s received "$FIXTURE/access.mjs"; then
    echo probe >>"$OUT"
    echo '{"settingsVerified":true}'
    if [[ $MODE == blocked ]]; then exit 2; fi
  elif cmp -s received "$FIXTURE/live.mjs"; then
    echo suite >>"$OUT"
    echo '{"status":"review_required"}'
    if [[ $MODE == failed ]]; then exit 1; fi
  else exit 8
  fi
elif [[ $1 == exec && "$*" == *"test -f"* ]]; then
  [[ $MODE != old && $MODE != tampered ]]
elif [[ $1 == exec && "$*" == *" cat "* ]]; then
  cat "$FIXTURE/$(basename "${!#}")"
  if [[ $MODE == wrong && "${!#}" == *live.mjs ]]; then echo changed; fi
else exit 8
fi""",
                "curl": r"""[[ "$*" == *https://raw.githubusercontent.com/rexxdavid/Imprint-new/*/scripts/ava-e441/access.mjs* && "${!#}" == access.mjs ]] || exit 8
cp "$FIXTURE/access.mjs" access.mjs
if [[ $MODE == tampered ]]; then echo bad >>access.mjs; fi""",
            }
            for key, body in commands.items():
                path = temp / key
                path.write_text("#!/bin/bash\nset -eu\n" + body + "\n")
                path.chmod(0o700)
            out = temp / "calls"
            out.touch()
            env = dict(PATH=name + ":/usr/bin:/bin:/sbin", FIXTURE=str(ROOT), OUT=str(out), MODE=mode)
            run = subprocess.run(["/bin/bash", "-c", program], cwd=name, env=env, timeout=8,
                                 capture_output=True, text=True)
            if run.returncode not in (0, 1, 2, 3): self.fail(run.stderr)
            return run.returncode, out.read_text().splitlines()

    def test_legacy_access_only(self):
        self.assertEqual(self.run_sample("old"), (3, ["probe"]))

    def test_wrong_digests_prevent_all_transfers(self):
        for case in ("tampered", "wrong"):
            self.assertEqual(self.run_sample(case), (1, []))

    def test_blocked_preflight_never_runs_suite(self):
        self.assertEqual(self.run_sample("blocked"), (2, ["probe"]))

    def test_verified_install_and_exit_codes(self):
        for mode, code in [("ready", 0), ("failed", 1)]:
            self.assertEqual(self.run_sample(mode), (code, ["probe", "suite"]))


if __name__ == "__main__":
    unittest.main()
