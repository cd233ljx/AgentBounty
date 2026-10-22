from pathlib import Path
from datetime import datetime,timezone
import subprocess,sys,json,hashlib
label=sys.argv[1]
command=sys.argv[2:]
out=Path('evidence/design-google-20261020/checks')
out.mkdir(parents=True,exist_ok=True)
started=datetime.now(timezone.utc).isoformat()
with (out/f'{label}.log').open('wb') as f:
 p=subprocess.Popen(command,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
 for line in iter(p.stdout.readline,b''):
  f.write(line); f.flush(); sys.stdout.buffer.write(line); sys.stdout.buffer.flush()
 code=p.wait()
meta={'command':command,'cwd':str(Path.cwd()),'startedAt':started,'finishedAt':datetime.now(timezone.utc).isoformat(),'exitCode':code,'status':'PASS' if code==0 else 'FAIL','log':str(out/f'{label}.log'),'sha256':hashlib.sha256((out/f'{label}.log').read_bytes()).hexdigest()}
(out/f'{label}.json').write_text(json.dumps(meta,indent=2)+'\n')
sys.exit(code)
