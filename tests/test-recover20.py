from pathlib import Path
import tempfile, shutil, copy, json, importlib.util, os
from types import SimpleNamespace as NS
from unittest.mock import patch
spec=importlib.util.spec_from_file_location('testmodule',Path(__file__).resolve().parents[1]/'deploy'/'recover20.py')
t=importlib.util.module_from_spec(spec)
spec.loader.exec_module(t)
def run():
    tmp=tempfile.TemporaryDirectory()
    root=Path(tmp.name)
    cli=root/'client'
    qa=root/'qa'
    cli.mkdir();qa.mkdir()
    t.BACKUPS=root
    m=NS(STATE=root, PLAN=root/'paired.json',CLIENT_POLICY=root/'client.json',REPO='r',BRANCH='b')
    m.secure=lambda *x:None
    obj=lambda i:{'Config':{'Image':'imprint-staging:'+t.OLD},'Id':i,'Image':t.OLD_IMAGE}
    objects=(obj(1),obj(2),obj(3),obj(4))
    m.boundaries=lambda c,p:objects
    m.binding=lambda c,o:{'id':[s['Id'] for s in o]}
    m.plan=lambda:json.loads(m.PLAN.read_text())
    m.atomic=lambda p,data:p.write_text(json.dumps(data))
    c=NS(QA_RECEIPT=qa/'verified-release.json',STATE=cli)
    c.safe_json=lambda p:json.loads(p.read_text())
    policy={'pending':{'started_at':15,'sha':t.NEW,'workflow_sha':'8916600d6da52ef2f87899e5023e73b52f614938','run_attempt':1,'run_id':51108195513},
          'last_failure':{'at':16,'sha':t.NEW},'workflow_blob':t.WORKFLOW,'trial_sha':t.OLD,
          'confirmed':{'confirmed_at':13,'sha':t.OLD,'binding':m.binding(c,objects),'artifact_id':17565281527,'artifact_digest':t.OLD_ART,'run_id':51100581195,'run_attempt':1},
          'mode':'paused','nginx_sha256':'static','environment_sha256':'same'}
    rec={'verified_at':12,'image_id':t.OLD_IMAGE,'sha':t.OLD,'scope':'client-runtime'}
    m.atomic(cli/'verified-release.json',rec)
    q=dict(rec,qa_container_id=2,repository='r',branch='b',scope='qa-runtime',version=1,artifact_digest=t.OLD_ART,artifact_id=17565281527,required_run_ids=[51100017400,51100017562,51100017529])
    m.atomic(m.CLIENT_POLICY,{'enabled':False})
    m.atomic(c.QA_RECEIPT,q);m.atomic(m.PLAN,policy)
    before=m.PLAN.read_bytes()
    t.validate(m,c,policy)
    def fails(f):
        try: f()
        except RuntimeError: return
        raise AssertionError("expected refusal")
    def spoof(d,key,value):
        x=copy.deepcopy(d);x[key]=value;return x
    for key,value in [('staged_resume','E396'),('trial_sha',t.NEW),('workflow_blob','other'),('mode','running'),('pending',spoof(policy['pending'],'run_id',1)),('last_failure',spoof(policy['last_failure'],'sha',t.OLD))]:
        copy1=spoof(policy,key,value);m.atomic(m.PLAN,copy1)
        fails(lambda:t.validate(m,c,copy1))
    m.atomic(m.PLAN,policy)
    for key,value in [('image_id','other'),('sha',t.NEW),('qa_container_id',3),('artifact_digest','wrong'),('required_run_ids',[])]:
        m.atomic(c.QA_RECEIPT,spoof(q,key,value)); fails(lambda:t.validate(m,c,policy))
    m.atomic(c.QA_RECEIPT,q)
    with patch.object(t.shutil,'disk_usage',lambda _:NS(free=t.THRESHOLD-1)):
        fails(lambda:t.rearm(m,c,policy))
    assert m.PLAN.read_bytes()==before
    with patch.object(t.shutil,'disk_usage',lambda _:NS(free=t.THRESHOLD*2)):
        old=m.boundaries
        def fail_after(c,p):
            if p['mode']!='paused':raise RuntimeError('pretend fail')
            return objects
        m.boundaries=fail_after
        fails(lambda:t.rearm(m,c,policy))
        assert m.plan()==policy
        m.boundaries=old
        t.rearm(m,c,policy)
        proposed=m.plan()
        assert proposed.pop('mode')=='supervised' and proposed.pop('trial_sha')==t.NEW
        assert {k:v for k,v in policy.items() if k not in ('mode','trial_sha','pending')}==proposed
        fails(lambda:t.rearm(m,c,policy))
        assert len(list(root.glob('e451-r20-receipts-*')))==2
    print('Offline tests passed. Receipts, identity, capacity, policy restoration, supervised state and replay.')
run()
