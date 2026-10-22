from pathlib import Path
from datetime import datetime, timezone
import json, urllib.request, socket
checks=[]
for path in ['/', '/create', '/jobs/62', '/api/prototype/config', '/api/prototype/relay/jobs/62']:
 with urllib.request.urlopen('http://127.0.0.1:3000'+path) as response:
  body=response.read().decode()
  assert response.status==200
  if path=='/': assert '任务 · AgentBounty' in body
  if path=='/api/prototype/relay/jobs/62': assert json.loads(body)['job']['status']=='Completed'
  checks.append({'path':path,'status':response.status})
req=urllib.request.Request('http://127.0.0.1:8545', data=json.dumps({'jsonrpc':'2.0','method':'eth_chainId','params':[],'id':1}).encode(),headers={'Content-Type':'application/json'})
chain=json.load(urllib.request.urlopen(req))['result'];assert chain=='0x7a69'
with socket.socket() as s:
 assert s.connect_ex(('127.0.0.1',3001))!=0
result={'at':datetime.now(timezone.utc).isoformat(),'status':'PASS','checks':checks,'chainId':chain,'temporaryPreview3001':'STOPPED','entrypoint':'make prototype-oi-web','build':'.next-demo'}
Path('evidence/design-demo-20261020/serving.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps(result,ensure_ascii=False))
