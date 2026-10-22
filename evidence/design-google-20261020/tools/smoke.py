import json, urllib.request, subprocess
from pathlib import Path
report={}
for path in ('/','/api/prototype/config','/fonts/google/google-sans-024.woff2'):
 with urllib.request.urlopen('http://127.0.0.1:3000'+path,timeout=15) as r:
  report[path]={'status':r.status,'contentType':r.headers.get('Content-Type')}
request=urllib.request.Request('http://127.0.0.1:8545',data=json.dumps({'jsonrpc':'2.0','method':'eth_chainId','params':[],'id':1}).encode(),headers={'Content-Type':'application/json'})
report['chainId']=json.load(urllib.request.urlopen(request,timeout=15))['result']
assert report['chainId']=='0x7a69'
report['listeners']=subprocess.check_output(['ss','-ltnp','( sport = :3000 or sport = :3001 or sport = :8787 or sport = :8545 )'],text=True)
assert '127.0.0.1:3001' not in report['listeners']
assert all('127.0.0.1:'+str(port) in report['listeners'] for port in (3000,8787,8545))
report['ok']=True
Path('evidence/design-google-20261020/smoke.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2))
