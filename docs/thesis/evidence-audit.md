# 论文实验章证据审查与回填清单

本文件服务于论文预写稿的结果核对，不修改项目验收状态。审查只读取仓库、历史日志、原始工件和归档交易；没有启动服务、查询当前 RPC、调用模型或产生新交易。第6章以冻结 M2 统计为主体；编制期间另一项开发工作新增的 M3 job 7 / 8 已按相同只读方式复核，作为两次真实 CLI 闭环观察单列。

## 1. 证据口径

| 材料 | 可报告事实 | 必须保留的解释 |
|---|---|---|
| M0 环境与收尾 | 固定依赖恢复、构建检查、101 项上游合约测试 | 本机新仓库恢复；不是空白 VM / Windows 复现；旧环境汇总为历史快照 |
| M1 合约回归 | 120 项通过，原 101 + 新 19；一个 fuzz 测试内部 256 次输入 | Foundry 本地 EVM；测试计数不等于广播交易数 |
| M1 三分支 | job 1 完成、job 2 拒绝、job 3 到期，真实测试资产资金变化 | 合成任务与报告承诺；没有 Python 验收或模型 |
| M2 三分支 | job 4 / 5 完成、job 6 拒绝；18 笔归档成功交易 | mode=scripted，modelCalls=0；三场景各执行一次 |
| M2 工件 | 18 个引用，15 个不同 CID | 相同内容重复引用，不作为独立材料数 |
| M2 自动检查 | Storage 9、最终 Executor 11、Browser 19 通过 | 不相加作独立端到端样本数；浏览器部分负向项为客户端 fixture |
| M2 验收矩阵 | 26 PASS、0 FAIL、14 NOT_RUN | 冻结 M2 口径，不是产品完成度；历史失败仍存在 |
| M3 探针 | 两次实际 CLI 调用及响应格式观察 | 未绑定任务，不能单独证明业务成功；实际模型未报告 |
| M3 新归档闭环 | job 7 / 8 均 live，控制器各发起 1 次 CLI，公开 4/4、独立 6/6，90/5/5，complete回执 | 归档材料完整性可核对；无当前 RPC 独立再查询；仅两次观察，非模型统计评测 |

源材料：`evidence/m0-20261009-environment/`、`evidence/m0-20261009-closure/`、`evidence/m1-20261010-chain/`、`evidence/m2-20261010-demo/`、`evidence/m3-20261010-agy/`。逐次交易、余额、Gas、时间、工件与来源保存在 `experiment-data.json`；新增 live 离线核对保存在 `m3-offline-audit.json`。

## 2. 离线一致性核对

| 核对对象 | 实际结果 | 方法 |
|---|---|---|
| M1 `EVIDENCE_SHA256SUMS` | 55 项一致，无缺失 | 对当前归档文件重新计算 SHA256 |
| M2 `EVIDENCE_SHA256SUMS` | 132 项一致，无缺失 | 对当前归档文件重新计算 SHA256 |
| M2 `EVIDENCE_SHA256SUMS-initial` | 117 项一致，无缺失 | 对初始归档重新计算 SHA256 |
| M2 18 个工件引用 | 大小、CID raw SHA256、内容 keccak256、CID 字符串承诺均一致 | 读取归档原始字节；CID 前缀为 CIDv1/raw/sha2-256 |
| M2 三笔结算输入 | complete job 4 / 5、reject job 6，reason与报告承诺一致 | 固定工具链 viem 离线 decodeFunctionData |
| M3 12 个工件引用 | 大小、CID raw SHA256、内容 keccak256、CID 字符串承诺均一致 | 读取归档原始字节 |
| M3 请求、响应、候选 | 两次SHA256均匹配 run 中记录 | request.txt、response.ndjson、solution.py原始字节 |
| M3 生成与验收源码 | 响应 solution = attempt源码 = Provider源码 = Evaluator源码 = 候选工件 | 原始源码字节比较，不仅比较屏幕显示 |
| M3 两笔结算输入 | complete job 7 / 8，reason与报告承诺一致 | 固定工具链 viem 离线解码 |
| M3 归档交易 | 12笔回执status=success，receipt/transaction hash一致 | 核对归档字段，不以文件中的verified=true代替独立解码 |
| M3 流式步骤 | 两次仅user_input、agent_response，观察到工具步骤0 | 逐行解析step_update.step_type；不推断通用工具禁用 |

M0 收尾的 `SHA256SUMS` 包含当时的源码与文档，而非只有历史日志。重读23项时，历史Makefile、README、验收矩阵、TASKS、UPSTREAM_DIFF与现版不同；它们已在后续正常开发中变更。对此不把整个旧清单伪报为现版一致，也不把可解释的后续修改当作历史证据被篡改。M1 / M2上述独立证据文件清单均一致。M3仍处于另一项开发工作的收尾阶段，尚不凭新增记录宣称其完整交付清单、全部页面复测或最终源码摘要已通过。

## 3. 主要数值

| 项目 | job 4 | job 5 | job 6 |
|---|---:|---:|---:|
| create gasUsed | 151809 | 151809 | 151809 |
| set-budget gasUsed | 55447 | 55447 | 55447 |
| approve gasUsed | 45921 | 45921 | 45921 |
| fund gasUsed | 93107 | 93107 | 93107 |
| submit gasUsed | 58766 | 58766 | 58766 |
| complete/reject gasUsed | 77633 | 77633 | 54108 |
| 任务总gasUsed | 482683 | 482683 | 459158 |
| 完整编排墙钟/s | 36.129 | 35.529 | 35.373 |
| 公开报告墙钟/s | 2.340 | 1.681 | 1.634 |
| 私有报告墙钟/s | 2.301 | 2.418 | 2.289 |

`gasUsed`来自真实回执，不使用Foundry测试函数gas替代。起止时间来自宿主run/execution字段，不使用链上timestamp差值。独立案例 `durationMs` 包括容器运行、检查与清理，不是solve函数微基准。三次过程含CLI、Kubo、容器、RPC与轮询，不能性能泛化。

| 项目 | job 7 | job 8 |
|---|---:|---:|
| 控制器CLI生成次数 | 1 | 1 |
| requestedModel | gemini-3.8-flash-low | gemini-3.8-flash-low |
| 实际模型字段 | null（unknown） | null（unknown） |
| input_tokens | 14505 | 14704 |
| output_tokens | 684 | 1629 |
| thinking_tokens | 640 | 1496 |
| cache_read_tokens | 0 | 0 |
| total_tokens | 15189 | 16333 |
| CLI调用墙钟/s | 12.232 | 15.962 |
| 完整编排墙钟/s | 52.370 | 51.849 |
| 总gasUsed | 482683 | 482683 |

Token读取真实result.usage，不能另加thinking_tokens到total_tokens、推算费用或把控制器CLI次数冒充接口内部请求数。两条记录均未报告实际model，不能据requestedModel宣称特定底层模型已核实。

## 4. 必须保留的失败和范围

- M0首次依赖安装EIDLETIMEOUT、Privy构建兼容和lint记录。
- M2首次前端类型检查失败：子进程ExecFile重载与低目标BigInt字面量；最终修正记录单独保留。
- M2首次plugin构建类型转换错误；最终build记录单独保留。
- M2首次`make test-scripted`：Storage fixture缺少余额区块字段导致ZodError，exit 2，未产生本轮新任务。
- M2最终综合脚本当时仍有6个Docker测试skip；独立`executor-entry-final`显式启用Docker后11项通过、0skip，不改前一日志。
- M2浏览器历史4次检查失败：3次Page.navigate超时，1次任务选择超时；最终19项通过不是删除历史失败的理由。
- M3首次live综合命令已产生job 7 / 8成功结算，随后在复核器`--mode`参数解析时exit 2；修正后的独立`make verify-live`exit 0。两记录一并保留，不重跑模型或资金操作。
- job 6是已知错误候选，交付verdict=fail、预期拒绝场景PASS，不互相冲突。
- RAM/pids配置已inspect实查，压力实验仍NOT_RUN。
- 执行器基础设施错误分类已经局部验证；已资助链上任务中注入错误并恢复的全链实验未验收。
- 密钥扫描范围仅公开开发私钥与助记词，不是通用秘密检测。
- 普通Docker与可信验收驱动依赖宿主内核和管理员；哈希与日志不是CPU执行的密码学证明。

## 5. 终稿回填与核对清单

1. 对新live闭环进行完整阶段交接与验收归档；此论文审查不得自行把项目AC-21、任务状态或M3整体完成标为PASS。
2. 按第6章表6-10计划，每模板独立运行10个live样本，保存失败与成功；独立case不作为独立模型样本。
3. 单独执行连续10次scripted回归，不与live合并计算模型成功率。
4. 固定并登记实际模型可核实字段、参数、提示词版本、轮数上限、镜像与policy；缺失字段保留null/unknown。
5. 每个样本回填CLI调用、真实usage、候选、公开/独立报告、CID、结算hash、逐笔gasUsed、失败类别与起止时间。
6. 全程、生成、测试、验收、结算时间分别采集，使用单调时钟。报告经验P95时公开n、计算法与原始数据；10次的小样本尾部估计不作SLA承诺。
7. 实测pending中断、重复事件、索引重建、范围重置、验收离线、基础设施故障与恢复；保存注入点和前后余额，确认无二次资金操作。
8. 回填浏览器签名交易及真实拒签/pending流程；客户端只读fixture不得替代钱包插件实测。
9. RAM/PID压力、跨宿主复现、真实网络确认统计、平台退出与完整恢复仍需独立证据；不从现有PASS推断通过。
10. 最终Word更新前重新检查证据截止时间、源码/证据摘要和当前验收版本，使“已测结果”“计划样本”“未来完成叙述”各自对应正确材料。

预写稿中【实测后回填】是明确占位，不能在最终提交时删除标记而保留空造数值。数据文件中M2 `runs` 和M3 `m3LiveRuns` 分开保存，绘图默认前三次scripted资金、案例与Gas；验收覆盖图为冻结M2的26/14。

论文所用本地来源及实验材料的逐文件SHA256快照保存在 `EVIDENCE_SNAPSHOT.json`。它仅固定本次读取的引用来源、数据与选定原始材料，不对整个开发工作区作完成声明，也不将书目网页元数据当作已经归档的全文字节。
