"""Strict edit of the single known placeholder location; no generic Nginx rewrites."""
from dataclasses import dataclass
import re
DOMAIN='imprintstudio.duckdns.org'
class Invalid(ValueError): pass
@dataclass
class Token:
    value:str;start:int;end:int
@dataclass
class Node:
    words:list;children:list|None;start:int;end:int

def tokens(s):
    out=[];i=0
    while i<len(s):
        if s[i].isspace():i+=1;continue
        if s[i]=='#':
            j=s.find('\n',i);i=len(s) if j<0 else j+1;continue
        start=i
        if s[i] in '{};':out.append(Token(s[i],i,i+1));i+=1;continue
        if s[i] in "\"'":
            q=s[i];i+=1;value=''
            while i<len(s) and s[i]!=q:
                if s[i]=='\\':
                    if i+1>=len(s):raise Invalid('unterminated_escape')
                    value+=s[i:i+2];i+=2
                else:value+=s[i];i+=1
            if i==len(s):raise Invalid('unterminated_string')
            i+=1;out.append(Token(value,start,i));continue
        while i<len(s) and not s[i].isspace() and s[i] not in '{};#':i+=1
        if i==start:raise Invalid('invalid_token')
        out.append(Token(s[start:i],start,i))
    return out

def parse(s):
    ts=tokens(s)
    def seq(i,nested):
        nodes=[]
        while i<len(ts):
            if ts[i].value=='}':
                if not nested:raise Invalid('unbalanced_close')
                return nodes,i+1,ts[i].end
            start=ts[i].start;words=[]
            while i<len(ts) and ts[i].value not in (';','{','}'):
                words.append(ts[i].value);i+=1
            if not words or i==len(ts) or ts[i].value=='}':raise Invalid('incomplete_directive')
            if ts[i].value==';':nodes.append(Node(words,None,start,ts[i].end));i+=1
            else:
                child,i,end=seq(i+1,True);nodes.append(Node(words,child,start,end))
        if nested:raise Invalid('unclosed_block')
        return nodes,i,len(s)
    return seq(0,False)[0]

OLD_SNIPPET='''# E391 client-only route; QA remains private.
    location ~* ^/(admin|api/admin)(/|$) { access_log off; return 404; }
    location ~ /\\. { access_log off; return 404; }
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Port $server_port;
        proxy_set_header CF-Connecting-IP "";
        proxy_set_header Fly-Client-IP "";
        proxy_set_header True-Client-IP "";
        proxy_set_header Fastly-Client-IP "";
        proxy_set_header Forwarded "";
        proxy_buffering off;
        proxy_cache off;
        proxy_connect_timeout 5s;
        proxy_read_timeout 135s;
        client_max_body_size 2m;
        add_header Cache-Control "no-store" always;
        add_header Referrer-Policy "no-referrer" always;
        add_header X-Content-Type-Options "nosniff" always;
        access_log off;
        error_log /dev/null crit;
    }'''

PROXY = OLD_SNIPPET[OLD_SNIPPET.index("        proxy_pass"):OLD_SNIPPET.rindex("    }")]
ADMIN_PROXY = PROXY + '        add_header X-Frame-Options "DENY" always;\n'
LIMIT = 'limit_req_zone $binary_remote_addr zone=imprint_admin_login_e404:10m rate=5r/m;\n'
NEW_SNIPPET = "# E404: authenticated public administrator access; QA remains private.\n" + (
    '    location ~ /\\. { access_log off; return 404; }\n'
    '    location = /admin {\n' + ADMIN_PROXY.replace('proxy_pass http://127.0.0.1:3000;', 'proxy_pass http://127.0.0.1:3000/admin;') + '    }\n'
    '    location = /admin/ { access_log off; return 308 https://imprintstudio.duckdns.org/admin; }\n'
    '    location = /api/admin/login {\n'
    '        limit_req zone=imprint_admin_login_e404 burst=5 nodelay;\n'
    '        limit_req_status 429;\n' + ADMIN_PROXY.replace('client_max_body_size 2m;', 'client_max_body_size 4k;') + '    }\n'
    '    location ~ ^/api/admin/ {\n' + ADMIN_PROXY + '    }\n'
    '    location ~* ^/(admin|api/admin)(/|$) { access_log off; return 404; }\n'
    '    location / {\n' + PROXY + '    }')

def rewrite(s):
    if len(s)>32768:raise Invalid('oversized_config')
    servers=parse(s)
    if len(servers)!=2 or any(n.words!=['server'] or n.children is None for n in servers):raise Invalid('unexpected_server_blocks')
    tls=[];http=[]
    for n in servers:
        if [x.words[1:] for x in n.children if x.words[0]=='server_name']!=[[DOMAIN]]:raise Invalid('unexpected_domain')
        listens=[x.words[1:] for x in n.children if x.words[0]=='listen']
        if any('443' in x and 'ssl' in x for x in listens):tls.append(n)
        elif listens and all(x[0] in ('80','[::]:80') for x in listens):http.append(n)
        else:raise Invalid('unexpected_listener')
    if len(tls)!=1 or len(http)!=1:raise Invalid('unexpected_listeners')
    node=tls[0]
    for directive,filename in [('ssl_certificate','fullchain.pem'),('ssl_certificate_key','privkey.pem')]:
        if [x.words[1:] for x in node.children if x.words[0]==directive]!=[['/etc/letsencrypt/live/'+DOMAIN+'/'+filename]]:raise Invalid('unexpected_certificate')
    if any(x.words[0]=='return' for x in node.children):raise Invalid('unexpected_tls_return')
    if any(x.words[0]=='include' and x.words[1:]!=['/etc/letsencrypt/options-ssl-nginx.conf'] for x in node.children):raise Invalid('unexpected_include')
    if len([x for x in node.children if x.words[0]=='location'])!=3:raise Invalid('unexpected_locations')
    if s.count(OLD_SNIPPET)!=1:raise Invalid('known_public_route_changed')
    return LIMIT+s.replace(OLD_SNIPPET,NEW_SNIPPET,1)
