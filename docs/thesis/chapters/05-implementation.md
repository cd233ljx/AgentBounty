# 第5章 系统详细设计与实现

本章按系统模块说明实现，重点展示任务怎样进入托管、形成候选、完成独立验收，以及用户怎样查看结果和处理异常。实现沿用Souq的合约业务，在本地钱包、Kubo、受控执行与生成适配上补齐HTTP服务、索引、角色MCP、浏览器交易和持久Worker。说明以2026年10月11日的原型源码为依据，测试结果在第六章结合真实记录展开。

## 5.1 工程组织与部署实现

### 5.1.1 工程目录及模块边界

系统保留Souq的contracts、plugin、relay和frontend布局。合约工程提供托管、测试资产和编译ABI；plugin的local子目录实现部署、钱包、存储、执行与复核，prototype子目录组织完整本地应用；services/executor运行候选程序；fixtures保存冻结模板；frontend提供产品页面及早期/local工作台。目录划分使一项业务可以从页面参数追踪到角色进程与合约调用。

表5-1给出主要实现文件及职责。模块通过部署清单和数据契约衔接，任务控制器不直接拼接候选执行命令，前端也不直接读取任意归档目录。

表5-1 系统工程目录及实现职责

| 模块 | 主要文件或目录 | 实现职责 |
|---|---|---|
| 合约 | contracts/src/AgenticJobEscrow.sol | 沿用上游任务状态、权限与结算 |
| 测试资产 | contracts/src/MockBounty.sol | 六位精度的无价值预算代币 |
| 部署与配置 | plugin/src/local/deploy.ts、manifest.ts | 部署、ABI 导出、环境核验 |
| 钱包与交易 | plugin/src/local/wallet.ts、cli.ts | 限定调用、角色检查、回执确认 |
| 数据与存储 | demo-schema.ts、storage.ts | JSON 契约、CID、摘要与副本 |
| 服务方控制 | scripted.ts、agy.ts、live.ts | 准备任务、生成候选、公开测试、提交 |
| 独立验收 | evaluate.ts、services/executor | 核对交付、执行案例、形成报告 |
| 查询与复核 | dashboard.ts、verify-scripted.ts | 链上查询、记录关联、结果核验 |
| 中文工作台 | frontend/src/components/local-workbench.tsx | 列表、四个内容标签与证据面板 |
| 本地HTTP与认证 | prototype/server.ts、auth.ts | 公共配置、目录、签名挑战、幂等和导出 |
| 索引与事件 | prototype/indexer.ts | RPC日志、checkpoint、去重及链回退重建 |
| 持久运行 | prototype/runtime.ts、journal.ts | 独立Worker/Evaluator、进程归属与原交易恢复 |
| 角色MCP | prototype/mcp.ts | 标准stdio连接、工具注册与受限直接操作 |
| 产品页面与钱包 | prototype-app.tsx、prototype-api.ts、prototype-wallet.ts | 市场、创建、详情、运行、目录、证据及注入式钱包 |

核心托管复用固定Souq提交；钱包和内容调用在既有模块边界内改造；执行器、冻结模板、中文页面、Node协调服务和持久调度为本地新增内容。上游relay源码保留以说明来源，当前主线没有要求重建作者的云基础设施。Node服务复现本次需要的目录、通知和运行接口，实际合约语义始终以共享编译ABI为准。[[E:docs/UPSTREAM_DIFF.md]][[E:docs/adr/0004-complete-local-prototype.md]][[R:souq-escrow]]

### 5.1.2 环境准备与服务部署

工程使用 scripts/with-env.sh 选择固定 Node、Foundry 和 Python。合约编译后导出 ABI，再部署 MockBounty 与 Escrow，随后核对角色地址、费用与管理权限。运行环境将清单、编译产物和实际实例连接，其他模块从同一清单加载地址。

图5-1给出本地部署关系。Anvil 提供链上 RPC，Kubo 提供工件 API 与网关，Web 提供查询界面，Provider 和 Evaluator 使用各自交易入口。候选容器由执行器按案例创建，在执行结束后清理。

![图5-1 系统本地部署与服务调用关系](../figures/fig5-1-deployment.png)

宿主发布端口绑定127.0.0.1：Anvil为8545、Kubo API为5001、网关为18081、Web为3000，新增Node协调服务为8787。图5-1保留基础部署关系，完整进程组成见第4章图4-3。Kubo运行于offline模式，工件往返使用本地节点与归档副本。停止入口使用Compose stop，保留链与存储数据，为历史读取和任务复核提供条件。[[E:infra/compose.local.yaml]][[E:scripts/with-env.sh]][[E:versions.json]]

### 5.1.3 部署清单与配置加载

部署清单保存 environmentId、chainId、genesisHash、合约地址、部署区块、运行代码哈希、ABI 哈希和角色配置。钱包加载后先检查当前链及合约，再检查预算代币、Treasury 和费率。不同本地环境即使复用了相同任务编号，也通过 environmentId 区分。

MockBounty 的 decimals 为6，100 BOUNTY 对应100000000基础单位；公开 mint 用于初始化本地无价值资产。演示实例在业务开始前核对500/500 BP 并放弃 owner 管理权限，使运行期间费用配置保持固定。[[E:contracts/src/MockBounty.sol]][[E:plugin/src/local/deploy.ts]][[E:plugin/src/local/manifest.ts]][[R:openzeppelin]]

配置加载失败时停止写入。这样可以在签名前发现链重置、ABI 不匹配或错误合约地址，避免问题直到交易执行阶段才暴露。错误信息给出配置核对方向，公开响应不返回凭据。

## 5.2 任务发布与预算托管模块

### 5.2.1 输入数据与任务准备

任务发布组织模板、参与角色、预算和截止时间。本地原型固定100 BOUNTY与部署清单中的角色，浏览器选择两个实际模板之一，并选择有效期；默认有效期为3600秒，截止值从最新RPC区块时间计算。POST /tasks/prepare由Client签署业务消息，读取冻结说明、初始错误源码和公开案例，生成TaskManifest。输入工件先上传并取回核验，再写入清单，形成description的CID承诺。固定角色与预算降低现场演示的配置负担，页面同时明确显示这一约束。

任务内容与链上创建分两步组织。清单在任务编号生成前完成，因而不嵌入自身 CID 或尚不存在的 jobId；创建成功后，控制器从回执获得 jobId，补全运行记录的 scope。这一顺序避免任务清单和创建交易之间出现互相依赖。

表5-2列出发布输入及处理。金额使用整数基础单位，地址按以太坊地址校验，截止时间采用链上规则。直接指派使服务方在托管前已经确定，可以据链上角色检查是否接单。

表5-2 任务发布输入及校验处理

| 输入 | 约束 | 处理结果 |
|---|---|---|
| templateId | 两个冻结模板之一 | 加载对应说明、源码、公开案例和 policy |
| client / provider / evaluator | 地址合法，角色符合合约要求 | 写入任务内容并用于链上授权 |
| budget | 十进制整数基础单位 | 设置预算并与后续 expectedBudget 比较 |
| expiredAt | 满足创建及应用接单时间条件 | 保存截止时间，运行前再次核对 |
| allowedPaths | 固定 src/solution.py | 限定候选交付范围 |
| description | 已核验 TaskManifest 的 CID 承诺 | 写入链上任务内容字段 |

发布处理流程见图5-2。图中每个交易步骤均等待确认，任务创建、预算设置、授权与实际托管分别形成记录。

![图5-2 任务发布与预算托管处理流程](../figures/fig5-4-publish.png)

创建成功后任务为 Open；设置预算只改变预算字段；approve 只改变 Token 授权；fund 成功才将预算转入 Escrow 并进入 Funded。用户查看任务时，需要同时理解这四步的结果，不能将授权完成显示为托管完成。

### 5.2.2 角色钱包与受限调用

LocalWalletAdapter 提供 getAddress、sendContractCall 和 waitForReceipt。调用目标限定为当前清单中的 Token 或 Escrow，原生币 value 为零，Escrow 方法限定为任务生命周期。适配器解码参数，再重新编码比较，以检查调用是否符合规范。

写入前读取当前 Job，检查调用者、状态、预算和必要参数。fund 比较 expectedBudget，submit 核对 Provider，complete 与 reject 核对 Evaluator；不存在的 jobId 先经过范围检查。对 fund 与 submit，应用层另加到期检查，并在错误说明中保留与原合约边界的区别。[[E:plugin/src/local/wallet.ts]]

表5-3按操作归纳模块处理。角色检查在应用入口处改善错误反馈，合约在交易执行时再次实施最终约束。

表5-3 主要写操作的应用处理

| 操作 | 入口角色与前提 | 确认后保存内容 |
|---|---|---|
| create | Client；参数、模板与清单有效 | JobCreated、jobId、任务承诺 |
| set-budget | Client或Provider；Open，演示由Client发起 | 当前预算与预算交易 |
| approve | Client；预算有效 | Token 授权回执 |
| fund | Client；Open、Provider 已设置、预算一致 | Funded 状态与托管结果 |
| submit | Provider；Funded、交付已核验 | deliverable 与 Submitted |
| complete / reject | Evaluator；允许裁定、报告有效 | 终局、报告承诺、历史余额 |
| claimRefund | 允许退款状态且已经到期 | Expired 与退款回执 |

### 5.2.3 回执处理与任务编号获取

CLI 根据固定子命令组织调用，创建编号从成功回执中的 JobCreated 取得。交易返回哈希后等待执行回执，核对 success、发送者、目标合约、区块及规范链，再记录交易。控制器仅在该步骤完成后推进业务阶段。[[E:plugin/src/local/cli.ts]]

等待超时保留已知哈希，提示先查询原交易。预算托管和结算不是普通幂等查询，结果未知时直接重新发送可能产生重复尝试。基础CLI用于直接操作，持久Worker另以交易预记录、任务锁和签名账户锁处理跨进程恢复，具体过程见5.8节。

下面按角色给出 CLI 子命令与参数。JOB_ID 来自实际回执，承诺来自已核验工件，验收地址从部署清单加载。

```text
Client:    create EXPIRY TASK_COMMITMENT PROVIDER
Client:    set-budget JOB_ID 100000000
Client:    approve JOB_ID
Client:    fund JOB_ID 100000000
Provider:  submit JOB_ID DELIVERY_COMMITMENT
Evaluator: complete JOB_ID REPORT_COMMITMENT
```

### 5.2.4 浏览器分步交易与恢复

prototype-wallet.ts把创建分为create、budget、approve、fund四步。页面先取得公开配置与准备清单，钱包检查当前账户和31337网络，再由verifyDeployment核对genesis、部署区块及两个合约运行代码哈希。配置和ABI来自同一接口，但网络与代码仍向RPC独立读取，签名前可以发现错误实例。

每一步发送前重读相关链上条件。预算设置以后，授权与资助都比较当前budget；资助再检查allowance、Client余额和期限。调用通过viem的custom注入式钱包传输完成，用户钱包签署实际合约交易，服务器不接收用户私钥。createJob的jobId由固定Escrow的JobCreated回执确定，不从页面计数猜测。处理次序见图5-3。[[E:frontend/src/lib/prototype-wallet.ts]]

![图5-3 浏览器创建、定价、授权与资助的分步确认](../figures/fig5-12-wallet.png)

CreationJournal保存environmentId、Escrow、Client、Preparation和四个步骤，localStorage键同时包含环境、合约和账户。钱包调用前先保存nonce、intentBlock和pending状态，获得hash后再次同步保存，再等待回执。页面重载或等待超时后，confirmCreationStep查询原hash，核对发送者、目标、value和解码参数，成功才更新confirmed。已有hash、pending或reverted步骤不走新发送分支。

钱包拒签时当前步骤未产生新hash，已确认的前序步骤保留。已知hash但无回执时显示查询原交易入口；明确回滚保存原hash并说明原因，不自动创建替代交易。若页面在钱包返回hash前中断，已存nonce和intentBlock可用于扫描有限的128个区块，按原Client与nonce定位候选交易，再核对目标和完整调用参数。找不到可靠结果、扫描窗口过长或浏览器记录被清除时，保留暂停并提示核对钱包历史，不能把未找到hash视为可以重发。该恢复仍依赖保留下来的浏览器记录，localStorage不承担独立钱包的持久性保证。

图5-4展示创建页的实际分步结果。模板、角色、预算和截止时间位于交易步骤之前，步骤卡片保留hash与确认信息；只有资助成功才显示任务已托管。

![图5-4 实际创建页面与四步资助确认](../figures/fig5-19-create.png)

图5-5放大创建页的确认区域。任务19的创建、预算、授权和资助分别落在120—123区块，每一步具有自己的交易hash；其中预算步骤在钱包响应丢失后查询原nonce并恢复确认，没有再次发送同一资金操作。界面把已完成步骤保留下来，下一次操作从明确的链上结果继续。

![图5-5 创建任务的四步真实确认记录](../figures/region-create-confirmed-receipts.png)

## 5.3 工件存储与数据管理模块

### 5.3.1 数据契约实现

demo-schema.ts 以 zod 定义 Task、Delivery、Verification、Artifact 和 Run。通用 scope 包含环境 UUID、chainId=31337、Escrow 地址和十进制 jobId。Task 固定模板、两个输入工件与单一路径；Delivery 只允许一个候选文件；Report 保存逐案例判断及期望输出摘要。

表5-4展示校验层怎样处理关键对象。结构校验发生于上传前、读取后和进入业务处理前，使调用方不会仅依据文件名推断数据用途。

表5-4 数据契约的主要校验规则

| 对象 | 关键字段 | 校验与业务用途 |
|---|---|---|
| TaskManifest | templateId、inputArtifacts、evaluationPolicy | 固定任务输入与验收规则 |
| ArtifactRef | cid、contentHash、byteLength、logicalPath | 检查地址、长度、摘要与逻辑路径 |
| DeliveryManifest | scope、taskManifestCid、provider、files | 关联指定任务和单一候选版本 |
| VerificationReport | deliveryCommitment、evaluationPolicyHash、cases | 关联交付并检查案例结果 |
| RunRecord | runId、mode、modelCalls、transactions | 聚合过程并保留生成方式 |
| RecoveryTicket | scope、部署哈希、工件与交易线索 | 提供独立检索和恢复材料 |

Artifact的长度必须为正且不超过262143字节，逻辑路径拒绝绝对路径和上级目录。scripted固定零次模型调用与一次预设尝试；live要求生成适配标识、连续尝试编号及计数相符。RecoveryTicket由早期persistRun组织，未作为demo-schema.ts中的独立zod定义；活动Worker另外保存RuntimeState和JournalEntry，结构见第4章表4-8。各对象用途分开，避免用一个宽松记录同时表示清单、过程和交易事实。[[E:plugin/src/local/demo-schema.ts]][[E:plugin/src/local/prototype/types.ts]][[E:plugin/src/local/prototype/journal.ts]]

### 5.3.2 上传、取回与副本校验

KuboStorage.put 接收确定原始字节，以 CIDv1、SHA-256、raw leaves 和固定分块规则上传，保存返回 CID、原始内容 keccak256 与字节长度。随后 get 取回相同工件，并用 verifyArtifact 完成核对。小工件采用单块内容寻址，尺寸限制与导入配置配套。

图5-6给出工件处理流程。上传结果与本地副本都要通过同一套验证，验证成功后才进入清单或报告。

![图5-6 工件上传、取回与归档校验流程](../figures/fig5-5-storage.png)

核验分为内容地址、原始字节和链上承诺三个层次。字节长度确认没有截断；keccak256 确认内容版本；固定导入规则确认 CID；keccak256(UTF8(CID)) 再与链上字段比较。JSON 只序列化一次，避免字段顺序或空白变化造成不同摘要。

存储请求限定回环 HTTP、固定接口和受控 CID，设置超时、响应大小上限，并拒绝重定向。归档读取检查符号链接与文件长度，备用副本也重新计算摘要。链下文件始终先验证再使用。[[E:plugin/src/local/storage.ts]]

### 5.3.3 运行记录与恢复材料

persistRun 先写临时文件再 rename，使查询端尽量读取完整 JSON。每个关键阶段更新 logs、artifacts、transactions 和 stage，同步保存按环境与任务定位的恢复票据。运行文件可以先在 scope 为 null 的准备阶段建立，创建成功后再写入完整任务身份。

资金快照同时保存 balanceBeforeBlock 与 balanceAfterBlock。系统在指定历史区块读取角色余额，使记录始终对应同一真实观察窗口；该窗口内仍可能发生其他任务的资助与付款。本任务资金另由资助和结算回执中的实际代币转账归属，不能用整个窗口的净变化代替。交易对象保留发送者、输入和回执，结算对象保存报告 CID、计算 reason、解码 reason 和核验结果。[[E:plugin/src/local/scripted.ts]][[E:plugin/src/local/verify-scripted.ts]]

活动运行保存于evidence/m4-20261011-prototype/runtime下，每个runId有evidence.json、runtime.json和events.json；准备记录另放preparations目录。私有请求映射、锁和交易日志位于.runtime/prototype。atomicJson用0600权限写临时文件，同步后rename并同步父目录。公开详情通过白名单返回必要状态，不导出prepared中的签名字节或内部进程诊断。[[E:plugin/src/local/prototype/runtime.ts]][[E:plugin/src/local/prototype/journal.ts]]

文件组织采用runId区分尝试、scope区分任务、CID区分内容。三者分别服务于运行追踪、业务定位和版本恢复，不能只用一个jobId替代全部标识。本地文件使原型容易检查与移交，但原子替换只保护单文件，跨文件衔接仍需依靠请求映射、原交易查询和完整复核。

## 5.4 智能体执行与代码交付模块

### 5.4.1 模板、函数接口与公开反馈

系统支持稳定去重与整数区间合并。去重保持首次出现顺序；区间合并处理空输入、排序、嵌套、重复、负数和端点接触。候选程序统一提供 solve(payload)，使用 JSON 输入输出，使执行协议与任务内容解耦。

任务目录包含初始错误实现、公开案例、独立案例、参考实现及 policy。公开案例用于生成反馈，独立案例用于正式验收。生成请求不传入参考实现和独立验收包；受控案例仍由项目公开保存，以便复现。

表5-5给出两种模板的功能区别。它们共用执行接口，规则和案例分别冻结，扩展模板时可以保留控制器和验收流程。

表5-5 函数修复模板与边界输入

| 模板 | 功能要求 | 代表输入与结果 |
|---|---|---|
| 稳定去重 | 删除重复值，保留首次出现顺序 | [3,1,3,2,1] → [3,1,2] |
| 稳定去重 | 正确处理空数组与重复负数 | [] → []；[-1,-1,2] → [-1,2] |
| 区间合并 | 重叠或端点接触时合并 | [[1,2],[2,4]] → [[1,4]] |
| 区间合并 | 正间隙保留，兼容嵌套与乱序 | [[3,4],[1,2]] → [[1,2],[3,4]] |

上述例子用于解释任务语义，正式测试输入以冻结案例文件为准。policy 绑定案例、wrapper、镜像与资源配置，Provider 在任务运行前核对相应摘要。[[E:fixtures/python-function-repair/dedupe-stable-v1/policy.json]][[E:fixtures/python-function-repair/merge-intervals-v1/README.md]]

### 5.4.2 CLI 生成适配与流式解析

agy.ts 将任务要求、初始源码、当前候选、公开案例及上轮反馈组织为生成请求，要求返回仅含 solution 字段的 JSON。候选源码长度不超过262143字节，不含空字符。控制器只写白名单文件，不将模型响应解释为命令或交易参数。

流式响应按行解析，允许 init、user_input、agent_response 与 result；会话编号一致，初始化只能出现一次，成功终端结果之后不得继续有数据。发现工具步骤、未知事件、会话错配或无效结果时停止接受产物。请求使用新空目录，生成时间上限90秒，stdout 上限1 MiB，诊断输出另有限额。[[E:plugin/src/local/agy.ts]]

表5-6列出生成接口的数据职责。requestedModel 与 reportedModel 分开保存，运行没有返回实际模型身份时，后者保持 null；请求标签只表示调用配置。

表5-6 生成适配的请求与返回数据

| 数据 | 内容 | 后续处理 |
|---|---|---|
| 任务输入 | templateId、requirements、allowedPath | 限定任务与修改范围 |
| 源码与案例 | initialSource、currentSource、publicCases | 组织候选生成上下文 |
| 公开反馈 | summary、caseId、result、observedOutput | 下一轮修复参考 |
| 候选结果 | solution 字符串 | 校验后保存为 Python 字节 |
| 调用记录 | 请求/响应摘要、开始结束时间、usage | 关联每轮生成与候选 |
| 模型标识 | 请求名称、返回名称或 null | 在页面和统计中分列 |

CLI自带标志与流检查属于调用控制，实际生成仍依赖宿主CLI环境。早期M3两次归档未出现工具步骤，其初始化权限为always-proceed；这一观察仅对应当时样本，CLI进程仍不能按候选容器的隔离强度解释。候选执行采用下一节的受控环境，新增原型生成样本在第六章单独列示。[[E:docs/adr/0003-agy-cli-live-demo.md]]

### 5.4.3 多轮生成与交付打包

控制器最多进行三轮生成。每轮先检查任务为 Funded、Provider 与本进程身份相符、尚可执行，再保存请求和调用记录。返回候选后运行公开案例，全部通过则停止生成；业务失败则保存反馈并进入下一轮；模型错误或执行基础设施故障保留记录并停止。尝试计数在发起时增加，失败尝试仍纳入统计。

图5-7说明生成、测试与交付之间的连接。公开测试通过是提交条件，正式付款继续由独立验收决定。

![图5-7 智能体生成、公开测试与交付流程](../figures/fig5-6-generation.png)

每轮目录保存 request.txt、response.ndjson、候选、公开报告和 invocation 状态。最终候选上传并形成 DeliveryManifest，包含任务 CID、Provider、runId、mode、files 与生成元数据；取回校验后，由 Provider 提交 deliverable 承诺。公开报告只用于说明服务方检查结果，正式验收产生自己的记录。[[E:plugin/src/local/scripted.ts]][[E:plugin/src/local/live.ts]]

scripted 路径用于稳定演练资金分支，live 路径用于实际生成。两者共用交付后的存储、提交、验收和结算过程。生成失败不会自动切换为预设答案，从而保留对每次实际运行的解释。

图5-8保留M3阶段真实生成工作台的归档截图，展示轮次和执行时间线。截图仅说明当时已有的生成查看能力，新增产品运行页在5.8节按真实原型展示，两阶段的任务记录和样本计数分别保留。

![图5-8 M3阶段真实生成任务的轮次与时间线](../figures/fig5-10-live.png)

## 5.5 受控执行与独立验收模块

### 5.5.1 执行请求与容器配置

executeCandidate 接收模板、候选路径及 public 或 private 套件，固定调用 runner.py。可信驱动器读取 policy、核对镜像和候选，逐案例创建新容器。wrapper 在容器中加载候选并调用 solve，期望输出与比较逻辑保留在容器外。

图5-9展示输入与结果的传递。容器取得当前案例输入和候选文件，返回实际 JSON；外部驱动器将实际值与冻结期望值比较，形成结果。

![图5-9 容器外比较与逐案例受控执行](../figures/fig5-2-execution.png)

逐案例新容器减少上次运行残留。限制配置见表5-7，执行后通过 inspect 保存实际参数。候选额外打印文本会破坏单 JSON 输出协议，系统不会依据 stdout 中的“passed”结算。

表5-7 候选容器的执行限制

| 项目 | 配置 | 用途 |
|---|---|---|
| 身份与网络 | UID/GID 65534、network none | 非 root 执行，关闭普通联网 |
| 文件系统 | 只读根、只读候选挂载 | 限定文件内容；wrapper以python -c参数传入 |
| 权限 | cap-drop ALL、no-new-privileges | 减少进程附加权限 |
| 资源 | 1 CPU、512 MiB RAM、64 pids | 约束受控代码资源使用 |
| 临时空间 | 32 MiB tmpfs，文件大小限制1 MiB | 限制临时写入 |
| 标准输出 | stdout 64 KiB、stderr 32 KiB | 避免输出无限增长 |
| 执行时间 | 单案例外部 watchdog 3000 ms | 终止无限循环或长时间占用 |

驱动器使用有上限的非阻塞管道接收结果，超过时间或输出限额时终止本次进程，清理仅针对本次临时容器。资源配置与行为检查在第六章分别列示，配置值不能单独替代压力行为的观察结果。[[E:services/executor/runner.py]]

### 5.5.2 输出比较与错误分类

严格 JSON 比较拒绝非有限数值、重复对象键和非协议输出。对象键排序，数组保留顺序，比较确定序列化字节。稳定去重的顺序错误和区间合并的边界错误由实际输出不匹配体现。

表5-8说明结果分类对后续业务的影响。候选已经启动之后的输出错误可以构成交付失败；执行基础设施没有提供有效观察时，保留故障并等待处理。

表5-8 执行结果与业务处理

| 结果 | 触发情况 | 业务处理 |
|---|---|---|
| pass | 所有案例输出符合规则 | 允许形成通过报告 |
| mismatch | 实际值与期望值不符 | 形成业务失败记录 |
| invalid_json | 无效 JSON、额外文本或输出协议错误 | 形成业务失败记录 |
| runtime_error | 候选启动后异常退出 | 保存错误信息并形成业务失败记录 |
| timeout / output_limit | 候选执行越过策略限制 | 保存边界结果并判失败 |
| infrastructure_error | 镜像、Docker 或传输等执行前故障 | 保留 Submitted，不自动拒绝 |

分类不仅用于测试，也用于界面提示和重试决策。用户应能够区分“程序输出错误”和“验收环境无法工作”，二者涉及不同责任。

### 5.5.3 交付核验、报告生成与结算

Evaluator 根据 runId 加载记录，再独立读取链上任务，检查 Submitted、自己的验收地址及截止时间。随后核对 description、deliverable、任务 CID、交付 CID、角色和 scope，取回候选并复制到独立 evaluator 目录，运行冻结 private 套件。

正式报告保存任务与交付引用、deliverable、policy、镜像摘要、逐案例结果及时间。报告形成后上传、取回和核验，再由 Evaluator 发起 complete 或 reject。基础设施故障不进入付款或拒绝，留存日志等待恢复或约定到期处理。

图5-10给出从交付查询到资金终局的模块调用。读取和执行属于链外过程，终局交易由独立验收角色签署。

![图5-10 独立验收与链上结算调用时序](../figures/fig5-7-evaluation.png)

结算后检查成功回执，再解码输入确认jobId与报告reason。Souq的JobCompleted事件不含reason，报告关联需要交易输入；实现保存计算承诺与解码承诺的比较结果。最后读取历史余额，记录Client、Provider、Evaluator、Treasury与Escrow的账户窗口，并通过本任务回执核对预算收取、分账或退款。基础evaluate入口与新原型独立Evaluator使用相同验收规则，后者增加持久交易步骤和进程接续。[[E:plugin/src/local/evaluate.ts]][[E:plugin/src/local/prototype/runtime.ts]]

图5-11为早期已知错误交付的归档页面，逐案例失败与Rejected终局共同解释退款依据。正常处理失败业务后，Run可以完成归档；候选通过与否从报告读取，避免将流程执行成功混同为候选合格。

![图5-11 M2阶段已知错误交付的验收与退款页面](../figures/fig5-11-reject.png)

### 5.5.4 独立复核实现

verifyScriptedRun 共用于现有 scripted 和 live 归档，按 scope 核对真实交易、顺序、原始工件、候选摘要、规则与余额。live 额外核对实际生成请求、响应、轮次及最终候选，不因公开案例通过就跳过正式报告。

独立复核是查询服务的前置步骤。异常记录不会覆盖链上任务状态，无法核对的执行内容则不进入详细展示。这样，页面能够继续说明“链上有这个任务”，同时明确其执行材料是否可展示。[[E:plugin/src/local/verify-scripted.ts]]

## 5.6 中文产品页面与查询交互

### 5.6.1 任务市场与公共导航

产品页面由PrototypeApp统一加载/config，检查本地环境和代币精度，再依据view展示市场、创建、详情、目录、运行或证据。导航中保留任务市场、创建任务、服务目录、运行模式和链上工作台。钱包信息位于顶部，未连接时可以读取公共数据，连接后显示当前角色；错误网络以明确提示阻止写操作。[[E:frontend/src/components/prototype-app.tsx]][[E:frontend/src/lib/prototype-api.ts]]

Market使用状态、cursor和limit请求真实任务列表，默认每页24项。状态选项直接来自六态定义，切换状态时重置游标；关键词搜索限定当前页的编号、名称和地址，页面明确说明搜索范围。任务卡片展示预算、角色、期限、模式和状态，点击进入同一jobId的详情。同步区块、区块哈希和读取时间位于列表上方，使用户能够判断数据新旧。图5-12为真实市场页面。

![图5-12 任务市场、状态筛选与同步信息实拍](../figures/fig5-18-market.png)

useResource用请求路径和refreshKey定位一次读取，并以AbortController取消过期请求。切换页面或筛选条件后，旧响应不会覆盖新选择；当前读取失败时返回独立错误状态，取消将旧列表当作新结果展示。空列表说明没有匹配任务，不以示例卡片补齐。服务暂不可用时，页面提示检查本地服务，已经在链上的任务和托管不随界面故障消失。

### 5.6.2 任务详情与交付内容

TaskDetails读取/relay/jobs/:id，把链上Job、公开TaskManifest和运行集合组织为概要、输入、运行与候选区域。任务清单从真实task工件或准备记录取得，服务端先核CID及description承诺，再返回description、allowedPaths、inputArtifacts和evaluationPolicy。未形成材料的任务显示尚无运行，页面保留链上编号、角色和预算，不据bytes32猜测文件地址。

候选区域显示实际run.source，任务说明使用普通文本；报告分别列公开测试摘要和独立验收摘要。服务执行操作只对当前指定Provider开放，启动时选择scripted或live，再签署对应业务请求。运行入口与证据入口分别回答过程和资金问题，详情保留返回市场的导航。图5-13展示有实际候选与正式结果的任务。

![图5-13 任务详情、真实候选代码与验收概要](../figures/fig5-20-detail.png)

图5-14给出任务19候选区域的局部视图。该任务使用scripted预设修复，页面显示实际保存的solve(payload)源码及执行结果；它承担确定性交易流程的验证，生成能力观察则使用后文任务44的live记录。

![图5-14 任务19的实际候选源码区域](../figures/region-job-candidate-source.png)

页面按钮禁用是第一层交互提示，服务端还会再次检查当前Job和签名地址。用户在详情打开后，链上任务可能已经被其他入口推进；启动请求因此以最新RPC状态为准，冲突时显示状态错误，暂停当前操作。

### 5.6.3 服务目录与真实历史

Agents显示本地Client、Provider、Evaluator和Treasury四种固定角色。每张卡片包括地址、关联任务数、完成数、拒绝数和已有历史支持的模板能力。目录不使用外部信誉注册表，不把这组角色表称为ERC-8004身份系统。服务方有完成记录时，显示相应模板；没有记录时显示暂无历史支持的能力，不填星级或成功率。

AgentHistory按地址读取实际任务，表格提供状态、预算、模式和证据入口。角色通过同一地址与Job关联，Treasury按本地固定费用接收规则关联成功任务。这样，目录能说明这个演示角色参与过什么，而不要求设计完整的多商家账户系统。图5-15展示目录及历史入口。[[E:frontend/src/components/prototype-app.tsx]][[E:plugin/src/local/prototype/server.ts]]

![图5-15 本地角色目录与已有任务历史](../figures/fig5-21-agents.png)

### 5.6.4 运行模式说明与窄屏布局

/demo是运行模式说明页，scripted卡片解释预设候选、零模型调用和真实执行，live卡片解释实际生成与有限重试。页面引导Client准备任务、Provider进入已托管任务启动，没有在页面加载时发起模型请求。图5-16展示实际说明与业务步骤。

![图5-16 运行模式与端到端业务说明页面](../figures/fig5-24-demo.png)

prototype.css以卡片、表格和双栏区域组织页面。窄屏时导航、任务概要和内容依次排列，长地址折行，代码与表格在自身区域滚动。错误提示使用alert，加载与普通状态使用status，活动导航和标签保留文字状态。图5-17展示窄屏产品页，说明同一真实业务数据在较小视口中的阅读顺序。

![图5-17 窄屏页面的导航与内容布局](../figures/fig5-25-responsive.png)

### 5.6.5 早期只读工作台的保留

/local保留M2阶段中文工作台，适合同时观察多个场景。LocalWorkbench维护筛选、任务选择和时间线、源码、差异、验收四个标签，JobEvidence展示交易和资金。图5-18给出该阶段组件关系，图5-19为已归档的工作台截图，二者说明产品页所复用的信息基础，不作为新界面的测试样本。[[E:frontend/src/components/local-workbench.tsx]]

![图5-18 早期中文工作台组件与展示数据关系](../figures/fig5-8-components.png)

![图5-19 M2阶段任务、代码差异与证据工作台](../figures/fig5-3-workbench.png)

工作台请求GET /api/local-demo。路由固定execFile调用dashboard.js，设置超时、输出限额和精简环境，不接受请求传入命令或任意路径。dashboard在同一区块读任务数量、Job和余额，再按环境、合约与jobId关联归档。整体读取失败时收起旧快照，局部归档核验失败则保留链上字段并隐藏无法核验的执行内容。图5-20给出这条仍在使用的只读查询路径。[[E:frontend/src/app/api/local-demo/route.ts]][[E:plugin/src/local/dashboard.ts]]

![图5-20 早期工作台查询、记录关联与降级流程](../figures/fig5-9-query.png)

表5-9归纳完整产品页与只读工作台的交互反馈。两者读取同一部署和归档，产品页增加创建及运行操作，工作台保留面向历史场景的集中查看。

表5-9 页面交互、结果与异常反馈

| 动作 | 实际结果 | 异常或空状态 |
|---|---|---|
| 市场筛选与翻页 | 请求六态列表，显示nextCursor与同步区块 | 非法参数拒绝；无匹配任务显示空列表 |
| 钱包创建与资助 | 分别确认create、budget、approve、fund | 拒签保留前序步骤；未知回执查询原hash |
| 查看任务输入 | 展示经内容承诺核对的公开清单 | 无CID线索不反推；损坏材料提示不可核验 |
| 查看角色历史 | 读取实际关联Job与完成模板 | 无历史明确说明，不生成评分 |
| 切换运行内容 | 时间线、候选代码、测试反馈 | 未产生候选或报告时显示对应说明 |
| 停止或恢复计算 | Provider签名后管理原runId | 未授权拒绝；取消不触发退款 |
| 下载证据 | 再次读取服务端核验结果并导出JSON | 缺失逐项列出，下载失败保留重试入口 |
| 读取/local工作台 | 汇总同区块状态、差异、报告与资金 | 整体失败收起旧快照，局部错误独立提示 |

## 5.7 本地协调、请求认证与索引模块

### 5.7.1 HTTP服务及模块衔接

server.ts使用Node原生HTTP监听127.0.0.1:8787，不另引入Web后端框架。createPrototypeApp加载部署、编译ABI、钱包读取能力、KuboStorage、AuthStore和LocalIndexer，并以RuntimeAdapter连接持久执行。dispatch按方法和路径进入对应处理；createPrototypeServer补充请求体上限、本地来源检查、JSON响应、no-store和nosniff。运行启动异步返回runId，HTTP请求不用等待整个模型与验收流程。

GET /config返回公开部署、manifestHash、实际ABI数组、角色、代币精度和两个模板。GET /health检查部署、索引和Kubo就绪状态。二者不返回角色私钥、模型认证、私有案例内容或原始诊断。Next.js代理将固定前缀转换到8787，路径白名单和固定目标避免接口被用作任意URL代理。[[E:plugin/src/local/prototype/server.ts]][[E:frontend/src/app/api/prototype/[...path]/route.ts]]

任务详情在找到真实工件后核对CID承诺与链上description，再解析taskSchema。prepare接口也取回刚生成的TaskManifest检查原始CID、模板和角色，返回Preparation与descriptionCommitment。GET /ipfs/:cid只支持固定小工件CID，返回Base64字节、CID与长度；调用方不能把URL作为CID传入。表5-10按模块归纳输入、输出和异常。

表5-10 本地协调接口的模块处理

| 模块 | 输入 | 主要处理与输出 | 失败处理 |
|---|---|---|---|
| 公开配置 | 无 | 清单摘要、编译ABI、角色及两个实际模板 | 部署或ABI错配停止服务初始化 |
| 任务准备 | Client签名、模板、固定角色和100预算 | 上传公开输入、冻结TaskManifest，返回真实CID | 错角色、错预算或非法期限拒绝 |
| 市场查询 | cursor、limit、status | 固定同步块读取Job，返回列表及nextCursor | 六态外过滤、越界游标、非法页长拒绝 |
| 目录历史 | 本地角色地址 | Job历史、完成/拒绝计数及模板能力 | 未知地址404，无历史为空集合 |
| 签名消息 | 类型、任务、消息、可选tx与logIndex | 认证后记录消息；链上声明验证原回执 | 伪造终态不更新Job，不生成资金事实 |
| 内容读取 | 受支持CID | 固定Kubo取回、校验、返回受限字节 | 超大、取回失败或CID不符停止 |
| 运行管理 | Provider签名、jobId/runId及模式 | 返回原运行身份，异步处理与事件查询 | wrong-role、终局、到期或冲突拒绝 |

### 5.7.2 EIP-191业务认证与幂等

AuthStore先为本地角色地址建立挑战，消息逐行列出地址、环境、链、Escrow、jobId、action、requestId、bodyHash、nonce和expiresAt。bodyHash来自递归排序的JSON，数组顺序保持不变，非有限数值和undefined拒绝。challengeMessage生成最终签署文本；服务端也重建文本检查，防止持久记录的字段与消息不一致。

浏览器apiSigned取得挑战后核对环境、动作、账户及请求摘要，再通过注入式钱包签署消息。AuthStore.begin验证实际EIP-191签名和允许角色，写入pending；处理成功或返回结构化错误后由finish写入done。业务签名只授权一次接口动作，不是Token.approve，也不是资金转账。图5-21展示从内容摘要到调度的处理。

![图5-21 业务签名挑战、一次性请求与幂等处理](../figures/fig5-13-auth.png)

requestId首次绑定后不能改地址、任务、动作或内容。已完成请求再次提交原签名时返回原响应，未消费的过期挑战可换新nonce，已经消费的请求不能换nonce重新执行。并发begin由单实例队列串行处理，同一请求只取得一个执行许可。挑战与状态存入0600文件，服务重启后继续使用递增nonce。

运行受理存在两个文件步骤：认证先置pending，runtime随后保存runId与requestId映射。如果进程在HTTP完成记录之前中断，findRunByRequestId只读取原关联，API补记响应后返回同一runId。未找到可靠原结果时保持REQUEST_IN_PROGRESS，要求检查原请求；不能为了消除409而盲目启动新运行。请求状态见表5-11。[[E:plugin/src/local/prototype/auth.ts]][[E:plugin/src/local/prototype/runtime.ts]]

表5-11 业务请求持久状态及重复调用处理

| 状态 | 保存内容 | 原签名重复请求 | 参数被修改 |
|---|---|---|---|
| issued | 挑战、nonce、有效期、内容摘要 | 未过期返回同一挑战；消费前验签 | requestId绑定冲突，拒绝 |
| pending | 原挑战及已取得执行许可 | runs.start查找原runId；未知则409 | 不允许以新内容接管 |
| done | 挑战和原HTTP结果 | 返回保存结果，不再执行 | 摘要或动作不匹配，拒绝 |

### 5.7.3 RPC日志投影与检查点重建

LocalIndexer读取固定Escrow的canonical getLogs，按区块号和logIndex排序，使用实际ABI解码，以transactionHash和logIndex形成事件身份。规范日志来自成功执行的交易，扫描不需要把签名完成消息转换为Job状态。接口提交的链上消息另行检查receipt.status、区块哈希、交易发送者、指定日志及jobId，二者来源分别标为chain和signed。

检查点保存blockNumber、blockHash和updatedAt。下次同步先比较规范块：检查点高于当前链头，或同高度哈希改变时，删除旧链事件和附有原交易的签名声明，保留普通链下通知，从部署块重放。epoch递增并写入index:reset，提示客户端重读全局快照。seq保持递增，旧游标仍能看到reset；按jobId筛选时也保留这条全局通知。处理过程见图5-22。[[E:plugin/src/local/prototype/indexer.ts]]

![图5-22 RPC日志去重、规范块检查与索引重建](../figures/fig5-14-indexer.png)

每次最多扫描2000区块，再核对采样链头哈希，避免同步期间链被替换后提交混合缓存。事件查询的limit限定1到100，afterCursor为安全整数序号，重复扫描和重启不重复添加同一链日志。索引保存使用临时写入及rename，缓存损坏不意味着任务消失；规范链仍是重建来源。

市场取得同步区块后，在该blockNumber读取jobCount和各个Job，再合并真实运行标题、模式和runId。它不是由事件名称推测当前状态，而是读实际getJob。跨页请求可以遇到新链头，页面显示各页同步信息；同一页内部使用统一区块，避免任务数量和状态来自不同高度。当前原型的游标为倒序任务编号，没有实现长期锁定的分页会话。

## 5.8 持久运行、交易恢复与独立MCP

### 5.8.1 Worker调度、取消与事件续读

startRun接收scope、mode、requestId和可选preparationId。它加载当前部署，检查Provider、Funded、100 BOUNTY预算和链上期限，再核对Job.description与准备清单承诺。没有显式preparationId时，只按已保存准备记录查找匹配CID线索，不将bytes32转回文件地址。运行建立时先保存evidence.json、runtime.json、空events.json和请求映射，然后启动受控Worker。

Worker按原runId读取材料，竞争任务scope锁；签名账户另有独立锁，两个任务不能同时让同一角色签署冲突nonce。Provider完成公开生成与测试后提交DeliveryManifest，Evaluator以另一个进程读取链上Submitted、候选和冻结案例。公开执行与私有执行仍使用逐案例新容器，角色进程承担签名，候选容器不会接触钱包。

图5-23说明调度和持久边界。stage按实际处理更新，事件seq在同一runId内递增，listRunEvents按afterSeq返回新事件与nextSeq。浏览器合并时按seq去重，并在两秒轮询间隔中读取状态；读取错误时提示同步异常，保留已读时间线用于定位，后续按较长间隔继续查询。[[E:plugin/src/local/prototype/runtime.ts]][[E:frontend/src/components/prototype-app.tsx]]

![图5-23 持久Worker、独立验收与运行管理流程](../figures/fig5-15-runtime.png)

cancelRun只接受指定Provider，先保存cancelled和CancellationRequested，再通知Worker退出。没有活动Worker时保存Cancelled阶段；PASS运行返回不变结果。已经广播的交易不会撤回，资金继续按实际合约状态处理。resumeRun启动原runId的接续过程，先检查原交易、工件和当前Job，既不重新createJob，也不以新运行覆盖旧记录。

图5-24展示实际live任务44的运行页，该运行记录1次CLI生成、公开案例4/4及独立案例6/6。模式、调用计数、公开结果和独立结果分开排列，时间线、候选与测试反馈分别查看。该图与创建、详情和证据页中的scripted任务19分别取自对应真实记录，不拼接成同一次执行。控制区依据角色和Worker公开布尔状态提示能否停止或恢复，不展示pid或内部签名字节。

![图5-24 实际运行时间线、模式与测试反馈](../figures/fig5-22-run.png)

图5-25放大任务44的运行时间线。记录从运行受理、公开生成及测试进入交付、独立验收和结算，各事件具有递增序号。用户可以据此区分候选产生、提交确认与正式裁定，完整时间与交易标识保存在原运行记录中。

![图5-25 任务44的真实运行事件局部](../figures/region-live-run-events.png)

### 5.8.2 交易预记录与原结果恢复

journal.ts把一笔业务交易组织为intent、signed、broadcasting、confirmed、unknown或reverted。intent保存角色和受限调用；prepareSignedCall确定nonce、目标、calldata与费用，签署后计算原transactionHash；atomicJson在网络发送前保存prepared、hash和nonce，再广播同一份已签字节。获得回执后记录确认区块，Run另保存公开交易对象。

恢复先查原hash。得到成功回执时，核对签名身份、nonce、目标、参数和规范区块，补记confirmed与recovered；没有回执则继续查询原交易和pending nonce。原交易仍可见、状态已进入broadcasting，或nonce不再等于原值时，记录unknown并停止。仅保存为signed且确定尚未进入广播、原nonce可用的交易，才可发送已有字节；不会为同一资金步骤重新签署一笔替代交易。图5-26给出这一边界。[[E:plugin/src/local/prototype/journal.ts]][[E:plugin/src/local/wallet.ts]]

![图5-26 广播前交易预记录与原交易恢复](../figures/fig5-16-journal.png)

表5-12将阶段与安全后续动作对应。它解释为什么普通网络重试不能直接用于资助和结算：网络返回错误时，外部作用可能已经发生，而本地文件尚未确认。

表5-12 持久交易阶段及恢复动作

| 阶段 | 已有事实 | 恢复时的允许动作 |
|---|---|---|
| intent | 角色和调用已保存，尚无签名身份 | 重新预检当前链条件后准备原步骤 |
| signed | hash、nonce与原签名字节已落盘 | 先查原结果与nonce，满足条件才发送已有字节 |
| broadcasting | 已进入发送步骤，结果可能未知 | 查原hash，不生成新签名 |
| confirmed | 成功回执与区块已核对 | 补记Run并进入下一安全步骤 |
| unknown | 原交易未解决或nonce发生变化 | 保留记录、查询和提示，停止资金推进 |
| reverted | 失败已明确 | 记录故障并定位原因，不自动重复资金操作 |

浏览器创建与Worker交易分别保留自己的恢复记录。外部浏览器或MCP已经完成创建资助时，Worker读取原Job和成功历史，关联create、可选set-provider、set-budget、approve和fund回执，再以创建前历史区块作为余额起点。它不会再次资助同一任务。与早期控制器自行创建的路径相比，外部资助可以多出一次ProviderSet；独立复核按真实交易顺序判断，不把这种合法路径误认为缺少材料。

### 5.8.3 角色MCP与直接调用

mcp.ts使用既有MCP SDK的McpServer与StdioServerTransport，registerTool把名称、说明和Zod输入结构提供给客户端。Client、Provider、Evaluator和Treasury启动独立stdio实例，各自加载相同部署和自己的角色钱包。stdout保持协议消息，启动日志写stderr，Worker输出保存于运行文件。[[E:plugin/src/local/prototype/mcp.ts]][[R:mcp]]

表5-13列出工具注册。读取与claim_refund为共同工具；Provider没有完成或拒绝工具。Evaluator的complete_job和reject_job还要求同一任务的独立报告与真实报告工件，不能传入一句任意“通过”文字作裁定依据。

表5-13 本地MCP角色与工具注册

| 角色 | 共同工具之外的工具 | 处理边界 |
|---|---|---|
| Client | create_job、set_provider、set_budget、fund_job、reject_job | 创建、Open协商和资助；Open拒绝使用实际reason CID |
| Provider | set_budget、submit_work | 为已分配任务协商预算、启动scripted/live交付 |
| Evaluator | complete_job、reject_job | 指定任务、独立报告和角色钱包裁定 |
| Treasury | 无额外资金决定工具 | 保留公共读取与允许触发的到期退款 |
| 共同集合 | get_wallet_info、get_job、list_jobs、claim_refund、read_deliverable、get_notifications | 直接RPC查询与内容核验；退款接收者仍为Client |

MCP的13个必需名称是各角色工具并集，不要求每个地址得到全部写工具。submit_work调用同一RuntimeAdapter，完整执行公开测试、提交和独立验收；get_notifications直接读取规范Escrow日志。read_deliverable从同任务Run取得保存CID，核对链上deliverable再取回内容。它们不需要Relay才能工作，但仍需要当前RPC、Kubo和本地运行材料。

SDK握手测试实际连接四种角色、枚举工具、读取钱包并尝试未注册动作。写流程脚本另外按Client创建、指定Provider、定价、资助、Provider提交、独立自动结算和读取交付组织调用。脚本将每个阶段真实结果输出，不在只读检查中暗中发送交易；原流程已发生资金操作后，inspect-existing入口只做复核，避免为修正归档再建任务。[[E:plugin/src/local/prototype/mcp.stdio.test.ts]][[E:plugin/src/local/prototype/mcp-flow.ts]]

## 5.9 公共证据核验与导出模块

GET /evidence/jobs/:id先检查Job存在，再按环境、Escrow和jobId关联真实运行。每笔交易重新读取transaction与receipt，核对success及规范区块，按Token或Escrow实际ABI解码calldata；每个工件通过KuboStorage.get核验原始字节。报告和结算分别保留，成功绑定需同时满足同一jobId、complete/reject的reason以及keccak256(UTF8(reportCid))，不能从JobCompleted事件补造reason。

对于PASS归档，接口进一步调用verifyScriptedRun核对材料、交易顺序、候选、冻结规则和历史余额；此函数同时支持scripted与live，live额外核对生成记录。已有字段并不自动等于验证通过，任何失败进入missing。图5-27展示公共证据汇集与独立核验边界。[[E:plugin/src/local/prototype/server.ts]][[E:plugin/src/local/verify-scripted.ts]]

![图5-27 公共证据汇集、核验与缺失说明](../figures/fig5-17-export.png)

导出返回scope、job、runs、artifacts、report、settlement、transactions、balances、versions与missing。工件分别附available与verified，结算单独附verified，完整包以missing是否为空说明当前核验结果。未完成运行保留已有材料，但不标为完整；没有模型返回身份时reportedModel仍为null，调用计数只描述实际CLI生成次数，不估算隐藏请求或费用。

balances保持归档的before、after及两个历史区块，独立RPC读取必须与其相同。verifyJobFundAttribution从本任务fund和最终complete或reject回执读取指定Token的Transfer，并核对同一回执的Escrow事件、任务编号、收款人和金额。它据此计算jobAttributedDelta；windowDelta是原始账户快照的差额，otherActivityDelta是窗口差额减去本任务归属。所有值均为最小单位的十进制字符串，页面使用BigInt计算。尚无完整可核验回执时归属字段为null，不按预期分账填数。[[E:plugin/src/local/verify-scripted.ts]]

这种区分解决了顺次交错建立任务的情况。例如A先资助，B随后资助并付款，最后A恢复结算，A的账户窗口会包含B的活动。系统仍保存该真实窗口，而本任务收益只取A的实际转账；其他活动差额不据此归为某个具体任务。核验要求本任务预算全部释放，不要求整个Escrow余额或整个窗口变化为零。对于已结算但运行元数据未完整收尾的记录，资金可以独立核对，run.completion仍保留缺项，不能以一笔付款代替完整归档。

公共输出经过白名单处理。Run保留角色、步骤、hash、区块及必要状态，去掉prepared、原模型请求响应路径、Worker内部字段和故障原始诊断。报告显示caseId、结果和摘要，不提供私有案例完整输入；模型认证与私钥不进入JSON。表5-14列出主要导出内容与判断方式。

表5-14 公共证据包内容与核验依据

| 内容 | 对应来源 | 核验或缺失处理 |
|---|---|---|
| Job与scope | 当前固定部署的RPC | 先核任务范围，再关联运行 |
| 原始工件引用 | Run、准备记录和Kubo | CID、内容hash、长度、承诺逐项核对 |
| VerificationReport | 独立验收归档及report工件 | 候选、策略、结果与运行一致 |
| 交易输入与回执 | RPC真实transaction/receipt | ABI解码、success、发送者和规范块 |
| settlement | 报告CID与裁定交易输入 | complete/reject reason与报告承诺相同 |
| 固定区块余额 | Run指定起止块及独立RPC复核 | 与实际历史balanceOf比较，注明起点 |
| 本任务资金归属 | 本任务fund与complete/reject规范回执 | 指定Token的Transfer及同jobId事件、金额、收款人 |
| 账户窗口与其他活动 | 真实起止余额及本任务归属 | 分别给出windowDelta与otherActivityDelta，不计作本任务收益 |
| 模式与版本 | Run、清单及编译ABI摘要 | scripted零调用；live按实际尝试记录 |
| missing | 逐项核验过程 | 缺项保留原因，不能用成功样例替代 |

EvidencePage从同一接口读取数据，展示链上终局、真实模式、报告摘要、CID、交易与资金归属，并把missing以可展开区域列出。本任务分账作为主表，账户观察窗口及其他活动变化在辅助区域说明。金额差值使用BigInt，按六位精度转换，图5-28给出scripted任务19的实际证据页。导出按钮重新请求接口，生成JSON Blob并下载，在完成后释放临时URL；下载内容与页面缓存是否完整分开判断。[[E:frontend/src/components/prototype-app.tsx]]

![图5-28 实际报告、内容承诺、回执与资金证据页面](../figures/fig5-23-evidence.png)

图5-29展示任务19的验收区域。公开案例4/4与独立案例6/6分开显示，后者由Evaluator进程取回固定候选后运行。页面保留各caseId和结果，报告版本通过内容承诺与裁定交易关联，观察者可以沿原证据继续核对。

![图5-29 独立验收结果的实际页面局部](../figures/region-independent-report.png)

图5-30展示同一任务的本任务资金区域。主表由真实Token Transfer归因，100预算释放为服务方90、验收者5与平台5；账户起止余额和窗口内其他活动另行展开，避免把多个任务的累计收入混作本任务分账。

![图5-30 本任务资金归属的实际页面局部](../figures/region-actual-balances.png)

证据模块帮助观察者定位事实和缺失，仍不能把本地日志变成对计算行为的密码学证明。执行正确性依赖冻结案例、可信外部驱动器和宿主环境；合约只确认指定地址作出了合法裁定。分层核验把这些依赖讲清楚，使系统能给出具体检查结果，而不会用一个成功徽章代替所有技术边界。

## 5.10 本章小结

本章按发布托管、内容存储、生成交付、独立验收、产品页面、请求索引、持久运行和证据导出说明了实际实现。浏览器与角色工具共享部署和ABI，协调服务组织查询及受限运行请求，独立Worker与Evaluator完成链外业务，交易预记录支持先查询原结果再接续。页面围绕同一任务连接输入、候选、报告与资金，异常保留对应事实和处理入口。下一章结合正常流程、接口负例、进程中断与真实截图检验这些模块。
