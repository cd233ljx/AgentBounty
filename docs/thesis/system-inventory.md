# 系统设计论文改写用的当前实现清单

核对时间：2026-10-11。本文只读检查当前代码、规格与冻结记录，不启动服务、不调用模型、不广播交易。依据为 `docs/SPEC.md`、`docs/TASKS.md`、`docs/UPSTREAM_DIFF.md` 和 ADR-0001～0003；统计口径分别保留 M2、M3 收尾快照。

## 一、可以写成已实现的模块

| 模块 | 当前职责与操作 | 当前代码 | 可引用的实现证据 |
| --- | --- | --- | --- |
| 任务与资金托管 | 保存 Client、Provider、Evaluator、预算、截止时间和两个承诺；按 Open、Funded、Submitted、Completed、Rejected、Expired 流转；完成分账、拒绝/到期退款 | `contracts/src/AgenticJobEscrow.sol`、`plugin/src/local/wallet.ts` | M1 120 合约测试；M2 job4～6、M3 job7～8 真实交易和历史余额 |
| 本地部署与身份核对 | Mock BOUNTY 6 位精度；500/500 BP；业务前 owner 冻结为零；写部署清单，核对环境 UUID、31337、创世块/部署块、运行时字节码、ABI 和角色 | `plugin/src/local/deploy.ts`、`manifest.ts`、`roles.ts` | `deployments/course-local.json`，M1 deployment-evidence；不要把 chainId 一项当作部署身份全部 |
| 本地角色钱包 | Client、Provider、Evaluator、Treasury 四角色；写操作白名单、零原生币、固定部署地址、预模拟、真实回执和区块一致性校验 | `plugin/src/local/wallet.ts`、`cli.ts` | M1 wallet 5 组负例与合约 19 个本地用例；非法调用多为发送前拒绝/模拟回滚，不是已广播失败交易 |
| 任务模板与运行控制 | 稳定去重、区间合并两模板；每个 4 公开案例、6 私有案例；创建、预算、approve、fund、生成、公开测试、打包、submit、验收 | `plugin/src/local/scripted.ts`、`live.ts`；`fixtures/python-function-repair/` | M2 两成功一拒绝；M3 两个 live 成功；控制器复用，模式单独记录 |
| 真实模型适配 | agy CLI 在新建空目录生成单个 JSON 源码；90s、1MiB 输出、最多 3 轮；每轮保存请求/响应/候选/公开报告；过滤工具及未知事件 | `plugin/src/local/agy.ts`、`scripted.ts` | M3 两次 CLI 生成，每任务 1 次；requestedModel 有值，reportedModel=null；`modelCalls` 是控制器 CLI 生成次数 |
| 内容存储 | 固定 Kubo 导入参数；上传后独立读取核对原字节、大小、CID、内容 keccak、CID 字符串承诺；限制本地 HTTP 与逻辑路径；归档恢复拒绝符号链接 | `plugin/src/local/storage.ts`、`demo-schema.ts` | M2 storage9；M3 storage 扩为11，是 adapter24 的组成部分；M2 18 引用/15 唯一 CID，M3 12 引用 |
| 受控 Python 执行 | 固定 digest，`solve(value)`，strict JSON；每案例独立无网非 root 容器；可信驱动生成报告；输出/时限/容器启动错误分类 | `services/executor/runner.py`、`wrapper.py` | M2 executor11，含真实 Docker 检查；runtime-boundaries、stdout 伪造、超时、125退出、无镜像等记录 |
| 独立验收与结算 | Evaluator 获取已提交交付，在独立目录运行私有案例；生成绑定任务、交付、规则、镜像的报告；pass complete、fail reject，基础设施故障不裁为交付失败 | `plugin/src/local/evaluate.ts` | 五任务 evaluator/execution 与 report 工件、结算 calldata；job6 私有2/6后退款100 |
| 证据复核与聚合 | 重算工件哈希，核对 CLI 字节链、执行案例/规则、链上任务承诺、receipt、真实 calldata、历史区块余额；筛部署、取最新30任务 | `plugin/src/local/verify-scripted.ts`、`verify-evidence.ts`、`dashboard.ts` | M2 verify；M3 live-verify-final 与 historical-and-live-verify；同一区块取任务与余额 |
| 中文工作台 | `/local`，左任务列表/状态筛选，中间4标签，右角色余额、工件与已确认交易；刷新，钱包只读连接，错误清空旧快照，未核验隐藏代码/报告/模型宣称 | `frontend/src/components/local-workbench.tsx`、`app/local/page.tsx`、`lib/local-demo.ts` | M2 browser19/4截图；M3 browser25/6截图，页面访问本地，无浏览器签名交易 |
| 数据接口 | 唯一新增 HTTP GET `/api/local-demo`；固定工具链 Node 固定脚本，15s、2MiB；响应 schema、no-store/nosniff；失败503，通用错误文案 | `frontend/src/app/api/local-demo/route.ts` | M2 API 在线200与停 Anvil 后实际503；M3 真实浏览器在线200 |

当前 `Makefile` 默认 `PROFILE=course-local-scripted`、`MODE=chain`；`up` 接受 scripted/live 两 profile，但只启动 Anvil/Kubo。模型必须经显式 `test-live` 或 `demo-success MODE=live` 调用。Web API 的环境门禁仍是 `APP_PROFILE=course-local-scripted`，它可以聚合两个模式的记录，不能写成“live profile 自动启动全栈”。

## 二、页面与接口边界

真实课设入口 `/` 在本地 profile 重定向 `/local`。工作台标签准确名称为“执行时间线”“代码交付”“代码差异”“独立验收”，已确认交易和 CID 在右侧信息栏，不能写成第五个独立交易标签。页顶展示当前区块、链上任务总数、当前列表完成数、托管合约余额。任务最多展示最新30个，链上总数不等于当前列表数。切换任务会将标签重置为时间线。

上游保留的 `/jobs`、`/jobs/[id]`、`/create`、`/agents`、`/agents/[address]`、`/faucet`、`/skill` 和 Relay/WebSocket 源码可在设计沿革中交代，但现有本地证据只覆盖 `/local`。不应把上游路由存在描述为本地多页面 CRUD 业务全部完成，更不能用截图代替 Relay/Indexer/MCP 接入证据。

CLI 接口：`address`、`status`、`balances`、`job ID`、`receipt HASH`；写操作 `create EXPIRY COMMITMENT [PROVIDER]`、`set-provider`、`set-budget`、`approve`、`fund [EXPECTED_RAW_BUDGET]`、`submit`、`complete`、`reject`、`claim-refund`。`dev-time` 必须显式环境 UUID。所有金额传原始整数，前端 `formatBounty` 做6位格式化，未使用浮点累计资金。

## 三、数据设计中应出现的实体与字段

| 实体 | 关键字段 | 关联/约束 |
| --- | --- | --- |
| Deployment | environmentId、chainId、genesisHash、deployBlock/hash、合约地址/运行时代码哈希、ABI 哈希、owner/treasury/费率、roles | 环境身份；31337；owner零；BOUNTY6位；实际清单还可有 Anvil instanceId |
| Job | client、provider、evaluator、budget、expiredAt、description、deliverable、hook、status | description 与 deliverable 是 CID 字符串 keccak 承诺；hook本地零地址；非法ID在应用层拒绝 |
| Scope | environmentId、chainId、escrowAddress、jobId | 跨运行、工件、报告共同复合关联键；jobId十进制字符串 |
| ArtifactRef | cid、contentHash、hashAlgorithm、byteLength、mediaType、logicalPath；归档扩展 kind、cidCommitment | 文件最多262143B；相对逻辑路径；内容哈希与 CID 承诺各自核对 |
| TaskManifest | schemaVersion、taskType、templateId/Version、client/evaluator、inputArtifacts、allowedPaths、runtimeImageDigest、evaluationPolicy、createdAt | 输入工件两个；唯一 allowedPaths=`src/solution.py`；policy/cases哈希与 strict-json接口 |
| DeliveryManifest | scope、taskManifestCid、provider、runId、mode、files、publicTestSummary、agentMetadata、createdAt | 单个候选文件；scripted模型0、固定 controller；live尝试次数与调用次数相等 |
| VerificationReport | scope、evaluator、task/delivery CID、deliveryCommitment、evaluationPolicyHash、runtimeImageDigest、verifierVersion、verdict、summary、cases、startedAt/finishedAt | verdict分 pass/fail/infrastructure_error；每案例ID/结果/耗时/期望与观测输出哈希 |
| DemoRun | runId、scope、templateId、mode、modelCalls、scenario、status/stage、logs、source、artifacts、transactions、publicTests、verification、余额与区块、settlement | run.status=PASS是流程按预期结束，不等于交付通过；拒绝退款也可以PASS |
| ModelAttempt | attempt、start/finish、status、request/response/candidate 路径和 SHA256、publicReportPath/verdict、usage | 1～3按顺序；所有已启动尝试保留；requestedModel/reportModel分开 |
| Dashboard | fetchedAt、deployment、chain(blockNumber/timestamp/jobCount)、roles、balances、jobs[] | 当前链上状态与已归档运行结果分开；未核验运行敏感详情隐藏 |

## 四、已有截图与可支撑的图表

截图来源：M2 `evidence/m2-20261010-demo/screenshots/2026-10-10T13-38-51-921Z-*.png`，成功差异/拒绝报告各1366×768、1920×1080。M3最终六张在 `evidence/m3-20261010-agy/screenshots/2026-10-10T14-24-11-924Z-*.png`，live成功差异、live时间线、真实拒绝报告各两尺寸；应优先用最终而非14:23:44首次失败过程截图。

| 图形 | 支撑数据及推荐标注 | 直接来源 |
| --- | --- | --- |
| 图6-1三次任务资金去向 | job4/5 Provider90、Evaluator5、Treasury5；job6 Client退款100，单位BOUNTY | `experiment-data.json:runs[].fundsBounty`，对应 M2 evidence 的历史余额 |
| 图6-2公开/独立案例结果 | job4/5=4/4与6/6；job6=2/4与2/6；两组分开，不把40/50案例当独立随机样本 | `experiment-data.json:runs[]` |
| 图6-3真实生成与任务结果 | job7/8各CLI1，公开4/4、私有6/6、6交易、6工件引用；全流程52.370/51.849s | `experiment-data.json:m3LiveRuns[]`；M3 final-summary与对应两run |
| 图6-4按操作Gas | create151809、budget55447、approve45921、fund93107、submit58766、complete77633/reject54108；success总482683/reject459158 | `experiment-data.json:runs[].operations`，M3success相同；receipt.gasUsed |
| 图6-5两次验收快照 | M2=26 PASS/0FAIL/14NOT_RUN；M3=27/0/13，AC-21变化 | 各自 `evidence/m2-20261010-demo/final-summary.json`、`evidence/m3-20261010-agy/final-summary.json`；不要用 JSON 中旧 acceptance.sourcePath 指向当前状态解释26/14 |
| 新图6-6五任务耗时 | 全流程 job4～8=36.129、35.529、35.373、52.370、51.849s；私有验收=2.301、2.418、2.289、2.588、2.541s；成组散点/柱图，不能全流程减不相容片段 | M2 experiment-data，M3两run `evaluator/execution.json`；job7公开1.790s、job8公开1.582s，CLI12.232/15.962s另表列 |
| 新图6-7模块检查 | 合约120、M2storage9、executor11、M3adapter24、M3browser25，分别列计数单位；adapter24含agy7/live-evidence6/storage11，与M2storage9有重合 | M1contracts-full.log、M2scripted-e2e-final/executor-entry-final.log、M3adapter-tests-final.log/browser-checks.json |

`experiment-data.json` 已逐run核对源文件 SHA256、mode、jobId、finish时间、6笔receipt.gasUsed合计、6工件大小，五run匹配；生成时间14:50:30 UTC晚于M3两run结束。它的 `runs` 仍仅是原M2三任务，`m3LiveRuns` 是另列两任务。后来的 job9 是M3 scripted退款回归，不能静默加入M2原始三任务样本。M3 browser快照抓到job9为Submitted，而最终回归完成为Rejected，系不同采样时点；截图与全流程结论不要混用为同一区块状态。

## 五、写作上应保留的精确边界

六态、截止相等、fee舍入与非法ID的合约行为不能替换为理想设计。原合约允许迟到 fund/submit，本地钱包增加截止拦截；`JobCompleted` 事件没有 reason，报告绑定读实际 calldata。approve只授权，fund才转预算。拒绝后的前后净余额0不等于从未托管。单 evaluator 仍是信任主体，Docker共享宿主内核，agy plan/sandbox也不等同宿主强隔离。当前M3真模型结果支撑“两模板各一次实际成功”，无真实多轮重试、十次稳定性或P95证据。程序测试数、浏览器检查数、业务任务数分别统计，不能相加宣传独立样本总数。
