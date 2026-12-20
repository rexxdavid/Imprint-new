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

SNIPPET='''# E391 client-only route; QA remains private.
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

def rewrite(s):
    if len(s)>32768:raise Invalid('oversized_config')
    servers=parse(s)
    if not servers or any(n.words!=['server'] or n.children is None for n in servers):raise Invalid('unexpected_top_level')
    target=[];http=[]
    for n in servers:
        names=[x.words[1:] for x in n.children if x.words[0]=='server_name']
        if names!=[[DOMAIN]]:raise Invalid('unexpected_domain')
        listen=[x.words[1:] for x in n.children if x.words[0]=='listen']
        if any('443' in x and 'ssl' in x for x in listen):target.append(n)
        elif listen and all(x[0] in ('80','[::]:80') for x in listen):http.append(n)
        else:raise Invalid('unexpected_listener')
    if len(target)!=1 or len(http)!=1:raise Invalid('expected_one_http_one_https_server')
    tls=target[0]
    allowed={'listen','server_name','ssl_certificate','ssl_certificate_key','ssl_protocols','ssl_ciphers','ssl_prefer_server_ciphers','ssl_dhparam','include','location','access_log','error_log','add_header','default_type'}
    if any(x.words[0] not in allowed for x in tls.children):raise Invalid('unexpected_tls_directive')
    for directive,filename in [('ssl_certificate','fullchain.pem'),('ssl_certificate_key','privkey.pem')]:
        vals=[x.words[1:] for x in tls.children if x.words[0]==directive]
        if vals!=[['/etc/letsencrypt/live/'+DOMAIN+'/'+filename]]:raise Invalid('unexpected_certificate_path')
    for x in tls.children:
        if x.words[0]=='include' and x.words[1:]!=['/etc/letsencrypt/options-ssl-nginx.conf']:raise Invalid('unexpected_tls_include')
    loc=[x for x in tls.children if x.words[0]=='location']
    if len(loc)!=1 or loc[0].words!=['location','/'] or loc[0].children is None:raise Invalid('expected_single_placeholder_location')
    children=loc[0].children
    if any(x.children is not None or x.words[0] not in ('default_type','return','add_header') for x in children):raise Invalid('unexpected_placeholder_directive')
    returns=[x.words for x in children if x.words[0]=='return']
    if len(returns)!=1 or len(returns[0])!=3 or returns[0][1]!='200' or 'Secure connection established' not in returns[0][2]:raise Invalid('placeholder_changed')
    # Preserve TLS and HTTP renewal directives exactly. Suppress ordinary token-URL logging.
    changes=[(loc[0].start,loc[0].end,SNIPPET)]
    for server in servers:
        if any(x.words[0]=='access_log' for x in server.children):
            for x in server.children:
                if x.words[0]=='access_log':changes.append((x.start,x.end,'access_log off;'))
        else:changes.append((server.end-1,server.end-1,'\n    access_log off;\n'))
    for start,end,value in sorted(changes,reverse=True):s=s[:start]+value+s[end:]
    return s
