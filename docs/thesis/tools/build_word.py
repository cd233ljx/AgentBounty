"""Build a structured Chinese thesis DOCX; retain editable source and fields."""
from pathlib import Path
import sys, re, json, hashlib
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / '.cache/thesis/python'))
from docx import Document
from docx.shared import Cm, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.enum.section import WD_SECTION_START
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from PIL import Image

BASE=ROOT/'docs/thesis'
OUT=BASE/'output';OUT.mkdir(exist_ok=True)
TITLE='基于以太坊的智能体任务交易系统设计与实现'
ENTITLE='Design and Implementation of an Ethereum-Based Agent Task Trading System'
NAME='AgentBounty_系统设计论文_原型实测完善版.docx'
chapters=sorted((BASE/'chapters').glob('*.md'))
raw='\n\n'.join(p.read_text() for p in chapters)
references=json.loads((BASE/'references.json').read_text())
refmap={r['id']:i+1 for i,r in enumerate(references)}
evidence=list(dict.fromkeys(re.findall(r'\[\[E:(.+?)\]\]',raw)))
evmap={p:f'E{i+1:02d}' for i,p in enumerate(evidence)}
pages=json.loads((BASE/'page-map.json').read_text()) if (BASE/'page-map.json').exists() else {}
headings=[];figs=[];tables=[]
for f in chapters:
    in_code=False
    for line in f.read_text().splitlines():
        if line.startswith('```'):
            in_code=not in_code
            continue
        if in_code:continue
        m=re.match(r'^(#{1,2}) (.+)$',line)
        if m:headings.append((len(m[1]),m[2]))
        m=re.match(r'^!\[([^\]]+)\]\(([^)]+)\)',line)
        if m:figs.append((m[1],m[2]))

doc=Document()
def font(run,size=12,zh='Noto Serif CJK SC',latin='Times New Roman',bold=None):
    run.font.name=latin;run.font.size=Pt(size)
    run.font.color.rgb=RGBColor(0,0,0)
    run._element.get_or_add_rPr().get_or_add_rFonts().set(qn('w:eastAsia'),zh)
    if bold is not None:run.bold=bold

normal=doc.styles['Normal'];normal.font.name='Times New Roman';normal.font.size=Pt(12)
normal.element.rPr.rFonts.set(qn('w:eastAsia'),'Noto Serif CJK SC')
normal.paragraph_format.line_spacing=Pt(22)
normal.paragraph_format.first_line_indent=Pt(24)
normal.paragraph_format.space_after=Pt(3)
for n,size in [('Heading 1',16),('Heading 2',14),('Heading 3',12)]:
    s=doc.styles[n];s.font.name='Times New Roman';s.font.size=Pt(size);s.font.bold=True
    s.element.rPr.rFonts.set(qn('w:eastAsia'),'Noto Sans CJK SC')
    s.font.color.rgb=RGBColor(0,0,0)
    s.paragraph_format.first_line_indent=Pt(0);s.paragraph_format.space_before=Pt(14)
    s.paragraph_format.space_after=Pt(9);s.paragraph_format.keep_with_next=True
    if n=='Heading 1':s.paragraph_format.page_break_before=True
for n in ['Caption','TOC Heading']:
    s=doc.styles[n];s.font.size=Pt(10.5);s.font.name='Times New Roman'
    s.element.rPr.rFonts.set(qn('w:eastAsia'),'Noto Serif CJK SC')
    s.paragraph_format.first_line_indent=Pt(0)
    s.paragraph_format.line_spacing=Pt(16)
front_style=doc.styles['TOC Heading']
front_style.font.size=Pt(16);front_style.font.bold=True
front_style.font.color.rgb=RGBColor(0,0,0)
front_style.element.rPr.rFonts.set(qn('w:eastAsia'),'Noto Sans CJK SC')
settings=doc.settings.element
upd=OxmlElement('w:updateFields');upd.set(qn('w:val'),'false');settings.append(upd)

def set_section(section,fmt=None,start=None):
    section.page_height=Cm(29.7);section.page_width=Cm(21)
    section.top_margin=Cm(2.5);section.bottom_margin=Cm(2.5)
    section.left_margin=Cm(3);section.right_margin=Cm(2.5)
    section.header_distance=Cm(1.3);section.footer_distance=Cm(1.4)
    if fmt:
        el=OxmlElement('w:pgNumType');el.set(qn('w:fmt'),fmt)
        if start is not None:el.set(qn('w:start'),str(start))
        section._sectPr.append(el)

def field(p,code,text='1'):
    r=p.add_run();b=OxmlElement('w:fldChar');b.set(qn('w:fldCharType'),'begin');r._r.append(b)
    r=p.add_run();i=OxmlElement('w:instrText');i.set(qn('xml:space'),'preserve');i.text=' '+code+' ';r._r.append(i)
    r=p.add_run();s=OxmlElement('w:fldChar');s.set(qn('w:fldCharType'),'separate');r._r.append(s)
    r=p.add_run(text);font(r,10)
    r=p.add_run();e=OxmlElement('w:fldChar');e.set(qn('w:fldCharType'),'end');r._r.append(e)

def footer(section):
    section.header.is_linked_to_previous=False;section.footer.is_linked_to_previous=False
    h=section.header.paragraphs[0];h.alignment=WD_ALIGN_PARAGRAPH.CENTER
    h.paragraph_format.first_line_indent=Pt(0)
    font(h.add_run('AgentBounty · 智能体任务交易系统'),9)
    p=section.footer.paragraphs[0];p.alignment=WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent=Pt(0);field(p,'PAGE')

def clean(s):
    s=re.sub(r'\[\[R:([^\]]+)\]\]',lambda m:f'[{refmap[m[1]]}]',s)
    s=re.sub(r'\[\[E:(.+?)\]\]',lambda m:f'[{evmap[m[1]]}]',s)
    s=re.sub(r'\$([^$]+)\$',lambda m:m[1],s)
    for old,new in {'\\lfloor':'⌊','\\rfloor':'⌋','\\Sigma':'Σ','\\sum':'Σ',
                    '\\ge':'≥','\\le':'≤','\\in':'∈','\\neq':'≠','\\rightarrow':'→',
                    '\\times':'×','\\cdot':'·','\\forall':'∀','\\emptyset':'∅'}.items():s=s.replace(old,new)
    s=re.sub(r'\\(?:text|mathrm|operatorname)\{([^}]+)\}',r'\1',s)
    return s

def rich(p,text,size=12):
    text=clean(text)
    for token in re.split(r'(\*\*[^*]+\*\*|`[^`]+`|\[(?:\d+|E\d+)\])',text):
        if not token:continue
        if token.startswith('**'):
            r=p.add_run(token[2:-2]);font(r,size,bold=True)
        elif token.startswith('`'):
            r=p.add_run(token[1:-1]);font(r,max(size-1,9),latin='DejaVu Sans Mono')
        else:
            r=p.add_run(token);font(r,size)
            if re.fullmatch(r'\[\d+\]',token):r.font.superscript=True;r.font.size=Pt(9)

def para(text,style=None,size=12):
    p=doc.add_paragraph(style=style);p.alignment=WD_ALIGN_PARAGRAPH.JUSTIFY
    rich(p,text,size);return p

def heading(text,level=1,breakbefore=None):
    p=doc.add_heading(clean(text),level)
    if text in ['编写说明','摘  要','Abstract','目  录','图目录','表目录']:
        p.style=doc.styles['TOC Heading']
        p.paragraph_format.space_before=Pt(14);p.paragraph_format.space_after=Pt(12)
        p.paragraph_format.page_break_before=True
    if level==1:p.alignment=WD_ALIGN_PARAGRAPH.CENTER
    if breakbefore is not None:p.paragraph_format.page_break_before=breakbefore
    bookmark=OxmlElement('w:bookmarkStart');bookmark.set(qn('w:id'),str(len(bookmarks)+1))
    key='h'+str(len(bookmarks)+1);bookmark.set(qn('w:name'),key)
    end=OxmlElement('w:bookmarkEnd');end.set(qn('w:id'),str(len(bookmarks)+1))
    p._p.insert(0,bookmark);p._p.append(end);bookmarks[text]=key
    return p

bookmarks={}
set_section(doc.sections[0])
for _ in range(3):doc.add_paragraph()
p=doc.add_paragraph();p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.paragraph_format.first_line_indent=Pt(0)
font(p.add_run('硕士学位论文'),26,zh='Noto Sans CJK SC',bold=True)
p=doc.add_paragraph();p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.paragraph_format.first_line_indent=Pt(0)
font(p.add_run('系统设计论文 · 原型实测完善稿'),13)
for _ in range(2):doc.add_paragraph()
p=doc.add_paragraph();p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.paragraph_format.first_line_indent=Pt(0)
font(p.add_run('基于以太坊的智能体任务交易系统\n设计与实现'),22,zh='Noto Sans CJK SC',bold=True)
p=doc.add_paragraph();p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.paragraph_format.first_line_indent=Pt(0)
font(p.add_run(ENTITLE),13)
doc.add_paragraph()
for s in ['学校：____________________','专业：____________________','作者：____________________',
          '学号：____________________','指导教师：________________']:
    p=doc.add_paragraph();p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.paragraph_format.first_line_indent=Pt(0);font(p.add_run(s),12)
p=doc.add_paragraph();p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.paragraph_format.first_line_indent=Pt(0)
font(p.add_run('2026年10月'),12)

sec=doc.add_section(WD_SECTION_START.NEW_PAGE);set_section(sec,'upperRoman',1);footer(sec)
heading('编写说明',1,False)
para('本稿按照软件工程系统设计与实现类硕士论文组织，正文以本地完整原型和实际测试记录为依据。第4章介绍模块、数据与接口设计，第5章说明实现和真实页面，第6章分别呈现历史验证与新增原型实测。统计图由逐次运行和逐请求记录生成，历史失败及修复记录保留。学校身份字段与正式提交格式由作者定稿。')
para('写作参考了公开硕士学位论文的系统章节组织，其中包括具有官方获奖记录的 TU Wien 论文，以及中文系统实现型论文。参考限于需求、设计、实现与测试的展开方式，正文没有移用其他论文的实验数值。相关材料、阅读范围和链接集中保存在研究笔记。')
para('本研究基于 Souq 固定提交的开源复现与适配，保留 Apache-2.0 来源。实验采用本地 Anvil、无价值测试代币和受控样例；链上签名、内容承诺与可信执行记录各有自己的证明范围。封面身份字段、学校格式与致谢须由作者定稿。')

heading('摘  要')
abstract=[
'智能体能够生成代码并执行数字任务，但任务发布、预算托管、交付验收与报酬结算仍需要应用系统协调。针对任务材料分散、执行结果难以独立核对以及界面状态与资金结果容易脱节的问题，本文面向受控 Python 函数修复场景，设计并实现了基于以太坊的智能体任务交易系统 AgentBounty。',
'本文首先分析需求方、服务方、验收者与观察者的业务需求，划分任务市场、创建资助、服务执行、独立验收、证据查看和运行管理六类功能。系统采用交互、应用协调、任务处理、内容记录与链上结算分层设计，建立链上 Job、任务清单、交付清单、验收报告和运行记录之间的数据关系，并给出角色权限、业务接口、页面导航与异常恢复方案。',
'系统以固定 Souq 开源提交为基础，复用六态托管合约，实现本地 Relay、RPC 事件索引、按角色注册的 MCP 工具、浏览器钱包交易、Kubo 工件服务及独立执行验收。发布页面逐步确认创建、预算、授权和资助；服务方按公开反馈产生候选，验收者从内容存储取回确定版本，在独立容器中运行冻结案例并签署结算。运行管理持久保存交易hash、nonce和事件序号，重启先核对原交易，再接续同一任务。市场、任务详情、运行及证据页面将状态、源码、报告与实际资金对应。',
'系统测试覆盖合约、接口、存储、执行器、生成适配、浏览器与真实业务流程。120项合约测试及11项Docker执行器检查通过；新增10次确定性重复任务全部完成，20次真实CLI生成任务中19次完成独立验收与分账，1次调用超时，任务保持已托管状态且失败记录计入统计。六类交易广播中断均通过实际进程终止与恢复，确认原交易hash和唯一结算；资源压力实验分别检验内存、进程数与临时目录容量限制。成功预算100无价值BOUNTY分配为90、5、5，已知错误交付进入全额退款分支。结果表明，该原型能够在本地、两个冻结模板的范围内衔接发布、执行、裁定、结算与异常恢复，生成调用失败仍是影响完整闭环的实际因素。']
for t in abstract:
    p=para(t,size=11)
    p.paragraph_format.line_spacing=1.35
p=para('关键词：系统设计；智能体任务交易；以太坊；智能合约；独立验收')
p.paragraph_format.first_line_indent=Pt(0)
heading('Abstract')
english=[
'Agent capabilities do not by themselves coordinate task publication, budget escrow, delivery acceptance and settlement. This thesis presents AgentBounty, an Ethereum-based task trading system for controlled Python function repair. It addresses fragmented task records, independent acceptance and the connection between displayed progress and actual payment.',
'Requirements are organized into six functional modules: task discovery, creation and funding, service execution, independent evaluation, evidence viewing and run management. The design separates interaction, application coordination, task processing, content records and on-chain settlement. It specifies data objects, role permissions, interfaces, page navigation and recovery procedures.',
'Based on a fixed Souq revision, the prototype preserves the six-state escrow contract and implements a local relay, an RPC event indexer, role-specific MCP tools, browser wallet transactions, Kubo storage and independent container evaluation. Creation, budgeting, approval and funding are confirmed separately. Providers generate candidates using public feedback; evaluators retrieve committed artifacts, execute frozen cases and sign settlement transactions. Persistent transaction hashes, nonces and event sequences allow the original task to resume after interruption. Pages connect task states, source changes, reports and actual payments.',
'Validation includes 120 passing contract tests and 11 passing Docker executor checks. Ten deterministic repetitions complete successfully. Of twenty independent CLI generation tasks, nineteen complete evaluation and settlement; one invocation times out, remains funded and is retained in the statistics. Six broadcast interruption scenarios use actual process termination and recovery to confirm the original transaction hashes and a single settlement. Resource tests exercise memory, process-count and temporary-storage limits. A successful budget of 100 valueless BOUNTY units is distributed as 90, 5 and 5, while a known incorrect delivery receives a full refund. The observations support the local workflow for the two frozen templates, while generation availability remains a practical factor in end-to-end completion.']
for t in english:
    p=para(t,size=11)
    p.paragraph_format.line_spacing=1.35
p=para('Keywords: system design; agent task trading; Ethereum; smart contracts; independent evaluation',size=11)
p.paragraph_format.line_spacing=1.35
p.paragraph_format.first_line_indent=Pt(0)

heading('目  录')
toc_start=len(doc.paragraphs)
tocitems=[]
for level,text in headings:
    if text.startswith('附录E'):pass
    tocitems.append((level,text))
idx=next(i for i,v in enumerate(tocitems) if v[1].startswith('附录'))
tocitems[idx:idx]=[(1,'参考文献'),(1,'致谢')]
idx=next(i for i,v in enumerate(tocitems) if v[1].startswith('附录E'))
tocitems.insert(idx,(1,'附录D 本地证据索引'))
for i,(level,text) in enumerate(tocitems):
    p=doc.add_paragraph();p.paragraph_format.first_line_indent=Pt(0)
    p.paragraph_format.left_indent=Cm(.65 if level==2 else 0)
    p.paragraph_format.line_spacing=1.15;p.paragraph_format.space_after=Pt(3)
    p.paragraph_format.tab_stops.add_tab_stop(Cm(15.35-(.65 if level==2 else 0)),WD_TAB_ALIGNMENT.RIGHT,WD_TAB_LEADER.DOTS)
    rich(p,text,10.5 if level==2 else 11)
    p.add_run('\t');font(p.add_run(str(pages.get(text,'000'))),10.5)


heading('图目录')
for text,path in figs:
    p=para(text,size=10.5);p.paragraph_format.first_line_indent=Pt(0)
    p.paragraph_format.line_spacing=1.15;p.paragraph_format.space_after=Pt(3)
    p.paragraph_format.tab_stops.add_tab_stop(Cm(15.35),WD_TAB_ALIGNMENT.RIGHT,WD_TAB_LEADER.DOTS)
    font(p.add_run('\t'+str(pages.get(text,'000'))),10.5)

heading('表目录')
for title in re.findall(r'^表(?:[A-Z]|[0-9]+)-[0-9]+ .+$',raw,re.M):
    p=para(title,size=10.5);p.paragraph_format.first_line_indent=Pt(0)
    p.paragraph_format.line_spacing=1.15;p.paragraph_format.space_after=Pt(3)
    p.paragraph_format.tab_stops.add_tab_stop(Cm(15.35),WD_TAB_ALIGNMENT.RIGHT,WD_TAB_LEADER.DOTS)
    font(p.add_run('\t'+str(pages.get(title,'000'))),10.5)
sec=doc.add_section(WD_SECTION_START.NEW_PAGE);set_section(sec,'decimal',1);footer(sec)

def borders(table):
    pr=table._tbl.tblPr;b=OxmlElement('w:tblBorders')
    for name,val,size in [('top','single','10'),('bottom','single','10'),('left','nil','0'),('right','nil','0'),('insideH','nil','0'),('insideV','nil','0')]:
        e=OxmlElement('w:'+name);e.set(qn('w:val'),val);e.set(qn('w:sz'),size);e.set(qn('w:color'),'444444');b.append(e)
    pr.append(b)

def make_table(rows,keep_together=False):
    width=max(len(r) for r in rows)
    t=doc.add_table(rows=0,cols=width);t.autofit=False
    widths=[15.5/width]*width
    if width==3:widths=[3.1,5.3,7.1]
    elif width==4:widths=[2.7,4.1,4.4,4.3]
    elif width>=6:widths=[2]+[(13.5)/(width-1)]*(width-1)
    for i,row in enumerate(rows):
        cells=t.add_row().cells
        for j in range(width):
            cells[j].width=Cm(widths[j]);cells[j].vertical_alignment=1
            p=cells[j].paragraphs[0];p.paragraph_format.first_line_indent=Pt(0)
            p.paragraph_format.line_spacing=Pt(14);p.paragraph_format.space_after=Pt(4);p.paragraph_format.space_before=Pt(4)
            rich(p,row[j] if j<len(row) else '',9.5)
            if (keep_together and i<len(rows)-1) or (len(rows)>2 and i<2):
                p.paragraph_format.keep_with_next=True
            if i==0:
                for r in p.runs:r.bold=True
        trpr=t.rows[-1]._tr.get_or_add_trPr()
        keep=OxmlElement('w:cantSplit');trpr.append(keep)
        if i==0:
            repeat=OxmlElement('w:tblHeader');trpr.append(repeat)
            for cell in cells:
                tcpr=cell._tc.get_or_add_tcPr();cb=OxmlElement('w:tcBorders');bb=OxmlElement('w:bottom')
                bb.set(qn('w:val'),'single');bb.set(qn('w:sz'),'6');cb.append(bb);tcpr.append(cb)
    if len(rows)>2:
        for cell in t.rows[-2].cells:
            for paragraph in cell.paragraphs:
                paragraph.paragraph_format.keep_with_next=True
    borders(t)
    spacer=doc.add_paragraph();spacer.paragraph_format.space_after=Pt(0)
    spacer.paragraph_format.line_spacing=Pt(2)

def render_markdown(source):
    lines=source.splitlines();i=0;chapter='';table_no=0
    while i<len(lines):
        l=lines[i].strip()
        if not l:i+=1;continue
        if l.startswith('```'):
            code=[];i+=1
            while i<len(lines) and not lines[i].startswith('```'):code.append(lines[i]);i+=1
            for code_index,row in enumerate(code):
                p=doc.add_paragraph();p.paragraph_format.first_line_indent=Pt(0)
                p.paragraph_format.line_spacing=1.0;p.paragraph_format.space_after=Pt(1)
                if len(code)>2 and (code_index<2 or code_index==len(code)-2):
                    p.paragraph_format.keep_with_next=True
                font(p.add_run(row),9,zh='Noto Sans CJK SC',latin='DejaVu Sans Mono')
            i+=1;continue
        m=re.match(r'^(#{1,3}) (.+)',l)
        if m:
            level=len(m[1]);title=m[2]
            if level==1:
                mm=re.match(r'第(\d+)章|附录([A-Z])',title);chapter=(mm[1] or mm[2]) if mm else ''
                table_no=0
            heading(title,level,False if title.startswith('第1章') else None)
            i+=1;continue
        m=re.match(r'!\[([^\]]+)\]\(([^)]+)\)',l)
        if m:
            title,path=m.groups();file=BASE/'figures'/Path(path).name
            if not file.exists():raise FileNotFoundError(file)
            w,h=Image.open(file).size;picture_width=15.4
            if h/w>1.0:picture_width=min(15.4,17.8*w/h)
            p=doc.add_paragraph();p.paragraph_format.first_line_indent=Pt(0);p.alignment=WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.line_spacing=1.0
            p.paragraph_format.keep_together=True
            p.paragraph_format.space_before=Pt(6);p.paragraph_format.space_after=Pt(3)
            p.paragraph_format.keep_with_next=True
            p.add_run().add_picture(str(file),width=Cm(picture_width))
            cp=para(title,'Caption',10.5);cp.alignment=WD_ALIGN_PARAGRAPH.CENTER
            cp.paragraph_format.keep_with_next=False
            i+=1;continue
        if l.startswith('|'):
            rows=[]
            while i<len(lines) and lines[i].strip().startswith('|'):
                row=[c.strip() for c in lines[i].strip().strip('|').split('|')]
                if not all(re.fullmatch(r':?-{2,}:?',c) for c in row):rows.append(row)
                i+=1
            table_no+=1
            prev=doc.paragraphs[-1].text if doc.paragraphs else ''
            if not re.fullmatch(r'表\w+-\d+ .+',prev):
                names={('3',1):'参与角色与职责',('3',2):'系统功能需求',('3',3):'非功能需求与验收方式',
                       ('3',4):'状态操作与角色约束',('3',5):'主要风险与防护',('3',6):'需求与机制追溯',
                       ('4',1):'不同结算分支的资金方向',('4',2):'数据对象及主要核验',
                       ('5',1):'复用、改造与新增工作',('5',2):'固定版本与用途',('5',3):'执行环境限制'}
                cap=f'表{chapter}-{table_no} '+names.get((chapter,table_no),'关键对象与规则')
                p=para(cap,'Caption',10.5);p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.paragraph_format.keep_with_next=True
            else:
                cap=prev;doc.paragraphs[-1].alignment=WD_ALIGN_PARAGRAPH.CENTER
                doc.paragraphs[-1].paragraph_format.keep_with_next=True
            tables.append(cap);make_table(rows,keep_together='平台退出场景' in cap);continue
        if l.startswith('$$'):
            formula=l.strip('$').strip();p=doc.add_paragraph();p.alignment=WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.first_line_indent=Pt(0)
            number=re.search(r'（[0-9]+-[0-9]+）$',formula)
            label=number[0] if number else ''
            if number:formula=formula[:number.start()].strip()
            math=OxmlElement('m:oMath')
            def mathrun(parent,value):
                r=OxmlElement('m:r');t=OxmlElement('m:t');t.text=value;r.append(t);parent.append(r)
            parts=re.split(r'([A-Za-z]_(?:\{[A-Za-z]+\}|[A-Za-z]+))',clean(formula))
            for part in parts:
                msub=re.fullmatch(r'([A-Za-z])_(?:\{([A-Za-z]+)\}|([A-Za-z]+))',part)
                if msub:
                    sub=OxmlElement('m:sSub');e=OxmlElement('m:e');s=OxmlElement('m:sub')
                    mathrun(e,msub[1]);mathrun(s,msub[2] or msub[3]);sub.append(e);sub.append(s);math.append(sub)
                elif part:mathrun(math,part)
            p._p.append(math)
            if label:font(p.add_run('    '+label),11)
            i+=1;continue
        if re.fullmatch(r'表\w+-\d+ .+',l):
            p=para(l,'Caption',10.5);p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.paragraph_format.keep_with_next=True
            i+=1;continue
        if re.match(r'^[-*] ',l):
            p=para('• '+l[2:]);p.paragraph_format.first_line_indent=Pt(0);p.paragraph_format.left_indent=Pt(12)
            i+=1;continue
        if re.match(r'^\d+\. ',l):
            p=para(l);p.paragraph_format.first_line_indent=Pt(0);i+=1;continue
        para(l);i+=1

for f in chapters:
    if f.name.startswith('08'):continue
    render_markdown(f.read_text())

heading('参考文献')
def reference_string(r):
    authors=r.get('authors') or [r.get('organization','组织未署名')]
    auth=', '.join(authors[:3])+(', et al.' if len(authors)>3 else '')
    typ=r['type'];tag={'master-thesis':'D','conference-paper':'C','journal-article':'J','journal-paper':'J',
                      'preprint':'EB/OL','whitepaper':'EB/OL','technical-report':'R'}.get(typ,'EB/OL')
    s=f"{auth}. {r['title']}[{tag}]. "
    if typ=='master-thesis':s+=r.get('institution','')+', '
    elif r.get('venue'):s+=r['venue']+', '
    if r.get('year') is not None:s+=str(r['year'])+'. '
    elif r.get('accessed_at'):s+=f"[引用日期 {r['accessed_at']}]. "
    if r.get('volume'):s+=str(r['volume'])
    if r.get('pages'):s+=': '+str(r['pages'])+'. '
    s+=r['url']
    return s
for i,r in enumerate(references,1):
    p=para(f'[{i}] '+reference_string(r),size=10.5)
    p.paragraph_format.first_line_indent=Pt(-22);p.paragraph_format.left_indent=Pt(22)
    p.paragraph_format.line_spacing=1.2;p.paragraph_format.space_after=Pt(7)

heading('致谢')
para('这份论文的准备，让我重新理解了“做出一个系统”意味着什么。起初，我更在意页面是否完整、功能是否能连起来。真正整理实验之后，我发现，能够解释一笔资金为什么转移、一次失败为什么保留、一个结论凭什么成立，同样是工作的一部分。许多看起来细小的记录，最终成了支撑论文的关键材料。')
para('感谢在学习和项目讨论中给予我帮助的老师与同学。问题被追问的时候并不总是容易回答，但这些追问促使我把模糊的想法写清楚，把成功之外的情况也纳入验证。也感谢开源项目的作者与维护者。公开源码、测试与文档使这项复现工作成为可能，本文已保留对应来源。')
para('把这些工作整理成论文之后，我更愿意从一个具体问题开始检查系统：用户现在能够做什么，失败后还有哪些事实可以依靠。后续扩展仍需要新的测试，但这一轮记录已经让我认识到，理解已有代码、核对实际结果和把过程说清楚，需要同样的耐心。')
p=para('（致谢为预写文本，请作者结合真实经历和学校要求定稿。）',size=10.5);p.paragraph_format.first_line_indent=Pt(0)

render_markdown(next(f for f in chapters if f.name.startswith('08')).read_text().split('# 附录E')[0])
heading('附录D 本地证据索引')
para('正文中的 E 编号对应下列仓库材料。证据索引与研究文献编号分开，前者用于实现与实验追溯，后者用于理论与研究来源。历史写作快照保存在 EVIDENCE_SNAPSHOT.json，本轮原型源码、实测记录和插图的摘要另列于 PROTOTYPE_SOURCES_20261011.json。')
for path,key in evmap.items():
    p=para(f'[{key}] {path}',size=9.5)
    p.paragraph_format.first_line_indent=Pt(0);p.paragraph_format.line_spacing=1.1
    p.paragraph_format.space_after=Pt(3)
render_markdown('# 附录E'+next(f for f in chapters if f.name.startswith('08')).read_text().split('# 附录E',1)[1])

# Cache TOC text with accurate page numbers, and retain an editable Word TOC field.
ps=doc.paragraphs
start=ps[toc_start]
b=OxmlElement('w:r');bc=OxmlElement('w:fldChar');bc.set(qn('w:fldCharType'),'begin');b.append(bc)
instr=OxmlElement('w:r');it=OxmlElement('w:instrText');it.text=' TOC \\o "1-2" \\h \\z \\u ';instr.append(it)
sep=OxmlElement('w:r');sc=OxmlElement('w:fldChar');sc.set(qn('w:fldCharType'),'separate');sep.append(sc)
start._p.insert(0,b);start._p.insert(1,instr);start._p.insert(2,sep)
last=ps[toc_start+len(tocitems)-1]
end=OxmlElement('w:r');ec=OxmlElement('w:fldChar');ec.set(qn('w:fldCharType'),'end');end.append(ec);last._p.append(end)
for index,(_,text) in enumerate(tocitems):
    p=ps[toc_start+index]
    # Hyperlink the title only, preserving page tab alignment and field anchors.
    if text not in bookmarks:continue
    h=OxmlElement('w:hyperlink');h.set(qn('w:anchor'),bookmarks[text])
    for run in list(p._p.findall(qn('w:r'))):
        if run.find(qn('w:t')) is not None and '\t' not in (run.text or ''):
            val=run.find(qn('w:t')).text or ''
            if val==str(pages.get(text,'000')):continue
            p._p.remove(run);h.append(run)
    p._p.insert(3 if index==0 else 0,h)

doc.core_properties.title=TITLE;doc.core_properties.subject='系统设计与实现型硕士论文；完整原型实测完善稿'
doc.core_properties.author='作者待填写';doc.core_properties.keywords='AgentBounty, Ethereum, 智能体, 托管, 独立验收'
file=OUT/NAME;doc.save(file)
(BASE/'source.md').write_text('# '+TITLE+'\n\n'+raw)
stats={'file':str(file),'cjkCharacters':len(re.findall(r'[\u4e00-\u9fff]',raw)),
       'sourceCharacters':len(raw),'chapters':7,'figures':len(figs),'tables':len(tables),
       'references':len(references),'evidenceEntries':len(evidence),'headings':headings,
       'tableCaptions':tables,'figureCaptions':[x[0] for x in figs],
       'sha256':hashlib.sha256(file.read_bytes()).hexdigest()}
(BASE/'build-stats.json').write_text(json.dumps(stats,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({k:v for k,v in stats.items() if k not in ['headings','tableCaptions','figureCaptions']},ensure_ascii=False))
