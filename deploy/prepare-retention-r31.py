"""Prepare the R31 naming-release retention guards. No Docker or deployment actions.

In a new private child of the R29 helper directory, run from the owner console:
python3 -IB prep.py ARTIFACT_BYTES OLDEST_SHA [SECOND_OLDEST_SHA]
Use the paired image artifact byte count. The R29 reference was 487113636.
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
    check(len(sys.argv) in (3, 4) and re.fullmatch("[1-9][0-9]*", sys.argv[1]))
    size = int(sys.argv[1])
    targets = tuple(sys.argv[2:])
    check(len(set(targets)) == len(targets))
    check(all(re.fullmatch("[a-f0-9]{40}", s) for s in targets))
    # The pinned helper also checks current chronological order under all
    # three release locks, both role identities, and the R25 cutoff.
    goal = 6 * 1024**3 + 2 * size
    old_hash = "8a523715c6672a3df566d326724fae73cd80a75482879dff789d58ee65a0df34"
    archive = source("retain29a.py", old_hash)
    guard = source("recover29a.py", "4f1abaa119887c4eaa91c8b55623cc1fd212bb4ce59b25979ea7c0ee37e6fea6")
    archive = change(archive, "R29", "R31", 2)
    archive = change(archive, "GOAL = 7416066214", "GOAL = " + str(goal))
    archive = change(archive,
        "    targets=('fac82302f18d50b017b1a22d9878ba6af036a4cb', '3f7f2d2727316b63431261e276794ebeaf99edf0')",
        "    targets=" + repr(targets))

    # R29 was the last verified release. The policy's workflow_blob is a
    # file object, distinct from the trusted workflow's Git commit.
    for before, after, count in (
        ("R29 only.", "R31 only.", 1),
        ("R28 automatic and bound.", "R29 automatic and bound.", 1),
        ("retain29a.py", "retain31a.py", 2),
        ("6d81612a34aa1d7a3e60276d5fc9f603c190c2f5", "74a88e07580b4bf912719c2a5d63f594bfc09a34", 2),
        ("7aa499de813c42a94036ace07b9c295ea965f32fd8e6a00a3f841844c1184c26",
         "4131b2f69134b122bbaa18090fd85ab1612251b517e6e9ef466944c4b66e6871", 1),
        ("fad1635a5dec4c6c44ac89b21588d2d52de1b295dc7dc23c6d25b7d7c2c300b1",
         "d47047e80d246388067fc571a64fc946b3756f0365ee089533fd23eb4d59ad4e", 1),
        ("486807635", str(size), 1),
        ("51202135094", "51215916015", 1),
        ("17609030520", "17613182974", 1),
        ("51201707929,51201708163,51201708532", "51215433989,51215434060,51215434112", 1),
        (old_hash, digest(archive.encode()), 1),
    ):
        guard = change(guard, before, after, count)
    files = [(Path("retain31a.py"), archive.encode()), (Path("recover31a.py"), guard.encode())]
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
