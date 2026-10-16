"""Read PDF/DOCX output, compute cached page labels, and validate the package."""
from pathlib import Path
import sys,re,json,hashlib,zipfile
ROOT=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(ROOT/'.cache/thesis/python'))
import fitz
from docx import Document

BASE=ROOT/'docs/thesis';OUT=BASE/'output'
pdf=fitz.open(OUT/'AgentBounty_系统设计论文_原型实测完善版.pdf')
docx=OUT/'AgentBounty_系统设计论文_原型实测完善版.docx'
word=Document(docx)
stats=json.loads((BASE/'build-stats.json').read_text())
def norm(s):return re.sub(r'\s+','',s)
texts=[p.get_text()for p in pdf]
starts=[i for i,t in enumerate(texts)if norm('第1章 绪论')in [norm(l)for l in t.splitlines()]]
assert starts,'No actual chapter 1 heading in rendered PDF'
main=starts[-1]
targets=[title for level,title in stats['headings']]+['参考文献','致谢','附录D 本地证据索引']+stats['tableCaptions']+stats['figureCaptions']
page_map={};locations={};missing=[]
for title in targets:
    found=[]
    for i in range(main,len(pdf)):
        if norm(title)in [norm(l)for l in texts[i].splitlines()]:found.append(i)
    if found:page_map[title]=found[0]-main+1;locations[title]=found[0]+1
    else:missing.append(title)
(BASE/'page-map.json').write_text(json.dumps(page_map,ensure_ascii=False,indent=2)+'\n')
toc_mismatches=[]
for p in word.paragraphs:
    if '\t' not in p.text:continue
    title,cached=p.text.rsplit('\t',1)
    if title in page_map and cached.isdigit() and int(cached)!=page_map[title]:
        toc_mismatches.append({'entry':title,'cached':int(cached),'actual':page_map[title]})
refs=json.loads((BASE/'references.json').read_text())
sources='\n'.join(p.read_text()for p in (BASE/'chapters').glob('*.md'))
used=set(re.findall(r'\[\[R:([^]]+)\]\]',sources));refids={r['id']for r in refs}
localrefs=set(re.findall(r'\[\[E:(.+?)\]\]',sources))
paths_missing=[s for s in localrefs if not (ROOT/s).exists()]
image_refs=re.findall(r'!\[[^]]+\]\(([^)]+)\)',sources)
fig_missing=[p for p in image_refs if not (BASE/'figures'/Path(p).name).exists()]
overflow=[];image_overflow=[];image_placements=[]
for i,p in enumerate(pdf):
    for block in p.get_text('dict')['blocks']:
        if 'lines' not in block:continue
        x0,y0,x1,y1=block['bbox']
        if x0<20 or x1>p.rect.width-20 or y0<15 or y1>p.rect.height-15:
            overflow.append({'page':i+1,'bbox':list(block['bbox'])})
    for block in p.get_text('dict')['blocks']:
        if block.get('type')!=1:continue
        x0,y0,x1,y1=block['bbox']
        image_placements.append({'page':i+1,'bbox':list(block['bbox'])})
        if x0<20 or x1>p.rect.width-20 or y0<55 or y1>p.rect.height-55:
            image_overflow.append({'page':i+1,'bbox':list(block['bbox'])})
with zipfile.ZipFile(docx)as z:
    xml=z.read('word/document.xml').decode()
    media=[n for n in z.namelist()if n.startswith('word/media/')]
    archive_error=z.testzip()
figure_caption_separation=[]
if len(image_placements)==len(stats['figureCaptions']):
    for caption,placement in zip(stats['figureCaptions'],image_placements):
        if locations.get(caption)!=placement['page']:
            figure_caption_separation.append({'caption':caption,'imagePage':placement['page'],'captionPage':locations.get(caption)})
else:
    figure_caption_separation.append({'expectedFigures':len(stats['figureCaptions']),'renderedImages':len(image_placements)})
pending_toc=bool(re.search(r'\t000', '\n'.join(p.text for p in word.paragraphs)))
report={'status':'PASS' if not(missing or paths_missing or fig_missing or overflow or image_overflow or toc_mismatches or archive_error or figure_caption_separation or (used-refids) or pending_toc)else'FAIL',
        'pdfPages':len(pdf),'mainFirstPhysicalPage':main+1,'mainPages':len(pdf)-main,
        'cjkCharactersInChapterSources':stats['cjkCharacters'],'chapters':7,
        'figuresInDocx':len(media),'tablesInDocx':len(word.tables),'bibliography':len(refs),
        'unusedReferences':sorted(refids-used),'unknownReferences':sorted(used-refids),
        'missingHeadingsOrCaptions':missing,'missingLocalSources':paths_missing,
        'missingFigureFiles':fig_missing,'textOutsidePageBounds':overflow,
        'imagesOutsidePageBounds':image_overflow,'imagesInRenderedPdf':len(image_placements),
        'figureCaptionsSeparatedFromImages':figure_caption_separation,
        'tocPageMismatches':toc_mismatches,
        'cachedTocPending':pending_toc,
        'tocFieldPresent':'TOC 'in xml,'nativeMathObjects':xml.count('<m:oMath>'),
        'docxZipError':archive_error,'headingAndCaptionPages':locations,
        'docxSha256':hashlib.sha256(docx.read_bytes()).hexdigest(),
        'pdfSha256':hashlib.sha256((OUT/'AgentBounty_系统设计论文_原型实测完善版.pdf').read_bytes()).hexdigest()}
(BASE/'quality-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({k:v for k,v in report.items()if k!='headingAndCaptionPages'},ensure_ascii=False))
if report['status']!='PASS':raise SystemExit(1)
