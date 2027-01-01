"""Read the named, pinned trial assets without extracting private records or modifying the source."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from sys import argv
from zipfile import ZipFile

def source(path, digest):
    data = Path(path).read_bytes()
    if sha256(data).hexdigest() != digest:
        raise ValueError('The trial archive has changed. Review the new manifest first.')
    return ZipFile(BytesIO(data))

with source(argv[1], '93243e9b4b1a20aeaa953c805d5ca984403c3bca42b4bc767976cf8b645a6d14') as kit, \
     source(argv[2], '50807de3ec49f9a296a648f220d590913641440c66e22671da0d9bf1991578da') as extra, \
     ZipFile(BytesIO(extra.read('Logo_case_study_from_Identity.zip'))) as process:
    out = Path('../work/studio')
    out.mkdir(parents=True, exist_ok=True)
    for name in ('Logo.svg','Logo.png','Identity.json'):
        (out/name).write_bytes(kit.read('Identity/'+name))
    for i in range(3):
        (out/('ileri'+(str(i) if i else '')+'.png')).write_bytes(process.read(f'development/logo-{i+1}-v1-ink.png'))
