import os,re,sys
from pathlib import Path as P
from hashlib import sha256 as H
os.umask(63)
assert sys.flags.isolated and sys.dont_write_bytecode and sys.flags.optimize==0
def h(s):
    return H(s.encode()).hexdigest()
def get(key,digest):
    f=P('../'+key+'28b.py')
    assert not f.is_symlink() and f.is_file()
    s=f.read_text()
    assert h(s)==digest
    return s
a=get('retain','bd052d1dbb8beedb9318d5114edbc424ffbc8f78ecd86b032f6ba74208a5d1b8')
r=get('recover','1190b23001c7edd437752336b515affbe2be3c3c915c0490997a9bdf12b46e64')
def replace(s,x,y):
    assert x in s
    return s.replace(x,y)
targets=tuple(sys.argv[1:])
assert 1<=len(targets)<=2 and len(set(targets))==len(targets)
assert all(re.fullmatch('[a-f0-9]{40}',s) for s in targets)
order="""
    boundary="imprint-staging:5ab003bffcc70ae57eecd22c99d5374108fce0bf"
    groups={}
    for c in data["containers"].values():
        tag=c["Config"]["Image"]
        if tag.startswith("imprint-staging:") and c["State"]["Status"]=="exited":
            groups.setdefault(tag,[]).append(c)
    need(len(groups.get(boundary,()))==2,"r25_boundary_required")
    cutoff=min(c["Created"] for c in groups[boundary])
    ranked=sorted((max(c["Created"] for c in group),tag[16:]) for tag,group in groups.items()
        if len(group)==2 and max(c["Created"] for c in group)<cutoff
        and all(any(c["Name"].startswith("/"+role[0]) for c in group) for role in ROLES))
    targets="""+repr(targets)+"""
    need(tuple(s for _,s in ranked[:len(targets)])==targets,"oldest_pre_r25_order_mismatch")
    out=[]
    for sha in targets:
"""
assert len("imprint-staging:")==16
a=a[:a.index('    out=[]')]+order+a[a.index('        rows=[c for c in data'):]
a=replace(replace(a,'7415460818','7416066214'),'R28','R29')
a=replace(a,'            pair_rows(pair, inspect_again())','''            pair_rows(pair, inspect_again())
            print("Archiving",pair[0],flush=True)''')
a=replace(a,"            # Deletion is per pair",'''            print("Verified",pair[0][:10],info["layers"],"layers",info["verified_blobs"],"blobs",flush=True)
            # Deletion is per pair''')
a=replace(a,"            report['free_after'] = free()",'''            for _ in range(15):
                if free()>=GOAL: break
                time.sleep(1)
            print("Retired",pair[0][:10],"available",free(),flush=True)
            report['free_after'] = free()''')
for x,y in [
 ('R28','R29'),('R27','R28'),('retain28b','retain29a'),
 ('17f544e1e5cc27c0330f8e334fcccf9ba7f978b3','6d81612a34aa1d7a3e60276d5fc9f603c190c2f5'),
 ('05508a5babe468f88f09fbccc00274b13d5c0e015457e303efba718fe9d9beb4','7aa499de813c42a94036ace07b9c295ea965f32fd8e6a00a3f841844c1184c26'),
 ('aaa7151247e2d599bc982121cd3655b93d0eb658f58041905e44beaacdb46a09','fad1635a5dec4c6c44ac89b21588d2d52de1b295dc7dc23c6d25b7d7c2c300b1'),
 ('486504937','486807635'),('51174808678','51202135094'),('17596501523','17609030520'),
 ('51174086076,51174086112,51174086312','51201707929,51201708163,51201708532'),
 ('bd052d1dbb8beedb9318d5114edbc424ffbc8f78ecd86b032f6ba74208a5d1b8',h(a)),
 ('and sys.dont_write_bytecode)','and sys.dont_write_bytecode and sys.flags.optimize==0)')]:
    r=replace(r,x,y)
for key,value in [('retain',a),('recover',r)]:
    dest=P(key+'29a.py')
    compile(value,str(dest),'exec')
    with dest.open('x') as f:f.write(value)
    assert h(dest.read_text())==h(value)
    print(dest,h(value))
