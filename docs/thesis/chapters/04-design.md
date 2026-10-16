# 第4章 系统总体设计

## 4.1 设计目标与总体原则

AgentBounty 的总体设计围绕一次完整服务交易展开。需求方需要确认预算与交付，服务方需要理解任务并提交结果，验收者需要获得可靠材料，观察者需要从页面读懂过程。系统因此将功能完整性、职责清晰和信息可追溯作为主要目标，避免把所有操作堆入一个控制脚本，也避免为了形式上的分层增加没有实际用途的服务。

设计首先复用 Souq 已有的任务托管合约，保留角色、六态与资金语义；本地适配集中在钱包、内容存储、任务执行、验收和中文页面。函数生成与测试放在链下，合约保存关键参与者、预算、内容承诺和最终状态。这样的安排符合两类工作的特点：链上操作要求确定的权限与金额，模型生成和容器执行则需要文件、进程与较灵活的错误处理。

系统采用共同的部署清单和数据结构连接模块。每个进程在工作前确认环境、合约和角色，接口传递scope与工件引用，页面从相同结构中读取结果。本章依据截至2026年10月11日的本地原型说明设计：保留Souq合约及其资金语义，补齐请求认证、查询索引、角色MCP、浏览器写入与运行恢复。原型使用本地文件和少量进程完成业务，不引入额外SQL数据库、云钱包或生产集群。[[E:docs/SPEC.md]][[E:docs/adr/0004-complete-local-prototype.md]]

表4-1 完整本地原型的模块范围

| 模块 | 实现入口 | 主要职责与边界 |
|---|---|---|
| HTTP协调与索引 | prototype/server.ts、auth.ts、indexer.ts | 固定本地接口、消息认证、事件续读及可重建缓存 |
| 角色MCP | prototype/mcp.ts | 保留13种必需工具名称，按角色注册，直接使用RPC与本地适配器 |
| 浏览器交互 | prototype-app.tsx、prototype-wallet.ts | 市场、创建、详情、目录、运行、证据及分步交易确认 |
| 持久运行 | prototype/runtime.ts、journal.ts | Worker与独立Evaluator、取消、原交易核查及接续 |

live生成适配、受控执行器、独立验收和早期只读工作台继续复用，各自来源在第五章说明。这里的完整指受控模板任务能够从发布走到交付、裁定、查看和异常恢复；它不包含开放竞价、信誉注册或通用远程代码运行。模块设计与实际测试结果分开叙述，运行样本和故障记录在第六章核对。

## 4.2 分层架构设计

### 4.2.1 层次划分

系统分为交互层、应用协调层、任务处理层、内容与记录层、链上结算层。交互层提供中文 Web 页面、受限 CLI 和 MCP 工具；应用协调层负责任务查询、运行消息和平台管理；任务处理层包含 Provider 控制器、Evaluator 与受控执行器；内容与记录层保存清单、候选、报告和恢复材料；结算层由 Anvil RPC、Escrow 与测试代币合约组成。图4-1展示了各层之间的主要连接。

![图4-1 AgentBounty分层架构与服务边界](../figures/fig4-1-architecture.png)

图4-1用于说明层次与职责，实线表示典型查询或处理联系，虚线表示角色钱包的资金交易，并未列出每一次调用。资金交易直接进入链上结算层；Kubo保存内容，预算不经过内容层。完整模块联系在图4-7展开，实际进程与网络连接在图4-3展开，三张图分别回答职责、调用和部署问题。

Web 适合汇总信息和引导操作，CLI 适合本地演示与故障时直接调用，MCP 将同一能力提供给 Agent。三个入口共享数据定义和钱包约束，避免出现网页允许而工具拒绝、或金额精度不一致的情况。浏览器写入由用户钱包签名；平台服务取得的是操作请求和公共事实，不能据此获得用户的长期私钥。

应用协调层以一个Node本地服务承接Relay式的目录、通知和运行接口，索引器作为该服务内部模块读取部署块之后的规范日志，建立查询投影。这里复现Relay的协调职责，不调用上游作者的云服务。收到的签名消息只是线索；声称链上完成的消息还需核对真实回执、事件与发送者，才可附上已核验标记。缓存可以重建，模型记录从归档和运行文件恢复，不能从合约推导生成内容。[[E:plugin/src/local/prototype/server.ts]][[E:plugin/src/local/prototype/indexer.ts]]

任务处理层把生成与验收安排在不同进程。Provider 读取公开材料，生成、测试和打包候选；Evaluator 读取交付及冻结案例，独立形成裁定；执行器只处理一个候选文件与单个输入。Provider 可以知道公开测试结果，但不能凭此调用 evaluator 的签名器。执行器也不直接操作链上状态，它的输出由外部驱动器解释后进入报告。

### 4.2.2 信息来源与层间约束

链上字段从 RPC 读取，文件从 Kubo 或原始副本取得，运行阶段从控制器记录取得。页面将三种来源汇合时保留来源标签和读取时间。缓存中的 Completed 若与 RPC 不同，页面显示同步异常并使用规范链状态；候选日志中的“通过”只作为普通文本，不能更新验收结论。这个约束需要体现在接口返回结构中，而不只是前端的显示约定。

层间调用采用明确对象。内容接口返回 CID、长度、内容哈希和承诺，钱包接口返回交易哈希、回执与确认状态，执行接口返回逐案例结果，运行接口返回 stage 与有序事件。每次进入下一层前检查必要字段，错误发生在哪个边界就保留该层错误，减少一个模糊的“运行失败”掩盖多种原因的情况。

## 4.3 功能模块划分

### 4.3.1 合约与钱包模块

合约模块保存任务的角色、预算、期限和承诺，完成托管、分账与退款。钱包模块围绕合约方法提供受限调用，核对部署、任务、角色和金额，将 approve 与 fund 分别确认。它不接受任意目标地址、任意 calldata 或隐式转账金额，交易由对应角色的进程签发。合约采用六态，运行阶段另外保存，图4-2给出业务模块共同遵循的状态边界，详细权限见4.6节。

![图4-2 任务合约状态、角色权限与到期分支](../figures/fig4-2-state.png)

钱包模块检查 RPC 为回环地址、chainId 为 31337、部署区块与代码哈希匹配，确认 ABI 来自实际编译产物，并核对冻结费用和金库。网络检查失败发生在签名前，不应让用户先广播再看到错误。查询任务还需判断 `1 <= jobId <= jobCount`，因为 mapping 的默认值可能看起来像一个空的 Open 任务。[[E:plugin/src/local/manifest.ts]][[E:plugin/src/local/wallet.ts]]

### 4.3.2 内容、执行与验收模块

内容模块统一处理文件上传、取回与校验，禁止调用方绕过校验直接把任意 CID 用于签名。Provider 模块根据模板准备公开输入，管理 live 或 scripted 路径，限制候选文件和生成轮次，将可提交结果打包为交付清单。生成接口与交易接口分开，模型文本没有直接转换为合约调用参数的权限。

执行器模块以固定 Python 接口运行候选，保存退出、超时、输出及外部比较结果。公开测试和独立验收复用执行协议，但案例、运行目录与结果归属不同。验收模块重读链上状态，检查任务、交付及候选，调用执行器形成报告，再选择完成或拒绝。报告形成之后仍需再次确认期限，避免执行期间跨越到期边界。

### 4.3.3 平台查询与运行管理模块

查询模块汇总任务字段、内容说明、运行记录与证据索引，为市场和详情页面返回可直接展示的结构。索引器更新链上投影，Relay接口保存经认证的消息及通知，资金写入仍由浏览器钱包或指定角色进程完成，HTTP请求不提供任意签名入口。Agent目录列出本地固定角色，将完成任务支持的模板能力与声明能力分别返回；没有历史时显示空状态，不生成评分。

运行管理模块提供启动、停止、事件续读和恢复定位，负责限制同一任务的冲突运行。停止只针对链下进程，不调用一个不存在的链上取消方法。证据模块整理工件、回执、交易输入和历史余额，为下载与核验提供稳定入口。它可以报告材料缺失，却不能为了让导出看起来完整而填入替代回执。

表4-2 模块职责与主要依赖

| 模块 | 核心职责 | 读取依赖 | 写入权限 |
|---|---|---|---|
| 钱包适配 | 环境与角色检查、受限签名、回执确认 | 部署清单、ABI、RPC | 对应角色许可的合约调用 |
| 内容存储 | 上传、取回、校验与副本 | Kubo、工件 schema | 工件与本地原始副本 |
| Provider | 生成循环、公开测试、交付打包 | TaskManifest、模型入口、执行器 | Run、DeliveryManifest、Provider 提交 |
| Evaluator | 独立检查、报告与裁定 | 链上任务、交付、冻结案例、执行器 | VerificationReport、Evaluator 结算 |
| RPC 索引器 | 规范链读取与查询投影 | 区块哈希、固定Escrow日志、编译ABI | 可重建的链上缓存 |
| 本地协调服务 | 任务目录、通知与运行消息 | 查询投影、签名挑战、RuntimeAdapter | 有序消息及受限运行请求 |
| 运行管理 | 控制入口、冲突检查与恢复 | Run、票据、原交易与工件 | 运行阶段与恢复记录 |
| 证据与页面 | 汇总、解释、核验与导出 | RPC、工件、Run | 公开展示及导出，不直接改资金 |

## 4.4 部署与服务协作设计

### 4.4.1 本地部署组成

本地部署采用常驻基础设施与按需业务进程相结合的方式。Anvil保存合约与历史状态，Kubo保存并pin工件，两者保留数据卷；Web和Node协调服务提供页面与接口，控制器按任务启动Worker，再以独立进程执行Evaluator。候选容器逐案例创建，退出后清理，不承担持久化或签名。服务端口仅发布到 `127.0.0.1`，避免开发环境默认对局域网开放写入能力。

图4-3把逻辑模块对应到实际进程。浏览器交易由注入式钱包送往本地RPC，页面业务请求经Next.js固定代理进入8787服务；CLI与MCP直接使用角色适配器，省去对协调服务的强制依赖。执行容器只接收候选和输入，角色签名及交易日志留在宿主控制进程。

![图4-3 完整原型的进程部署与执行边界](../figures/fig4-9-prototype-deployment.png)

表4-3 本地部署节点与连接配置

| 节点或进程 | 对外连接或调用方式 | 保存内容 | 部署边界 |
|---|---|---|---|
| Anvil | `127.0.0.1:8545`，chainId 31337 | 链状态与历史区块读取 | 独立测试链，不调用上游网络 |
| Kubo RPC | `127.0.0.1:5001` | 工件、pin 与内容索引 | 离线运行，不依赖作者网关 |
| Kubo 网关 | `127.0.0.1:18081` | 从同一内容库提供文件 | 读取仍受内容校验约束 |
| Node本地协调服务 | `127.0.0.1:8787` | 认证、目录、投影与有序事件 | 单实例文件原型，不依赖上游Relay |
| Web | `127.0.0.1:3000` | 产品页面、固定接口代理 | 交易由注入式钱包签名，不保存用户私钥 |
| Provider/Evaluator | 独立本地进程 | 各自工作目录与运行记录 | 使用不同角色签名器 |
| 候选容器 | 无网络，仅标准输入输出 | 单案例临时数据 | 没有长期存储与宿主签名器 |

部署清单保存 environmentId、genesisHash、部署区块哈希、代码哈希、ABI 文件哈希、合约地址、费率和角色。chainId 相同不能说明环境相同，本地链重建后依然可能使用 31337 并从任务1开始编号，因此旧恢复票据不能仅凭 jobId 接入新实例。启动检查不匹配时停止业务进程，让运行者明确选择正确清单，而不自动换到其他部署。[[E:infra/compose.local.yaml]][[E:deployments/course-local.json]][[E:plugin/src/local/manifest.ts]]

基础设施镜像与工具链在项目内固定。环境准备、合约部署和模型调用分别提供入口，启动 Anvil/Kubo 不自动调用模型；停止服务保留数据、恢复材料和历史记录。这样既能重复本地演示，又能观察同一实例的任务累积，不必每次通过清空环境制造相同画面。

### 4.4.2 端到端协作次序

图4-4展示了创建到结算的调用次序。需求方先保存任务，随后调用 createJob 和 setBudget，再向 Token 发出 approve，最后向 Escrow 发出 fund。Provider 等待资助确认，生成并测试候选，上传交付后 submit；Evaluator 等待提交确认，取回候选并独立验收，保存报告后 complete 或 reject。每个箭头同时说明调用目标，授权不能画成向 Escrow 发送的代币方法。

![图4-4 创建、授权、托管、交付与结算协作时序](../figures/fig4-3-sequence.png)

控制器在上传、签名和阶段推进之间设置确认点。上传返回 CID 后重新取回核验；签名返回 hash 后等待成功回执；回执确认后重读任务与资金。一个阶段全部完成才进入下一阶段。对可能产生外部作用的操作，先保存意图，再保存结果；进程中断后能够依据原记录定位，避免“是否已经执行”只能靠开发者记忆。

## 4.5 数据模型与存储设计

### 4.5.1 存储划分与内容标识

系统的数据实体对应实际业务对象。Job保存于合约mapping，清单和报告保存为原始JSON工件，候选保存为源码工件，Run、运行元数据、交易日志和归档恢复票据保存于本地文件，平台查询使用可重建投影。小规模原型用同一进程内队列和原子文件替换组织写入，无需引入SQL数据库。文件锁处理运行与签名账户的冲突，不能将其扩展为多节点数据库事务保证。

工件采用 CID、内容哈希和 CID 承诺三种标识。对原始字节 $B$，内容哈希为 $H_c=keccak256(B)$；CID 按固定 Kubo 导入规则生成，用于检索；链上承诺为 $H_{cid}=keccak256(UTF8(CID))$。CID 的底层摘要使用 sha2-256，不改变内容哈希字段的 keccak256 定义。图4-5说明这三种对象如何连接。

![图4-5 原始工件、内容地址、内容哈希与链上承诺](../figures/fig4-4-commitments.png)

小工件大小限定为非空且不超过262143字节，固定 CIDv1、sha2-256、raw leaves、分块规则、不额外包目录并 pin。JSON 只序列化一次，后续校验同一份原始字节，重新排版后的 JSON 即使字段含义相同，也不能直接替代已承诺工件。上传之后核验取回长度、CID、内容哈希与承诺。bytes32 无法反推 CID，因此恢复材料同时保存 CID 与原始副本。[[E:plugin/src/local/storage.ts]]

### 4.5.2 实体关系与作用域

图4-6给出主要实体关系。部署清单限定环境与合约；TaskManifest 引用初始源码和公开案例；DeliveryManifest 引用任务与候选；VerificationReport 引用任务和交付；Run 汇总过程、工件与交易；RecoveryTicket 保存运行恢复入口。一份任务可以出现不同运行尝试，但每份交付和报告明确绑定自己的 runId 或 scope，不能只按标题合并。

![图4-6 任务、交付、验收、运行与恢复数据关系](../figures/fig4-5-data.png)

作用域定义为 $scope=(environmentId,chainId,escrowAddress,jobId)$，运行另有 UUID 格式的 runId。金额、jobId、区块号和链上时间在 JSON 边界使用十进制字符串，进程内部需要运算时显式转换为大整数。客户端按6位代币精度展示金额，避免把整数最小单位直接当作 BOUNTY 数量。对象地址统一比较其规范形式，页面保留完整地址供核对。

TaskManifest 在 createJob 前生成，不含 jobId，也不含自己的 CID，避免内容与链上编号互相依赖。创建确认后由 Run.scope 绑定清单和任务。VerificationReport 不包含自己的 CID、哈希或尚未产生的结算交易，报告保存以后，再由 settlement 记录关联报告 CID、reason 和真实 transactionHash。数据关系因此沿生成次序向后连接，不要求一个对象预先知道自己的未来标识。

### 4.5.3 链上Job与任务清单字典

Job 的实际字段如表4-4所示。jobId 是 mapping 键，来自 jobCount，不额外加入原合约结构。budget 使用代币最小单位，description 和 deliverable 分别保存任务与交付的 CID 承诺，完整文件均在链下。hook 为协议扩展地址，本地主流程固定零地址。[[E:contracts/src/AgenticJobEscrow.sol]]

表4-4 链上Job字段字典

| 字段 | 实际类型 | 含义与约束 |
|---|---|---|
| client | address | 创建者与退款接收者 |
| provider | address | 指定交付者；创建时可零，资助前须确定 |
| evaluator | address | 指定裁定者；非零且不同于 client |
| budget | uint256 | 代币最小单位预算；创建后为零，资助前须为正 |
| expiredAt | uint256 | 到期区块时间戳 |
| description | bytes32 | TaskManifest 的 CID 字符串承诺 |
| deliverable | bytes32 | DeliveryManifest 的 CID 字符串承诺，提交前为零 |
| hook | address | 扩展回调；本地主流程为零 |
| status | JobStatus | 六态枚举，不包含链下运行阶段 |

TaskManifest 固定任务类型、模板版本、接口与评估环境。它只暴露服务方需要的输入工件，独立案例以冻结哈希确定版本，完整期望值不进入生成请求。允许路径是单元素白名单，不是一个可以由模型任意扩展的目录声明。表4-5列出对应字段，精确约束由共享 schema 校验。[[E:plugin/src/local/demo-schema.ts]]

表4-5 TaskManifest字段字典

| 字段 | 类型或格式 | 含义与约束 |
|---|---|---|
| schemaVersion / taskType | 固定字符串 | `agentbounty.task.v1` / `python-function-repair` |
| title / description | 字符串 | 页面任务说明，不作为执行命令 |
| templateId / templateVersion | 枚举 / 版本字符串 | 两个冻结模板，当前版本 `1.0.0` |
| client / evaluator | 地址 | 需求方与验收者，创建后对照链上值 |
| inputArtifacts | ArtifactRef数组 | 初始源码与公开案例，共两个引用 |
| allowedPaths | 白名单数组 | 仅 `src/solution.py` |
| runtimeImageDigest | 摘要字符串 | 候选执行所用固定镜像 |
| evaluationPolicy | 对象 | 规则版本、policyHash、casesHash、比较方式、接口、资源限制 |
| capabilitiesRequired | 字符串数组 | 任务需要的能力说明 |
| createdAt | 时间字符串 | 清单生成时间；不代替链上区块时间 |

### 4.5.4 工件、交付与验收报告字典

ArtifactRef 是清单引用文件的基本单位。cid 用于取回，contentHash 与 byteLength 用于检查，logicalPath 表达业务文件位置。逻辑路径限定受控相对形式，不接受绝对路径、空分段或上级目录。存储结果进一步增加 kind 与 cidCommitment，方便运行归档同时记录文件用途和链上参数。

表4-6 ArtifactRef与DeliveryManifest主要字段

| 对象 | 字段 | 类型与含义 |
|---|---|---|
| ArtifactRef | cid / contentHash | CIDv1字符串 / keccak256原始字节哈希 |
| ArtifactRef | hashAlgorithm / byteLength | 固定 `keccak256` / 正整数且不超过262143 |
| ArtifactRef | mediaType / logicalPath | 内容类型 / 受控相对路径 |
| DeliveryManifest | schemaVersion / scope | `agentbounty.delivery.v1` / 完整任务作用域 |
| DeliveryManifest | taskManifestCid / provider / runId | 原任务引用、交付者地址、运行UUID |
| DeliveryManifest | mode / files | live或scripted / 单个候选工件引用 |
| DeliveryManifest | publicTestSummary | total、passed、failed、timedOut、durationMs |
| DeliveryManifest | agentMetadata | controllerVersion、modelLabel、attempts、modelCalls |
| DeliveryManifest | createdAt | 交付清单时间 |

交付清单记录生成来源与公开结果，但不冒充独立报告。scripted 要求 attempts 为1、modelCalls 为0，并以固定标签说明没有模型生成；live 要求生成次数与记录轮数对应。候选通过公共案例后仍需独立验收，publicTestSummary 不直接进入合约付款条件。

VerificationReport 对应验收者实际采用的规则与结果。除任务和交付引用外，保存交付承诺、策略哈希、镜像摘要与驱动器版本，方便发现“同一候选在不同环境中检查”的差异。逐案例记录只提供编号、结果、耗时和输出哈希，公开页面不因展示报告而获得完整独立案例输入。

表4-7 VerificationReport字段字典

| 字段 | 类型或格式 | 含义与约束 |
|---|---|---|
| schemaVersion / scope | 版本字符串 / 对象 | `agentbounty.verification.v1`及任务作用域 |
| evaluator | 地址 | 当前指定验收者 |
| taskManifestCid / deliveryManifestCid | CID字符串 | 原任务与本次交付引用 |
| deliveryCommitment | bytes32格式 | 与链上 deliverable 对照 |
| evaluationPolicyHash / runtimeImageDigest | 摘要 | 冻结策略与执行镜像 |
| verifierVersion | 固定版本 | `container-json.v1` |
| verdict | 枚举 | pass、fail或infrastructure_error |
| summary | 计数对象 | 总数、通过、失败与超时数 |
| cases | 结果数组 | caseId、result、durationMs、observedOutputHash、expectedOutputHash |
| startedAt / finishedAt | 时间字符串 | 记录实际验收起止 |

### 4.5.5 运行与恢复记录字典

Run是链下过程记录，允许任务绑定前scope暂为空。它保存模式、生成次数、候选来源、日志、公开结果、独立报告、交易和资金快照。当前schema沿用 `agentbounty.scripted-run.v1`，live通过mode和model区分。stage表示链下阶段，status表示流程结果；status=PASS说明该流程完成并可复核，候选是否合格仍读VerificationReport.verdict与Job终局，因此拒绝退款流程也能正常完成归档。

表4-8 运行、归档票据与持久交易记录字段

| 对象 | 字段组 | 含义 |
|---|---|---|
| Run | runId、scope、templateId、mode、modelCalls | 运行标识、所属任务、模板及候选来源 |
| Run | status、stage、startedAt、finishedAt、failure | 运行结果、阶段、时间与故障说明 |
| Run | logs、artifacts、source | 带时间日志、存储工件、初始与候选来源 |
| Run | model、publicTests、verification | 逐轮生成、公开检查和独立验收 |
| Run | transactions | 角色、命令、hash、blockNumber、真实transaction与receipt |
| Run | balanceBefore/After及对应Block | 固定区块的参与者余额，数值为十进制字符串 |
| Run | settlement | reportCid、reason、decodedReason、transactionHash、verified |
| RecoveryTicket | schemaVersion、runId、scope、mode、modelCalls | 恢复对象版本及所属运行 |
| RecoveryTicket | deploymentManifestHash、roles、stage | 环境、权限与已保存阶段 |
| RecoveryTicket | artifacts、transactions、settlement | 工件引用、原交易哈希与结算关联 |
| RecoveryTicket | archive、retrieval | 原始副本位置与取回线索 |
| RuntimeState | preparationId、requestId、workerPid、evaluatorPid | 准备关联、接收请求和进程定位 |
| RuntimeState | cancelled、startedWorkers、externalFunding | 取消、启动次数及外部资助流程标识 |
| JournalEntry | key、role、state、hash、nonce | 交易步骤、签名角色、状态和原交易身份 |
| JournalEntry | call、prepared、blockNumber、recovered | 原调用、已签字节、确认区块与恢复标记 |
| AuthState | nextNonce、requests | 持久挑战与请求绑定、pending及已返回结果 |
| IndexState | checkpoint、epoch、nextSeq、events | 规范块检查点、重建版本及事件游标 |

早期归档的RecoveryTicket用于定位原运行和材料；新原型把活动进程元数据保存为runtime.json，把交易预记录保存于私有journal文件，两种记录各有用途。JournalEntry的prepared包含已签交易，不进入公共接口。公开详情仅返回步骤、角色、hash、nonce、状态、区块和恢复标记。AuthState与IndexState分别保存业务请求和查询缓存，不承担Job资金状态。[[E:plugin/src/local/prototype/types.ts]][[E:plugin/src/local/prototype/journal.ts]]

本地记录采用临时写入后替换。交易日志的atomicJson还在替换前同步文件、替换后同步目录，降低中断时丢失已签交易身份的风险。原始生成请求、响应和工件单独归档，Run通过引用组织它们；缓存可以重建，原始字节和运行事实则需要保留。该策略服务于单机原型，尚未提供外部存储故障下的高可用复制。[[E:plugin/src/local/prototype/auth.ts]][[E:plugin/src/local/prototype/indexer.ts]][[E:plugin/src/local/prototype/journal.ts]]

## 4.6 合约状态、权限与资金设计

### 4.6.1 状态操作与期限边界

Open 阶段完成服务方和预算约定，Funded 表示合约已取得预算，Submitted 表示已有交付承诺，Completed、Rejected 和 Expired 为终局。状态检查与角色检查共同限制操作。表4-9列出主要方法，hook 参数按本地主流程传空，不改变上游资金语义。

表4-9 合约业务接口、权限与状态条件

| 方法 | 调用角色 | 当前状态 | 关键条件与结果 |
|---|---|---|---|
| createJob | Client | 新任务 | 验收者有效、未来期限；创建Open任务 |
| setProvider | Client | Open | 服务方非零且尚未指定；不能任意更换已指定地址 |
| setBudget | Client或Provider | Open | 预算为正，更新任务预算 |
| Token.approve | Client | 不改变Job | 授权Escrow支出，尚未托管 |
| fund(expectedBudget) | Client | Open | 服务方确定、预算匹配、实收等于预算；转Funded |
| submit | Provider | Funded | 写入交付承诺；转Submitted |
| complete | Evaluator | Submitted | 时间严格早于期限；分账并转Completed |
| reject | Client或Evaluator | Open或已资助状态 | Open仅Client；Funded/Submitted仅Evaluator且未到期 |
| claimRefund | 任意调用者 | Funded或Submitted | 时间达到期限；退Client并转Expired |

原合约 fund、submit 未增加到期拒绝条件，本地适配器在签名前阻止迟到资助与提交。直接调用合约仍受原规则约束，所以应用保护与合约保证分别记录。complete 的临界条件为 $t<expiredAt$，claimRefund 为 $t\geq expiredAt$，时间从最新链上区块取得，不以浏览器时钟决定交易合法性。终局后重复付款或退款应由合约拒绝。[[E:contracts/src/AgenticJobEscrow.sol]][[E:plugin/src/local/wallet.ts]]

### 4.6.2 资金分配与配置冻结

设预算最小单位为 $b$，平台与验收费率为 $r_f$、$r_e$，分母为 $D=10000$。合约计算 $F=\lfloor b r_f/D\rfloor$、$E=\lfloor b r_e/D\rfloor$，Provider 收入为 $P=b-F-E$。两项费用独立向下取整，剩余最小单位归 Provider。客户端按相同整数规则显示预期金额，不能先用浮点百分比计算后再四舍五入。

本地两项费率各500 BP，预算100 BOUNTY对应100000000最小单位，成功分配为90、5、5 BOUNTY。拒绝与到期全退预算。表4-10只列本任务自资助前至终局的代币归属变化，ETH gas另行记录；若从资助后比较，Client退款变化应为正100，不能混用两种起点。账户在同一时间还可能参与其他任务，因此这组分账不能直接当作整个账户观测窗口的净变化。

表4-10 100 BOUNTY预算的成功与退款净变化

| 分支 | Client净变化 | Provider | Evaluator | Treasury |
|---|---:|---:|---:|---:|
| 完成 | −100 BOUNTY | +90 BOUNTY | +5 BOUNTY | +5 BOUNTY |
| 已资助后拒绝 | 0 BOUNTY | 0 | 0 | 0 |
| 到期退款 | 0 BOUNTY | 0 | 0 | 0 |

合约资助时核对实际收到的代币数量，拒绝实收少于预算的转账。活动托管负债为 Funded 与 Submitted 预算之和，合约代币余额应足以覆盖负债；可能存在额外转入，因此不能简单要求余额永远等于负债。结算失败利用 EVM 回滚保持状态和转账一致，仍需真实回执确认最终结果。

证据查询保留真实起止区块余额，再以本任务fund和complete或reject的规范回执归属转账。它同时核对指定Token的Transfer、Escrow事件中的jobId及金额，确认本任务收齐预算并释放全部负债。导出将jobAttributedDelta、windowDelta和otherActivityDelta分别解释为本任务变化、账户窗口变化和两者差额。其他任务在窗口内资助或付款时，差额可以非零；这不意味着本任务结算错误，也不要求结算后整个Escrow余额归零。差额只说明存在未归属于本任务的活动，不推断其具体任务编号。[[E:plugin/src/local/verify-scripted.ts]][[E:plugin/src/local/prototype/server.ts]]

上游完成操作读取当时的全局费率与 Treasury，并非每个 Job 自带费率快照。本地在自己的新实例中核对配置后放弃 owner，随后由适配器检查 owner 为零、费率与金库一致，防止演示期间改变分账。该取舍适合固定教学实例，若未来需要升级或可变费用，应另行设计治理与任务级配置，不能用本地冻结方案宣称通用管理能力。[[E:plugin/src/local/deploy.ts]][[R:openzeppelin]]

## 4.7 接口设计

### 4.7.1 HTTP查询与控制接口

HTTP 接口按健康配置、任务目录、内容、运行和证据分组。读取接口返回作用域与数据来源，列表采用游标，运行事件采用递增序号。控制接口进行身份验证并重新读取 RPC，不能只相信请求中的角色字段。图4-7展示模块接口之间的调用方向，页面通过查询进入业务，Provider 和 Evaluator 通过受限适配器访问存储、执行器和合约。

![图4-7 功能模块依赖与主要接口调用](../figures/fig4-6-modules.png)

表4-11 HTTP接口设计

| 方法与路径 | 主要输入 | 返回或作用 | 关键约束 |
|---|---|---|---|
| GET /health | 无 | 进程、链与存储就绪状态 | 不泄露内部凭据 |
| GET /config | 无 | 公开部署配置、manifestHash与编译ABI数组 | 不返回钱包私钥、模型认证与诊断 |
| GET /relay/jobs | cursor、limit、status | 任务列表、游标、同步块 | 受控分页，链上六态 |
| GET /relay/jobs/:id | jobId | 任务与工件摘要 | 未知编号返回404 |
| GET /relay/agents及/:address | 固定角色或地址 | 完成/拒绝统计、关联任务与运行 | 声明与真实历史分开 |
| GET /relay/events | afterCursor、limit、jobId | 有序通知、事件、epoch及游标 | 去重，回退时返回reset提示 |
| POST /relay/events | 签名、类型、jobId、内容 | 保存有效消息 | 链上声明需验证回执、发送者及指定日志 |
| POST /pin | 签名、Base64字节、类型、逻辑路径 | 工件引用 | 限大小及类型，保存本地副本 |
| GET /ipfs/:cid | 受支持CID | CID、长度及Base64内容 | 限响应体，重新核CID，不代理任意URL |
| GET /runs/:runId | runId | 脱敏运行详情 | 不暴露独立案例与诊断凭据 |
| GET /runs/:runId/events | afterSeq | 运行事件序列 | 支持断点续读 |
| POST /runs | jobId、mode、preparationId及签名 | 新运行标识与scope | 作用域由服务端配置构造，检查Provider、Funded与期限 |
| POST /runs/:runId/cancel | runId、认证 | 链下停止结果 | 不撤销资金，不新增合约状态 |
| POST /runs/:runId/resume | runId、认证 | 原运行的接续结果 | 先核查原交易，不建立替代任务 |
| POST /auth/challenge | 地址、jobId、action、requestId、bodyHash | 一次性签名消息 | 本地角色白名单及120秒有效期 |
| POST /tasks/prepare | 模板、固定角色、预算、期限及签名 | 准备标识、真实TaskManifest、CID与承诺 | 仅公开冻结模板，链上时间校验期限 |
| GET /evidence/jobs/:id | scope、jobId | 工件、报告、回执与版本引用 | complete reason从calldata取得 |

这些接口由server.ts的dispatch分发，统一返回JSON与no-store头。浏览器通过 `/api/prototype/` 代理访问固定8787目标，代理仅放行列出的路径和查询参数，不接受任意目标URL。证据导出另保留 `/export` 别名。早期工作台的 `GET /api/local-demo` 仍固定读取dashboard，在不可用时返回503，不接受请求参数作为文件路径或命令。两种入口共享部署与记录，适合分别查看全局工作台和单任务业务。[[E:plugin/src/local/prototype/server.ts]][[E:frontend/src/app/api/prototype/[...path]/route.ts]][[E:frontend/src/app/api/local-demo/route.ts]]

公开读取不要求钱包连接；启动、停止、恢复和上传要求调用方证明自己控制本地业务地址。原型不开放远程管理账户或索引重建写入口，重建在读取时依据规范链检查自动触发。Client只能准备任务，Provider只能启动和管理自己已分配任务的计算，Evaluator的裁定在独立角色进程或对应MCP工具完成。接口认证不将平台访问权限转换为任意资金权限。

业务身份通过EIP-191一次性挑战建立。消息包含address、environmentId、chainId、escrowAddress、jobId、action、requestId、bodyHash、nonce与expiresAt。bodyHash使用递归排序后的有限JSON计算，数组次序保留；消息有效期采用服务端时钟，任务期限另用链上时间判断。服务端核对消息、签名和允许角色，再将请求置为pending。相同requestId不能绑定不同内容，已完成的原签名请求返回保存结果。[[E:plugin/src/local/prototype/auth.ts]]

认证记录与运行请求映射分别原子保存，不假设跨文件存在数据库事务。如果Worker已受理而HTTP结果尚未落盘，重启后的runs.start根据requestId查找原runId，补记响应，不再启动第二个Worker。未知pending请求返回可查询的冲突提示，不能通过新nonce绕开原请求。这里的幂等保护解决重复计算与重复入口调用，真正资金终局仍由合约限制。

### 4.7.2 MCP与角色工具接口

MCP 保留上游13个必需工具名称，读取类包括 get_wallet_info、get_job、list_jobs、read_deliverable 和 get_notifications；任务协商与资助包括 create_job、set_provider、set_budget、fund_job；交付与裁定包括 submit_work、complete_job、reject_job 和 claim_refund。本地适配改变钱包、存储和确认方式，不通过重命名造成额外迁移成本。

工具按角色注册，13个名称是所有角色工具集合的并集。Provider获得读取、Open预算协商和交付入口，没有complete_job或reject_job；Evaluator获得基于同一任务独立报告的裁定入口；Client获得创建、指定服务方、定价、资助及Open拒绝入口。claim_refund保留任意本地角色可触发、只向Client退款的语义。stdio的stdout只输出协议消息，启动日志写入stderr。MCP直接加载本地钱包、Kubo与RuntimeAdapter，不绕经Relay或上游作者服务。[[E:plugin/src/local/prototype/mcp.ts]][[R:mcp]]

### 4.7.3 错误返回与结算核验

接口错误采用统一结构 `{error:{code,message,retryable,requestId}}`。输入不符返回 INVALID_INPUT，身份错误返回 UNAUTHORIZED，环境与状态错配分别返回 CHAIN_MISMATCH 和 CHAIN_STATE_MISMATCH，交易明确回滚返回 TX_REVERTED，状态未知返回 TX_STATUS_UNKNOWN。后者要求先查询原hash，retryable仅表示可以继续查询，不表示可以重新广播同一资金操作。

内容损坏、存储故障、运行限制、执行故障与模型不可用使用不同代码。局部读取失败时，页面标注受影响区域、原数据读取时间和下一步动作；整体查询失败时收起旧快照，不能将历史值显示为最新状态，后端保存对应原始诊断。成功结算还需使用实际 ABI 解码 complete 的 calldata，对照 jobId、reason 与报告承诺。JobCompleted 事件只含任务与分账金额，没有 reason，Job 也未保存成功报告；事件与报告同在一份导出包中不足以证明二者绑定。[[E:plugin/src/local/evaluate.ts]][[E:plugin/src/local/verify-scripted.ts]]

## 4.8 页面信息架构与交互设计

### 4.8.1 页面组织

页面围绕任务组织。任务市场承担发现，创建页引导建立交易，详情页汇总输入、运行与交付，运行和证据页提供深入查看。Agent目录展示地址与能力来源，演示页解释scripted与live的差别并导航到创建或已托管任务。图4-8给出页面导航，任务详情、运行和证据之间保留返回链接，使用户始终知道正在查看哪一项任务。

![图4-8 页面信息架构与任务导航关系](../figures/fig4-7-pages.png)

表4-12 页面入口、展示内容与交互职责

| 路径 | 主要内容 | 用户交互与数据来源 |
|---|---|---|
| / | 系统说明、网络、健康、Souq来源 | 导航至任务市场和演示 |
| /jobs | 状态、预算、角色、期限、分页 | Relay查询投影，关键字段可RPC核对 |
| /create | 模板、角色、预算、期限、提交摘要 | 用户钱包分步创建、定价、授权与资助 |
| /jobs/[id] | 链上状态、运行、文件、报告、资金 | 汇总RPC、Run和工件，按角色提供动作 |
| /agents | 地址、角色、能力声明和历史引用 | 区分声明信息与真实任务记录 |
| /agents/[address] | 参与历史与公开证据 | 无记录时明确显示空状态 |
| /runs/[runId] | 模式、轮次、事件、反馈与差异 | 有序事件续读，允许所属角色停止计算 |
| /evidence/jobs/[id] | CID、哈希、报告、回执、余额与导出 | 展示逐项核验结果及原始材料 |
| /demo | 运行模式与业务步骤说明 | 导航到创建和市场，不在页面加载时调用模型或交易 |
| /local | 已有中文只读工作台 | 固定只读API汇总，不由浏览器签交易 |

### 4.8.2 任务详情与创建流程

任务详情采用任务、运行、证据三个信息区。顶部展示编号、模式、参与者和链上状态，执行区按时间排列生成与公开测试，文件区并排展示初始源码与候选差异，验收区展示结论及逐案例结果，资金区给出预算、分账、回执和余额起止区块。每一信息区可以独立显示缺失或故障，避免一个失败请求使整页退回空白。

创建流程将输入检查和钱包步骤分开。填写完成后先确认任务摘要，再提示每笔交易作用。授权成功后显示“已授权，尚未托管”，资助成功后才显示 Funded；钱包拒签保持当前步骤，网络错误要求切换到指定本地环境，确认中展示 hash 与查询入口。用户离开页面后再次进入，应从已有链上状态和记录恢复进度，不能重复发送已经确认的创建或资金步骤。

页面的服务执行进度不使用无法解释的统一百分比。Generating 表示等待生成，Testing 表示公开案例正在执行，Evaluating 表示独立验收；通过与失败提示分别注明公共或独立结果。钱包未连接、没有运行、等待验收、工件不可用和状态未知均提供独立空状态或异常状态，使观察者能够直接判断需要哪个参与者继续操作。

### 4.8.3 展示安全与阅读体验

任务文本、模型响应和日志以普通文本渲染，不执行HTML，不提供任意外链代理或宿主路径跳转。公共页面隐藏内部诊断和凭据，保留足以解释过程的状态、编号与哈希。地址缩略显示时可展开完整值，金额同时标明BOUNTY和精度，避免与真实资产界面产生混淆。

桌面页面以任务概要、内容和相关操作组织面板；窄屏按阅读顺序堆叠，表格与长代码在自身区域滚动。颜色辅助状态识别，同时使用文字说明，不能仅用绿色表示通过。完整产品页沿用已有工作台的任务、运行和资金结构，新增分步写入与页面导航；早期只读入口继续用于历史场景总览。[[E:frontend/src/components/prototype-app.tsx]][[E:frontend/src/components/prototype.css]][[E:frontend/src/components/local-workbench.tsx]]

## 4.9 安全、异常与恢复设计

### 4.9.1 候选执行边界

候选执行采用固定镜像、非root用户、无网络、只读根文件系统和只读候选挂载，移除额外能力并禁止新增权限。每案例使用新容器，配置1 CPU、512 MiB内存、64进程、32 MiB临时空间及外部3000毫秒看门狗。输入、stdout和stderr分别设大小上限，候选不能通过无限输出占满驱动器内存。镜像摘要及资源规则进入冻结策略，运行前检查实际容器配置。[[E:services/executor/runner.py]]

Python候选仅实现 `solve(payload)`。包装器在容器内加载候选，可信驱动器在容器外持有期望值、解析单一JSON并严格比较。额外stdout、重复对象键、非有限数值和协议错误均不能伪装为成功。对象键可规范化，数组顺序保留，整数与浮点表示按规则区分。驱动器不在宿主直接 import、exec或eval候选源码。

模型入口与候选容器的安全边界分别说明。已有CLI的plan/sandbox参数不能等同于宿主文件的强隔离，也不能宣称禁止了所有工具；控制器检查返回事件与候选协议，未知事件或工具输出不进入自动提交。候选容器才承担无网络执行边界，签名器与独立期望值始终保留在外部。系统仍信任宿主、运行时和验收驱动器，不能把容器配置写成完整安全证明。[[E:plugin/src/local/agy.ts]][[E:docs/adr/0003-agy-cli-live-demo.md]]

### 4.9.2 异常处理策略

异常按位置处理。参数错误在输入端返回，网络错配在签名前停止，生成错误保存响应并停止或按轮数继续，内容损坏禁止提交或裁定，基础设施错误保留链上状态。候选业务失败只有在有效执行中形成，才由验收者按冻结策略拒绝。各层均保留原始记录和结构化分类，公开页面显示脱敏摘要。

交易状态未知需要单独处理。广播后网络超时不能证明失败，原hash进入票据，控制器暂停依赖该交易的后续动作。查询得到成功回执时继续，明确回滚时记录失败，仍未确认时继续等待。索引器验证区块与回执归属，重复扫描以交易hash和logIndex等规范标识去重，不能因通知重复而重复释放资金或创建运行。

### 4.9.3 恢复流程

恢复从验证环境开始，随后核对原交易，再检查工件和阶段。图4-9展示判断流程：环境错配停止；交易未知保留等待；已成功步骤重新核验后接续；原文件损坏停止；任务已终局则归档；尚可继续且未到期则进入下一个安全阶段。到期资金按claimRefund处理，不让恢复过程冒充继续验收。

![图4-9 环境、交易、工件与任务状态驱动的恢复流程](../figures/fig4-8-recovery.png)

以下伪代码概括runtime与journal的恢复步骤，便于说明判断次序，具体实现采用异步函数和原子文件记录。

```text
过程 RECOVER(runId)
    加载Run、runtime元数据、准备工件与交易日志
    校验当前部署、原环境与完整scope
    若环境不匹配：停止并报告CHAIN_MISMATCH
    对每个已进入广播阶段的交易hash
        查询交易、回执及所属规范区块
        若尚未确认：保留等待，不重新广播
        若明确回滚：记录失败，定位需要人工处理的阶段
    取回工件，对照原始长度、CID、内容哈希与承诺
    若校验失败：停止并报告ARTIFACT_MISMATCH
    重新读取Job的角色、状态和链上时间
    若已终局：核对结算后归档
    否则若已到期：停止计算，显示可退款动作
    否则：从已确认边界后的第一个步骤继续
```

恢复材料提供定位线索，不保证任何故障都能自动接续。权限与有效期在每次继续前重读，旧stage只帮助定位，不能覆盖当前Job。已广播而结果未知的资金操作暂停；仍处于signed且未进入广播步骤的原签名交易，在核对原hash及nonce后才允许发送同一份字节。此处不生成替代签名，也不凭“未见回执”推定原交易失败。平台不可用时保留CLI与角色MCP入口。[[E:plugin/src/local/prototype/runtime.ts]][[E:plugin/src/local/prototype/journal.ts]]

运行管理以部署环境和任务编号构成scope锁，以角色构成签名账户锁；固定部署清单限定chainId和Escrow。锁记录runId、pid与取得时间，启动和恢复共同竞争它，取得后再次读Job。正常结束释放锁；异常退出后检查原pid是否仍存活，接管后仍核对原交易和工件，不能仅凭文件时间过旧跳过资金核验。不同任务可以分别处理，使用同一账户的交易签署保持串行。

取消操作核对请求者与锁归属，停止尚在进行的生成或候选执行，保存 cancelled 阶段和现有材料。若交易已经广播，取消不能撤销它，控制器继续保存或查询原回执；若任务已经 Submitted，后续验收或到期退款按合约流程处理。取消、恢复和新启动共享同一状态检查，以避免页面操作与后台进程竞争。

## 4.10 本章小结

本章依据六类功能需求，确定了分层架构、模块职责、本地部署、数据对象、权限和接口。任务、交付与报告通过内容引用关联，运行记录保存处理过程，RPC提供链上事实；生成、验收与签名各有明确边界。下一章沿这些模块说明具体实现，并区分上游复用、本地改造和新增功能。
