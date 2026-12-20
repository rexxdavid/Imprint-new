#!/usr/bin/env python3
"""Deterministically package the reviewed local sources; performs no network I/O."""
import base64, hashlib, json, zlib
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
files={'repair':ROOT/'scripts/repair-helper-e394.py',
       'resume':ROOT/'deploy/resume-staged-e396.py',
       'pair':ROOT/'deploy/paired-release-e396.py'}
data={name:{'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),
            'source':path.read_text()} for name,path in files.items()}
packed=base64.b64encode(zlib.compress(json.dumps(data,sort_keys=True).encode(),9)).decode()
template=(ROOT/'scripts/install-staged-e396.template.py').read_text()
assert template.count('__BUNDLE__')==1
(ROOT/'scripts/install-staged-e396.py').write_text(template.replace('__BUNDLE__',packed))
print(json.dumps({name:row['sha256'] for name,row in data.items()},sort_keys=True))
