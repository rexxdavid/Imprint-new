"""Prepare the R32 naming-release retention guards. Preparation only. One pre-R25 pair maximum. No Docker or deployment actions.

In a new private child of the R31 helper directory, run from the owner console:
python3 -IB prep.py ARTIFACT_BYTES OLDEST_SHA
Use the paired image artifact byte count. The R31 reference was 488883881.
"""
import hashlib
import os
import re
import stat
import sys
from pathlib import Path


def check(ok):
    if not ok:
        raise RuntimeError("retention preparation guard failed")


def private(path, kind):
    st = path.lstat()
    check(kind(st.st_mode) and st.st_uid == os.geteuid() and not st.st_mode & 0o022)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def source(name, expected):
    path = Path("..") / name
    private(path, stat.S_ISREG)
    data = path.read_bytes()
    check(digest(data) == expected)
    return data.decode("utf-8")


def change(text, before, after, count=1):
    check(text.count(before) == count)
    return text.replace(before, after)


def main():
    check(sys.flags.isolated and sys.dont_write_bytecode and not sys.flags.optimize)
    os.umask(0o077)
    private(Path("."), stat.S_ISDIR)
    private(Path(".."), stat.S_ISDIR)
    check(len(sys.argv) == 3 and re.fullmatch("[1-9][0-9]*", sys.argv[1]))
    size = int(sys.argv[1])
    targets = tuple(sys.argv[2:])
    check(len(targets) == 1)
    check(all(re.fullmatch("[a-f0-9]{40}", s) for s in targets))
    # The pinned helper also checks current chronological order under all
    # three release locks, both role identities, and the R25 cutoff.
    goal = 6 * 1024**3 + 2 * size
    old_hash = "b6d6f87c18e36131c2d1a1f699a90cc454012ef9a29373741a7ef7cbb92baf67"
    archive = source("retain31a.py", old_hash)
    guard = source("recover31a.py", "44f757ff72be250c1baa5d9ec2366d46f776fab7b616987acab12c86d18e3c4b")
    archive = change(archive, "R31", "R32", 2)
    archive = change(archive, "GOAL = 7416678216", "GOAL = " + str(goal))
    archive = change(archive,
        "    targets=('3f7f2d2727316b63431261e276794ebeaf99edf0', 'c292a12c58b6701e8f747c2927f1f0074c6ba15f')",
        "    targets=" + repr(targets))

    # R31 was the last verified release. The policy's workflow_blob is a
    # file object, distinct from the trusted workflow's Git commit.
    for before, after, count in (
        ("R31 only.", "R32 only.", 1),
        ("R29 automatic and bound.", "R31 automatic and bound.", 1),
        ("retain31a.py", "retain32a.py", 2),
        ("74a88e07580b4bf912719c2a5d63f594bfc09a34", "1c577c17e156fe2eb9cb69e364a1005b2f3e1ef2", 2),
        ("4131b2f69134b122bbaa18090fd85ab1612251b517e6e9ef466944c4b66e6871",
         "f61aca57ea77286184b8d523932a638c5d04dd48500f2da666ab7cba85ae64b2", 1),
        ("d47047e80d246388067fc571a64fc946b3756f0365ee089533fd23eb4d59ad4e",
         "cd42491f0ca4ec02c6fa1867a57df97efabfaad155011255b07e66918e10e582", 1),
        ("487113636", str(size), 1),
        ("51215916015", "51285502978", 1),
        ("17613182974", "17642367746", 1),
        ("51215433989,51215434060,51215434112", "51285056181,51285056228,51285056295", 1),
        (old_hash, digest(archive.encode()), 1),
    ):
        guard = change(guard, before, after, count)
    files = [(Path("retain32a.py"), archive.encode()), (Path("recover32a.py"), guard.encode())]
    for path, data in files:
        check(not path.exists() and not path.is_symlink())
        compile(data, str(path), "exec")
    print("Paired threshold in bytes", goal)
    for path, data in files:
        with path.open("xb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        private(path, stat.S_ISREG)
        check(path.read_bytes() == data)
        print(path, digest(data))


if __name__ == "__main__":
    main()
