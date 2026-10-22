"""Build the course-design submission with consistent styles and editable fields."""
from pathlib import Path
import sys,re,json,math
ROOT=Path(__file__).resolve().parents[4]
sys.path.insert(0,str(ROOT/'.cache/thesis/python'))
from docx import Document
from docx.shared import Cm,Pt,RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH,WD_BREAK,WD_TAB_ALIGNMENT,WD_TAB_LEADER
from docx.enum.section import WD_SECTION_START
from docx.enum.table import WD_TABLE_ALIGNMENT,WD_CELL_VERTICAL_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from PIL import Image

BASE=ROOT/'docs/thesis/course-design';OUT=ROOT/'docs/thesis/output'
NAME='AgentBounty_课程设计论文_规范重写版'
TITLE='基于以太坊的智能体任务交易系统设计与实现'
EN='Design and Implementation of an Ethereum-Based Agent Task Trading System'
FONT='宋体';HEADING='黑体';LATIN='Times New Roman'
chapters=sorted((BASE/'chapters').glob('*.md'))
source='\n\n'.join(p.read_text() for p in chapters)
refids=list(dict.fromkeys(re.findall(r'\[\[R:([^]]+)\]\]',source)))
refs={r['id']:r for r in json.loads((BASE/'references.json').read_text())}
assert not set(refids)-refs.keys()
refmap={k:i+1 for i,k in enumerate(refids)}
headings=[(len(m[1]),m[2]) for m in re.finditer(r'^(#{1,2}) (.+)$',source,re.M)]+[(1,'参考文献')]
bookmarks={title:f'Section_{i}' for i,(_,title) in enumerate(headings)}
pages=json.loads((BASE/'page-map.json').read_text()) if (BASE/'page-map.json').exists() else {}
doc=Document();figures=[];tables=[]

def font(r,size=12,zh=FONT,bold=False):
    r.font.name=LATIN;r.font.size=Pt(size);r.bold=bold;r.font.color.rgb=RGBColor(0,0,0)
    rf=r._r.get_or_add_rPr().get_or_add_rFonts();rf.set(qn('w:eastAsia'),zh)
    lang=OxmlElement('w:lang');lang.set(qn('w:val'),'en-US');lang.set(qn('w:eastAsia'),'zh-CN');r._r.get_or_add_rPr().append(lang)
    return r

normal=doc.styles['Normal'];normal.font.name=LATIN;normal.font.size=Pt(12)
normal.element.rPr.rFonts.set(qn('w:eastAsia'),FONT)
pf=normal.paragraph_format;pf.first_line_indent=Pt(24);pf.line_spacing=Pt(22);pf.space_after=Pt(0);pf.widow_control=True
for name,size in [('Heading 1',16),('Heading 2',14),('Heading 3',12)]:
    st=doc.styles[name];st.font.name=LATIN;st.font.size=Pt(size);st.font.bold=True;st.font.color.rgb=RGBColor(0,0,0)
    st.element.rPr.rFonts.set(qn('w:eastAsia'),HEADING)
    p=st.paragraph_format;p.first_line_indent=Pt(0);p.line_spacing=Pt(24);p.keep_with_next=True;p.space_before=Pt(12 if name!='Heading 1' else 0);p.space_after=Pt(6 if name!='Heading 1' else 16)
    if name=='Heading 1':p.page_break_before=True;p.alignment=WD_ALIGN_PARAGRAPH.CENTER
for name in ['Caption','TOC Heading']:
    st=doc.styles[name];st.font.name=LATIN;st.font.color.rgb=RGBColor(0,0,0);st.element.rPr.rFonts.set(qn('w:eastAsia'),HEADING)
    st.paragraph_format.first_line_indent=Pt(0)
for name in ['TOC 1','TOC 2']:
    if name not in doc.styles:doc.styles.add_style(name,1)
    st=doc.styles[name];st.font.name=LATIN;st.font.size=Pt(10.5);st.element.get_or_add_rPr().get_or_add_rFonts().set(qn('w:eastAsia'),FONT)
    st.paragraph_format.line_spacing=Pt(22);st.paragraph_format.first_line_indent=Pt(0);st.paragraph_format.space_after=Pt(0)
    st.paragraph_format.keep_with_next=False
settings=doc.settings.element
update=OxmlElement('w:updateFields');update.set(qn('w:val'),'false');settings.append(update)
compat=settings.find(qn('w:compat'))
if compat is not None:
    x=OxmlElement('w:compatSetting');x.set(qn('w:name'),'compatibilityMode');x.set(qn('w:uri'),'http://schemas.microsoft.com/office/word');x.set(qn('w:val'),'15');compat.append(x)

def section(sec,number=None):
    sec.page_height=Cm(29.7);sec.page_width=Cm(21);sec.top_margin=Cm(2.5);sec.bottom_margin=Cm(2.5)
    sec.left_margin=Cm(2.5);sec.right_margin=Cm(2);sec.header_distance=Cm(1.3);sec.footer_distance=Cm(1.3)
    sec.header.is_linked_to_previous=False;sec.footer.is_linked_to_previous=False
    if number:
        n=OxmlElement('w:pgNumType');n.set(qn('w:fmt'),number);n.set(qn('w:start'),'1');sec._sectPr.append(n)
        p=sec.footer.paragraphs[0];p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.paragraph_format.first_line_indent=Pt(0);p.paragraph_format.line_spacing=Pt(14)
        field(p,'PAGE','1',10.5)
    return sec

def field(p,code,cached='1',size=10.5):
    begin=OxmlElement('w:fldChar');begin.set(qn('w:fldCharType'),'begin');p.add_run()._r.append(begin)
    ins=OxmlElement('w:instrText');ins.set(qn('xml:space'),'preserve');ins.text=' '+code+' ';p.add_run()._r.append(ins)
    sep=OxmlElement('w:fldChar');sep.set(qn('w:fldCharType'),'separate');p.add_run()._r.append(sep)
    font(p.add_run(str(cached)),size)
    end=OxmlElement('w:fldChar');end.set(qn('w:fldCharType'),'end');p.add_run()._r.append(end)

def bookmark(p,title):
    if title not in bookmarks:return
    bid=str(list(bookmarks).index(title)+1)
    b=OxmlElement('w:bookmarkStart');b.set(qn('w:id'),bid);b.set(qn('w:name'),bookmarks[title]);p._p.insert(0,b)
    e=OxmlElement('w:bookmarkEnd');e.set(qn('w:id'),bid);p._p.append(e)

def write_text(p,s,size=12,zh=FONT,bold=False):
    for part in re.split(r'(\[\[R:[^]]+\]\])',s):
        m=re.fullmatch(r'\[\[R:([^]]+)\]\]',part)
        if m:
            r=font(p.add_run(f'[{refmap[m[1]]}]'),size*.75,zh,bold);r.font.superscript=True
        elif part:font(p.add_run(part),size,zh,bold)

def text(s,size=12,indent=True,align=WD_ALIGN_PARAGRAPH.JUSTIFY):
    p=doc.add_paragraph();p.alignment=align
    if not indent:p.paragraph_format.first_line_indent=Pt(0)
    write_text(p,s,size);return p

def heading(s,level=1,first=False):
    p=doc.add_paragraph(s,style=f'Heading {level}')
    if first:p.paragraph_format.page_break_before=False
    bookmark(p,s);return p

def front_title(s):
    p=doc.add_paragraph();p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.paragraph_format.first_line_indent=Pt(0)
    p.paragraph_format.space_after=Pt(24);p.paragraph_format.keep_with_next=True
    font(p.add_run(s),16,HEADING,True);return p

def caption(s,before=False):
    p=doc.add_paragraph(style='Caption');p.alignment=WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.line_spacing=Pt(16);p.paragraph_format.space_before=Pt(6);p.paragraph_format.space_after=Pt(6)
    p.paragraph_format.keep_with_next=before;font(p.add_run(s),10.5,HEADING,False);return p

section(doc.sections[0])
p=doc.add_paragraph();p.paragraph_format.space_before=Cm(1.7);p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.paragraph_format.first_line_indent=Pt(0)
font(p.add_run('课程设计论文'),24,HEADING,True)
p=doc.add_paragraph();p.paragraph_format.space_before=Cm(1.9);p.paragraph_format.space_after=Cm(2);p.paragraph_format.line_spacing=Pt(34);p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.paragraph_format.first_line_indent=Pt(0)
font(p.add_run('基于以太坊的智能体任务交易系统\n设计与实现'),20,HEADING,True)
for label in ['课程名称','专业班级','学生姓名','学　　号','指导教师']:
    p=doc.add_paragraph();p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.paragraph_format.first_line_indent=Pt(0);p.paragraph_format.line_spacing=Pt(32)
    font(p.add_run(label+'：'),14);font(p.add_run('_______________________'),14)
p=doc.add_paragraph();p.paragraph_format.space_before=Cm(1.4);p.paragraph_format.first_line_indent=Pt(0);p.alignment=WD_ALIGN_PARAGRAPH.CENTER;font(p.add_run('2026年10月'),14)

section(doc.add_section(WD_SECTION_START.NEW_PAGE),'upperRoman')
front_title('摘　要')
abstract='针对智能体编程任务中交付要求、代码版本与付款结果难以对应的问题，设计并实现基于以太坊的任务交易系统 AgentBounty。系统在开源 Souq 托管合约基础上，采用链上管理角色与预算、链下保存工件并执行测试的结构，支持自定义题目、公开自测、浏览器提交、独立验收及自动结算。题目准备时固定测试与策略，提交时固定候选代码，并通过内容承诺连接任务、交付物和验收报告；运行记录与交易核对机制支持中断后的继续处理。'
text(abstract)
text('本地测试验证了成功分账、隐藏测试失败退款、权限限制和候选版本保持等流程。三项自定义任务均得到预期终态与资金结果，交易中断恢复和资源约束检查符合设计要求。系统形成了能够运行和查看结果的课程设计原型，为智能体任务的交付与结算提供了具体实现。')
p=text('关键词：以太坊；智能体；任务交易；独立验收；系统设计',indent=False);p.paragraph_format.space_before=Pt(22)
doc.add_page_break();front_title('Abstract')
p=text(EN,indent=False,align=WD_ALIGN_PARAGRAPH.CENTER);p.paragraph_format.space_after=Pt(22)
text('This project designs and implements AgentBounty, an Ethereum-based system that connects programming-task requirements, delivered code, and payment results. Built on the open-source Souq escrow contract, the system manages roles and budgets on chain while storing artifacts and executing tests off chain. It supports custom task authoring, public self-tests, browser-wallet submission, independent evaluation, and automatic settlement. Test cases and execution policies are fixed during task preparation, and candidate code is frozen before submission. Content commitments link tasks, deliveries, and evaluation reports, while persistent execution records and transaction checks support recovery after interruptions.')
text('Local tests cover successful payment, refunds after hidden-test failure, access control, and candidate-version consistency. Three custom-task scenarios reached the expected terminal states and fund distributions. Transaction-recovery and resource-limit checks also behaved as designed. The resulting course-design prototype provides a runnable workflow for agent-assisted task delivery and settlement.')
p=text('Keywords: Ethereum; intelligent agent; task trading; independent evaluation; system design',indent=False);p.paragraph_format.space_before=Pt(22)

doc.add_page_break();front_title('目　录')
for idx,(level,title) in enumerate(headings):
    p=doc.add_paragraph(style=f'TOC {level}');p.paragraph_format.left_indent=Cm(.45 if level==2 else 0)
    p.paragraph_format.tab_stops.add_tab_stop(Cm(16.35),WD_TAB_ALIGNMENT.RIGHT,WD_TAB_LEADER.DOTS)
    if idx==0:
        b=OxmlElement('w:fldChar');b.set(qn('w:fldCharType'),'begin');p.add_run()._r.append(b)
        x=OxmlElement('w:instrText');x.set(qn('xml:space'),'preserve');x.text=' TOC \\o "1-2" \\h \\z ';p.add_run()._r.append(x)
        sep=OxmlElement('w:fldChar');sep.set(qn('w:fldCharType'),'separate');p.add_run()._r.append(sep)
    font(p.add_run(title),10.5,HEADING if level==1 else FONT,level==1);font(p.add_run('\t'),10.5)
    field(p,f'PAGEREF {bookmarks[title]} \\h',pages.get(title,'1'))
    if idx==len(headings)-1:
        e=OxmlElement('w:fldChar');e.set(qn('w:fldCharType'),'end');p.add_run()._r.append(e)

sec=section(doc.add_section(WD_SECTION_START.NEW_PAGE),'decimal')
p=sec.header.paragraphs[0];p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.paragraph_format.first_line_indent=Pt(0);p.paragraph_format.line_spacing=Pt(14)
font(p.add_run(TITLE),9)
border=OxmlElement('w:pBdr');bt=OxmlElement('w:bottom');bt.set(qn('w:val'),'single');bt.set(qn('w:sz'),'4');bt.set(qn('w:space'),'5');border.append(bt);p._p.get_or_add_pPr().append(border)

def table(lines,title):
    rows=[[x.strip() for x in l.strip().strip('|').split('|')] for l in lines]
    rows=[r for r in rows if not all(re.fullmatch(r'[- :]+',c) for c in r)]
    assert all(len(r)==len(rows[0]) for r in rows),title
    cols=len(rows[0]);t=doc.add_table(rows=0,cols=cols);t.alignment=WD_TABLE_ALIGNMENT.CENTER;t.autofit=False
    # Give narrative cells adequate width and keep numeric columns compact.
    weights=[]
    for j in range(cols):
        lengths=[sum(1 if ord(c)>127 else .55 for c in r[j]) for r in rows]
        weights.append(max(5,min(22,max(lengths))))
    widths=[16.5*w/sum(weights) for w in weights]
    if title.startswith('表6-8'):widths=[4.5,2.2,2.6,3.6,3.6]
    if title.startswith('表6-4'):widths=[1.4,2.4,2.4,3.1,7.2]
    for j,col in enumerate(t.columns):col.width=Cm(widths[j])
    pr=t._tbl.tblPr
    borders=OxmlElement('w:tblBorders')
    for edge in ['top','bottom','left','right','insideH','insideV']:
        x=OxmlElement('w:'+edge);x.set(qn('w:val'),'single' if edge in ['top','bottom'] else 'nil');x.set(qn('w:sz'),'10' if edge in ['top','bottom'] else '0');x.set(qn('w:color'),'000000');borders.append(x)
    pr.append(borders)
    for i,row in enumerate(rows):
        cells=t.add_row().cells
        trPr=t.rows[-1]._tr.get_or_add_trPr();trPr.append(OxmlElement('w:cantSplit'))
        if i==0:
            repeat=OxmlElement('w:tblHeader');repeat.set(qn('w:val'),'true');trPr.append(repeat)
        for j,c in enumerate(cells):
            c.width=Cm(widths[j]);c.vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.CENTER
            cp=c._tc.get_or_add_tcPr();m=OxmlElement('w:tcMar')
            for side,val in [('top','55'),('bottom','55'),('left','70'),('right','70')]:
                el=OxmlElement('w:'+side);el.set(qn('w:w'),val);el.set(qn('w:type'),'dxa');m.append(el)
            cp.append(m)
            if i==0:
                cb=OxmlElement('w:tcBorders');e=OxmlElement('w:bottom');e.set(qn('w:val'),'single');e.set(qn('w:sz'),'6');cb.append(e);cp.append(cb)
            p=c.paragraphs[0];p.paragraph_format.first_line_indent=Pt(0);p.paragraph_format.line_spacing=Pt(16)
            p.paragraph_format.keep_with_next=i<len(rows)-1;p.paragraph_format.space_after=Pt(0)
            p.alignment=WD_ALIGN_PARAGRAPH.CENTER if i==0 or re.fullmatch(r'[0-9./ ]+',row[j]) else WD_ALIGN_PARAGRAPH.LEFT
            write_text(p,row[j],10.5,HEADING if i==0 else FONT,i==0)
    p=doc.add_paragraph();p.paragraph_format.line_spacing=Pt(4);p.paragraph_format.space_after=Pt(2);p.paragraph_format.first_line_indent=Pt(0)
    tables.append(title)

first=True
for chapter in chapters:
    lines=chapter.read_text().splitlines();i=0;pending_table=None
    while i<len(lines):
        line=lines[i].strip();i+=1
        if not line:continue
        m=re.match(r'^(#{1,3}) (.+)$',line)
        if m:heading(m[2],len(m[1]),first);first=False;continue
        m=re.match(r'^!\[([^]]+)\]\(([^)]+)\)$',line)
        if m:
            path=BASE/m[2];w,h=Image.open(path).size
            width=min(16.5,14.2*w/h)
            p=doc.add_paragraph();p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.paragraph_format.first_line_indent=Pt(0)
            p.paragraph_format.keep_with_next=True;p.paragraph_format.space_before=Pt(6);p.paragraph_format.space_after=Pt(0);p.paragraph_format.line_spacing=1
            p.add_run().add_picture(str(path),width=Cm(width));caption(m[1]);figures.append(m[1]);continue
        if re.match(r'^表\d+-\d+ ',line):pending_table=line;caption(line,True);continue
        if line.startswith('|'):
            block=[line]
            while i<len(lines) and lines[i].strip().startswith('|'):block.append(lines[i]);i+=1
            assert pending_table;table(block,pending_table);pending_table=None;continue
        text(line)

heading('参考文献')
author_map={'ethereum':'BUTERIN V','crowdsourcing':'LI M, WENG J, YANG A, et al.','sweagent':'YANG J, JIMENEZ C E, WETTIG A, et al.','swebench':'JIMENEZ C E, YANG J, WETTIG A, et al.','erc20':'VOGELSTELLER F, BUTERIN V','ipfs':'BENET J','eip1193':'VOGELSTELLER F, GHODS R, MAIA V, et al.'}
for key in refids:
    r=refs[key];authors=author_map.get(key,', '.join(r['authors'][:3]));year=str(r.get('year') or '')
    if key=='crowdsourcing':entry=f'{authors} {r["title"]}[J]. IEEE Transactions on Parallel and Distributed Systems, 2019, 30(6): 1251-1266. DOI: 10.1109/TPDS.2018.2881735.'
    elif key in ['sweagent','swebench']:
        venue='Advances in Neural Information Processing Systems 37' if key=='sweagent' else 'The Twelfth International Conference on Learning Representations'
        entry=f'{authors} {r["title"]}[C/OL]//{venue}. {year}[{r["accessed_at"]}]. {r["url"]}.'
    else:
        title=r['title']
        if key=='souq':title='Souq: source code (version 6bf174a1fc45564ddc39551cb9225dd8abba0b81)'
        kind='CP/OL' if key=='souq' else 'EB/OL'
        entry=f'{authors}. {title}[{kind}]. '+(year if year else '')+f'[{r["accessed_at"]}]. {r["url"]}.'
    p=doc.add_paragraph();p.paragraph_format.first_line_indent=Pt(-21);p.paragraph_format.left_indent=Pt(21);p.paragraph_format.line_spacing=Pt(17);p.paragraph_format.space_after=Pt(3);p.paragraph_format.keep_together=True
    font(p.add_run(f'[{refmap[key]}] '+entry),10.5)

doc.core_properties.title=TITLE;doc.core_properties.subject='课程设计论文';doc.core_properties.author='';doc.core_properties.keywords='以太坊, 智能体, 任务交易, 系统设计';doc.core_properties.comments=''
OUT.mkdir(exist_ok=True);doc.save(OUT/(NAME+'.docx'))
stats={'title':TITLE,'output':str(OUT/(NAME+'.docx')),'headings':headings,'figureCaptions':figures,'tableCaptions':tables,'references':refids,'cjkCharacters':len(re.findall(r'[\u4e00-\u9fff]',source))}
(BASE/'build-stats.json').write_text(json.dumps(stats,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'file':NAME+'.docx','cjkCharacters':stats['cjkCharacters'],'figures':len(figures),'tables':len(tables),'references':len(refids)},ensure_ascii=False))
