"""Read-only public entry probe; no credentials, invitations or session creation."""
import json, pathlib, re, urllib.request, urllib.error, ssl, datetime
roots=['https://imprintstudio.duckdns.org','https://imprint-staging.vercel.app']
report={'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'scope':'anonymous GET only','sites':[]}
for root in roots:
    row={'root':root,'checks':[]}
    for path in ['/','/api/sessions/current','/api/admin/sessions']:
        result={'path':path}
        try:
            req=urllib.request.Request(root+path,headers={'User-Agent':'IMPRINT-readiness-E377','Accept':'text/html,application/json'})
            try:
                resp=urllib.request.urlopen(req,timeout=15,context=ssl.create_default_context())
            except urllib.error.HTTPError as e: resp=e
            with resp:
                data=resp.read(262144).decode('utf-8','replace')
                result.update(status=resp.status,content_type=resp.headers.get('Content-Type',''),redirected=resp.url!=root+path)
                if path=='/':
                    result.update(has_next_app='__next' in data or '/_next/' in data,
                                  static_tls_placeholder='Secure connection established' in data,
                                  imprint_visible='imprint' in data.lower())
                    title=re.search(r'<title[^>]*>(.*?)</title>',data,re.I|re.S)
                    result['page_title']=re.sub(r'\s+',' ',title.group(1))[:100] if title else None
                else: result['anonymous_access_denied']=resp.status in [401,403,404]
        except Exception as e: result['error_type']=type(e).__name__
        row['checks'].append(result)
    report['sites'].append(row)
pathlib.Path('evidence').mkdir(exist_ok=True)
pathlib.Path('evidence/public-readiness.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report))
