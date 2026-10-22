"""Verify layout, field caches, source provenance, and generate review sheets."""
from pathlib import Path
import sys,json,re,hashlib,zipfile
ROOT=Path(__file__).resolve().parents[4]
sys.path.insert(0,str(ROOT/'.cache/thesis/python'))
import fitz
from PIL import Image,ImageDraw,ImageFont
from docx import Document

BASE=ROOT/'docs/thesis/course-design';OUT=ROOT/'docs/thesis/output';REVIEW=BASE/'review'
NAME='AgentBounty_课程设计论文_规范重写版'
pdf=fitz.open(OUT/(NAME+'.pdf'));word=Document(OUT/(NAME+'.docx'))
stats=json.loads((BASE/'build-stats.json').read_text());data=json.loads((BASE/'data.json').read_text())
def norm(s):return re.sub(r'\s+','',s)
texts=[p.get_text() for p in pdf]
main=next(i for i,t in enumerate(texts) if norm('第1章 绪论') in [norm(l) for l in t.splitlines()])
targets=[t for _,t in stats['headings']]+stats['figureCaptions']+stats['tableCaptions']
locations={};page_map={};missing=[]
for title in targets:
    found=[i for i in range(main,len(pdf)) if norm(title) in [norm(l) for l in texts[i].splitlines()]]
    if found:locations[title]=found[0]+1;page_map[title]=found[0]-main+1
    else:missing.append(title)
(BASE/'page-map.json').write_text(json.dumps(page_map,ensure_ascii=False,indent=2)+'\n')
toc_mismatches=[]
for p in word.paragraphs:
    if '\t' in p.text:
        title,cached=p.text.rsplit('\t',1)
        if title in page_map and cached!=str(page_map[title]):toc_mismatches.append({'title':title,'cached':cached,'actual':page_map[title]})
images=[];overflows=[];low_content=[];bottoms=[];bad_footers=[];orphan_headings=[]
for i,page in enumerate(pdf):
    blocks=page.get_text('dict')['blocks'];body=[]
    for b in blocks:
        rect=fitz.Rect(b['bbox'])
        if b.get('type')==1:images.append({'page':i+1,'bbox':list(rect)})
        if rect.x0<18 or rect.x1>page.rect.width-18 or rect.y0<12 or rect.y1>page.rect.height-12:overflows.append({'page':i+1,'bbox':list(rect)})
        if rect.y0>65 and rect.y1<785:body.append(rect)
    if body:
        bottoms.append({'page':i+1,'bottom':max(b.y1 for b in body),'elements':len(body)})
    if i>=main:
        if len(norm(texts[i]))<85 and not any(im['page']==i+1 for im in images):low_content.append(i+1)
        footer=[l[4].strip() for l in page.get_text('blocks') if l[1]>780 and l[6]==0]
        if str(i-main+1) not in footer:bad_footers.append({'page':i+1,'expected':i-main+1,'actual':footer})
        for h in [t for _,t in stats['headings']]:
            hits=page.search_for(h)
            if hits and hits[-1].y0>720:orphan_headings.append({'page':i+1,'heading':h})
separated=[]
for title,img in zip(stats['figureCaptions'],images):
    if locations.get(title)!=img['page']:separated.append({'figure':title,'imagePage':img['page'],'captionPage':locations.get(title)})
table_split_checks=[]
for title,tab in zip(stats['tableCaptions'],word.tables):
    page=locations[title]-1
    for row in tab.rows:
        for cell in row.cells:
            if norm(cell.text) and norm(cell.text) not in norm(texts[page]):
                table_split_checks.append({'table':title,'page':page+1,'cell':cell.text})
source_errors=[]
for path,expected in data['sources'].items():
    p=ROOT/path
    if not p.exists() or hashlib.sha256(p.read_bytes()).hexdigest()!=expected:source_errors.append(path)
source='\n'.join(p.read_text() for p in (BASE/'chapters').glob('*.md'))
unintroduced=[title for key in ['figureCaptions','tableCaptions'] for title in stats[key] if len(re.findall(re.escape(title.split()[0])+r'(?!\d)',source))<2]
numbering_errors=[]
for key in ['figureCaptions','tableCaptions']:
    ids=[re.match(r'[图表](\d+)-(\d+)',x).groups() for x in stats[key]]
    for c in dict.fromkeys(c for c,n in ids):
        numbers=[int(n) for ch,n in ids if ch==c]
        if numbers!=list(range(1,len(numbers)+1)):numbering_errors.append([key,c,numbers])
forbidden=re.findall(r'NOT_RUN|待实测|预写稿|本轮|作者需|不得宣称|用户授权|冻结快照|硕士学位论文',source)
with zipfile.ZipFile(OUT/(NAME+'.docx')) as z:
    archive_error=z.testzip();xml=z.read('word/document.xml').decode();media=[n for n in z.namelist() if n.startswith('word/media/')]
assert len(images)==len(stats['figureCaptions']),(len(images),len(stats['figureCaptions']))
report={'status':'PASS' if not(missing or toc_mismatches or overflows or separated or table_split_checks or source_errors or forbidden or archive_error or bad_footers or orphan_headings or low_content or unintroduced or numbering_errors) else 'REVIEW',
 'pdfPages':len(pdf),'mainFirstPhysicalPage':main+1,'mainPages':len(pdf)-main,'cjkCharacters':stats['cjkCharacters'],
 'figures':len(images),'tables':len(word.tables),'references':len(stats['references']),'missingCaptionsOrHeadings':missing,'tocMismatches':toc_mismatches,'outOfPage':overflows,
 'separatedFigureCaptions':separated,'tableCellPlacementIssues':table_split_checks,'unintroducedFiguresOrTables':unintroduced,'numberingErrors':numbering_errors,'sourceHashErrors':source_errors,'unwantedPhrases':forbidden,'badFooters':bad_footers,'orphanHeadings':orphan_headings,'sparsePages':low_content,
 'locations':locations,'pageBottoms':bottoms,'docxSha256':hashlib.sha256((OUT/(NAME+'.docx')).read_bytes()).hexdigest(),'pdfSha256':hashlib.sha256((OUT/(NAME+'.pdf')).read_bytes()).hexdigest()}
(REVIEW/'quality-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
for start in range(0,len(pdf),9):
    sheet=Image.new('RGB',(1050,1515),'#dddddd');draw=ImageDraw.Draw(sheet)
    for j in range(start,min(start+9,len(pdf))):
        pix=pdf[j].get_pixmap(matrix=fitz.Matrix(.55,.55),alpha=False);im=Image.frombytes('RGB',(pix.width,pix.height),pix.samples);im.thumbnail((330,467))
        k=j-start;x=(k%3)*350+10;y=(k//3)*505+28;sheet.paste(im,(x,y));draw.text((x,y-20),f'PAGE {j+1}',fill='black')
    sheet.save(REVIEW/f'pages-{start+1:02d}-{min(start+9,len(pdf)):02d}.jpg',quality=90)
print(json.dumps({k:v for k,v in report.items() if k not in ['locations','pageBottoms']},ensure_ascii=False,indent=2))
