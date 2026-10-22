from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import Request, urlopen
import re, json, hashlib, time, base64
root=Path.cwd()
fontdir=root/'frontend/public/fonts/google'
fontdir.mkdir(parents=True,exist_ok=True)
url='https://fonts.googleapis.com/css2?family=Google+Sans:opsz,wght@17..18,400..700&family=Google+Sans+Code:wght@400..700&family=Noto+Sans+SC:wght@400..700&display=swap'
ua='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
css=urlopen(Request(url,headers={'User-Agent':ua}),timeout=40).read().decode()
# Ship the complete CJK unicode ranges; browsers fetch only the shards they need.
faces=re.findall(r'(?:/\* ([^*]+) \*/\s*)?(@font-face\s*\{[^}]+\})',css)
records=[]
localcss=['/* Google Fonts WOFF2, self hosted. Sources and SIL OFL licenses: public/fonts/google/. */']
for subset,face in faces:
    family=re.search(r"font-family: '([^']+)'",face)[1]
    remote=re.search(r'url\((https://fonts.gstatic.com/[^)]+)\)',face)[1]
    slug=family.lower().replace(' ','-')
    name=f'{slug}-{len(records):03d}.woff2'
    localcss.append(f'/* {family}: {subset.strip() or "CJK unicode shard"} */\n'+face.replace(remote,f'/fonts/google/{name}'))
    records.append({'family':family,'subset':subset.strip(),'file':name,'source':remote})
def download(record):
    target=fontdir/record['file']
    for attempt in range(3):
        try:
            raw=target.read_bytes() if target.exists() else urlopen(record['source'],timeout=30).read()
            assert raw[:4]==b'wOF2', record['file']
            target.write_bytes(raw)
            return {**record,'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()}
        except Exception:
            if attempt==2: raise
            time.sleep(1)
with ThreadPoolExecutor(max_workers=8) as pool:
    results=list(pool.map(download,records))
for slug in ('googlesans','notosanssc','googlesanscode'):
    req=Request(f'https://api.github.com/repos/google/fonts/contents/ofl/{slug}/OFL.txt',headers={'User-Agent':'AgentBounty-local-design'})
    item=json.load(urlopen(req,timeout=30))
    (fontdir/f'{slug}-OFL.txt').write_bytes(base64.b64decode(item['content']))
(root/'frontend/src/fonts/google-fonts.css').write_text('\n\n'.join(localcss)+'\n')
(fontdir/'sources.json').write_text(json.dumps({'cssSource':url,'retrievedAt':'2026-10-20','files':results},indent=2)+'\n')
print(json.dumps({'faces':len(results),'bytes':sum(x['bytes'] for x in results),'latin':[x['file'] for x in results if x['subset']=='latin']},indent=2))
