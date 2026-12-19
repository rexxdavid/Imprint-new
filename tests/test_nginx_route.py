"""Disposable local nginx test; never reads/modifies /etc/nginx or real containers."""
import http.server, json, pathlib, shutil, socket, subprocess, tempfile, threading, time, urllib.request, urllib.error
ROOT=pathlib.Path(__file__).resolve().parents[1]
SEEN=[]
class Upstream(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        SEEN.append(self.path)
        if self.path=='/api/sessions/current':
            self.send_response(401);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(b'{"error":"Sign in required"}');return
        self.send_response(200);self.send_header('Content-Type','application/json');self.end_headers()
        self.wfile.write(json.dumps({'path':self.path,'headers':dict(self.headers)}).encode())
    def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Upstream)
thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
s=socket.socket();s.bind(('127.0.0.1',0));port=s.getsockname()[1];s.close()
checks=[]
nginx=shutil.which('nginx');assert nginx
with tempfile.TemporaryDirectory(prefix='imprint-e378-nginx-') as directory:
    d=pathlib.Path(directory)
    snippet=(ROOT/'deploy/client-locations-e378.conf').read_text().replace('127.0.0.1:3000','127.0.0.1:'+str(server.server_port))
    conf='daemon off;\nmaster_process off;\npid '+str(d/'nginx.pid')+';\nerror_log '+str(d/'error.log')+';\nevents {}\nhttp { access_log off; server { listen 127.0.0.1:'+str(port)+'; server_name imprintstudio.duckdns.org;\n'+snippet+'\n}}'
    (d/'nginx.conf').write_text(conf)
    v=subprocess.run([nginx,'-p',str(d)+'/', '-c',str(d/'nginx.conf'),'-t'],capture_output=True,text=True)
    assert v.returncode==0,v.stderr
    checks.append('real nginx configuration syntax passed')
    p=subprocess.Popen([nginx,'-p',str(d)+'/', '-c',str(d/'nginx.conf')],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
    def request(path,headers=None):
        try:r=opener.open(urllib.request.Request(f'http://127.0.0.1:{port}'+path,headers={'Host':'imprintstudio.duckdns.org',**(headers or {})}),timeout=3)
        except urllib.error.HTTPError as e:r=e
        with r:return r.status,dict(r.headers),r.read()
    try:
        for _ in range(30):
            try:
                status,_,_=request('/');break
            except OSError:time.sleep(.05)
        else:raise RuntimeError('nginx did not start')
        assert status==200
        checks.append('ordinary client path reaches intended synthetic upstream')
        for path in ['/admin','/admin/','/api/admin','/api/admin/sessions','/ADMIN','/%61dmin','/api/%61dmin/sessions','//api/admin/sessions','/safe/../api/admin/sessions']:
            before=len(SEEN);status,_,_=request(path)
            assert status==404,(path,status)
            assert len(SEEN)==before,(path,'reached upstream')
        checks.append('nine admin/encoded/case/traversal paths denied before upstream')
        status,_,_=request('/api/sessions/current');assert status==401
        checks.append('anonymous client API auth denial preserved')
        status,h,b=request('/i/example?check=1',{'X-Real-IP':'203.0.113.9','X-Forwarded-For':'203.0.113.8','X-Forwarded-Proto':'https','CF-Connecting-IP':'203.0.113.7','Fly-Client-IP':'203.0.113.6','True-Client-IP':'203.0.113.5','Fastly-Client-IP':'203.0.113.4','Forwarded':'for=203.0.113.3'})
        data=json.loads(b);headers={k.lower():v for k,v in data['headers'].items()}
        assert data['path']=='/i/example?check=1'
        assert headers['x-real-ip']==headers['x-forwarded-for']=='127.0.0.1'
        assert headers['x-forwarded-proto']=='http'
        for key in ['cf-connecting-ip','fly-client-ip','true-client-ip','fastly-client-ip','forwarded']:assert key not in headers
        checks.append('spoofed client-address headers stripped or replaced')
        assert h.get('Cache-Control')=='no-store';assert h.get('Referrer-Policy')=='no-referrer'
        checks.append('no-store and no-referrer headers present')
        assert '3002' not in '\n'.join(x for x in (ROOT/'deploy/client-locations-e378.conf').read_text().splitlines() if not x.lstrip().startswith('#'))
        checks.append('no QA port appears in executable proxy directives')
        print(json.dumps({'record':'E378','scope':'disposable native nginx with synthetic upstream, not live host','checks':checks,'passed':True},indent=2))
    finally:
        p.terminate();p.wait(timeout=5)
server.shutdown();server.server_close()
