"""Module-oriented architecture and implementation figures for the local prototype."""
from pathlib import Path
import sys, json
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / '.cache/thesis/python'))
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib import font_manager
from matplotlib.patches import Rectangle, FancyArrowPatch

BASE = ROOT / 'docs/thesis'
OUT = BASE / 'figures'
font_manager.fontManager.addfont('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc')
plt.rcParams.update({'font.family': 'Noto Sans CJK JP', 'font.size': 11, 'axes.unicode_minus': False})
entries = []

def canvas(height=6, top=100):
    figure, axes = plt.subplots(figsize=(8.3, height))
    axes.set_xlim(0, 100)
    axes.set_ylim(0, top)
    axes.axis('off')
    return figure, axes

def box(axes, x, y, width, height, title, detail='', size=11, fill='#f4f6f7'):
    axes.add_patch(Rectangle((x, y), width, height, edgecolor='#374b56', facecolor=fill, linewidth=1.15))
    if detail:
        axes.text(x+width/2, y+height*.68, title, ha='center', va='center', fontsize=size, fontweight='medium')
        axes.text(x+width/2, y+height*.3, detail, ha='center', va='center', fontsize=size-1, linespacing=1.55)
    else:
        axes.text(x+width/2, y+height/2, title, ha='center', va='center', fontsize=size, linespacing=1.55)

def arrow(axes, points, label='', at=None, dashed=False, size=9.5):
    for a, b in zip(points, points[1:]):
        if b == points[-1]:
            axes.add_patch(FancyArrowPatch(a,b,arrowstyle='-|>',mutation_scale=11,linewidth=1,
                             color='#52616c',linestyle='--' if dashed else '-'))
        else:
            axes.plot([a[0],b[0]],[a[1],b[1]],color='#52616c',lw=1,ls='--' if dashed else '-')
    if label:
        axes.text(*(at or ((points[0][0]+points[-1][0])/2,(points[0][1]+points[-1][1])/2+2)),label,
                  ha='center',va='center',fontsize=size,bbox=dict(facecolor='white',edgecolor='none',pad=1))

def save(figure, name, description, source='作者依据本地完整原型绘制'):
    figure.savefig(OUT/name,dpi=300,bbox_inches='tight',pad_inches=.15)
    plt.close(figure)
    entries.append({'file':name,'description':description,'source':source})

figure,axes=canvas(7.9,112)
layers=[
 (92,17,'交互层',[('中文 Web','市场 / 创建 / 详情 / 目录 / 运行 / 证据'),('独立 CLI 与角色 MCP','本地签名 / 查询 / 提交 / 验收')]),
 (69,17,'应用协调层',[('Relay 与请求认证','签名 / 一次性 nonce / 幂等 / 事件'),('RPC 索引与查询','日志去重 / 检查点 / 回退 / 重建')]),
 (45,18,'任务处理层',[('Provider 与运行控制','生成 / 公开测试 / 取消 / scope 锁'),('Executor 与 Evaluator','逐案例新容器 / 独立裁定')]),
 (23,16,'内容与记录层',[('Kubo 内容服务','输入 / Task / Delivery / Report'),('本地持久记录','Run / 交易意图 / 事件 / 恢复票据')]),
 (2,15,'链上结算层',[('Anvil RPC','31337 / 区块 / 回执 / 历史余额'),('Escrow 与 BOUNTY','六态任务 / 100预算 / 90-5-5分账')]),
]
for y,h,name,items in layers:
    axes.text(3,y+h/2,name,rotation=90,ha='center',va='center',fontsize=11)
    for x,(title,detail) in zip([10,56],items):
        box(axes,x,y,39,h,title,detail,size=10.8)
for higher,lower in [(92,86),(69,63),(45,39)]:
    arrow(axes,[(29.5,higher),(29.5,lower)])
arrow(axes,[(75.5,45),(75.5,39)])
arrow(axes,[(49,77.5),(56,77.5)])
arrow(axes,[(49,54),(56,54)])
arrow(axes,[(49,9.5),(56,9.5)])
arrow(axes,[(95,54),(98,54),(98,10),(95,10)],dashed=True)
axes.text(98.5,59,'角色钱包交易',rotation=90,ha='center',va='center',fontsize=8.5)
save(figure,'fig4-1-architecture.png','完整本地原型的五层逻辑架构与模块职责')

figure,axes=canvas(7.1,100)
box(axes,3,82,28,15,'Web','钱包交易 / 业务签名',size=11)
box(axes,36,82,28,15,'Relay / 查询','目录 / 事件 / 运行接口',size=11)
box(axes,69,82,28,15,'独立 CLI / MCP','按 client / provider / evaluator 运行',size=9.9)
arrow(axes,[(31,89.5),(36,89.5)],'HTTP',(33.5,94),size=8.8)
box(axes,3,56,28,16,'运行控制器','scope 锁 / 序号 / 取消 / 恢复',size=10.5)
box(axes,36,56,28,16,'Provider / Evaluator','公开生成与测试 / 独立验收',size=10.1)
box(axes,69,56,28,16,'角色钱包与交易日志','校验 / 预存 hash / 广播 / 回执',size=10.1)
arrow(axes,[(43,82),(43,77),(17,77),(17,72)])
arrow(axes,[(17,56),(17,49),(50,49),(50,56)])
arrow(axes,[(64,64),(69,64)])
arrow(axes,[(83,82),(83,72)],'直接调用',(91,77),size=9)
box(axes,3,29,28,15,'Kubo','CID / 字节 / 清单校验',size=11)
box(axes,36,29,28,15,'受控 Executor','公开 / 私有：逐案例新容器',size=10.5)
box(axes,69,29,28,15,'Anvil + Escrow + Token','状态 / 交易 / 资金',size=10.1)
arrow(axes,[(43,56),(43,47),(17,47),(17,44)])
arrow(axes,[(57,56),(57,44)])
arrow(axes,[(83,56),(83,44)])
box(axes,3,3,44,15,'本地运行与恢复材料','工件副本 / 原交易 / 有序日志',size=11)
box(axes,53,3,44,15,'RPC 索引与公共证据导出','只确认成功回执 / 缺失逐项标记',size=10.6)
arrow(axes,[(17,29),(17,18)])
arrow(axes,[(83,29),(83,18)])
save(figure,'fig4-6-modules.png','完整原型的模块调用与独立操作通道')

figure,axes=canvas(7.3,100)
box(axes,2,83,96,14,'Web 交互单元 :3000','实际页面 + injected 钱包；业务签名与链上交易分别确认',size=11)
box(axes,2,58,45,16,'Node 本地 Relay :8787','认证 / 索引 / 查询 / 运行调度',size=11)
box(axes,53,58,45,16,'独立 CLI / MCP 进程','角色限定 / 平台退出后仍可操作',size=10.8)
arrow(axes,[(24,83),(24,74)],'HTTP',(16,78.5),size=9)
box(axes,2,34,45,16,'Worker / Evaluator 子进程','角色钱包 / 本地日志 / 恢复票据',size=10.5)
box(axes,53,34,45,16,'候选 Python 容器','无网络 / 只读 / 非 root / 资源限制',size=10.2,fill='#fbf8f2')
arrow(axes,[(24,58),(24,50)])
arrow(axes,[(75,58),(75,53),(44,53),(44,50)])
arrow(axes,[(47,42),(53,42)],'单个案例',(50,47),size=8.5)
box(axes,2,3,45,19,'Anvil 容器 :8545','31337 / 自有 Escrow 与 BOUNTY\n回执 / 日志 / 历史状态',size=10.5)
box(axes,53,3,45,19,'Kubo 容器 :5001 / :18081','离线内容服务\n任务 / 候选 / 报告及原始副本',size=10.5)
arrow(axes,[(14,34),(14,22)],'交易 / RPC',(8,28),size=8.8)
arrow(axes,[(36,34),(36,28),(75,28),(75,22)],'工件读写',(54,28),size=9)
arrow(axes,[(87,83),(99,83),(99,25),(45,25),(45,22)],'浏览器钱包交易',(87,25),dashed=True,size=9)
save(figure,'fig4-9-prototype-deployment.png','原型进程、基础设施与候选执行边界')

def flow(name,description,steps,notes=None,height=7.1):
    figure,axes=canvas(height,100)
    count=len(steps)
    gap=82/count
    h=min(12,gap-4)
    for i,(title,detail) in enumerate(steps):
        y=94-i*gap-h
        box(axes,12,y,76,h,title,detail,size=10.6)
        if i<count-1:
            arrow(axes,[(50,y),(50,y-gap+h)])
    if notes:
        axes.text(50,5,notes,ha='center',va='center',fontsize=10,linespacing=1.65)
    save(figure,name,description)

flow('fig5-12-wallet.png','浏览器创建、预算、授权与资助的分步确认',[
 ('加载公共配置与校验','环境标识 / 编译 ABI / chainId / 合约代码 / 当前账户'),
 ('准备固定模板工件','仅上传公开输入与 TaskManifest，核对返回 CID 与承诺'),
 ('创建任务','用户确认 createJob；保存原 hash 并等成功回执取得 jobId'),
 ('设置预算与授权','分别确认 setBudget 与 approve；读取实际 budget / allowance'),
 ('资助任务','核对角色 / 预算 / 截止时间，再发 fund(expectedBudget)'),
 ('确认与恢复','从原 hash 查询回执，刷新链上状态；拒签保存已完成步骤')],
 '未知回执保持等待；恢复先核对原结果，不重新创建任务或重复付款')

flow('fig5-13-auth.png','业务签名、一次性请求与幂等处理',[
 ('构建操作内容','action / scope / requestId / bodyHash'),
 ('取得本地签名挑战','绑定环境、角色地址、nonce 与 expiresAt'),
 ('钱包签署业务消息','EIP-191 签名；与链上交易签名分开'),
 ('服务端验证','地址 / 内容摘要 / 有效期 / 当前链上业务角色'),
 ('持久化接收结果','一次性 nonce 与 requestId 关联，冲突内容拒绝'),
 ('调度或返回原结果','重复请求取回既有 runId，不重复执行')],
 '链上消息仍需 RPC 复核；角色能力声明不能改变资金状态')

flow('fig5-14-indexer.png','RPC索引同步、去重与重建',[
 ('核对部署与检查点','环境、chainId、合约和已保存区块 hash'),
 ('识别回退或链重置','检查点不匹配时重扫；跨环境缓存隔离'),
 ('读取部署区块后的日志','仅固定 Escrow 地址，按区块与 logIndex 排序'),
 ('确认规范链日志并去重','规范链日志 + txHash + logIndex；签名线索另核对回执'),
 ('建立任务投影','固定同步区块读取 Job，关联工件与运行材料'),
 ('原子保存与提供查询','checkpoint / blockHash / events / cursor；支持重启与重建')],
 '通知与投影用于发现任务；结算事实来自同一 RPC 的成功交易')

flow('fig5-15-runtime.png','Worker运行、取消与恢复的协调处理',[
 ('接收已分配任务','Provider身份 / Funded / 未到期 / TaskCID承诺'),
 ('取得运行与账户锁','scope唯一活动运行；签名账户交易串行'),
 ('生成与公开执行','scripted明确零模型；live保存每轮真实请求与响应'),
 ('封装并提交候选','Kubo取回核验；提交交付承诺与成功回执'),
 ('独立验收与结算','新容器私有案例；pass完成、fail拒绝、环境错误保留'),
 ('保存记录与释放归属','有序seq、原交易、余额区块和恢复票据')],
 '取消只停止链下计算；Submitted阶段可由独立Evaluator继续恢复')

flow('fig5-16-journal.png','交易预记录与原结果恢复',[
 ('预检操作与链上条件','固定 ABI / 角色 / scope / 当前状态 / budget'),
 ('准备并签署单笔交易','nonce / to / calldata / fee；计算签名交易原 hash'),
 ('广播前原子写入意图','保存原 hash 与已签字节；随后广播该笔交易'),
 ('查询原交易的回执','成功补记结果；失败保存reverted；未知保持pending'),
 ('重启核验','部署、nonce、原回执、Job状态与工件一致性'),
 ('继续允许的下一步骤','已确认步骤不重复执行；无法确定的资金交易不重新签名')],
 '中断发生在“广播已成功、记录尚未确认”时，仍能定位同一笔交易')

flow('fig5-17-export.png','公共证据汇集、校验与缺失说明',[
 ('定位同一任务','environmentId / chainId / escrowAddress / jobId'),
 ('读取链上事实','Job / 成功回执 / calldata / 事件与历史余额'),
 ('读取公开原始工件','Task / Delivery / Report / 代码 / 对应CID与内容摘要'),
 ('逐项关联核验','承诺、候选、报告reason与结算交易对应同一scope'),
 ('脱敏与缺失记录','不包含私钥、模型认证、私有期望；缺项保留missing'),
 ('返回公共证据包','版本、模式、摘要清单、来源与独立复核说明')],
 '缺失内容不会由页面缓存或成功样例替代')

catalog_path=BASE/'figure-catalog.json'
catalog=json.loads(catalog_path.read_text())
replacements={entry['file']:entry for entry in entries}
merged=[{**entry,**replacements.pop(entry['file'],{})} for entry in catalog]
merged.extend(replacements.values())
catalog_path.write_text(json.dumps(merged,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'generated':len(entries),'files':[entry['file'] for entry in entries]},ensure_ascii=False))
