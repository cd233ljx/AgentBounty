"""Generate monochrome, print-sized engineering figures and measured charts."""
from pathlib import Path
import sys, json
ROOT=Path(__file__).resolve().parents[4]
sys.path.insert(0,str(ROOT/'.cache/thesis/python'))
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib import font_manager
from fontTools.ttLib import TTFont
from matplotlib.patches import Rectangle, Polygon, FancyArrowPatch, Ellipse

BASE=ROOT/'docs/thesis/course-design'
OUT=BASE/'figures'
fontdir=ROOT/'.cache/thesis/course-fonts';fontdir.mkdir(parents=True,exist_ok=True)
fontpath=fontdir/'NotoSansCJKSC.otf'
if not fontpath.exists():
    font=TTFont('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',fontNumber=2)
    font.save(fontpath)
font_manager.fontManager.addfont(str(fontpath))
plt.rcParams.update({'font.family':'Noto Sans CJK SC','font.size':10,'axes.unicode_minus':False,'svg.fonttype':'none','pdf.fonttype':42})

def canvas(height=9):
    fig=plt.figure(figsize=(16.5/2.54,height/2.54))
    ax=fig.add_axes([0,0,1,1]);ax.set_xlim(0,16.5);ax.set_ylim(0,height);ax.axis('off')
    return fig,ax

def box(ax,x,y,w,h,label,fill='white',size=10,lw=.9):
    ax.add_patch(Rectangle((x,y),w,h,facecolor=fill,edgecolor='#222222',linewidth=lw))
    ax.text(x+w/2,y+h/2,label,ha='center',va='center',fontsize=size,linespacing=1.5)

def arrow(ax,points,label=None,pos=None,style='-',size=9):
    for a,b in zip(points[:-2],points[1:-1]):ax.plot([a[0],b[0]],[a[1],b[1]],color='#222222',lw=.85,ls=style)
    ax.add_patch(FancyArrowPatch(points[-2],points[-1],arrowstyle='-|>',mutation_scale=9,color='#222222',lw=.85,linestyle=style,shrinkA=0,shrinkB=0))
    if label:
        p=pos or ((points[0][0]+points[-1][0])/2,(points[0][1]+points[-1][1])/2)
        ax.text(*p,label,ha='center',va='center',fontsize=size,bbox={'facecolor':'white','edgecolor':'none','pad':1})

def diamond(ax,x,y,w,h,label):
    ax.add_patch(Polygon([(x+w/2,y+h),(x+w,y+h/2),(x+w/2,y),(x,y+h/2)],facecolor='white',edgecolor='#222222',lw=.9))
    ax.text(x+w/2,y+h/2,label,ha='center',va='center',fontsize=9.5)

def save(fig,name):
    fig.savefig(OUT/(name+'.png'),dpi=240,facecolor='white')
    fig.savefig(OUT/(name+'.svg'),facecolor='white')
    plt.close(fig)

# Business flow. Rows keep ownership explicit without a crowded swimlane grid.
f,a=canvas(8.8)
for x,label in [(1,'需求方'),(6.4,'服务方'),(11.8,'验收者')]:a.text(x+1.8,8.35,label,ha='center',fontsize=11)
box(a,1,6.5,3.6,1,'填写并固定题目')
box(a,1,4.4,3.6,1,'创建任务、托管预算')
box(a,6.4,4.4,3.6,1,'编写代码、公开自测')
box(a,6.4,2.3,3.6,1,'固定交付、钱包提交')
box(a,11.8,2.3,3.6,1,'独立运行隐藏测试')
box(a,10.5,.3,2.6,1,'通过：分账')
box(a,13.5,.3,2.6,1,'失败：退款')
arrow(a,[(2.8,6.5),(2.8,5.4)]);arrow(a,[(4.6,4.9),(6.4,4.9)])
arrow(a,[(8.2,4.4),(8.2,3.3)]);arrow(a,[(10,2.8),(11.8,2.8)])
arrow(a,[(12.7,2.3),(12.7,1.8),(11.8,1.8),(11.8,1.3)])
arrow(a,[(14.5,2.3),(14.5,1.8),(14.8,1.8),(14.8,1.3)])
save(f,'fig3-1-flow')

f,a=canvas(5.8)
box(a,5.4,4.5,5.7,.9,'智能体任务交易系统',fill='#f1f1f1',size=11)
names=[('任务发布','题目编辑\n测试固定\n预算托管'),('执行交付','工作区准备\n公开自测\n钱包提交'),('独立验收','承诺核验\n隐藏测试\n分账退款'),('查询展示','任务列表\n代码与结果\n交易凭据'),('工件管理','内容存储\n版本核验\n报告关联'),('运行恢复','阶段保存\n交易确认\n故障重试')]
a.plot([1.5,15.0],[4.0,4.0],color='#222',lw=.85)
a.plot([8.25,8.25],[4.0,4.5],color='#222',lw=.85)
for i,(title,body) in enumerate(names):
    x=.3+i*2.7
    box(a,x,.5,2.4,2.3,body,size=9.2);box(a,x,2.8,2.4,.7,title,fill='#f1f1f1',size=9.5)
    arrow(a,[(x+1.2,4.0),(x+1.2,3.5)])
save(f,'fig3-2-functions')

f,a=canvas(11.5)
rows=[(8.9,'交互层',['网页工作台','浏览器钱包','命令行 / MCP']),
      (6.35,'业务层',['API 与角色认证','题目准备 / Relay','事件索引']),
      (3.8,'执行层',['运行控制器','候选执行器','自动验收服务']),
      (1.25,'数据层',['Anvil 与合约','Kubo 公开工件','运行记录 / 隐藏测试'])]
for y,title,names in rows:
    a.add_patch(Rectangle((.25,y-.2),16,1.95,facecolor='none',edgecolor='#999',lw=.7))
    a.text(1.05,y+.75,title,ha='center',va='center',fontsize=10)
    for i,name in enumerate(names):box(a,2.0+i*4.75,y+.2,4.25,1.15,name,fill='#f7f7f7',size=10)
for top,bottom in [(8.7,8.1),(6.15,5.55),(3.6,3.0)]:arrow(a,[(8.25,top),(8.25,bottom)])
# Direct wallet route, deliberately outside the layer boxes.
a.text(8.25,.42,'钱包交易直接访问 Anvil；层间箭头表示主要调用方向。',ha='center',fontsize=9)
save(f,'fig4-1-architecture')

f,a=canvas(9.4)
box(a,.4,6.7,4.3,1.5,'浏览器\n网页与钱包',fill='#f3f3f3')
a.add_patch(Rectangle((5.5,.5),10.6,8.45,facecolor='none',edgecolor='#555',lw=.85,linestyle='--'))
a.text(10.8,8.6,'本地开发主机',ha='center',fontsize=10)
box(a,6.1,6.8,4.1,1.05,'网页服务 / API')
box(a,11.4,6.8,4.1,1.05,'运行与验收进程')
box(a,6.1,4.2,4.1,1.05,'Anvil 与托管合约')
box(a,11.4,4.2,4.1,1.05,'Docker 测试容器')
box(a,6.1,1.6,4.1,1.05,'Kubo 工件存储')
box(a,11.4,1.6,4.1,1.05,'本地持久化记录')
arrow(a,[(4.7,7.45),(6.1,7.45)],'HTTP',(5.4,7.95))
arrow(a,[(2.55,6.7),(2.55,4.72),(6.1,4.72)],'钱包 RPC',(3.0,5.7))
arrow(a,[(10.2,7.32),(11.4,7.32)])
arrow(a,[(8.15,6.8),(8.15,5.25)]);arrow(a,[(13.45,6.8),(13.45,5.25)])
arrow(a,[(6.8,6.8),(6.8,5.8),(5.8,5.8),(5.8,2.12),(6.1,2.12)])
arrow(a,[(14.85,6.8),(15.85,6.8),(15.85,2.12),(15.5,2.12)])
save(f,'fig4-2-deployment')

f,a=canvas(9)
for x,y,t,b in [(.5,6.1,'链上任务 Job','角色 · 预算 · 状态'),(6.1,6.1,'任务清单','题目 · 输入引用 · 策略'),(11.7,6.1,'验收策略','测试哈希 · 资源限制'),(.5,1.5,'运行记录 Run','任务范围 · 阶段'),(6.1,1.5,'交付清单','固定候选 · 工件引用'),(11.7,1.5,'验收报告','判定 · 用例摘要')]:
    box(a,x,y,4.3,2.0,b,size=9.5);box(a,x,y+2,4.3,.65,t,fill='#f0f0f0',size=10)
arrow(a,[(4.8,7.0),(6.1,7.0)],'1 : 1',(5.45,7.5));arrow(a,[(10.4,7),(11.7,7)],'1 : 1',(11.05,7.5))
arrow(a,[(2.65,6.1),(2.65,4.15)],'1 : N',(3.3,5.15))
arrow(a,[(4.8,2.5),(6.1,2.5)],'1 : 0..1',(5.45,3.15),size=8.5)
arrow(a,[(10.4,2.5),(11.7,2.5)],'1 : 0..1',(11.05,3.15),size=8.5)
arrow(a,[(13.85,6.1),(13.85,4.15)],'验收依据',(14.7,5.15))
save(f,'fig4-3-data')

f,a=canvas(9.5)
a.set_ylim(0,12.0)
for x,y,l in [(6.7,10.2,'Open'),(6.7,7.1,'Funded'),(6.7,4,'Submitted'),(6.7,.9,'Completed'),(.6,4,'Rejected'),(12.8,4,'Expired')]:box(a,x,y,3.1,1.1,l,fill='#f8f8f8',size=11)
arrow(a,[(8.25,10.2),(8.25,8.2)],'fund',(8.95,9.2))
arrow(a,[(8.25,7.1),(8.25,5.1)],'submit',(9,6.1))
arrow(a,[(8.25,4),(8.25,2)],'complete',(9.2,3))
arrow(a,[(6.7,10.75),(.25,10.75),(.25,4.55),(.6,4.55)],'reject',(2.6,10.75))
arrow(a,[(6.7,7.65),(2.15,7.65),(2.15,5.1)],'reject',(4.4,7.65))
arrow(a,[(6.7,4.55),(3.7,4.55)],'reject',(5.2,4.95))
arrow(a,[(9.8,7.65),(14.35,7.65),(14.35,5.1)],'到期退款',(12.2,7.65))
arrow(a,[(9.8,4.55),(12.8,4.55)],'到期退款',(11.3,4.95))
save(f,'fig4-4-states')

f,a=canvas(8.2)
box(a,5.45,6.7,5.6,1,'题目与测试输入')
box(a,5.45,4.6,5.6,1,'结构校验、生成任务版本')
box(a,.6,2.2,4.6,1.35,'初始代码、公开测试\n写入 Kubo')
box(a,6.0,2.2,4.6,1.35,'隐藏测试\n保存在验收端')
box(a,11.4,2.2,4.6,1.35,'资源与测试哈希\n形成固定策略')
box(a,5.45,.2,5.6,1,'生成公开清单与链上承诺')
arrow(a,[(8.25,6.7),(8.25,5.6)])
for x in [2.9,8.3,13.7]:arrow(a,[(8.25,4.6),(8.25,4.05),(x,4.05),(x,3.55)])
arrow(a,[(2.9,2.2),(2.9,.7),(5.45,.7)]);arrow(a,[(13.7,2.2),(13.7,.7),(11.05,.7)])
save(f,'fig5-1-freeze')

f,a=canvas(12.8)
xs=[1.9,6.05,10.25,14.5]
for x,t in zip(xs,['服务方网页 / 钱包','API 与工件服务','本地链','验收服务']):
    box(a,x-1.7,11.3,3.4,1,t,size=9.5,fill='#f4f4f4');a.plot([x,x],[.6,11.3],color='#777',lw=.7,ls='--')
steps=[(0,1,10.5,'① 签名请求固定当前候选'),(1,0,9.2,'② 返回固定交付承诺'),(0,2,7.9,'③ 钱包发送 submit'),(3,2,6.6,'④ 查询规范提交'),(3,1,5.3,'⑤ 取回交付物与任务策略'),(3,3,4.0,'运行隐藏测试'),(3,2,2.7,'⑥ complete / reject'),(0,1,1.4,'⑦ 查询报告与资金结果')]
for u,v,y,label in steps:
    if u==v:
        a.text(xs[u]-1.55,y,label,ha='right',va='center',fontsize=9.5)
        arrow(a,[(xs[u],y+.25),(xs[u]+.85,y+.25),(xs[u]+.85,y-.25),(xs[u],y-.25)])
    else:
        arrow(a,[(xs[u],y),(xs[v],y)])
        a.text((xs[u]+xs[v])/2,y+.35,label,ha='center',fontsize=9.2)
save(f,'fig5-2-sequence')

f,a=canvas(11.6)
box(a,5.2,9.9,6.1,1,'锁定运行、核对链上提交')
box(a,5.2,7.8,6.1,1,'验证交付物与任务策略')
box(a,5.2,5.7,6.1,1,'独立容器运行隐藏测试')
diamond(a,6.0,3.7,4.5,1.25,'执行可判定？')
box(a,.4,3.8,3.5,1.1,'保留预算、延迟重试',size=9)
box(a,5.2,1.8,6.1,1,'保存通过或失败报告')
box(a,5.2,.1,6.1,1,'发送结算并核对回执')
for y1,y2 in [(9.9,8.8),(7.8,6.7),(5.7,4.95),(1.8,1.1)]:arrow(a,[(8.25,y1),(8.25,y2)])
arrow(a,[(6,4.32),(3.9,4.32)],'否',(4.9,4.75));arrow(a,[(8.25,3.7),(8.25,2.8)],'是',(8.7,3.3))
save(f,'fig5-3-evaluation')

f,a=canvas(8.9)
box(a,5.4,7.4,5.7,1,'载入原运行与交易记录')
box(a,5.4,5.4,5.7,1,'核对任务范围和链上状态')
box(a,.5,2.9,4.7,1.3,'交易已成功\n补齐原回执')
box(a,5.9,2.9,4.7,1.3,'交易尚未确认\n继续核对原交易')
box(a,11.3,2.9,4.7,1.3,'尚未发送\n重新检查操作条件')
box(a,5.4,.4,5.7,1,'满足条件后进入下一阶段')
arrow(a,[(8.25,7.4),(8.25,6.4)])
for x in [2.85,8.25,13.65]:arrow(a,[(8.25,5.4),(8.25,4.8),(x,4.8),(x,4.2)])
arrow(a,[(2.85,2.9),(2.85,.9),(5.4,.9)]);arrow(a,[(13.65,2.9),(13.65,.9),(11.1,.9)])
arrow(a,[(8.25,2.9),(8.25,1.4)],'确认后',(9,2.2))
save(f,'fig5-4-recovery')

data=json.loads((BASE/'data.json').read_text())
f,ax=plt.subplots(figsize=(6.5,3.5));vals=[x['gas']/1000 for x in data['tasks'][2]['gas']]
labels=['创建任务','设置预算','代币授权','存入托管','提交交付','完成分账']
ax.barh(labels[::-1],vals[::-1],color='#d6d6d6',edgecolor='#333',height=.62,lw=.8)
for i,v in enumerate(vals[::-1]):ax.text(v+2,i,f'{v:.2f}',va='center',fontsize=9.5)
ax.set_xlabel('Gas 使用量 / 千');ax.set_xlim(0,177);ax.spines[['top','right']].set_visible(False);ax.xaxis.grid(True,color='#ddd',linewidth=.5);ax.set_axisbelow(True)
f.tight_layout(pad=1.1);save(f,'fig6-1-gas')

f,ax=plt.subplots(figsize=(6.5,3.8));import numpy as np
rs=data['performance']['results'];x=np.arange(4);w=.32
for i,(name,c) in enumerate([('并发 1','#eeeeee'),('并发 5','#888888')]):
    vs=[rs[j*2+i]['p95Ms'] for j in range(4)];bars=ax.bar(x+(i-.5)*w,vs,w,label=name,color=c,edgecolor='#222',lw=.7)
    for b,v in zip(bars,vs):ax.text(b.get_x()+b.get_width()/2,v+15,f'{v:.1f}',ha='center',fontsize=8.5)
ax.set_xticks(x,['任务列表','任务详情','证据汇总','运行记录']);ax.set_ylabel('P95 响应时间 / ms');ax.set_ylim(0,1250)
ax.axhline(1000,lw=.7,ls='--',color='#555');ax.text(-.5,1025,'1 s 观察基准',fontsize=8.5)
ax.legend(frameon=False,loc='upper left',ncol=2,fontsize=9);ax.spines[['top','right']].set_visible(False);ax.yaxis.grid(True,color='#ddd',linewidth=.5);ax.set_axisbelow(True)
f.tight_layout(pad=1.1);save(f,'fig6-2-latency')
print('Generated 12 design diagrams and measured charts; 3 source screenshots retained.')
