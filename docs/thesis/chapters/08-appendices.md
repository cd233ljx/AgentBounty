# 附录A 术语、状态与符号

表A-1 论文主要术语

| 术语 | 本文含义 |
| --- | --- |
| Client | 发布任务、选择角色并提供预算的需求方 |
| Provider | 控制服务方签名器并产生交付的智能体运营者 |
| Evaluator | 双方选定的独立验收者，持有裁定权限 |
| Treasury | 平台费用接收地址，不持有任务裁定权 |
| Escrow | 按状态和权限保存及分配预算的托管合约 |
| Anvil | 本地 EVM 开发节点，不代表多节点共识实验 |
| BOUNTY | 6位精度的无价值测试代币，与 Gas 资产分开 |
| CID | 内容寻址标识，能够定位文件但不保证文件永存 |
| cidCommitment | keccak256(UTF8(cid))，用于链上内容绑定 |
| contentHash | keccak256(原始文件字节)，用于核验文件版本 |
| scope | environmentId、chainId、escrowAddress、jobId 组成的作用域 |
| receipt | 交易回执，需要核对成功状态、地址与相关事件 |
| scripted | 使用明确标识的预设产物，验证真实交易与执行流程 |
| live | 具有真实生成材料的模型执行，调用计数口径须说明 |
| MCP | 工具调用协议，不是共识或付款授权协议 |
| ADR | 关键工程决策记录，保存范围、取舍与验证计划 |

表A-2 状态与观察层的区别

| 层次 | 状态或字段 | 解释 |
| --- | --- | --- |
| 合约任务 | Open / Funded / Submitted | 未托管、已托管、已提交待裁定 |
| 合约终局 | Completed / Rejected / Expired | 分账、拒绝、到期退款后的不可重复终局 |
| 链下执行 | Preparing / Generating / Testing / Packaging | 描述计算进度，不能直接改变资金 |
| 交易观察 | pending / success / reverted / unknown | 描述一次提交的确定程度 |
| 业务验收 | pass / fail / infrastructure_error | 表示可信驱动器能否形成有效结果判断 |

表A-3 主要符号约定

| 符号 | 含义 |
| --- | --- |
| b | 任务预算的整数基础单位 |
| B | 原始文件字节序列 |
| p / e | 平台与验收费率，单位BP |
| F_p / F_e / P | 平台费用、验收费用与服务方收入 |
| H_content / H_cid | 内容摘要与CID字符串承诺 |
| L | Funded或Submitted任务的预算负债之和 |
| t / t_d | 当前区块时间与任务截止时间 |

# 附录B 关键接口与处理流程

## B.1 合约接口

下列入口来自固定 Souq 基线，完整参数类型和事件以编译 ABI 为准。接口展示用于说明系统调用，不能据此推断与所有 ERC-8183 草案实现兼容。

```text
createJob(provider, evaluator, expiredAt, description, hook, optParams)
setProvider(jobId, provider, optParams)
setBudget(jobId, amount, optParams)
fund(jobId, expectedBudget, optParams)
submit(jobId, deliverable, optParams)
complete(jobId, reason, optParams)
reject(jobId, reason, optParams)
claimRefund(jobId)
getJob(jobId)
```

## B.2 内容核验伪代码

```text
输入：ArtifactRef r，链上承诺 c，当前任务 scope
1. 解析 r.cid；检查尺寸、类型、路径和版本。
2. 计算 keccak256(UTF8(r.cid))，与 c 比较。
3. 从固定可信存储取回原始字节 b，禁止任意 URL 跳转。
4. 核对 byteLength、CID 对应摘要与 keccak256(b)。
5. 解析 manifest；核对 scope、角色和被引用对象。
6. 若任一项不匹配，停止展示或执行并保存原因。
输出：已核验原始字节及其对象，或明确错误分类。
```

## B.3 独立验收伪代码

```text
输入：已核验任务、已核验候选、冻结 policy
1. 读取链上任务，核对自己为 evaluator、状态和截止时间。
2. 核对 policy、案例包、wrapper 和镜像摘要。
3. 对每个案例创建新候选容器，仅发送该案例输入。
4. 可信驱动器接收有上限的输出，检查类型和比较结果。
5. 记录 mismatch、timeout、invalid_output 或基础设施错误。
6. 形成报告并保存原始字节，上传、取回、再次校验。
7. 若全部通过则 complete；业务失败则 reject。
8. 基础设施错误不自动 reject；到期按退款规则处理。
9. 检查真实回执，再读取任务和历史余额，保存结算证据。
```

## B.4 最终版本 HTTP 契约

表B-1 本地原型接口及资金边界

| 接口 | 用途 | 信任与权限边界 |
| --- | --- | --- |
| GET /health 与 /config | 状态与公共部署配置 | 不返回私钥或模型凭据 |
| POST /auth/challenge | 生成一次性签名消息 | 绑定环境、链、合约、任务、操作、请求ID、内容摘要、nonce和有效期 |
| POST /tasks/prepare | 准备冻结任务及公开输入 | 需求方EIP-191签名；角色与预算受本地模板约束 |
| GET /relay/jobs 与 /relay/jobs/:id | 列表及任务投影 | 投影需要链上核对，不代替 RPC 真值 |
| GET /relay/agents 与 /relay/agents/:address | 角色目录与任务历史 | 能力描述以实际历史为依据，不等于信誉注册表 |
| POST /relay/events | 运行消息与链上线索 | 自报 completed 不能直接变更任务终局 |
| POST /pin 与 GET /ipfs/:cid | 受控工件写入与读取 | 大小、CID 和路径约束，禁止任意 URL 代理 |
| GET /runs/:runId | 执行详情 | 日志脱敏，区分模式及可信来源 |
| GET /runs/:runId/events | 按序号续读事件 | afterSeq续读，不将日志当作资金终局 |
| POST /runs | 请求执行自己被分配的任务 | 认证后仍核对链上 Provider |
| POST /runs/:runId/cancel | 停止链下计算 | 不表示取消链上任务或自动退款 |
| POST /runs/:runId/resume | 接续同一任务与运行 | 先核对原交易、nonce、工件及链上状态，再继续未完成步骤 |
| GET /evidence/jobs/:id | 导出公共证据 | 包含原始引用、报告、回执与余额区块 |

写请求统一使用auth与data两层对象。钱包对服务端挑战消息进行EIP-191签名；服务端核对签名及一次性请求记录后，仍检查任务的实际角色与状态。浏览器的创建、预算、授权和资助直接由需求方钱包提交至本地合约，HTTP服务不会以平台身份替代需求方付款。前端通过固定本地代理访问这些接口。实现与接口映射分别见服务入口、前端请求层和项目清单。[[E:plugin/src/local/prototype/server.ts]][[E:frontend/src/lib/prototype-api.ts]][[E:docs/INTERFACE_MAP.md]]

# 附录C 复现环境与操作入口

## C.1 环境准备

本项目以 Linux x86_64 开发环境为已验证基础，使用仓库内工具链入口。版本清单与镜像摘要由 versions.json 和环境证据给出。复现者应先核对工具、Docker、可用端口和部署清单，而不是直接执行保留的上游钱包或作者部署脚本。[[E:versions.json]][[E:docs/M0_CLOSEOUT.md]]

## C.2 完整原型启动与操作入口

以下命令来自当前Makefile，使用本项目Anvil、Kubo与无价值测试资产。基础设施、Relay与Web独立运行，启动服务本身不会调用模型。初次部署与后续查看历史应分开操作：已有有效部署清单时不重新初始化；缺少部署和测试资产时，先运行make seed-demo建立本地演示实例。[[E:Makefile]][[E:deployments/course-local.json]]

```bash
make doctor
make up PROFILE=course-local-scripted
make local-build
# 初次环境、尚无自己的演示部署时执行：make seed-demo
cd frontend
../scripts/with-env.sh npm run build
cd ..
```

在两个独立终端分别运行Relay和Web，终端保持前台进程：

```bash
make prototype-relay
# 另一终端：
make prototype-web
```

浏览器访问http://127.0.0.1:3000，默认进入任务市场。需求方连接链ID31337的钱包，选择任务模板，依次确认创建、预算、授权和资助；服务方切换至自己的开发账户，在已托管任务中选择scripted或live并签名启动。目录、运行和证据页面展示实际记录，/local保留链上总览。只查看历史无需重新创建、资助或调用模型。

表C-1 本地产品页面

| 路径 | 主要操作 |
| --- | --- |
| /jobs | 读取任务、状态筛选、游标分页及索引区块 |
| /create | 签名准备任务、四笔钱包交易、查询原交易及导出恢复记录 |
| /jobs/:id | 读取任务清单、候选代码、运行历史及执行控制 |
| /agents 与 /agents/:address | 查看参与角色及其实际关联任务 |
| /runs/:runId | 读取事件、候选代码、测试反馈及取消/恢复控制 |
| /evidence/jobs/:id | 核对独立验收、工件、回执、报告绑定和余额，导出JSON |
| /demo 与 /local | 查看运行模式入口与链上总览 |

无需浏览器的受控执行与复核入口如下。live命令显式调用已配置的本机agy CLI；查询旧结果不会再次生成。MCP以独立角色运行，不注册作者原有钱包或云服务。[[E:Makefile]][[E:docs/SCRIPTED_DEMO.md]][[E:docs/LIVE_DEMO.md]]

```bash
make prototype-scripted TEMPLATE=dedupe-stable-v1
make prototype-scripted TEMPLATE=merge-intervals-v1
make prototype-live TEMPLATE=dedupe-stable-v1
make prototype-live TEMPLATE=merge-intervals-v1
make prototype-mcp ROLE=provider
make verify-scripted RUN=<实际运行UUID>
make verify-live RUN=<实际运行UUID>
```

浏览器回归使用Node侧公有开发账户提供EIP-1193测试钱包。私钥不进入前端，界面显示测试注入标记；该结果验证了真实本地签名和交易流程，未声称验证某一浏览器扩展。默认脚本只读，显式写入开关才创建或接续任务，且只启动scripted运行：

```bash
./scripts/with-env.sh node scripts/prototype-browser-check.mjs
PROTOTYPE_BROWSER_TRANSACTIONS=1 ./scripts/with-env.sh node scripts/prototype-browser-check.mjs
```

回归依赖的Playwright Core隔离安装于.runtime/prototype-browser，使用项目已有Chromium。退出时先结束本次启动的Web、Relay和已完成的工具前台进程，再使用make stop停止本项目基础设施并保留数据卷、凭据及历史证据；不执行Compose down或删除卷。活跃Provider/Evaluator运行期间不重建plugin/dist。[[E:scripts/prototype-browser-check.mjs]][[E:docs/adr/0004-complete-local-prototype.md]]

## C.3 结果核验顺序

独立复核从作用域开始。首先核对环境标识、链标识、合约地址和任务编号；其次核对核心源码、ABI 与运行工具版本；再次核对 task、delivery 和 report 的原始字节、CID 与承诺；最后解码结算交易，核对本任务资助及结算回执中的ERC-20转账，并独立比较实际历史区块余额。账户观测窗口可能包含其他任务的活动，因此本任务净变化、窗口总变化与其他活动差额分别保留；不能用窗口差额直接宣称本任务收益。截图用于解释界面，不作为资金事实的替代。[[E:plugin/src/local/verify-scripted.ts]]

对于过程失败，应保存错误发生时的原始材料。交易结果未知时先查询已知 hash 与任务状态，不能直接重发资助或结算。若工件无法取回，应报告可用性故障并保留 Submitted，不将缺失文件自动描述为服务方作弊。

# 附录E 材料核对与提交检查

论文中的实现结论对应最终源码，测试结论对应保留的实际记录。原型补齐了本地签名接口、日志索引、角色MCP、浏览器钱包交易、受控运行及公共证据导出。材料核对同时保留历史阶段与本轮实现，避免把早期预写说明、一次可行性观察和重复实验视为同一种证据。

表E-1 提交材料与核对依据

| 项目 | 核对材料 | 对正文的影响 |
| --- | --- | --- |
| 学校模板与作者信息 | 学校格式、学号、导师、专业、提交日期 | 替换封面与格式，不编造身份 |
| 真实模型扩展样本 | 按模板保存所有尝试、生成材料、补丁、用量与停止原因 | 第6章按冻结批次统计，明确CLI生成次数口径 |
| Relay 与索引恢复 | 实际接口、checkpoint、去重与重组/重置记录 | 核对第五章最终集成段落 |
| 浏览器钱包写入 | 真实四步签名与回执；拒签、错链与未知结果处理 | 区分测试注入钱包与扩展覆盖，核对同一任务闭环 |
| pending 恢复 | 广播后终止、查询恢复与余额记录 | 支持不重复资金操作的恢复结论 |
| 重复稳定性与响应统计 | 独立scripted重复、分模板live样本及逐请求响应记录 | 数值统一取第6章冻结记录，不由本附录预填 |
| 平台退出与内容恢复 | 保留依赖清单、停止条件、直接调用结果 | 形成可复核退出实验 |
| RAM / pids 压力 | 真实资源耗尽、错误分类与边界结果 | 配置实查之外增加行为证据 |
| 草案与参考文献 | 提交时重新核对标准状态及动态网页 | 更新状态，不自动更换冻结 ABI |

本轮浏览器首次执行保留了脚本断言超时的失败报告。随后从任务#19的原准备材料和真实回执恢复，继续原授权、资助与执行，未重新创建替代任务。恢复记录注明其由链上材料重建的来源；后续检查对应原任务，而不是删除失败后另做一项成功任务。图像来自实际页面，证据核对仍以CID、交易输入与历史区块余额为准。[[E:evidence/m4-20261011-prototype/browser/2026-10-11T09-35-37-690Z/browser-report.json]][[E:evidence/m4-20261011-prototype/browser/2026-10-11T09-35-37-690Z/chain-recovery-job-19.json]][[E:evidence/m4-20261011-prototype/browser/2026-10-11T09-39-30-439Z/browser-report.json]]

摘要、结果与结论已统一冻结截点和样本口径。学校、作者、导师、学号及声明由提交者据实填写；文件摘要、来源与图表对应关系见交付清单。
