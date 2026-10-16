"""Generate reproducible, print-ready thesis figures from explicit data."""
from pathlib import Path
import sys, json, shutil
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / '.cache/thesis/python'))
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib import font_manager
from matplotlib.patches import Rectangle, FancyArrowPatch, Ellipse
import numpy as np

BASE = ROOT / 'docs/thesis'
OUT = BASE / 'figures'
OUT.mkdir(exist_ok=True)
font_manager.fontManager.addfont('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc')
plt.rcParams.update({'font.family': 'Noto Sans CJK JP', 'font.size': 10,
                     'axes.unicode_minus': False, 'savefig.facecolor': 'white'})
C = ['#36596d', '#7d938b', '#af9570', '#6e7084', '#b8bdc1', '#d2d4d5']
catalog = []

def canvas(h=4.3):
    fig, ax = plt.subplots(figsize=(8.3, h))
    ax.set_xlim(0, 100); ax.set_ylim(0, 60); ax.axis('off')
    return fig, ax

def box(ax, x, y, w, h, label, dashed=False, fill='#f5f7f8', size=10):
    ax.add_patch(Rectangle((x, y), w, h, linewidth=1, edgecolor='#414950',
                           facecolor=fill, linestyle='--' if dashed else '-'))
    ax.text(x+w/2, y+h/2, label, ha='center', va='center', fontsize=size, linespacing=1.55)
    return (x+w/2, y+h/2)

def arrow(ax, a, b, label='', dashed=False, bend=0, size=8.5):
    ax.add_patch(FancyArrowPatch(a, b, arrowstyle='-|>', mutation_scale=11,
                  linewidth=1, color='#52616c', linestyle='--' if dashed else '-',
                  connectionstyle=f'arc3,rad={bend}'))
    if label:
        ax.text((a[0]+b[0])/2, (a[1]+b[1])/2+1.7, label, fontsize=size,
                ha='center', va='center', bbox={'facecolor':'white','edgecolor':'none','pad':1.2})

def save(fig, name, desc, source='作者依据系统设计绘制'):
    fig.savefig(OUT / name, dpi=280, bbox_inches='tight', pad_inches=.16)
    plt.close(fig)
    catalog.append({'file':name, 'description':desc, 'source':source})

fig, ax = canvas(5)
steps=[('问题提出','资金、交付与评价分离'),('需求建模','角色、状态与不变量'),
       ('机制设计','内容承诺与独立验收'),('系统实现','本地适配与工具集成'),
       ('实验验证','回执、余额与错误注入')]
for i,(title,sub) in enumerate(steps):
    y=49-i*10
    box(ax,24,y,52,8,title+'  /  '+sub)
    if i<4:arrow(ax,(50,y),(50,y-2))
ax.text(50,2,'研究结论由对应证据支持；扩展指标单独测量',ha='center',fontsize=10)
save(fig,'fig1-1-route.png','研究问题与技术路线')

fig,ax=canvas(4.8)
box(ax,29,6,45,49,'',fill='white')
ax.text(51.5,52,'任务交易系统',ha='center',fontsize=11)
roles=[(1,43,'需求方'),(1,23,'服务方'),(82,34,'验收者'),(82,12,'观察者')]
for x,y,t in roles:box(ax,x,y,17,7,t,fill='white')
cases=[(46,'发布 / 定价 / 资助'),(35,'执行 / 提交交付'),(24,'核验 / 裁定 / 结算'),(13,'状态 / 工件 / 余额查询')]
for y,t in cases:
    ax.add_patch(Ellipse((51.5,y),36,8,fill=False,edgecolor='#52616c'))
    ax.text(51.5,y,t,ha='center',va='center',fontsize=10)
arrow(ax,(18,46.5),(33,46));arrow(ax,(18,26.5),(33,35));arrow(ax,(82,37.5),(70,24))
arrow(ax,(82,15.5),(70,13));arrow(ax,(18,46.5),(33,13),dashed=True,bend=.25)
ax.text(51.5,2,'权限由合约调用者地址约束，查询不授予裁定权限',ha='center',fontsize=9)
save(fig,'fig3-1-usecases.png','参与者与主要业务用例')

fig,ax=canvas(5.2)
ax.set_ylim(0,66)
box(ax,2,32,28,23,'可信控制与签名区域\nProvider：公开材料\nEvaluator：期望输出',fill='#f2f5f6')
box(ax,38,32,27,23,'不可信候选区域\n逐案例新容器\n源码 + 单个输入',fill='#fbf7f2')
box(ax,73,32,25,23,'链上资金区域\n六态托管合约\n权限与余额',fill='#f2f5f6')
box(ax,14,6,28,13,'内容存储\nCID / 原始字节 / 副本')
box(ax,61,6,28,13,'Web / Relay 投影\n解释与通知')
arrow(ax,(30,44),(38,44),'受控输入')
arrow(ax,(38,36),(30,36),'实际输出')
arrow(ax,(24,55),(80,55),'可信签名器授权裁定',bend=-.20)
arrow(ax,(75,32),(28,32),'回执与状态返回可信区域',bend=.13)
arrow(ax,(21,32),(27,19),'校验后取回')
arrow(ax,(85,32),(75,19),'直接 RPC 核对')
ax.text(50,1,'候选区域不持有私钥、Docker socket、期望输出或完整验收包',ha='center',fontsize=9)
save(fig,'fig3-2-trust.png','信任边界及主要数据流')

fig,ax=canvas(5.8)
labels=[(48,'交互层'),(35,'协调层'),(21,'执行层'),(5,'事实与内容层')]
for y,t in labels: ax.text(1,y+5,t,fontsize=9,rotation=90,ha='center',va='center')
box(ax,7,47,39,10,'中文 Web / 浏览器钱包');box(ax,54,47,39,10,'独立 CLI / MCP')
box(ax,7,33,39,10,'Relay / RPC 索引 / 状态投影');box(ax,54,33,39,10,'部署配置 / 恢复票据 / 运行管理')
box(ax,7,19,25,10,'Provider 控制器\nLLM / 公开测试');box(ax,37,19,25,10,'受控执行器\n无网络候选容器');box(ax,67,19,26,10,'Evaluator\n冻结规则 / 签名器')
box(ax,7,3,39,11,'Anvil / EVM 托管\n状态、承诺、资金与回执');box(ax,54,3,39,11,'Kubo 与参与方副本\n任务、交付、报告原始字节')
for x in [26,74]:arrow(ax,(x,47),(x,43));arrow(ax,(x,33),(x,29))
arrow(ax,(32,24),(37,24));arrow(ax,(67,24),(62,24))
arrow(ax,(19,19),(26,14));arrow(ax,(80,19),(74,14));arrow(ax,(80,19),(45,14),bend=.08)
save(fig,'fig4-1-architecture.png','系统目标总体架构')

fig,ax=canvas(5.1)
for x,y,w,t in [(3,39,23,'Open\n待资助'),(37,39,23,'Funded\n已托管'),(73,39,24,'Submitted\n待验收'),
                 (3,8,23,'Rejected\n拒绝终局'),(37,8,23,'Expired\n到期退款'),(73,8,24,'Completed\n完成终局')]:
    box(ax,x,y,w,11,t,fill='#f4f6f7' if y==39 else '#eceff0')
arrow(ax,(26,44.5),(37,44.5),'Client: fund*')
arrow(ax,(60,44.5),(73,44.5),'Provider: submit*')
arrow(ax,(85,39),(85,19),'Evaluator: complete\nt < expiredAt',size=8)
arrow(ax,(49,39),(49,19),'任意地址: claimRefund\nt ≥ expiredAt',size=8)
arrow(ax,(73,39),(59,19),dashed=True)
arrow(ax,(14.5,39),(14.5,19),'Client: reject\n未资助',size=8)
arrow(ax,(37,39),(26,19),'Evaluator: reject',size=8)
arrow(ax,(75,39),(26,19),bend=.12,dashed=True)
ax.text(50,57,'创建任务 → Open；终局禁止再次提交、支付或退款',ha='center',fontsize=10)
ax.text(50,1,'* 原合约 fund / submit 无到期检查；应用层限制不能替代合约规则',ha='center',fontsize=9)
save(fig,'fig4-2-state.png','合约六态、权限及到期条件')

fig,ax=canvas(6.8)
xs=[4,22,40,58,76,94]; names=['Client','Token','Escrow','Provider','Evaluator','Kubo']
for x,name in zip(xs,names):
    ax.text(x,58,name,ha='center',fontsize=10)
    ax.plot([x,x],[4,55],color='#c4c9cc',lw=.8,ls='--')
msgs=[(0,5,'保存任务清单'),(0,2,'create / setBudget'),(0,1,'approve（确认）'),
      (0,2,'fund（确认）'),(3,2,'读取 Funded 与角色'),
      (3,3,'生成候选 / 公开测试'),(3,5,'保存交付，取回校验'),
      (3,2,'submit（确认）'),(4,2,'核对 Submitted / 权限'),(4,5,'取回任务与交付'),
      (4,4,'独立私有案例验收'),(4,5,'保存报告，取回校验'),
      (4,2,'complete(reason) / reject'),(0,2,'核对回执、输入与历史余额')]
for i,(a,b,t) in enumerate(msgs):
    y=53-i*3.4
    if a==b:
        ax.add_patch(Rectangle((xs[a]-2,y-.9),4,1.8,color='#8096a1'))
        ax.text(xs[a]+3,y,t,va='center',fontsize=8.2)
    else:
        arrow(ax,(xs[a],y),(xs[b],y))
        ax.text((xs[a]+xs[b])/2,y+.8,t,ha='center',fontsize=8.2)
save(fig,'fig4-3-sequence.png','创建、执行、验收与结算时序')

fig,ax=canvas(4.3)
box(ax,4,38,26,13,'原始文件字节 B\n只序列化一次')
box(ax,39,38,27,13,'内容摘要\nkeccak256(B)')
box(ax,39,10,27,13,'CIDv1 / raw\n底层摘要 SHA-256')
box(ax,74,10,23,13,'链上 CID 承诺\nkeccak256(UTF8(CID))',size=8.6)
arrow(ax,(30,44.5),(39,44.5),'计算')
arrow(ax,(24,38),(39,23),'固定导入')
arrow(ax,(66,16.5),(74,16.5),'字符串承诺',size=8)
arrow(ax,(52.5,23),(52.5,38),'取回核验',dashed=True)
ax.text(50,2,'CID 承诺不可逆；恢复票据保存 CID 和原始材料的定位信息',ha='center',fontsize=9)
save(fig,'fig4-4-commitments.png','原始字节、CID、摘要与链上承诺')

fig,ax=canvas(4.8)
for x,y,w,t in [(3,42,27,'DeploymentManifest\n环境 / 地址 / ABI'),(38,42,27,'TaskManifest\n模板 / 输入 / policy'),
                 (73,42,24,'ArtifactRef\nCID / 长度 / 摘要'),(3,14,27,'RunRecord\n过程 / 回执 / 余额'),
                 (38,14,27,'DeliveryManifest\n任务 / 候选 / 模式'),(73,14,24,'VerificationReport\n交付 / 结果 / 规则')]:box(ax,x,y,w,12,t,size=9.5)
arrow(ax,(30,48),(38,48),'环境与角色配置',size=8)
arrow(ax,(65,48),(73,48),'引用',size=8)
arrow(ax,(51.5,42),(51.5,26),'任务 CID',size=8)
arrow(ax,(65,20),(73,20),'交付 CID',size=8)
arrow(ax,(38,20),(30,20),'聚合',size=8)
arrow(ax,(84,42),(84,26),'工件关联',size=8)
ax.text(50,5,'RecoveryTicket 保存 scope、工件地址与交易线索；恢复后仍须逐项核验',ha='center',fontsize=9)
save(fig,'fig4-5-data.png','清单、报告、运行与恢复材料的关系')

fig,ax=canvas(4.9)
box(ax,3,33,32,20,'可信宿主驱动器\n冻结输入 + 期望输出\n类型检查 / 精确比较')
box(ax,55,33,40,20,'每个案例新容器\n固定 wrapper + 候选 solve\n无网络 / 非 root / 只读')
arrow(ax,(35,46),(55,46),'一个 JSON 输入')
arrow(ax,(55,38),(35,38),'实际 JSON 输出')
box(ax,3,6,32,15,'VerificationReport\npass / fail / infrastructure_error')
box(ax,55,6,40,15,'独立 Evaluator 签名器\n核对状态后 complete / reject')
arrow(ax,(19,33),(19,21));arrow(ax,(35,13.5),(55,13.5),'仅 pass / fail',size=8)
ax.text(50,27,'infrastructure_error：保留原状态，等待环境恢复',ha='center',fontsize=9.5)
ax.text(50,1,'报告承诺参与结算；stdout 中的成功声明不参与裁定',ha='center',fontsize=9)
save(fig,'fig5-2-execution.png','容器外判定与逐案例执行')

fig,ax=canvas(5.4)
box(ax,2,6,96,50,'',fill='white'); ax.text(50,53,'本地开发环境 / 127.0.0.1',ha='center',fontsize=11)
box(ax,6,35,25,12,'Next.js 只读工作台\n:3000')
box(ax,38,35,25,12,'CLI / Provider\nEvaluator / live 适配器')
box(ax,70,35,23,12,'Relay / Indexer / MCP†',dashed=True,size=9)
box(ax,6,12,25,12,'Anvil\n:8545 / 31337')
box(ax,38,12,25,12,'Kubo\nAPI :5001 / gateway :18081')
box(ax,70,12,23,12,'临时候选容器\n无网络 / 无凭据')
arrow(ax,(18.5,35),(18.5,24),'只读 RPC')
arrow(ax,(45,35),(25,24),'角色交易')
arrow(ax,(50.5,35),(50.5,24),'内容核验')
arrow(ax,(63,36),(81.5,24),'执行输入')
arrow(ax,(81.5,35),(28,24),dashed=True)
ax.text(50,2,'† 为终稿目标集成；浏览器写入与 pending 自动恢复按清单核对',ha='center',fontsize=9)
save(fig,'fig5-1-deployment.png','本地部署及最终集成拓扑')
shot=ROOT/'evidence/m2-20261010-demo/screenshots/2026-10-10T13-38-51-921Z-success-diff-1920x1080.png'
shutil.copy2(shot,OUT/'fig5-3-workbench.png')
catalog.append({'file':'fig5-3-workbench.png','description':'中文工作台真实历史截图','source':str(shot.relative_to(ROOT))})

data=json.loads((BASE/'experiment-data.json').read_text())
runs=data['runs']; labels=[f"job {r['jobId']}\n"+('成功' if r['verdict']=='pass' else '拒绝退款') for r in runs]
fig,ax=plt.subplots(figsize=(8.3,3.8))
vals=[[90,5,5,0],[90,5,5,0],[0,0,0,100]]
bottom=np.zeros(3)
for j,label in enumerate(['Provider','Evaluator','Treasury','Client 退款']):
    v=np.array([x[j] for x in vals]);ax.bar(range(3),v,bottom=bottom,width=.52,color=C[j],label=label,edgecolor='white')
    for i,n in enumerate(v):
        if n:ax.text(i,bottom[i]+n/2,str(n),ha='center',va='center',fontsize=10,color='white' if j in [0,3] else 'black')
    bottom+=v
ax.set_xticks(range(3),labels);ax.set_ylabel('BOUNTY（无价值测试代币）');ax.set_ylim(0,110)
ax.legend(ncol=4,loc='upper center',bbox_to_anchor=(.5,1.14),frameon=False,fontsize=9)
ax.spines[['top','right']].set_visible(False)
fig.tight_layout();save(fig,'fig6-1-funds.png','三次 scripted 任务预算去向','归档 M2 runs 及历史余额')

fig,axes=plt.subplots(1,2,figsize=(8.3,3.9),sharey=True)
for ax,key,title in zip(axes,['publicTests','privateTests'],['公开案例（每任务4项）','独立验收案例（每任务6项）']):
    p=[r[key]['passed'] for r in runs];f=[r[key]['failed'] for r in runs]
    ax.bar(range(3),p,width=.5,color=C[0],label='通过');ax.bar(range(3),f,width=.5,bottom=p,color=C[2],label='失败')
    for i,(a,b) in enumerate(zip(p,f)):
        if a:ax.text(i,a/2,str(a),ha='center',va='center',color='white')
        if b:ax.text(i,a+b/2,str(b),ha='center',va='center')
    ax.set_title(title,fontsize=10);ax.set_xticks(range(3),labels);ax.set_ylim(0,7);ax.set_yticks(range(0,7))
    ax.spines[['top','right']].set_visible(False)
axes[0].set_ylabel('案例数');axes[1].legend(loc='upper right',frameon=False)
fig.tight_layout();save(fig,'fig6-2-tests.png','三次任务公开与独立案例结果','归档 M2 公共及私有执行记录')

fig,ax=plt.subplots(figsize=(8.3,4.2))
ops=['create','set-budget','approve','fund','submit','complete/reject']
left=np.zeros(3)
for j,label in enumerate(ops):
    v=np.array([r['operations'][j]['gasUsed'] for r in runs])
    ax.barh(range(3),v,left=left,height=.48,color=C[j],edgecolor='white',label=label)
    for i,n in enumerate(v):ax.text(left[i]+n/2,i,f'{n/1000:.1f}k',ha='center',va='center',fontsize=8,color='white' if j==0 else 'black')
    left+=v
for i,n in enumerate(left):ax.text(n+6500,i,f'{int(n):,}',va='center',fontsize=10)
ax.set_yticks(range(3),[f"job {r['jobId']}" for r in runs]);ax.invert_yaxis()
ax.set_xlabel('Gas used（单位：Gas；k = 1000 Gas）');ax.set_xlim(0,560000)
ax.legend(ncol=3,loc='upper center',bbox_to_anchor=(.5,1.22),frameon=False,fontsize=9)
ax.spines[['top','right']].set_visible(False);fig.tight_layout()
save(fig,'fig6-4-gas.png','按操作分解的实际 Gas 消耗','各交易归档 receipt.gasUsed')

fig,ax=plt.subplots(figsize=(8.3,2.6))
ac=data['acceptance']; ax.barh([0],[ac['pass']],color=C[0],height=.42,label='PASS')
ax.barh([0],[ac['notRun']],left=[ac['pass']],color='#c5c9cc',height=.42,label='NOT_RUN')
ax.text(ac['pass']/2,0,f"PASS {ac['pass']}",ha='center',va='center',color='white')
ax.text(ac['pass']+ac['notRun']/2,0,f"NOT_RUN {ac['notRun']}",ha='center',va='center')
ax.set_xlim(0,40);ax.set_xticks(range(0,41,5));ax.set_yticks([]);ax.set_xlabel('验收项数（M2 冻结快照，共40项）')
ax.text(20,.55,'FAIL = 0；两次新 live 记录未被擅自计入冻结状态表',ha='center',fontsize=10)
ax.set_ylim(-.7,.9);ax.spines[['top','right','left']].set_visible(False);fig.tight_layout()
save(fig,'fig6-5-coverage.png','冻结验收矩阵的完成范围','evidence/m2-20261010-demo/final-summary.json')

live=data.get('m3LiveRuns',[])
if live:
    fig,axes=plt.subplots(1,2,figsize=(8.3,3.8))
    xs=range(len(live)); labs=[f"job {r['jobId']}" for r in live]
    for ax,key,title in [(axes[0],'elapsedWallSeconds','全流程墙钟记录'),(axes[1],'modelCallElapsedWallSeconds','单次 CLI 墙钟记录')]:
        v=[r[key] for r in live];ax.bar(xs,v,color=C[0],width=.45)
        for i,n in enumerate(v):ax.text(i,n+.5,f'{n:.3f}',ha='center',fontsize=10)
        ax.set_xticks(xs,labs);ax.set_title(title,fontsize=10);ax.set_ylabel('秒');ax.set_ylim(0,max(v)*1.22)
        ax.spines[['top','right']].set_visible(False)
    fig.tight_layout();save(fig,'fig6-3-live.png','两次真实 CLI 闭环的墙钟观察（非性能基准）','归档 M3 live run 及模型生成材料')


# System-design revision: figures explain functional decomposition, module details and UI.
def flowbox(ax,x,y,w,h,label,fill='#f6f7f7',size=11):
    return box(ax,x,y,w,h,label,fill=fill,size=size)

def polyarrow(ax, pts, label='', labelat=None, dashed=False):
    for a,b in zip(pts[:-2],pts[1:-1]):
        ax.plot([a[0],b[0]],[a[1],b[1]],color='#52616c',lw=1,ls='--' if dashed else '-')
    arrow(ax,pts[-2],pts[-1],dashed=dashed)
    if label:
        xy=labelat or pts[len(pts)//2]
        ax.text(*xy,label,ha='center',va='center',fontsize=9.5,
                bbox=dict(facecolor='white',edgecolor='none',pad=1.3))

def replace_save(fig,name,desc,source='作者依据系统设计绘制'):
    catalog[:]=[item for item in catalog if item['file']!=name]
    save(fig,name,desc,source)

def vertical_flow(name,desc,steps,side=None):
    fig,ax=canvas(5.8)
    n=len(steps); gap=50/n
    for i,text in enumerate(steps):
        y=53-i*gap-7
        flowbox(ax,24,y,52,7,text,size=11)
        if i<n-1: arrow(ax,(50,y),(50,y-gap+7))
    if side:
        ax.text(50,2,side,ha='center',fontsize=10)
    save(fig,name,desc)

fig,ax=canvas(5.5)
items=[('需求分析','角色、业务流程、功能与用例','第3章'),
       ('总体设计','架构、模块、数据、接口与页面','第4章'),
       ('详细实现','发布、执行、验收与工作台','第5章'),
       ('系统测试','功能、异常、资金、成本与耗时','第6章')]
for i,(t,s,ch) in enumerate(items):
    y=47-i*13
    flowbox(ax,15,y,70,10,t+'  /  '+s,size=11)
    ax.text(8,y+5,ch,ha='center',va='center',fontsize=10)
    if i<3:arrow(ax,(50,y),(50,y-3))
replace_save(fig,'fig1-1-route.png','系统开发过程与章节对应关系')

vertical_flow('fig2-1-transaction.png','合约调用与交易确认过程',
 ['组织固定 ABI 参数与目标地址','角色钱包校验并签署交易','RPC 广播：获得 transactionHash',
  '等待并核对成功回执与区块','读取任务状态、事件及余额','更新运行记录与查询展示'],
 '广播结果与执行结果分别记录；未知回执先查询原交易')

fig,ax=canvas(4.7)
layers=[('用户交互','Next.js / React / TypeScript','列表、标签、钱包连接、证据展示'),
        ('业务组织','Node / viem / JSON 契约','角色调用、控制器、报告与查询'),
        ('受控执行','Python / Docker','生成候选、逐案例执行、外部比较'),
        ('事实与内容','Anvil / Solidity / Kubo','托管状态、资金、回执、工件字节')]
for i,(a,b,c) in enumerate(layers):
    y=47-i*13
    flowbox(ax,3,y,21,10,a,size=11)
    flowbox(ax,29,y,32,10,b,size=10.5)
    flowbox(ax,66,y,31,10,c,size=9.8)
    arrow(ax,(24,y+5),(29,y+5));arrow(ax,(61,y+5),(66,y+5))
save(fig,'fig2-2-technology.png','系统技术组成与职责对应')

# Business swimlanes: each activity remains with its responsible role.
fig,ax=plt.subplots(figsize=(8.3,8.6));ax.set_xlim(0,100);ax.set_ylim(0,104);ax.axis('off')
lanes=[(1,24,'需求方 Client'),(26,24,'服务方 Provider'),(51,24,'验收者 Evaluator'),(76,23,'合约 Escrow')]
for x,w,t in lanes:
    ax.add_patch(Rectangle((x,1),w,101,edgecolor='#bdc6cb',facecolor='white',lw=.8))
    ax.add_patch(Rectangle((x,96),w,6,edgecolor='#52616c',facecolor='#edf1f3',lw=.8))
    ax.text(x+w/2,99,t,ha='center',va='center',fontsize=10.5)
nodes=[(3,84,20,8,'选择模板\n保存任务工件'),(3,69,20,8,'创建、设置预算\napprove / fund'),
       (78,69,19,8,'确认 Funded\n合约实收预算'),(28,54,20,8,'生成候选\n公开测试'),
       (28,39,20,8,'保存交付\nsubmit'),(78,39,19,8,'确认 Submitted'),
       (53,25,20,8,'取回并校验\n独立案例验收')]
for x,y,w,h,t in nodes:flowbox(ax,x,y,w,h,t,size=10)
arrow(ax,(13,84),(13,77));arrow(ax,(23,73),(78,73))
polyarrow(ax,[(88,69),(88,60),(38,60),(38,62)],'开始执行',(57,60))
arrow(ax,(38,54),(38,47));arrow(ax,(48,43),(78,43))
polyarrow(ax,[(88,39),(88,35),(63,35),(63,33)])
flowbox(ax,53,11,20,8,'pass / fail\n形成报告',size=10)
arrow(ax,(63,25),(63,19))
flowbox(ax,78,11,19,8,'complete：90/5/5\nreject：全额退款',size=8.8)
arrow(ax,(73,15),(78,15))
ax.text(38,8,'基础设施故障：保留 Submitted\n到期：允许触发 claimRefund',ha='center',fontsize=9.5)
save(fig,'fig3-3-business.png','任务创建、执行、验收与资金处理业务流程')

fig,ax=canvas(6.6)
flowbox(ax,2,20,18,22,'AgentBounty\n任务交易系统',size=12)
modules=[
 ('任务市场','列表筛选 / 角色查看 / 任务详情'),
 ('创建资助','模板选择 / 预算设置 / 授权托管'),
 ('服务执行','候选生成 / 公开测试 / 交付提交'),
 ('独立验收','工件核对 / 案例执行 / 裁定结算'),
 ('证据查看','代码差异 / 报告交易 / 资金工件'),
 ('运行管理','阶段日志 / 模式轮次 / 恢复材料')]
for i,(m,f) in enumerate(modules):
    y=51-i*9.5
    flowbox(ax,29,y,24,7,m,size=11)
    flowbox(ax,62,y,36,7,f,size=9.7)
    polyarrow(ax,[(20,31),(25,31),(25,y+3.5),(29,y+3.5)])
    arrow(ax,(53,y+3.5),(62,y+3.5))
save(fig,'fig3-4-functions.png','系统功能模块及子功能划分')

fig,ax=canvas(5.6)
headers=['用例与前置条件','主要操作','后置核验']
xs=[2,35,68]
for x,t in zip(xs,headers):ax.text(x+15,56,t,ha='center',fontsize=11)
rows=[('创建资助\n网络 / 资产 / 材料有效','保存 / 创建 / 定价\napprove / fund','Funded\n预算已进入合约'),
      ('执行提交\nProvider / Funded / 未到期','生成 / 公开测试\n上传 / submit','Submitted\n交付承诺与文件一致'),
      ('独立验收\nEvaluator / Submitted','取回 / 验收 / 报告\ncomplete 或 reject','完成分账或拒绝退款\n故障保留 Submitted')]
for i,row in enumerate(rows):
    y=39-i*17
    for x,t in zip(xs,row):flowbox(ax,x,y,30,12,t,size=10.5)
    arrow(ax,(32,y+6),(35,y+6));arrow(ax,(65,y+6),(68,y+6))
save(fig,'fig3-5-usecase-detail.png','关键用例的前置条件、操作与后置核验')

# The data diagram describes objects, not a fabricated relational database.
fig,ax=plt.subplots(figsize=(8.3,6.7));ax.set_xlim(0,100);ax.set_ylim(0,83);ax.axis('off')
objs=[
 (2,62,27,16,'DeploymentManifest\nenvironmentId / 地址 / ABI'),
 (37,62,27,16,'链上 Job\n角色 / budget / status\ndescription / deliverable'),
 (72,62,26,16,'RunRecord\nrunId / scope / mode\nlogs / tx / balances'),
 (2,35,27,16,'TaskManifest\n模板 / inputArtifacts\npolicy / allowedPaths'),
 (37,35,27,16,'DeliveryManifest\nscope / taskCID\nprovider / files'),
 (72,35,26,16,'VerificationReport\ndeliveryCID / verdict\npolicy / cases'),
 (2,7,39,16,'ArtifactRef\nCID / contentHash / byteLength\nlogicalPath（被多个清单引用）'),
 (59,7,39,16,'RecoveryTicket\nscope / 清单哈希 / CID / txHash')]
for x,y,w,h,t in objs:flowbox(ax,x,y,w,h,t,size=9.8)
arrow(ax,(29,70),(37,70),'部署作用域')
arrow(ax,(64,70),(72,70),'scope')
polyarrow(ax,[(46,62),(46,56),(15.5,56),(15.5,51)],'description 承诺',(27,56))
arrow(ax,(50.5,62),(50.5,51),'deliverable',size=8.7)
arrow(ax,(85,62),(85,51),'运行报告',size=8.7)
arrow(ax,(37,43),(29,43),'taskCID',size=9)
arrow(ax,(72,43),(64,43),'deliveryCID',size=9)
arrow(ax,(15.5,35),(15.5,23),'输入引用',size=9)
polyarrow(ax,[(46,35),(46,29),(31,29),(31,23)],'文件引用',(41,29))
arrow(ax,(85,35),(85,23),'报告线索',size=9)
ax.text(50,1,'箭头表示引用或关联；CID 承诺需借助保存的 CID 才能检索内容',ha='center',fontsize=9.5)
replace_save(fig,'fig4-5-data.png','业务数据对象、链上结构与恢复材料的关联')

fig,ax=plt.subplots(figsize=(8.3,6.5));ax.set_xlim(0,100);ax.set_ylim(0,72);ax.axis('off')
rows=[
 (58,'交互层','中文 Web / 浏览器钱包','独立 CLI / MCP'),
 (44,'应用协调层','Relay / RPC 索引†','配置 / 查询 / 运行管理'),
 (30,'任务处理层','Provider / 生成控制器','Executor / Evaluator'),
 (16,'内容与记录层','Kubo：任务 / 交付 / 报告','归档副本 / Run / 恢复票据'),
 (2,'链上结算层','Anvil / RPC / 已确认区块','Escrow / Token / 状态与资金')]
for y,label,a,b in rows:
    ax.text(1,y+5,label,rotation=90,ha='center',va='center',fontsize=10)
    flowbox(ax,7,y,39,10,a,size=10.5);flowbox(ax,54,y,39,10,b,size=10.5)
    if y>2:
        for x in [26.5,73.5]:arrow(ax,(x,y),(x,y-4))
replace_save(fig,'fig4-1-architecture.png','AgentBounty 五层架构与服务边界')

fig,ax=canvas(6.1)
flowbox(ax,3,46,25,10,'Web / CLI / MCP\n查看与操作入口',size=10.5)
flowbox(ax,38,46,24,10,'查询 / 运行管理\n统一部署与 scope',size=10.5)
flowbox(ax,73,46,24,10,'Relay / Indexer†\n通知与可重建投影',size=10.5)
arrow(ax,(28,51),(38,51));arrow(ax,(73,51),(62,51))
flowbox(ax,3,24,25,12,'Provider 控制器\n生成 → 公开测试 → 提交',size=10)
flowbox(ax,38,24,24,12,'Kubo 存储模块\n任务 / 交付 / 报告',size=10)
flowbox(ax,73,24,24,12,'Evaluator\n核验 → 独立测试 → 裁定',size=10)
arrow(ax,(28,30),(38,30));arrow(ax,(73,30),(62,30))
flowbox(ax,3,3,25,11,'受控执行器\n新容器 / 外部比较',size=10)
flowbox(ax,38,3,24,11,'角色钱包\n限定 ABI / 回执确认',size=10)
flowbox(ax,73,3,24,11,'Escrow / Token\n状态 / 托管 / 分账',size=10)
arrow(ax,(15.5,24),(15.5,14))
polyarrow(ax,[(22,24),(22,19),(42,19),(42,14)],'提交签名',(33,20.5))
polyarrow(ax,[(78,24),(78,19),(58,19),(58,14)],'裁定签名',(67,20.5))
polyarrow(ax,[(92.5,24),(92.5,16),(31,16),(31,8.5),(28,8.5)],'独立测试',(78,16))
arrow(ax,(62,8.5),(73,8.5))
arrow(ax,(50,46),(50,36))
save(fig,'fig4-6-modules.png','系统模块调用与业务协作')

fig,ax=canvas(5.8)
flowbox(ax,39,50,22,9,'首页 /',size=11)
for x,t in [(2,'任务市场 /jobs'),(27,'创建 /create†'),(52,'目录 /agents'),(77,'演示 /demo')]:
    flowbox(ax,x,34,22,9,t,size=10)
    polyarrow(ax,[(50,50),(50,46),(x+11,46),(x+11,43)])
for x,t in [(2,'任务详情\n/jobs/[id]'),(52,'参与历史\n/agents/[address]'),(77,'已有工作台\n/local')]:
    flowbox(ax,x,18,22,10,t,size=10)
arrow(ax,(13,34),(13,28));arrow(ax,(63,34),(63,28));arrow(ax,(88,34),(88,28))
polyarrow(ax,[(38,34),(38,30),(13,30),(13,28)])
arrow(ax,(52,23),(24,23),'选择历史任务',size=9)
for x,t in [(2,'运行\n/runs/[runId]'),(27,'证据\n/evidence/jobs/[id]')]:
    flowbox(ax,x,2,22,10,t,size=9.4)
    polyarrow(ax,[(13,18),(13,15),(x+11,15),(x+11,12)])
save(fig,'fig4-7-pages.png','目标页面信息架构与任务导航关系')

fig,ax=plt.subplots(figsize=(8.3,7.7));ax.set_xlim(0,100);ax.set_ylim(0,90);ax.axis('off')
for i,t in enumerate(['读取恢复票据：scope、工件、已知交易',
 '核对当前部署、环境与链上任务',
 '查询原交易回执 / nonce / 当前 Job']):
    y=76-i*14
    flowbox(ax,18,y,64,9,t,size=11)
    if i<2:arrow(ax,(50,y),(50,y-5))
for x,w,t in [(2,28,'已成功\n补记回执与结果'),(36,28,'已失败\n保留失败并重新预检'),(70,28,'仍未知\n继续核对原交易，等待')]:
    flowbox(ax,x,30,w,12,t,size=10.4)
    polyarrow(ax,[(50,48),(50,45),(x+w/2,45),(x+w/2,42)])
flowbox(ax,2,16,62,9,'取回工件：核对 CID、摘要、清单及引用',size=10.5)
for x in [16,50]:arrow(ax,(x,30),(x,25))
flowbox(ax,2,2,62,9,'对照链上状态，继续允许步骤或保存故障',size=10.5)
arrow(ax,(33,16),(33,11),'校验一致',size=9)
ax.text(84,23,'工件不一致\n停止 ARTIFACT_MISMATCH',ha='center',fontsize=8.8)
arrow(ax,(64,20.5),(72,20.5))
ax.text(84,10,'未知结果不重发\nfund / complete',ha='center',fontsize=10)
save(fig,'fig4-8-recovery.png','环境、交易、工件与任务状态驱动的恢复流程')

vertical_flow('fig5-4-publish.png','任务发布与预算托管处理流程',
 ['校验模板、角色、预算与截止时间','上传输入工件与 TaskManifest，取回核验',
  'Client 创建任务：回执取得 jobId','Client 设置预算：任务仍为 Open',
  'Client approve：Token 授权确认','Client fund：确认 Funded 与托管预算'])

fig,ax=canvas(5.7)
steps=['原始字节 / 路径 / 尺寸校验','固定参数上传 Kubo：获得 CID','保存 ArtifactRef 与本地副本','从 Kubo 取回原始字节','核对长度、CID、内容摘要与承诺','验证清单引用，交给业务模块']
for i,t in enumerate(steps):
    y=49-i*9
    flowbox(ax,19,y,62,7,t,size=11)
    if i<5:arrow(ax,(50,y),(50,y-2))
save(fig,'fig5-5-storage.png','工件上传、取回与归档校验流程')

fig,ax=canvas(6.2)
for x,y,w,h,t in [(20,48,60,8,'读取 Funded / Provider / 截止时间'),
 (20,36,60,8,'组织请求并记录本轮 CLI 生成'),
 (20,24,60,8,'校验流式响应，保存候选源码'),
 (20,12,60,8,'新容器运行公开案例'),
 (2,0,28,8,'错误 / 基础设施故障\n保存记录并停止'),
 (36,0,28,8,'未通过：未达3轮重试\n达到上限则停止'),
 (70,0,28,8,'公开通过\n上传交付与 submit')]:
    flowbox(ax,x,y,w,h,t,size=10.5)
for y in [48,36,24]:arrow(ax,(50,y),(50,y-4))
for x in [16,50,84]:polyarrow(ax,[(50,12),(50,10),(x,10),(x,8)])
polyarrow(ax,[(50,0),(50,-3),(-2,-3),(-2,52),(20,52)],dashed=True)
ax.set_xlim(-5,100);ax.set_ylim(-5,60)
save(fig,'fig5-6-generation.png','智能体生成、公开测试与交付流程')

fig,ax=canvas(7.1)
xs=[8,36,64,92]; names=['Evaluator','Escrow / RPC','Kubo','执行器']
for x,n in zip(xs,names):
    ax.text(x,58,n,ha='center',fontsize=11)
    ax.plot([x,x],[2,54],ls='--',lw=.8,color='#b7c1c7')
messages=[(0,1,'读取状态 / 验收地址 / 截止时间'),
 (0,2,'取回并验证任务与交付'),(0,3,'候选 + private 套件'),
 (3,0,'逐案例结果 / 资源记录'),(0,0,'形成 pass / fail；环境故障则保留 Submitted'),
 (0,2,'上传报告并取回核验'),(0,1,'仅 pass → complete / fail → reject'),
 (1,0,'成功回执 / 终局 / 历史余额'),(0,0,'解码 reason，保存结算证据')]
for i,(a,b,t) in enumerate(messages):
    y=51-i*5.5
    if a==b:
        flowbox(ax,xs[a]-3,y-1.1,6,2.2,'',size=8)
        ax.text(xs[a]+5,y,t,ha='left',va='center',fontsize=9.5)
    else:
        arrow(ax,(xs[a],y),(xs[b],y))
        ax.text((xs[a]+xs[b])/2,y+1.1,t,ha='center',fontsize=9.5)
save(fig,'fig5-7-evaluation.png','独立验收与链上结算调用时序')

fig,ax=canvas(5.8)
flowbox(ax,28,46,44,10,'LocalWorkbench\n数据 / selectedId / filter / tab',size=11)
parts=[(2,'任务列表','JobState / jobId'),
 (36,'RunContent','run / tab'),
 (70,'JobEvidence','Job / verified Run')]
for x,t,s in parts:
    flowbox(ax,x,25,28,12,t+'\n'+s,size=11)
    polyarrow(ax,[(50,46),(50,42),(x+14,42),(x+14,37)])
flowbox(ax,2,3,28,12,'StatusBadge\nRunModeBadge',size=10.5)
flowbox(ax,36,3,28,12,'时间线 / 源码\n差异 / 测试报告',size=10.5)
flowbox(ax,70,3,28,12,'交易 / CID / reason\n角色 / 余额差',size=10.5)
for x in [16,50,84]:arrow(ax,(x,25),(x,15))
save(fig,'fig5-8-components.png','中文工作台组件与展示数据关系')

fig,ax=canvas(6.1)
for i,t in enumerate(['浏览器 GET /api/local-demo（no-store）',
 '固定路由执行 dashboard.js（超时 / 大小限制）',
 '统一区块读取 Job、jobCount 与余额',
 '按环境、合约、jobId 关联运行记录',
 '复核交易、工件、报告与历史快照']):
    y=50-i*9
    flowbox(ax,20,y,60,7,t,size=10.8)
    if i<4:arrow(ax,(50,y),(50,y-2))
for x,w,t in [(2,29,'核验成功\n完整执行内容与证据'),
 (35,30,'局部材料失败\n保留 Job，隐藏执行内容'),
 (69,29,'整体查询失败\n503 提示，收起旧快照')]:
    flowbox(ax,x,0,w,10,t,size=10)
    polyarrow(ax,[(50,14),(50,12),(x+w/2,12),(x+w/2,10)])
save(fig,'fig5-9-query.png','工作台查询、记录关联与降级流程')

shots=[
 ('fig5-10-live.png','真实生成任务的轮次与执行时间线',
 'evidence/m3-20261010-agy/screenshots/2026-10-10T14-24-11-924Z-live-timeline-1920x1080.png'),
 ('fig5-11-reject.png','已知错误交付的验收与退款页面',
 'evidence/m3-20261010-agy/screenshots/2026-10-10T14-24-11-924Z-rejected-report-1920x1080.png')]
for name,desc,src in shots:
    shutil.copy2(ROOT/src,OUT/name)
    catalog.append(dict(file=name,description=desc,source=src))

m3=json.loads((ROOT/'evidence/m3-20261010-agy/final-summary.json').read_text())
fig,ax=plt.subplots(figsize=(8.3,3.2))
counts=[data['acceptance'],m3['acceptanceSummary']]
for i,r in enumerate(counts):
    ax.barh(i,r['pass'],color=C[0],height=.48)
    ax.barh(i,r['notRun'],left=r['pass'],color='#c5c9cc',height=.48)
    ax.text(r['pass']/2,i,f"PASS {r['pass']}",ha='center',va='center',color='white',fontsize=11)
    ax.text(r['pass']+r['notRun']/2,i,f"NOT_RUN {r['notRun']}",ha='center',va='center',fontsize=11)
ax.set_yticks([0,1],['M2 冻结快照','M3 冻结快照']);ax.invert_yaxis()
ax.set_xlim(0,40);ax.set_xlabel('验收项数（每个快照40项；FAIL 均为0）')
ax.spines[['top','right','left']].set_visible(False);fig.tight_layout()
replace_save(fig,'fig6-5-coverage.png','M2 与 M3 冻结验收矩阵的完成范围',
 'evidence/m2-20261010-demo/final-summary.json；evidence/m3-20261010-agy/final-summary.json')

fig,ax=canvas(4.5)
for i,r in enumerate(live):
    y=36-i*23
    ax.text(3,y+12,f"job {r['jobId']}  /  {r['templateId']}",fontsize=11)
    for j,t in enumerate(['CLI生成\n1次','公开测试\n4/4通过','独立验收\n6/6通过','链上确认\n6笔交易','预算分配\n90 / 5 / 5']):
        x=2+j*20
        flowbox(ax,x,y,17,10,t,size=10.5)
        if j<4:arrow(ax,(x+17,y+5),(x+20,y+5))
ax.text(50,3,'每项保留自己的计数单位；两个任务均为已归档的单次成功观察',ha='center',fontsize=9.5)
replace_save(fig,'fig6-3-live.png','两次真实生成任务的操作与验收结果','M3 两次 live 运行的生成、测试、交易及余额记录')

allruns=runs+live
from datetime import datetime
private_elapsed=[]
for r in allruns:
    source=ROOT/Path(r['sourcePath']).parent/'evaluator/execution.json'
    report=json.loads(source.read_text())
    dt=lambda v: datetime.fromisoformat(v.replace('Z','+00:00'))
    private_elapsed.append((dt(report['finishedAt'])-dt(report['startedAt'])).total_seconds())
fig,axes=plt.subplots(1,2,figsize=(8.3,4.0))
for ax,values,title,limit in [(axes[0],[r['elapsedWallSeconds'] for r in allruns],'全流程墙钟耗时',65),
 (axes[1],private_elapsed,'独立验收操作耗时',3.2)]:
    bars=ax.bar(range(5),values,width=.56,color=[C[1]]*3+[C[0]]*2)
    for b,n in zip(bars,values):
        ax.text(b.get_x()+b.get_width()/2,n+limit*.018,f'{n:.3f}',ha='center',fontsize=8.8)
    ax.set_xticks(range(5),[f"job {r['jobId']}"for r in allruns],fontsize=9)
    ax.set_ylabel('秒');ax.set_title(title,fontsize=11);ax.set_ylim(0,limit)
    ax.spines[['top','right']].set_visible(False)
fig.text(.5,.015,'浅色：scripted（job4～6）；深色：live（job7～8）。各面板计时范围不同。',ha='center',fontsize=9)
fig.tight_layout(rect=(0,.06,1,1))
save(fig,'fig6-6-latency.png','五次任务的全流程与私有验收耗时','各运行 evidence.json 及 evaluator/execution.json 起止时间')

fig,ax=plt.subplots(figsize=(8.3,3.9))
labs=['合约','存储','执行器','生成适配','浏览器（M3）'];vs=[120,9,11,m3['adapterTests']['passed'],m3['browserChecks']['passed']]
bars=ax.barh(range(5),vs,color=C[0],height=.52)
for b,n in zip(bars,vs):ax.text(n+1,b.get_y()+b.get_height()/2,str(n),va='center',fontsize=11)
ax.set_yticks(range(5),labs);ax.invert_yaxis();ax.set_xlim(0,135)
ax.set_xlabel('各测试套件通过项数（独立口径，不相加为业务样本）')
ax.spines[['top','right']].set_visible(False);fig.tight_layout()
save(fig,'fig6-7-validation.png','各模块测试套件的通过项数','合约、M2 存储执行器记录与 M3 final-summary')

# Display numbers follow the final chapter text, independent of stable asset names.
import re
display=[]
for source in sorted((BASE/'chapters').glob('*.md')):
    for caption,path in re.findall(r'^!\[([^\]]+)\]\(([^)]+)\)',source.read_text(),re.M):
        filename=Path(path).name
        item=next(item for item in catalog if item['file']==filename)
        item['caption']=caption
        item['description']=re.sub(r'^图\d+-\d+ ','',caption)
        item['displayOrder']=len(display)+1
        display.append(item)
catalog=display

(BASE/'figure-catalog.json').write_text(json.dumps(catalog,ensure_ascii=False,indent=2)+'\n')
print(f'Generated {len(catalog)} figures in {OUT}')
