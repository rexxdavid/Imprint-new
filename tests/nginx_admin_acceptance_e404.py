"""Disposable local Nginx/TLS/proxy fixture. No live server, keys or client data."""
import importlib.util,json,os,ssl,socket,subprocess,sys,tempfile,threading,time,urllib.error,urllib.request
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('nginx404',ROOT/'deploy/admin-nginx-e404.py');n=importlib.util.module_from_spec(spec);sys.modules[spec.name]=n;spec.loader.exec_module(n)
checks=[];seen=[]
class App(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  seen.append({'path':self.path,'real':self.headers.get('X-Real-IP'),'forwarded':self.headers.get('X-Forwarded-For'),'cf':self.headers.get('CF-Connecting-IP')})
  path=unquote(self.path)
  if path in ('/','/admin'):code,kind,body=200,'text/html',b'<main class="studio-login">/_next/synthetic</main>'
  elif path.startswith('/api/admin/'):
   code,kind,body=(200,'application/json',b'{"fixture":"authorized-only"}') if self.headers.get('Cookie')=='fixture=synthetic' else (401,'application/json',b'{"error":"Sign in required."}')
  else:code,kind,body=404,'text/plain',b'not found'
  self.send_response(code);self.send_header('Content-Type',kind);self.end_headers();self.wfile.write(body)
 def do_POST(self):
  self.rfile.read(int(self.headers.get('Content-Length','0')))
  self.send_response(401);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(b'{"error":"fixture-only"}')
def freeport():
 with socket.socket() as s:s.bind(('127.0.0.1',0));return s.getsockname()[1]
with tempfile.TemporaryDirectory(prefix='imprint-e404-nginx-') as temp:
 d=Path(temp);https=freeport();http=freeport();app=ThreadingHTTPServer(('127.0.0.1',0),App);thread=threading.Thread(target=app.serve_forever,daemon=True);thread.start()
 subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-keyout',str(d/'key.pem'),'-out',str(d/'cert.pem'),'-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost'],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 old='server { listen 80; server_name '+n.DOMAIN+'; return 301 https://$host$request_uri; }\nserver { listen 443 ssl; server_name '+n.DOMAIN+'; ssl_certificate /etc/letsencrypt/live/'+n.DOMAIN+'/fullchain.pem; ssl_certificate_key /etc/letsencrypt/live/'+n.DOMAIN+'/privkey.pem;\n'+n.OLD_SNIPPET+'\n}'
 new=n.rewrite(old).replace('listen 80;',f'listen 127.0.0.1:{http};').replace('listen 443 ssl;',f'listen 127.0.0.1:{https} ssl;').replace('/etc/letsencrypt/live/'+n.DOMAIN+'/fullchain.pem',str(d/'cert.pem')).replace('/etc/letsencrypt/live/'+n.DOMAIN+'/privkey.pem',str(d/'key.pem')).replace('http://127.0.0.1:3000;',f'http://127.0.0.1:{app.server_port};')
 conf='pid '+str(d/'nginx.pid')+';\nerror_log '+str(d/'error.log')+';\nevents {}\nhttp { access_log off; '+new+'\n}\n'
 (d/'nginx.conf').write_text(conf);subprocess.run(['nginx','-t','-c',str(d/'nginx.conf'),'-p',temp],check=True,capture_output=True)
 proc=subprocess.Popen(['nginx','-c',str(d/'nginx.conf'),'-p',temp,'-g','daemon off; master_process off;'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 ctx=ssl.create_default_context(cafile=str(d/'cert.pem'));opener=urllib.request.build_opener(urllib.request.HTTPSHandler(context=ctx))
 def request(path,method='GET',headers=None,data=None):
  req=urllib.request.Request(f'https://localhost:{https}'+path,headers={'Host':n.DOMAIN,**(headers or {})},method=method,data=data)
  try:r=opener.open(req,timeout=3)
  except urllib.error.HTTPError as e:r=e
  with r:return r.code,dict(r.headers),r.read()
 try:
  for _ in range(40):
   try:
    if request('/')[0]==200:break
   except OSError:time.sleep(.05)
  for path in ['/admin','/%61dmin']:
   code,h,b=request(path);assert code==200 and b'studio-login' in b;assert h.get('X-Frame-Options')=='DENY';assert h.get('Cache-Control')=='no-store'
  checks.append('public and normalized admin login shells accessible with no-store and frame denial')
  for path in ['/api/admin/sessions','/api/admin/links','/api/admin/config','/api/admin/diagnostic','/api/admin/files/e404-probe','/api/admin/sessions/e404-probe/export','/api/%61dmin/sessions']:
   code,h,b=request(path);assert code==401 and json.loads(b)=={'error':'Sign in required.'},(path,code,b)
  checks.append('seven unauthenticated admin data/file/export routes require login')
  for path in ['/ADMIN','/api/ADMIN/sessions','/.env','/api/admin/.env']:
   before=len(seen);assert request(path)[0]==404;assert len(seen)==before
  checks.append('case variants and hidden files blocked before upstream')
  request('/api/admin/sessions',headers={'X-Real-IP':'198.51.100.66','X-Forwarded-For':'198.51.100.66','CF-Connecting-IP':'198.51.100.66'})
  assert seen[-1]['real']=='127.0.0.1' and seen[-1]['forwarded']=='127.0.0.1' and seen[-1]['cf'] is None
  checks.append('forged visitor headers stripped and replaced with trusted connection address')
  code,h,b=request('/api/admin/sessions',headers={'Cookie':'fixture=synthetic'});assert code==200 and json.loads(b)=={'fixture':'authorized-only'}
  checks.append('proxy preserves synthetic authentication cookie without granting anonymous access')
  codes=[request('/api/admin/login','POST',{'Content-Type':'application/json'},b'{"key":"synthetic-wrong"}')[0] for _ in range(12)]
  assert 401 in codes and 429 in codes,codes;checks.append('per-IP login request throttling enforced by real nginx')
  assert request('/')[0]==200;checks.append('client homepage remains reachable while login throttle is active')
  print(json.dumps({'scope':'disposable local TLS/nginx proxy, synthetic upstream only','passed':True,'checks':checks,'liveAdminLogin':False},indent=2))
 finally:
  proc.terminate();proc.wait(timeout=5);app.shutdown();app.server_close()
