# AgentBounty — 完整产品与工程规格说明

> **课设题目：基于以太坊的 AI Agent 任务交易系统复现与验证**  
> **英文副标题：A Reproducible AI Agent Commerce Application Based on Souq**  
> 文档版本：1.0.0 · 制定日期：2026-10-08  
> 状态：待实施；选题与本规格建议范围已经明确，源码构建、部署及运行结果尚未验证。  
> 主要读者：项目负责人、AI 编程助手、协作开发者、课程指导教师。

---

## 0. 使用方式与文档约束

本文是一份**开源复现、课设化适配与验收规格**，不是从零研发商业协议的计划，也不是项目已经实现的证明。

**最终目标：复用 Souq，独立部署可控的演示环境，让一个真实的最小 AI Agent 完成任务，通过独立验收服务与以太坊合约完成结算，并能解释和验证整个过程。**

约束用语：

- **必须 / MUST**：v1.0 交付的硬性验收项。
- **应当 / SHOULD**：默认执行；偏离时必须记录理由及影响。
- **可选 / MAY**：不阻塞 v1.0，不得悄悄升级为必做工作。
- **上游事实**：来自本次读取的指定版本源码或官方规范。
- **项目决策**：本课设新增的要求，不代表 Souq 原本已经支持。

范围优先级：**用户明确变更 > 本 SPEC > 已批准 ADR > TASKS > 源码注释或 README 的泛化描述**。但在描述“上游目前实现了什么”时，以冻结源码为准；发现文档与代码不符，应登记差异，不能伪造实现。

`TASKS.md` 是执行索引，本文件是需求权威。实现中形成的接口定义、部署清单和测试报告必须与本文对应。本文中标为“待实现”的路径、命令和接口是交付要求，不是宣称这些文件现在已经存在。

---

## 1. 已确定的项目定位

### 1.1 为什么做这个项目

本项目面向区块链课程设计，而非论文级协议创新。选题价值来自 **AI Agent + Web3 的业务组合、开源协议理解、完整复现、可验证的技术展示**，不需要声称首创这个方向。

用户已经明确的取舍：

| 项目因素 | 本规格的处理 |
|---|---|
| 追求高分和现场效果 | 完整业务、真实链上证据、可解释的失败案例优先 |
| 工程规模不是第一障碍 | 不以“越简单越好”为唯一目标，但不重复造轮子 |
| 接受复现成熟开源项目 | 以 Souq 为单一产品复现基线，保留来源与修改记录 |
| AI 需要有辨识度 | 至少一个最小 Agent 真实调用模型、修改代码、运行测试 |
| 课程核心是区块链 | 合约、钱包、托管、状态、权限、退款必须真实 |
| 不需要发明协议 | 不增加 DAO、复杂代币经济、多验证者仲裁作为默认范围 |

### 1.2 一句话业务

**需求方发布范围明确的数字任务，独立 Agent 运营者提供服务，双方预先选定的验收者判断交付是否符合条件，合约按裁定释放测试代币或退款。**

首版只做一种数字任务：**修复受控 Python 模板项目中的函数，使其通过冻结的输入输出测试。** 不做万能外包平台。

### 1.3 可对老师使用的介绍

> 本课设基于开源项目 Souq，复现 AI Agent 参与的任务交易流程，并进行本地化部署、最小 Agent 接入与链上行为验证。系统将任务执行与结算分离：Agent 在链外工作，约定的验收服务进行独立检查，资金由以太坊合约托管和分配。项目重点是理解并验证跨角色身份、交易状态机、验收信任边界、链上链下数据一致性和异常退款机制。

不得宣称“已经消除全部信任”“实现去中心化 AI 计算”“原创 ERC 协议”或“商用安全”。评分结果取决于课程要求，本文不保证分数。

---

## 2. 开源基线与已核实事实

### 2.1 固定版本

| 用途 | 仓库 | 本次核对的提交 |
|---|---|---|
| 产品、合约、前端、MCP、Relay 主基线 | `s0nderlabs/souq` | `6bf174a1fc45564ddc39551cb9225dd8abba0b81` |
| 协议实现对照，不直接混用 ABI | `erc-8183/base-contracts` | `142e669c1fd318486a4628395b629f033654dd06` |

Souq 基线提交的提交时间为 2026-04-22。以上仅表示本次读取到的版本，**不表示版本通过构建、安全审计或端到端复现**。[S01][S02]

本次实际读取包括 Souq 的核心托管合约、Foundry 配置、前端依赖声明、MCP 钱包与 IPFS 适配代码、创建任务工具、Relay 入口和 Workers 配置。未在当前环境安装依赖、运行测试、调用部署地址或完成真实交易。

ERC-8183 与 ERC-8004 官方页面在 2026-10-08 核对时均标记为 Draft。报告应写“参考 ERC 草案”，并另列实际兼容范围。[S11][S12]

### 2.2 必须保留的源码事实与差异

| 编号 | 已核实内容 | 对实现的要求 |
|---|---|---|
| SRC-01 | Souq 有 `frontend/`、`plugin/`、`relay/`、`contracts/` 等模块 | 在现有结构上改造，禁止无理由重建一个平行项目 |
| SRC-02 | `AgenticJobEscrow` 使用六个状态：Open、Funded、Submitted、Completed、Rejected、Expired | UI 与测试必须采用真实状态，不凭空添加链上“Running”“Disputed” |
| SRC-03 | 每个任务只有一个 evaluator；`complete` 根据调用者地址授权 | 多签、挑战期和去中心化仲裁不是已有能力 |
| SRC-04 | `fund` 要求 provider 非零，且 `expectedBudget` 与当前预算相等 | 必须先确定服务方再托管；公开发布不等于已经托管 |
| SRC-05 | `description`、`deliverable` 是 `bytes32`；插件用 `keccak256(UTF8(cid))` 做 CID 承诺 | bytes32 不是可逆 CID；必须保存 CID 和恢复材料 |
| SRC-06 | owner 能修改 treasury 和全局费率；`complete` 读取当时全局值 | 课设演示部署在开始业务前冻结管理权限，见第 8 节 |
| SRC-07 | `complete` / 已资助任务的 `reject` 检查到期；`fund`、`submit` 本身没有相同的到期拒绝条件 | 不能把前端禁止行为谎称成原合约强制规则；边界测试要记录实际结果 |
| SRC-08 | `complete` 接受 `reason`，但 `JobCompleted` 事件不包含它，也没有在 Job 中保存该字段 | 核验成功报告承诺需要解码结算交易输入，不能假想事件字段 |
| SRC-09 | `getJob` 对不存在的 ID 返回映射默认值；写函数通过 `_getJob` 检查 ID | 读取层必须检查 `1 <= jobId <= jobCount`，避免把默认值显示成任务 |
| SRC-10 | 插件内含固定 Sepolia 地址、原作者 API 默认值和 WDK / bundler 依赖 | 必须统一配置，移除本地模式对作者基础设施的隐式依赖 |
| SRC-11 | `createJob` 禁止 evaluator 等于 client；当前 ERC-8183 文字允许该模式 | 不声称完全符合所有草案选项；保留 Souq 三角色演示约束 |
| SRC-12 | Root LICENSE 为 Apache-2.0 | 保留许可证、版权和修改记录；第三方依赖另做清单 |

上述事实分别见源码 [S03]–[S10]。原始合约的 `createJob`、hook 数据和事件命名也与规范示例存在差别；所有交易调用必须以本项目编译输出 ABI 为准。

### 2.3 唯一复现策略

**采用 Souq Fork + `course-local` 适配模式。** 保留上游布局、业务流程与核心合约，替换演示所不需要的云依赖，加入最小 Agent、独立验收和证据采集。

不把“完整复现作者所有商业基础设施”设为必做项，不同时维护两套核心结算合约，不把 `base-contracts` 的函数签名直接贴进 Souq 客户端。

---

## 3. 参与者、信任模型与区块链意义

### 3.1 角色

| 角色 | 控制的东西 | 不应控制的东西 |
|---|---|---|
| Client / 需求方 | 自己的钱包、任务要求、预算、服务方选择 | 已资助任务的单方面验收和随意提款 |
| Provider / Agent 运营者 | 自己的签名器、模型配置、执行进程、交付物 | 验收私钥、托管资金、其他 Agent 身份 |
| Evaluator / 验收者 | 冻结测试、独立执行器、验收签名器 | 任意挪走托管资金或假称计算已上链 |
| 平台界面与 Relay | 页面、索引缓存、通知、任务发现 | 代替任意用户签链上交易、修改已确认合约状态 |
| 以太坊执行环境 | 验证交易与执行合约 | 运行模型或判断自然语言质量 |
| Kubo / 内容存储 | 文件保存和按 CID 取回 | 保证提交内容真实、保证永久可用 |

本地用不同钱包、进程和配置模拟独立运营者。**多进程不等于真实世界多组织去中心化；单个 Anvil 节点也不等于多节点以太坊共识网络。** 本课设验证的是应用层权责分离和合约规则，而不是公链共识算法。[S17][S18]

### 3.2 系统减少了什么信任

需求方不把任务预算交给平台数据库里的“余额”；服务方可以检查链上真实托管；平台前端不是执行结算的唯一入口；任务结果和资金变化可以由其他客户端读取与复核。

**仍然保留的信任：** 双方信任选定的 evaluator 正确执行约定测试；RPC、存储、模型、密钥和宿主机也有各自风险。签名只能证明某地址作出裁定，不证明裁定必然正确。

### 3.3 全局不变量

| ID | 不变量 |
|---|---|
| INV-01 | 任务状态与托管金额以已确认链上数据为准，不以 Relay 自报事件为准 |
| INV-02 | 一笔托管只能进入一个支付或退款终局，不能重复发放 |
| INV-03 | Provider 的“通过了”日志不能触发结算，必须经指定 evaluator |
| INV-04 | 不向 LLM 或不可信代码容器提供钱包私钥、模型 Key、Docker socket |
| INV-05 | 任务标准、输入版本、交付版本、验收报告必须有可核验的内容绑定 |
| INV-06 | 真实 Agent 运行与演练模式必须明确标注，不互相冒充 |
| INV-07 | 所有主线演示仅使用本地 / 测试网络及无价值测试代币 |
| INV-08 | 关闭平台服务后的实验只能声称验证实际保留下来的依赖条件 |
| INV-09 | 复用、改造、新增和未完成部分必须在报告中区分 |

---

## 4. 产品范围与版本边界

### 4.1 P0：v1.0 必须交付

| ID | 能力 | 完成条件 |
|---|---|---|
| FR-01 | 本地独立环境 | 使用自己部署的合约、Relay、Kubo 和测试钱包；无需作者服务 |
| FR-02 | 钱包和网络 | 浏览器钱包连接、角色地址、网络检查、测试币余额 |
| FR-03 | 任务发布 | 模板选择、验收者、服务方、预算、到期时间、创建与资助分步确认 |
| FR-04 | 托管与状态机 | 创建、定价、授权、资助、提交、完成、拒绝、到期退款真实上链 |
| FR-05 | 最小真实 Agent | 至少一个任务真实调用 LLM，读取项目、生成补丁、运行公开测试 |
| FR-06 | 独立验收 | 新执行环境、冻结输入输出案例、非 Agent 自报结果、独立钱包裁定 |
| FR-07 | 数据绑定与可用性 | CID、CID 承诺、文件内容哈希、恢复材料可验证 |
| FR-08 | 执行与链上可视化 | 任务时间线、运行日志、产物差异、余额变化、真实交易详情 |
| FR-09 | 异常与安全验证 | 越权、重复结算、预算变化、失败退款、超时、篡改、伪造事件测试 |
| FR-10 | CLI / MCP 参与 | 没有 Web 前端仍能查询、提交与验收；MCP 工具使用本地 fork |
| FR-11 | 运行持久化与恢复 | 重启不重复资助 / 结算；索引能重建；恢复材料不依赖 Relay 唯一副本 |
| FR-12 | 教学与交付材料 | 复现说明、来源表、测试证据、演示剧本和一键准备命令 |

主线采用**直接指派**，避免竞价和智能体能力评估阻塞交易流程。可用两个 Provider 配置展示可插拔运营者，但不要求多模型性能比赛。

### 4.2 P1：主线完成后才做

| 能力 | 约束 |
|---|---|
| 开放任务、多个 Agent 报价 | 复用上游界面与工具，采用经过身份验证的报价；报价不等于链上分配 |
| ERC-8004 身份与信誉 | 使用真实、独立部署或经核实的注册表；不把本地目录表冒充 ERC-8004 |
| 上游加密交付 | 保留或适配 ECIES + AES-GCM 路径并做往返测试；失败处理不能损害资金一致性 |
| Sepolia 部署 | 独立钱包和地址，实际测试；本地成功不能替代公开测试网验收 |
| 只读第二前端 / 独立浏览器 | 读取同一合约，展示平台可替换性 |

**v1.0 内容默认是公开的课程演示数据。** 可以先关闭加密路径并标识“明文演示交付”，不得展示虚假的加密徽章。这是对上游的明确范围裁剪，不是缺失功能伪装成已完成。

### 4.3 非目标

不做真实资金、代币融资、DAO、跨链、质押罚没、零知识证明、多方仲裁、挑战期、通用远程代码托管、任意 GitHub 仓库执行、模型训练或生产级不可信代码托管。也不以论文级的新协议、新共识作为验收目标。

---

## 5. 端到端业务流程

### 5.1 主流程：一个 AI 修复任务

1. Client 选择 `python-function-repair` 的冻结模板，查看公开测试范围、验收说明和 evaluator 地址。
2. 系统生成任务 manifest，上传到独立 Kubo，计算 CID 承诺。
3. Client 创建任务，设置预算；确定 Provider 后授权测试代币，再调用 `fund`。
4. Provider 控制器通过自己的 RPC 确认 `Funded`、自己是服务方、预算与模板符合接单策略。
5. Agent 在受限目录中读取代码，调用模型生成补丁，执行公开测试，最多迭代三轮。
6. Provider 生成交付 manifest 和文件内容哈希，上传 Kubo，缓存恢复材料，以自己的签名器提交。
7. Evaluator 从独立链上查询确认 `Submitted`，取回并验证交付，检查冻结的验收规则。
8. Evaluator 在全新容器中运行候选程序，由可信驱动器在容器外比较结果，生成验收报告。
9. 通过时 evaluator 调用 `complete`；明确失败时调用 `reject`；基础设施故障不伪装成任务失败。
10. 客户端等待真实成功回执，再展示终局状态、资金分配及报告与交易的绑定证据。

### 5.2 首版任务模板

| 模板 ID | 功能 | 初始 Bug 示例 | 验收方式 |
|---|---|---|---|
| `dedupe-stable-v1` | 去重并保留首次出现顺序 | 使用无序集合破坏顺序 | JSON 输入输出精确比较 |
| `merge-intervals-v1` | 合并整数区间 | 空输入、嵌套区间、相邻边界处理错误 | 冻结规则下的输入输出比较 |
| `normalize-records-v1` | 规范化简单 JSON 记录 | 缺失字段和重复 ID 处理错误 | 字段级确定性比较 |

v1.0 至少交付前两个模板。每个模板至少包含一个已知正确参考实现、一个初始错误实现、公开测试与独立验收案例、任务说明、锁定的环境信息。数据只用合成数据或许可明确的自建样例。

不允许需求方上传任意 Dockerfile、依赖安装脚本、仓库 URL 或 shell 命令。可修改文件白名单固定，例如仅 `src/solution.py`。

### 5.3 失败路径

**公开测试未通过：** Agent 可在轮数内继续尝试；到上限后记录失败，不伪造成功。提供显式的错误产物演练入口用于退款展示。

**正式验收不通过：** evaluator 报告明确失败项，按约定拒绝并退款；拒绝是终局，不能把同一 job 重新打开。

**验收服务不可用：** 保留 `Submitted`，显示故障状态；恢复后重试，或到期由任意触发者调用退款。不能只因无法拉取文件就立即认定 Provider 作弊。

**任务到期：** 到期本身不会主动发起链上交易；必须有人调用 `claimRefund` 才进入 `Expired`。页面可以显示“已到期，可申请退款”，但不能提前篡改链上状态。

---

## 6. 架构与部署单元

### 6.1 逻辑架构

```text
Client 浏览器钱包 ───────────────→ 以太坊 RPC / Anvil
        │                               ↑
        ▼                               │
Souq 派生 Web 前端                 Provider 签名器 / MCP
        │                               ↑
        ▼                         Agent 控制器 → LLM API
Souq 派生 Relay / Wrangler 本地          │
通知、目录、查询缓存、运行事件            ▼
        ↑                         无网络代码执行容器
        │
链上索引器 ─────────→ RPC          Evaluator 独立进程
        │                              │         │
        └── 链上事实投影              RPC       独立执行容器

Kubo：任务、交付、报告存储；各参与方保存 CID / manifest 恢复副本
```

这里的代码块是结构说明，不是已生成或验证的部署图。

### 6.2 模块划分

| 模块 | 选择 | 职责与边界 |
|---|---|---|
| Web | 复用 Souq Next.js / React / wagmi / viem | 中文任务市场、钱包、运行观察、证据页 |
| 合约 | 复用 Souq `AgenticJobEscrow` + Foundry | 原始状态机与结算；默认不重写核心逻辑 |
| 本地链 | Anvil，默认 chain ID 31337 | 真实 EVM 交易、可重置课堂环境，不宣称多节点共识 |
| Relay | 复用 Hono + Durable Objects，Wrangler 本地模式 | WebSocket、缓存、运行事件与服务目录 |
| Indexer | 新增轻量 TypeScript 进程 | 从 RPC 拉日志，校验交易并重建投影 |
| MCP / CLI | 复用 Souq plugin，加本地 EOA 适配器 | 独立操作任务；交易函数不依赖模型自由生成 calldata |
| Agent Runner | 新增轻量 TypeScript 控制器，Python 作为任务语言 | 模型循环、文件工具、调用受控执行器 |
| Evaluator | 新增独立进程，复用执行器基础设施但不共享工作区与私钥 | 冻结测试、报告、受策略限制的结算 |
| Storage | 本地 Kubo | 替代 Pinata 的本地存储适配；不重建新存储协议 |
| Sandbox | Docker 执行受控课程样例 | CPU / 内存 / 时限 / 网络 / 文件系统约束 |

不额外引入 Kubernetes、Kafka、Elasticsearch 或复杂微服务编排。Relay 使用其本地持久化能力；Agent 和索引器只维护必要的本地日志 / 状态库。[S09][S14][S15]

### 6.3 必须替换的第三方依赖

| 上游依赖 | `course-local` 的处理 |
|---|---|
| Privy 登录 | 使用浏览器 injected wallet；不需要邮箱 / 社交登录 |
| WDK / ERC-4337 / Pimlico | 新增 EOA WalletAdapter，签名发送普通交易；保留上游适配器为非默认 |
| 原作者 Relay / RPC 代理 | 自建 Relay、直接可配置 RPC；禁止缺省回退到作者地址 |
| Pinata | 本地 Kubo 上传与取回 |
| x402 微支付 | 关闭；本地 RPC / 存储访问不收费 |
| Sigil 合规 hook | `hook = address(0)`；不作为课设主线依赖 |
| 已部署 ERC-8004 地址 | 主线不自动使用；P1 单独接入并验证 |
| 原作者水龙头和 Treasury | 自己的无价值测试币初始化和自己的演示地址 |

这是一套**课设化复现 profile**，不是全量基础设施的逐字节复刻。

---

## 7. 仓库改造规则与配置权威

### 7.1 复用规则

必须 fork 或保留可追溯上游历史。保留 `frontend/`、`plugin/`、`relay/`、`contracts/` 的主结构；每次改造记录路径、原因、验收证据。

合约 ABI 从冻结源码的真实编译产物生成。禁止在前端、MCP、验收器各手写一份会逐渐分叉的 ABI。

### 7.2 统一部署清单

新增 `deployments/course-local.json`，由部署脚本生成，为所有模块的唯一公共地址来源。

必需字段：

```text
profile, schemaVersion, environmentId, chainId, genesisHash,
escrowAddress, tokenAddress, tokenSymbol, tokenDecimals,
deployBlock, deployTxHash, escrowRuntimeCodeHash,
platformFeeBP, evaluatorFeeBP, treasuryAddress, ownerAddress,
abiFileHash, upstreamCommit, projectCommit,
rpcPublicUrl, relayPublicUrl, storageGatewayUrl
```

说明：`environmentId` 是每次重建环境生成的 UUID；本地链重置后即使 chain ID 和部署地址相同，也不能沿用旧事件与旧任务缓存。私钥、模型 Key、内部管理 Token 不进入此文件。

所有服务启动时必须核对 chain ID、合约代码存在性、部署环境标识与 ABI 清单。发现不一致要失败退出或禁用写操作，不能连接到错误网络继续演示。

### 7.3 钱包适配接口

```ts
interface WalletAdapter {
  getAddress(): Promise<`0x${string}`>;
  sendContractCall(call: ValidatedContractCall): Promise<TxSubmission>;
  waitForReceipt(submission: TxSubmission): Promise<ConfirmedReceipt>;
}
```

EOA 模式一笔 `approve` 和一笔 `fund` 是两次独立交易，不是原子批处理。页面必须能恢复中断步骤。上游 `UserOperation hash` 与普通 `transactionHash` 不可混为一谈；保留 WDK 模式时必须分别命名和处理。[S07]

---

## 8. 智能合约规格

### 8.1 v1.0 基线

默认保持 `AgenticJobEscrow.sol` 核心源码不变，部署自己的实例。使用自己的 Mock ERC-20，6 位精度，显示名 `BOUNTY`，明确标注“测试代币、无价值”。ETH 只用于本地 / 测试网 Gas，不作为任务预算。[S03][S04]

部署费率建议：platform 500 BP、evaluator 500 BP；完成时 Provider 获得剩余部分。示例预算 100 BOUNTY，实际分配应为 90 / 5 / 5。两个手续费分别向下取整，Provider 接收余数，不能用浮点数计算链上金额。

### 8.2 管理权限冻结

原合约 owner 可以修改费率与收款地址，而且未对每个 job 单独快照。这意味着“平台不能改变进行中任务的分成”在原部署下不一定成立。[S04]

**课设配置必须在开始业务前：** 核对 token、treasury、费率与 bytecode，随后仅对本次新建的本地 / 测试合约执行 `renounceOwnership()` 并确认 `owner() == address(0)`。这依赖编译时所固定的 Ownable 实现，必须有回归测试。

不得对用户已有合约或真实网络资产执行此操作。测试主网写入一律禁止。保留一份未冻结的上游实验实例仅用于说明原始管理权限，不能作为正式演示结算实例。

这样不必为了课设重写合约，但能对实际演示部署说明费率与 treasury 已固定。放弃 owner 不会让 evaluator 失去本来拥有的裁定权。

### 8.3 必须采用的 ABI 入口

以下来自当前 Souq 合约，不是所有 ERC-8183 实现共用的接口：[S03][S04]

```solidity
createJob(address provider, address evaluator, uint256 expiredAt,
          bytes32 description, address hook, bytes optParams)
setProvider(uint256 jobId, address provider, bytes optParams)
setBudget(uint256 jobId, uint256 amount, bytes optParams)
fund(uint256 jobId, uint256 expectedBudget, bytes optParams)
submit(uint256 jobId, bytes32 deliverable, bytes optParams)
complete(uint256 jobId, bytes32 reason, bytes optParams)
reject(uint256 jobId, bytes32 reason, bytes optParams)
claimRefund(uint256 jobId)
getJob(uint256 jobId)
```

不用 hook 的主线传 `address(0)` 和空 `bytes`。具体返回类型、事件 indexed 标记与 custom error 由编译 ABI 自动生成，不由本文的简写替代。

### 8.4 状态与权限表

| 当前状态 | 操作 | 调用者 | 成功结果 | 主要前置条件 |
|---|---|---|---|---|
| 无任务 | createJob | Client | Open | evaluator 非零且不等于 client；创建时未到期 |
| Open | setProvider | Client | Open | 原 provider 为零，新地址非零；只可设置一次 |
| Open | setBudget | Client 或已选 Provider | Open | 金额大于零 |
| Open | approve | Client | Job 不变 | 修改 token allowance，不等于资金已托管 |
| Open | fund | Client | Funded | provider 已确定；余额与 allowance 足够；预算匹配 |
| Open | reject | Client | Rejected | 无已托管资金可退 |
| Funded | submit | Provider | Submitted | 只能由选定服务方提交一次 |
| Funded | reject | Evaluator | Rejected | 当前时间早于 expiredAt；预算退 Client |
| Submitted | complete | Evaluator | Completed | 当前时间早于 expiredAt；按费率分账 |
| Submitted | reject | Evaluator | Rejected | 当前时间早于 expiredAt；预算退 Client |
| Funded / Submitted | claimRefund | 任意地址 | Expired | `block.timestamp >= expiredAt`；退款只到 Client |
| 任意终局 | 再次提交 / 结算 / 退款 | 任意地址 | 拒绝 | 不允许第二次改变资金归属 |

### 8.5 上游到期边界必须如实体现

当前上游 `fund`、`submit` 没有到期检查；因此本课设不得写出“合约保证到期后绝不允许资助和提交”的错误结论。

前端与官方 Worker 必须在链上时间达到截止时间后禁止自动继续资助或提交；安全实验记录绕过应用层后的真实合约行为。已经到期但仍被资助的 job 可走 `claimRefund`，但用户可能浪费 Gas。该风险在本地教学 profile 中接受并明确记录。

若后来选择增加合约到期校验，必须另立 ADR、记录 ABI / bytecode 变化并更新测试；不静默修补后仍称“原样复现”。

### 8.6 资金与报告不变量

- 非资助状态下，不可以把 UI 上的预算当成合约负债。
- 对活跃任务的总负债：`L = Σ budget[j]`，其中状态为 Funded 或 Submitted。
- 对本课设无转账税 token，要求 `token.balanceOf(escrow) >= L`。不能强制等号，因为可能有人额外转入 token。
- Completed 时，三方支付总额等于预算；Rejected / Expired 时退回原始预算，不收任务手续费。
- 合约 `reason` 是报告承诺，不是合约自行验证的测试结果。
- 因上游成功事件不含 `reason`，证据页必须通过结算交易 calldata 解码该值并比对报告；不能只靠 Relay 字段证明绑定。
- v1.0 不另加 EIP-712 验收聚合层。验收者直接签署 Ethereum 交易，合约检查调用者；不能宣称合约已校验上游未实现的离线验收签名。

---

## 9. 链上、链下与内容完整性

### 9.1 数据放在哪里

| 数据 | 存放位置 | 为什么 |
|---|---|---|
| 角色地址、预算、截止时间、任务状态、CID 承诺 | 合约 | 对资金和权限有约束作用 |
| 转账记录、事件、交易输入 | 链 / RPC | 独立复核状态变化和报告绑定 |
| 任务说明、初始代码、公开测试、交付文件、报告 | Kubo；参与方保留必要副本 | 避免大文件上链，同时按承诺校验 |
| 验收完整案例与参考实现 | Evaluator 私有模板目录 | 与任务说明中冻结的测试包承诺对应，不提供给 Agent |
| 日志、目录卡片、运行进度、报价 | Relay / Worker 本地状态 | 非资金事实；可丢失、重建或降级 |
| 私钥与模型密钥 | 各角色私有配置或独立签名器 | 不上链、不进 Kubo、不进前端、不进日志 |

所谓“隐藏测试”指执行前不把完整案例包交给 Provider，不代表测试输入对实际运行中的候选程序完全保密。

### 9.2 三种哈希不可混淆

本项目明确定义：

```text
contentHash   = keccak256(文件实际原始字节)
cid           = Kubo 返回并规范表示的 CID 字符串
cidCommitment = keccak256(UTF8(cid))
```

任务 `description` 保存 task manifest 的 `cidCommitment`；`deliverable` 保存交付 manifest 的 `cidCommitment`；`complete/reject.reason` 使用报告 CID 的同种承诺。保留上游 CID 承诺语义。[S06][S10]

不从 bytes32 逆推 CID，不把上述三个值互相代用，不把 `JSON.stringify` 重新生成的不同字节误认为同一个文件。

### 9.3 固定存储规则

新增 Kubo 适配器，主线文件上传固定使用 CIDv1、sha2-256、raw leaves、固定 256 KiB 分块、不包裹额外目录。确切参数和 Kubo 镜像 digest 在 M0 锁定并记录。JSON 只序列化一次，原始字节存档，再对这些字节计算 hash 和上传。[S16]

消费端必须：

1. 解析 CID，保留当时用于承诺的规范字符串，计算 CID 承诺与链上字段比较。
2. 从本地可信 Kubo 取回或通过固定导入参数重新计算 CID；不能只信任任意 HTTP gateway 返回的内容。
3. 对 manifest 引用的每个文件校验尺寸、内容 hash、允许路径和类型。
4. 通过后才执行或展示；校验失败显示“证据不匹配”，不自动相信数据库备份值。

入口禁止任意 URL 拉取；只接受已解析的 CID 或受控本地工件 ID。Kubo 的管理 API 不暴露到公网或浏览器。

### 9.4 数据可用性与恢复

链上只存 CID 承诺，不能单独恢复 CID。必须保存 `recovery/job-<id>.json`，含任务、输入、交付和报告的 CID、内容 hash、交易 hash 与角色地址；文件不含私钥。

Provider 在提交前保存交付副本，Evaluator 在裁定前保存报告副本，Client 保存任务与结果恢复材料。Kubo 数据使用持久卷；清理环境前可导出课程工件。

平台退出演示只证明：**已分配、资料已交接的任务，在 RPC、工件存储、参与方进程和所需模型仍可用时，不依赖 Web / Relay 继续结算。** 不声称停止唯一存储后文件还能凭空恢复。

---

## 10. 数据契约

下面是**目标数据模型**，实施时必须转为可校验 JSON Schema / Zod 定义，并建立跨模块契约测试。

### 10.1 通用约定

- `jobId`、`budgetBaseUnits`、链上时间与区块号对外用十进制字符串；禁止 JavaScript Number 承载 uint256。
- 地址使用合法 20 字节 hex；数据库可规范小写，展示可使用校验和格式。
- bytes32 为 `0x` 加 64 位十六进制；hash 算法名称不可省略。
- UTC 时间用 ISO 8601，界面可本地化显示；截止判断以链上时间为准。
- 任务唯一键为 `(environmentId, chainId, escrowAddress, jobId)`，不能只使用 jobId。
- `schemaVersion` 与 `templateVersion` 必须显式存在。未知版本拒绝执行，而非猜测字段。
- 示例字段不代表已部署值；部署地址由实际部署脚本写入。

### 10.2 TaskManifest

| 字段 | 类型 | 说明 |
|---|---|---|
| `schemaVersion` | string | `agentbounty.task.v1` |
| `taskType` | enum | v1 仅 `python-function-repair` |
| `title`, `description` | string | 人类可读业务要求；不能当系统指令 |
| `templateId`, `templateVersion` | string | 冻结模板标识 |
| `client`, `evaluator` | address | 必须与链上任务匹配 |
| `inputArtifacts[]` | ArtifactRef | 初始代码与公开测试的不可变引用 |
| `allowedPaths[]` | string | 如 `src/solution.py` |
| `runtimeImageDigest` | string | 实际构建并冻结的执行镜像 |
| `evaluationPolicy` | object | 案例包 hash、输入输出接口、比较规则、资源限制、版本 |
| `createdAt` | datetime | 文档创建时间 |
| `capabilitiesRequired[]` | string | 如 `python`, `json-function`，属于声明，不是能力证明 |

TaskManifest 不含 `jobId` 或自己的 CID，避免创建前的循环依赖。创建交易确认后再生成独立的 JobEnvelope，把其 CID 和链上 jobId 绑定。

TaskManifest 的预算可作为展示建议，但实际预算以 `setBudget` 与 `fund` 为准。v1 主线模板、验收者和执行规则不能在资助后修改。

### 10.3 ArtifactRef

```text
cid: string
contentHash: bytes32
hashAlgorithm: "keccak256"
byteLength: integer
mediaType: string
logicalPath: string
```

禁止绝对路径、`..`、符号链接、设备文件和不同路径归一化后碰撞。v1 优先采用逐文件上传，不接收复杂压缩包；任何可选 ZIP 导入必须另做路径穿越与解压上限验证。

### 10.4 DeliveryManifest

```text
schemaVersion: "agentbounty.delivery.v1"
scope: { environmentId, chainId, escrowAddress, jobId }
taskManifestCid: string
provider: address
runId: string
mode: "live" | "scripted"
files: ArtifactRef[]
publicTestSummary: { passed, failed, durationMs }
agentMetadata: { controllerVersion, modelLabel, attempts }
createdAt: datetime
```

`publicTestSummary` 是 Provider 声明，不是最终验收证据。模式为 scripted 时必须持续向 UI 和导出报告传递，不允许只在日志内部标注。

### 10.5 VerificationReport

```text
schemaVersion: "agentbounty.verification.v1"
scope: { environmentId, chainId, escrowAddress, jobId }
evaluator: address
taskManifestCid: string
deliveryManifestCid: string
deliveryCommitment: bytes32
evaluationPolicyHash: bytes32
runtimeImageDigest: string
verifierVersion: string
verdict: "pass" | "fail" | "infrastructure_error"
summary: { total, passed, failed, timedOut }
cases: [{ caseId, result, observedOutputHash, expectedOutputHash, durationMs }]
startedAt: datetime
finishedAt: datetime
```

报告不能内含自己的 CID、hash 或尚未发出的结算交易 hash，避免自引用。绑定信息放进后续 `SettlementEvidence`。

`infrastructure_error` 不允许自动调用 `reject`；只生成诊断报告并重试或等待超时。对于已成功启动的候选程序，按约定耗尽 CPU / 内存 / 单案例时间可视为 `fail`，必须与“容器启动失败、RPC 故障”区分。

### 10.6 RunRecord 与 SettlementEvidence

`RunRecord` 至少记录 runId、scope、Provider 地址、live/scripted、模板、当前阶段、attempt、模型调用计数、日志序号、产物引用、开始 / 结束时间、退出原因。

运行状态固定为：`Queued → Preparing → Generating → Testing → Packaging → AwaitingSubmission → Submitted`，或进入 `Failed / Cancelled`。这些是**链下状态**，不能替代合约六态。

`SettlementEvidence` 记录报告 CID、reason 承诺、结算交易 hash、交易输入解码、真实回执、区块 hash / number、支付前后 token 余额与手续费分配。

### 10.7 RecoveryTicket

至少包含部署清单 hash、任务 scope、manifest 与工件 CID、Provider / Evaluator 地址、交付承诺、已知交易 hash、取回工件说明。

恢复包可以补充内容寻址文件副本；它不是新的信任源。恢复时仍须与链上承诺、文件 hash 逐一核对。

---

## 11. 最小 AI Agent

### 11.1 原则

Agent 必须真实工作，但不必是通用 Coding Agent。采用**受控工具循环**，不引入多智能体规划系统，不将模型自由输出转为任意 shell 命令。

至少一个 live run 需要出现：实际模型请求、模型生成的代码差异、执行器运行公开测试、产物提交与链上结果。另提供 scripted 模式用于稳定回归和断网演练，两者在页面及证据包上明确区分。

### 11.2 固定循环

```text
确认自己被选中且任务已资助
  → 校验任务与输入工件
  → 建立隔离工作区
  → 模型读取允许文件
  → 模型生成受限补丁
  → 路径、体积与格式校验
  → 在新容器运行公开测试
  → 未通过则提供截断后的错误反馈，最多三轮
  → 打包交付，重新计算 hash
  → 由确定性控制器调用提交工具
```

Provider 在启动、每轮重试和提交前检查链上状态及剩余时间；若已退款、被拒绝或过期，停止继续消耗模型资源。

### 11.3 工具面

| 工具 | 输入 | 能力边界 |
|---|---|---|
| `list_files` | 工作区相对目录 | 只返回允许目录，限制数量 |
| `read_file` | 相对路径、行范围 | 有读取体积限制，不能访问宿主目录 |
| `apply_patch` | 结构化补丁 | 仅修改白名单文件；修改测试或配置时拒绝 |
| `run_public_tests` | 无自由 shell 参数 | 使用固定模板命令及资源策略 |
| `finish` | 简短结果描述 | 只表示 Agent 结束；不能决定验收或付款 |

`submit_work` 由受控编排器调用，不由模型任意指定 jobId、目标合约或付款地址。模型只能影响候选代码，不能修改交易策略。

### 11.4 建议默认限制

以下是待验收的**配置目标**，不是已有性能事实：

| 项目 | 默认值 |
|---|---|
| 单 Agent 并发任务 | 1 |
| 修复轮数 | 3 |
| 单轮模型请求次数 | 上限 1 次主生成；失败重试单独计数 |
| 单任务总模型请求 | 最多 5 次，包括网络重试 |
| 单个源码文件 | 256 KiB |
| 任务文件总量 | 2 MiB |
| 单次公开测试时间 | 30 秒 |
| 单任务总墙钟时间 | 180 秒，可在任务创建前配置 |
| 单任务模型 token 预算 | 默认总计不超过 30,000；由适配器实际统计能力决定 |
| 单次日志记录 | 截断到 8 KiB，完整日志也设置上限 |

若供应商不返回 token 用量，必须标记 unknown，并依靠调用次数、输入 / 输出长度等硬限制；不能虚构费用或用量。

### 11.5 身份与自动接单

“自主接单”在 v1.0 中表示：运营者启动 Worker，配置允许模板、最低净报酬、最大时长和 evaluator 白名单后，Worker 自动处理分配给自己的已资助任务。

这不是“任何 Agent 都能抢占任意任务”。主线直接指派由 Client 控制，Provider 只执行自己的任务。P1 才扩展自动报价和 Client 选择。

不同 Provider 使用不同本地数据目录、独立钱包配置与可更换模型。平台不保管全体 Provider 的私钥。

---

## 12. 独立验收服务

### 12.1 验收者做什么

Evaluator 不是区块链共识验证节点，也不必是另一个 LLM。首版采用**确定性自动验收程序**，这比让大模型主观评分更适合课设重现。

验收者必须从 RPC 确认 job 的 evaluator 是自己、状态为 Submitted、未到期；校验任务、交付与验收包版本后才能启动计算。

### 12.2 不能只相信 pytest 的“passed”输出

Provider 的日志、退出码声明、JUnit 文件或 stdout 可以被候选代码伪造。即使把隐藏测试挂载为只读，在同一 Python 解释器里运行恶意候选代码仍可能干扰测试框架。

因此正式验收采用如下最小可信结构：

```text
可信验收驱动器（容器外，持有冻结案例与期望输出）
        │ 逐条发送受控 JSON 输入
        ▼
无网络候选容器（仅运行固定 wrapper + 候选函数）
        │ 返回有上限的 JSON 输出
        ▼
可信驱动器进行类型检查、规范化和精确比较
        → 生成自己的 VerificationReport
```

可信驱动器**不 import、不 exec、不 eval**候选源码。候选容器看不到期望输出、完整案例包、签名器或宿主机配置。stdout 中的“所有测试通过”只是文本，不参与结算判断。

参考模板函数接口固定为 `solve(payload) -> JSON-compatible value`，通过固定 wrapper 提供逐案例输入输出。每个案例使用新容器或已验证的清洁进程方案，防止跨案例残留影响可复现性。

### 12.3 冻结规则

发布前确定并 hash：案例包、参考输出、比较规则、wrapper、运行镜像、时间 / 内存限制。TaskManifest 内登记对应 policy hash，Evaluator 收到任务时必须匹配自己的本地冻结版本。

本设计保证“使用了哪套已承诺的规则可核查”，不保证测试穷尽所有输入，也不提供形式化正确性证明。

### 12.4 裁定策略

| 结果 | 业务行为 |
|---|---|
| 所有正式案例通过 | 上传 pass 报告，校验报告取回成功，调用 `complete` |
| 有输出不一致、非法输出、按策略超时 / 超内存 | 上传 fail 报告，调用 `reject` |
| RPC、Kubo、执行器基础设施故障 | 记录 `infrastructure_error`，不自动拒绝，可有限重试 |
| 已到期 | 不发送 complete / reject；显示可退款或直接按策略触发 claimRefund |
| 不是自己负责的任务 | 不执行、不裁定 |
| 收到重复任务通知 | 依据 scope、deliveryCommitment 和最终交易状态去重 |

交易发送前再读取链上状态，处理用户退款或其他交易已经改变状态的竞争情况。若交易 revert，不把报告状态改写成“已结算”。

### 12.5 不作过度承诺

单一 Evaluator 可以错误裁定或串通，这是信任模型，不是通过 Docker 就消失的问题。课堂演示通过三角色隔离说明权力边界；多验证者门限、质押惩罚等不纳入 v1.0。

---

## 13. 交易、钱包与操作安全

### 13.1 钱包隔离

至少准备四个地址：Client、Provider、Evaluator、Treasury。主线 Client / Provider / Evaluator 两两不同。多个 Provider 运行时必须有独立私钥，不只更换 UI 名称。

浏览器私钥留在钱包；Provider 和 Evaluator 私钥由各自签名进程持有；Relay 不持有可支配用户预算的万能私钥。

本地测试账户只能用于 chain ID 31337。公开测试网必须创建独立无价值测试钱包，不复用 Anvil 常见助记词，也不要求用户粘贴个人主钱包私钥。

### 13.2 链上写入统一流程

```text
校验网络 / 部署清单 / 角色
  → 读取最新 job 与 allowance
  → 模拟调用或进行可行性检查
  → 钱包签署并广播
  → 保存 pending 交易记录
  → 等待真实回执
  → 检查 receipt.status 与日志地址
  → 更新投影、取回资金余额和证据
```

拒签显示“用户取消”；RPC 超时显示“结果未确定，正在核对”，不能立即重发第二笔资金操作。遇到 nonce、替换交易、丢失回执时先按 hash / nonce / 链上状态恢复。

### 13.3 去重与重启

同一 Worker 签名账户的交易串行发送。链上资金操作以唯一 scope、action、nonce 和已知交易 hash 记录。重启后先恢复 pending，再决定是否需要继续；不得因进程崩溃创建第二个任务或重复资助。

`approve` 默认只授权本次预算；恢复资助时先读取 allowance，不无条件扩大到无限授权。

### 13.4 自动签名的边界

Worker 只允许调用清单内的合约、方法和自己的任务。LLM、Relay 消息和任务文本不能指定任意 `to/value/data`。

默认拒绝所有未在部署清单中的 chain ID 与合约地址；主网 chain ID 1 无论环境变量如何配置都不进入课设自动交易路径。管理 / 重置功能只能绑定回环地址并要求明确的演示环境标识。

---

## 14. Relay、索引与一致性

### 14.1 两类事件

**链上事实事件**：来源必须是配置合约地址产生的成功交易日志。包括创建、设置 Provider、设置预算、资助、提交、完成、拒绝与退款。

**链下运行事件**：包括 Agent 在线状态、模型调用开始、工具调用、测试日志、工件上传、网络错误。可以由签名会话或可信本地进程发送，但不能改变链上任务状态。

上游有 WebSocket 与 POST 事件入口，课设新增接口时必须校验消息权限及链上证据，不默认把客户端上报的 `job:completed` 当成付款事实。[S09]

### 14.2 投影数据

Relay / 本地状态中建议维护：

| 表 / 集合 | 关键字段 |
|---|---|
| `environments` | environmentId、chainId、genesisHash、部署地址与清单 hash |
| `chain_events` | 合约、txHash、logIndex、blockHash、blockNumber、事件名、确认标记 |
| `jobs_projection` | scope、链上六态、角色、预算、hash、最后同步区块 |
| `artifact_refs` | scope、类别、CID、contentHash、字节数、来源签名 |
| `agent_profiles` | 地址、显示名、能力声明、配置版本、心跳时间 |
| `runs` / `run_events` | runId、seq、stage、mode、日志引用、时间 |
| `pending_txs` | 角色、action、nonce、hash、broadcastAt、receiptState |
| `indexer_checkpoint` | 最后处理区块号与 hash、扫描配置 |

主键必须包含 environmentId，链上事件去重至少使用 `(environmentId, chainId, txHash, logIndex)`。状态投影不是新的资金账本。

### 14.3 索引恢复

Indexer 从部署区块补扫，按 blockNumber、transactionIndex、logIndex 排序，持久化 checkpoint。重启不能只监听未来日志而丢掉过去交易。

每次恢复比较 checkpoint 的 blockHash。发现分叉或本地重置，回退并重建对应投影。WebSocket 中断后按序号恢复链下事件，同时重新核对链上状态。

本地可在交易进入区块并取得成功回执后标记“本地已确认”；公开网络需区分 pending、included、confirmed 与 finalized，不把固定若干确认数描述成共识最终性。

### 14.4 正常与降级读取

页面可以先使用 Relay 缓存，但任务详情、付款按钮与终局展示必须定期通过直接 RPC 核对。RPC 不可用时显示数据时间与状态未知，禁用资金按钮。

Relay 失效时，独立 CLI 至少能读取 `jobCount/getJob`、token 余额和历史日志。任务 manifest 的 CID 仍需要恢复材料；不得假装从链上 bytes32 恢复全部市场元数据。

---

## 15. API 与 MCP 规格

### 15.1 原则

尽量保留上游已有路径和工具名，减少前端重写。以下是**课设适配后的目标契约**，M0 必须建立“已有 / 修改 / 新增”映射，不能假称全部由上游提供。

链上创建与结算通过用户自己的钱包 / MCP / CLI 完成，HTTP API 不能用平台身份替代调用者任意付款。

### 15.2 HTTP 接口

| 方法与路径 | 功能 | 权限与行为 |
|---|---|---|
| `GET /health` | 检查进程及配置 | 区分进程存活与链 / 存储就绪 |
| `GET /config` | 公共部署清单 | 不返回任何私钥、Key、内部管理 Token |
| `GET /relay/jobs` | 任务列表 | cursor、limit、状态过滤；标记同步区块 |
| `GET /relay/jobs/:id` | 链上投影与工件引用 | 未知 ID 返回 404，不能显示默认 Open |
| `GET /relay/agents` | 服务目录 | 能力声明与已验证事实分开 |
| `GET /relay/events` | 恢复通知 | 必须支持 afterCursor，区分链上 / 链下事件 |
| `POST /relay/events` | 提交运行消息 / 链上线索 | 身份校验；链上类型须用 RPC 验真，不能直接改状态 |
| `POST /pin` | 工件写入 Kubo | 本地认证；文件、大小、类型和配额校验 |
| `GET /ipfs/:cid` | 取回工件 | CID 校验、体积上限；不代理任意 URL |
| `GET /runs/:runId` | 运行详情 | 可展示公开教学日志，不泄露隐藏案例包 |
| `GET /runs/:runId/events` | 实时日志 / 断点恢复 | 有序 seq；内容脱敏 |
| `POST /runs` | 对自己运营的 Agent 请求运行已分配任务 | 认证；必须确认该钱包为链上 Provider |
| `POST /runs/:runId/cancel` | 停止链下计算 | 不撤销链上资金，不伪造链上 Cancelled |
| `GET /evidence/jobs/:id` | 打包可核验公共证据 | 导出 CID、报告、回执、源码版本与模式标记 |

P0 服务仅在本地或受控演示网络中提供。Agent 运行控制使用运营者本地管理凭据，或基于钱包挑战签名建立短期会话；不能仅凭 `X-Wallet` 字符串确认身份。公共链上操作仍由用户签名。

### 15.3 统一错误结构

```json
{
  "error": {
    "code": "CHAIN_STATE_MISMATCH",
    "message": "任务状态已变化，请刷新后重试。",
    "retryable": false,
    "requestId": "generated-request-id"
  }
}
```

至少区分：`INVALID_INPUT`、`UNAUTHORIZED`、`JOB_NOT_FOUND`、`CHAIN_MISMATCH`、`CHAIN_STATE_MISMATCH`、`TX_REVERTED`、`TX_STATUS_UNKNOWN`、`ARTIFACT_MISMATCH`、`STORAGE_UNAVAILABLE`、`RUN_LIMIT_REACHED`、`SANDBOX_ERROR`、`MODEL_UNAVAILABLE`。

### 15.4 MCP 必需工具

保留或适配：`get_wallet_info`、`create_job`、`set_provider`、`set_budget`、`fund_job`、`get_job`、`list_jobs`、`submit_work`、`complete_job`、`reject_job`、`claim_refund`、`read_deliverable`、`get_notifications`。

`setup_wallet` 的本地模式不得静默连接作者水龙头、初始化主网钱包或写入现有 `~/.souq/seed`。课设使用独立 data dir，显式读取或创建无价值测试配置。

MCP stdio 的 stdout 只能输出协议消息；日志写 stderr。Provider 进程不暴露 evaluator 的 complete/reject 权限；即使工具被调用，链上权限仍须拒绝非授权地址。

CLI 直接模式必须能绕过 Relay，仅凭配置 RPC、角色签名器和 RecoveryTicket 完成受支持操作。

---

## 16. 前端与演示体验规格

### 16.1 设计方向

复用 Souq 现有页面和交互基础，做中文化、术语解释和证据展示，不先推翻整套 UI。产品名使用 AgentBounty，页脚注明基于 Souq 的课程复现。

界面要让观众同时理解三件事：**谁在做任务、任务做到哪一步、资金为什么现在可以或不可以移动。**

不得用随机滚动区块、虚构 TPS、模拟钱包余额或播放动画冒充真实业务。节点数应写“参与进程 / 角色数”，不能把 Agent 数显示成以太坊共识节点数。

### 16.2 页面

| 路由 | 内容 | 必须的交互 |
|---|---|---|
| `/` | 产品说明、网络、环境健康、进入演示 | 明示本地链 / 测试币；开源来源 |
| `/jobs` | 任务列表、状态、预算、Provider、截止时间 | 按状态筛选、选择任务；缓存状态带时间 |
| `/create` | 模板、角色、预算、截止时间 | 检查清单；创建、设置预算、授权、资助分步展示 |
| `/jobs/[id]` | 主演示工作台 | 链上状态、Agent 日志、代码差异、报告、资金与交易 |
| `/agents` | 服务方和验收者目录 | 显示钱包、能力声明、live/scripted、在线状态 |
| `/agents/[address]` | Agent 履约记录 | 仅从实际任务汇总；数据范围明确 |
| `/runs/[runId]` | 执行详情 | 模型请求摘要、工具调用、公开测试、文件差异 |
| `/evidence/jobs/[id]` | 核验页 | CID / hash 比对、回执、calldata 解码、余额分配、导出 |
| `/demo` | 受控演示入口 | 成功、失败、退款、越权、平台退出剧本；不得直接改链上数据 |

除已有上游页面外，其余属于新增或扩展要求。v1.0 可把 Run 与 Evidence 内容并入任务详情，以减少页面数量，但功能不可丢失。

### 16.3 任务详情布局

宽屏默认三栏：左侧任务与角色，中间执行 / 交付 / 验收过程，右侧资金状态与链上证据。右侧必须持续显示：预算、合约地址、状态、最近交易、确认情况、截止时间和下一步允许操作。

面向 1920×1080 和 1366×768 检查可读性。证据 hash 可折叠并一键复制，不能为了塞满屏幕把核心文字缩成难读的小字。手机端只要求基本查询，不将复杂手机演示作为 v1.0 硬目标。

### 16.4 状态显示规则

任务状态用“待资助 / 已托管 / 待验收 / 已完成 / 已拒绝 / 已退款到期”与枚举对应，同时提供英文协议名。Agent 的“生成中 / 测试中”等以第二条运行轨迹显示。

至少处理：空列表、首次初始化、钱包未连接、链不匹配、用户拒签、余额不足、RPC 不可用、工件不存在、校验失败、模型调用失败、验收器离线、交易未确认和恢复中。

高风险按钮必须说明实际后果。例如“取消运行”只是停 Agent，“拒绝任务”可能触发退款；不能使用同一个模糊按钮覆盖两者。

### 16.5 可视化必须来自真实数据

代码 diff 来源于初始工件与交付工件；测试结果来源于实际测试输出或可信验收器；交易详情来源于 RPC；资金分配来源于真实回执和 token 余额。

只展示模型可见的消息、工具调用、简短执行说明和业务日志，不要求或声称展示模型隐藏推理过程。

任何 scripted 演练页面都显示固定标识“脚本化执行，链上交易真实”，live 页面显示“真实模型调用”。模型失败不得静默切成 scripted 成功。

---

## 17. 安全与信任边界

### 17.1 风险与防护

| 威胁 | 必需控制 | 边界 |
|---|---|---|
| 任务文本提示注入 | 文本视为数据；工具、路径、链上方法白名单 | 不能依靠提示词单独保护资产 |
| 候选代码执行任意命令 | 无网络容器、非 root、资源限制、只挂载工作文件 | 普通容器不是对敌对代码的绝对安全边界 |
| 读取私钥 / 模型 Key | 密钥只留控制器 / 签名器，不放执行容器 | 宿主机管理员依然受信任 |
| 伪造验收成功 | 容器外可信驱动器比较输入输出；不信 Provider 日志 | 测试只覆盖冻结案例，不证明所有输入正确 |
| Relay 伪造任务状态 | 直接核对 RPC 和成功日志，链下消息不作结算依据 | RPC 本身仍有信任与可用性假设 |
| 修改交付或任务说明 | CID 承诺、内容 hash、允许路径与版本校验 | 不保证最初需求合理或文件永久可用 |
| 重放运行 / 交易请求 | scope、nonce、事件主键、交易恢复 | 不把 API 去重误写为新的共识协议 |
| 管理员改变进行中费率 | 演示合约在运行前冻结 owner 权限 | 只适用于经过核验的演示实例 |
| 验收者不公正 / 串通 | 任务创建前明确验收者、公开规则与报告 | v1.0 不解决此信任根，不假装多方共识 |
| HTML / 日志注入 | 不渲染任意 HTML，转义日志，链接协议白名单 | 交付 Markdown 与模型文本均是不可信输入 |
| 用户上传超大 / 恶意包 | 文件、体积、路径、数量上限；主线不接任意压缩包 | 不提供通用文件托管 |

Docker 官方文档解释了容器依赖内核隔离、daemon 权限与资源限制，不能据此承诺绝对沙箱安全。[S13][S15]

### 17.2 沙箱最低配置

执行器必须配置：非 root 用户、只读根文件系统、临时工作目录、禁用网络、删除非必需 capabilities、`no-new-privileges`、保留默认 seccomp、限制 CPU / 内存 / pids / 文件大小 / 输出大小、外部 watchdog 超时终止。

建议基线：1 CPU、512 MiB RAM、64 pids、32 MiB 临时可写空间。是否达到这些限制要以 Docker 配置检查和实际测试为准。

候选容器不允许 privileged 模式、host network、宿主根目录挂载、Docker socket 挂载、SSH agent 转发或任何钱包 / 云凭据挂载。依赖在镜像构建阶段安装，执行任务时不 `pip install`。

可信执行器可以通过受保护的本地 Docker 管理接口启动容器，但 Web / Relay 不应直接拥有该权限。执行器接口只接模板 ID、经校验的工件位置和固定操作，不接用户自定义 Docker 参数。

首版仅在隔离开发机或专用 VM 中运行自建课程模板，不开放给互联网任意用户提交代码。

### 17.3 隐私与模型请求

默认任务数据为公开合成样例。模型请求只包含必要源码、公开测试和脱敏错误，不发送钱包私钥、模型 Key、完整配置、隐藏验收包或用户账号信息。

日志与 evidence 导出实施敏感字段扫描。必要的模型请求 / 响应可以留档用于复现，但应说明请求进入配置的模型服务提供方，不宣称完全本地计算。

---

## 18. 环境、部署与运维

### 18.1 环境 profile

| Profile | 目标 | 实施范围 |
|---|---|---|
| `course-local-live` | 正式课堂主线 | 本地 Anvil、Relay、Kubo；真实外部或本地模型 |
| `course-local-scripted` | 稳定回归和断网演练 | 同一套真实合约，Agent 用标明的脚本产物；不访问模型 API |
| `course-sepolia` | 可选公开测试网展示 | 独立部署、专用测试钱包、公开网络验证 |
| `upstream-reference` | 阅读和差异记录 | 保留上游原配置说明，不是默认运行模式 |

Sepolia 可作为应用测试网选项；实施时再次核对官方网络说明及 RPC 可用性，不能认为作者原部署地址永远可用。[S18]

### 18.2 工具链锁定

上游 `foundry.toml` 指定 solc 0.8.28、EVM Cancun、优化器及 via-IR；前端 package 声明包含 Next.js 16.2.1、React 19.2.4 等依赖。这些是**上游版本事实，不是最新或无漏洞推荐**。[S05][S08]

M0 必须固定：Node.js 精确版本、包管理器版本、现有锁文件、Foundry 版本、solc、OpenZeppelin 与 forge-std 版本 / 提交、Python 镜像 digest、Kubo digest、Wrangler 版本。初始目标使用 Node.js 22 系列、Python 3.11 系列；具体补丁版本由兼容性与依赖检查确定并记录。

不得在交付脚本中使用漂移的 `@latest`、`latest` 容器 tag 或未固定分支。构建需要的安全升级单独记录，不同时无理由升级全栈。

首选受控 Linux 开发环境；Windows 使用 WSL2 / Docker 对应环境做实际验证后再列为支持平台。本文不宣称跨平台已经验收。

### 18.3 本地端口建议

| 服务 | 宿主访问 |
|---|---|
| Web | `127.0.0.1:3000` |
| Relay / Wrangler | `127.0.0.1:8787` |
| Anvil RPC | `127.0.0.1:8545` |
| Kubo gateway | `127.0.0.1:8080` |
| Kubo admin RPC | 仅内部网络或回环 `5001`；不供浏览器访问 |
| Agent / Evaluator 管理面 | Unix socket 或回环端口，需本地认证 |

容器内使用服务名，浏览器用宿主地址；分别提供 internal / public URL，不能把 `localhost` 错配成另一个容器自己。

### 18.4 配置清单

| 配置 | 类型 | 要求 |
|---|---|---|
| `APP_PROFILE` | public | 明确 local-live / local-scripted |
| `DEPLOYMENT_MANIFEST` | public path | 唯一地址清单 |
| `RPC_URL` | private/public 按环境 | 只读和签名者均可独立使用，不通过作者服务 |
| `RELAY_URL`, `KUBO_API_URL`, `KUBO_GATEWAY_URL` | config | 本地指向自建服务 |
| `AGENT_DATA_DIR`, `EVALUATOR_DATA_DIR` | path | 每角色独立 |
| `PROVIDER_KEY_FILE`, `EVALUATOR_KEY_FILE` | secret path | 不放进前端构建、镜像层或仓库 |
| `MODEL_BASE_URL`, `MODEL_ID`, `MODEL_API_KEY` | model config | 控制器持有；scripted 不要求 Key |
| `SANDBOX_IMAGE_DIGEST` | immutable ref | 与 manifest / policy 一致 |
| `MAX_AGENT_ROUNDS`, `RUN_TIMEOUT_SECONDS` | bounded config | 不能由任意任务文本覆盖 |
| `LOCAL_ADMIN_TOKEN` | secret | 只用于本地管理，不等于钱包授权 |

`.env.example` 只列占位值。实际配置在 gitignore 中；公开环境不得装载演示重置权限。

### 18.5 启动依赖与健康检查

先准备已锁定的镜像和依赖，再启动 Anvil / Kubo / Relay，部署合约并生成清单，核对并冻结管理权限，随后启动 Indexer、Web、Provider、Evaluator。

健康检查应分别报告：进程存活、链匹配、合约存在、部署清单匹配、存储可读写、索引追上、签名器可用、模型是否配置。不能把 HTTP 200 视为全部业务就绪。

### 18.6 重置与备份

本地重置前停止 Worker / Indexer，导出演示证据，再清理指定 profile 的链和缓存；重建 environmentId，重新部署和初始化，重新连接钱包 / 刷新 nonce 缓存。

只能操作本课设明确标识的数据卷和目录，不能运行无作用域的 Docker 全局 prune 或删除用户数据库。重置须有 `--profile course-local` 与明确确认标志。

准备离线依赖镜像与 scripted 工件后可以演练断网，但没有本地模型时不得把 scripted 称为离线真实 AI。

---

## 19. 测试与验收矩阵

### 19.1 测试层次

1. **上游基线测试**：先运行已有 Foundry 测试，记录原始结果，不因失败删除测试。
2. **课设适配测试**：钱包 adapter、存储、数据契约、事件索引、页面状态和工具权限。
3. **确定性集成测试**：scripted 模式运行真实本地链，验证各资金分支。
4. **真实模型验证**：保留实际运行记录，记录成功和失败，不用模拟结果替代。
5. **演示回归**：固定数据和依赖，一次完整演示后重置，再次重复。

本规格生成时，下表全部为 **NOT_RUN**。不得预填测试通过数、Gas、时延或模型成功率。

### 19.2 必须覆盖的验收项

| ID | 场景 | 预期证据 / 结果 |
|---|---|---|
| AC-01 | 干净环境构建 | 固定版本、构建日志、已恢复依赖；失败原因如实记录 |
| AC-02 | 网络与部署检查 | 错 chain ID / bytecode / environmentId 阻止写操作 |
| AC-03 | 无 provider 资助 | 合约返回 ProviderNotSet，预算未转入 |
| AC-04 | approve 中断恢复 | allowance 正确；不重复创建 job；恢复到 fund |
| AC-05 | 预算被更改 | expectedBudget 不匹配导致 revert，不能付错金额 |
| AC-06 | 完成并分账 | 状态 Completed；三方到账与预算、费率、舍入一致 |
| AC-07 | 任务拒绝 | evaluator 拒绝后预算全额退 Client |
| AC-08 | 重复结算 / 退款 | 交易拒绝，余额不再次变化 |
| AC-09 | 非 Provider 提交 | NotProvider 或对应真实错误，状态保持 |
| AC-10 | 非 Evaluator 完成 | NotEvaluator 或对应真实错误，不付款 |
| AC-11 | Client 资助后单方拒绝 | 被合约拒绝；不能以 UI 账号覆盖权限 |
| AC-12 | Funded 未提交时 evaluator 拒绝 | 真实进入 Rejected 并退款 |
| AC-13 | Open 取消 | 仅 Client 可拒绝；没有虚构退款金额 |
| AC-14 | 到期退款 | 任意触发者可调用，收款始终是 Client |
| AC-15 | 截止时间相等 | complete/reject 与 claimRefund 边界符合源码 |
| AC-16 | 上游迟到 fund / submit | 记录其实际允许条件，不错误声称合约已禁止 |
| AC-17 | 正式实例权限冻结 | owner 为零；更改费用 / treasury 失败 |
| AC-18 | 工件篡改 | CID 承诺或内容 hash 不匹配，停止执行 / 裁定 |
| AC-19 | 伪造 Relay 完成事件 | 不改变链上真值，不显示虚假的已结算 |
| AC-20 | 验收报告绑定 | 解码成功交易 calldata，reason 与报告 CID 承诺一致 |
| AC-21 | 真实 Agent 成功 | 实际模型调用、补丁、公开测试、正式验收和链上结算 |
| AC-22 | scripted 重复演示 | 标识明确；真实链上结果语义一致，不要求 txHash 相同 |
| AC-23 | 修改测试或路径越界 | 工具拒绝；正式验收模板保持冻结 |
| AC-24 | stdout 伪造“测试成功” | 可信驱动器仍依据实际输出失败判定 |
| AC-25 | 资源和网络约束 | 无网络、CPU / RAM / pids / 时限检查记录 |
| AC-26 | 密钥泄漏检查 | 前端产物、容器环境、日志、证据包没有角色私钥和模型 Key |
| AC-27 | 发送交易后崩溃 | 重启先恢复 pending，无二次资助 / 二次结算 |
| AC-28 | 重复事件 / 通知 | 幂等，不重复启动同一提交的验收 |
| AC-29 | 索引重建 | 清缓存后从部署区块重扫，状态与 RPC 一致 |
| AC-30 | Web / Relay 退出 | 满足已知依赖条件下，通过独立 CLI 完成已有任务或退款 |
| AC-31 | 已知错误交付 | 报告 fail，退款；不是网络故障冒充结果失败 |
| AC-32 | 取消 Agent 运行 | 停止计算但不伪造链上取消 / 退款 |
| AC-33 | 主网与错误地址阻断 | 自动交易器拒绝不受支持网络和合约 |
| AC-34 | 本地重置 | 旧环境缓存、nonce、run、恢复材料不误挂到新任务 |
| AC-35 | 资金守恒与舍入 | 多金额 / 多任务属性测试；合约余额不少于活跃负债 |
| AC-36 | 基础设施错误 | 不自动判定业务失败、不随意 reject |
| AC-37 | 验收者离线与恢复 | 保留 Submitted；恢复继续，或到期退款 |
| AC-38 | 不可信内容展示 | HTML / 脚本与危险链接不会作为活跃内容执行 |
| AC-39 | 交易未确定 / 钱包拒签 | 明确显示状态；不凭 hash 就显示成功 |
| AC-40 | 非法 jobId 读取 | 0、超出 jobCount 返回不存在，不显示默认 Open |

### 19.3 安全测试的正确范围

越权测试应直接通过 RPC / CLI 调合约，而不只是检查前端按钮是否禁用。资金测试使用真实 token 余额和回执，不仅比较后端 JSON。

保留原合约中与 hook / 重入相关的上游测试，并运行可复现的回归；不为炫技把任意恶意合约接入正式演示实例。测试覆盖率可以展示，但不得用覆盖率代替状态机、不变量与权限证据。

### 19.4 证据目录

```text
evidence/<run-id>/
  environment.json
  versions.json
  deployments.json
  scenario.json
  contract-tests.log
  acceptance-results.json
  chain/transactions.json
  chain/receipts.json
  chain/balances.json
  artifacts/references.json
  agent/run.json
  verifier/report.json
  screenshots/
  limitations.md
  SHA256SUMS
```

只在实际取得内容后写入结果。没有运行的数据使用 `NOT_RUN` / `null`，不能用示例数字冒充结果。证据中的截图只是辅助，链上回执和哈希校验才是主要证据。

---

## 20. 非功能目标

以下是交付时要测量的目标，不是目前已经达到的指标。

| ID | 目标 | 验收方法 |
|---|---|---|
| NFR-01 | 稳定复现 | scripted 主路径连续 10 次完成，无重复结算或错误余额 |
| NFR-02 | 可恢复 | Worker / Indexer 重启不丢已确认链上事实，pending 能恢复 |
| NFR-03 | 展示时效 | 本地成功回执后 3 秒内刷新关键状态；记录真实观测 |
| NFR-04 | 页面响应 | 在声明的机器与不超过 100 个任务数据集下，主要只读接口目标 P95 < 1 秒 |
| NFR-05 | 可读性 | 1366×768 与 1920×1080 下完成核心演示，无被遮挡按钮 |
| NFR-06 | 成本可控 | 模型调用与 token / 费用可用性记录，达到限额立即停止 |
| NFR-07 | 来源可追溯 | 每个上游改造文件与版本能追溯，交付包含变更说明 |
| NFR-08 | 运行诚实性 | live / scripted、实际链网络和未验证项在 UI 与报告中一致 |

NFR-03、NFR-04 必须附机器配置、样本量与测量窗口；测试未达标时报告瓶颈，不修改日志伪造结果。公网链确认与模型生成耗时不硬塞进本地接口指标。

---

## 21. 现场演示剧本

### 21.1 主演示：交易如何成立

建议控制在约 5–8 分钟的演示内容范围内；这是答辩剧本长度，不是开发工期。

| 段落 | 操作 | 观众应看到的证据 |
|---|---|---|
| 开场 | 展示三个角色及任务 | Client、Provider、Evaluator 地址不同；本地链标识 |
| 托管 | 选择模板，创建、授权并资助 | 合约状态 Funded；Client 余额减少，合约余额增加 |
| 执行 | 启动 live Agent | 实际模型调用、源码 diff、公开测试、工具轨迹 |
| 提交 | Provider 提交交付 | Submitted，交付 CID 与链上 bytes32 可比对 |
| 验收 | 独立 Evaluator 跑案例 | 自己生成的报告；不是 Provider 自报通过 |
| 结算 | evaluator 发送 complete | 成功回执、三方分账、完成状态和报告绑定 |
| 点题 | 查看证据页 | Web 只是入口，状态与资金能独立核验 |

为防现场模型失败，准备预先声明的 scripted 备用场景和已有 live 实录。切换时明确说明，不把回放录屏说成当前 live 运行。

### 21.2 三个高价值补充场景

**错误交付退款：** 提交已知错误实现，显示独立测试失败、evaluator 拒绝和 Client 收回预算。

**越权操作被拒绝：** 用 Provider 或攻击测试地址直接调用 `complete`，展示真实 revert 与余额不变，而不是只灰掉按钮。

**平台退出：** 先分配并资助任务，交接 manifest / CID，停止 Web、Relay 和依赖它的索引展示进程；保留 RPC、Kubo、独立 Worker / Evaluator 与需要的模型。用直接 CLI 和 RecoveryTicket 完成验收或超时退款。逐项列出保留的依赖，不声称“全系统断电仍运行”。

### 21.3 教师追问准备

| 问题 | 应回答的重点 |
|---|---|
| 为什么不用数据库？ | 数据库适合缓存与进度；跨角色资金约束由所有人可读的合约执行，平台不能仅改一行记录完成付款 |
| Agent 是不是区块链节点？ | 不是；Agent 是链外服务参与者，Anvil 是本地 EVM 开发节点 |
| 谁保证任务真的做好？ | 约定的单一验收者按冻结规则检查；链只验证其交易权限，不保证判断绝对正确 |
| 都是你电脑上的进程还算去中心化吗？ | 是多角色可分离部署的教学模拟，不冒充真实组织独立或多节点共识 |
| AI 有什么自己的实现？ | 最小模型循环、文件工具、受控执行、产物与链上提交联动；不声称训练了模型 |
| 复用了什么？ | Souq 核心合约、MCP 和前端 / Relay 结构；列明本地化与验证改造 |
| 平台能否改分账？ | 原上游 owner 可以；本次演示部署在业务开始前已冻结管理权限，并提供核验证据 |
| IPFS 文件会永远存在吗？ | 不保证；链上承诺防止内容替换，持久性靠 pin 和参与方副本 |
| ERC-8004 完成了吗？ | 按实际 P1 状态回答；目录和履约统计不等同于实现 ERC-8004 |

---

## 22. 实施里程碑与停止条件

不以固定工期驱动功能堆砌。每个里程碑先产出可验证结果，再进入后续工作；详细任务见 `TASKS.md`。

| 阶段 | 工作 | 通过条件 | 禁止行为 |
|---|---|---|---|
| M0 基线调查 | 固定 commit，恢复依赖，读构建入口，建立差异表 | 上游构建 / 测试结果与版本清单明确 | 未读源码即重写；声称已全部运行 |
| M1 最小链上闭环 | 自己部署合约 / token，EOA CLI 跑三角色，冻结 owner | 成功、拒绝、超时和越权可复现 | 先做华丽界面，却没有链上资金证据 |
| M2 本地应用 | 统一配置，Relay、Kubo、前端、索引与恢复 | 不访问作者服务，三角色网页 / CLI 流程一致 | 一个环境变量失败就偷偷回退作者 API |
| M3 Agent 与验收 | 真实模型循环、受限执行、独立驱动器、报告 | 至少两个模板具备真实 live 成功记录；失败样例可退款 | 把脚本产物说成模型结果；把 Provider 日志当验收 |
| M4 证据与演示 | 完整验收矩阵、重置、退出实验、中文页面 | P0 验收完成，scripted 10 次稳定，证据包可核查 | 为追求可选功能牺牲演示稳定性 |
| M5 可选增强 | 报价、ERC-8004、加密、公网测试网 | 独立说明功能与额外风险，通过后再加入演示 | 把 P1 变成基础功能的依赖 |

**停止条件：** 模型 / 云服务不可用不阻塞 M1 / M2；先跑 scripted。上游依赖无法构建时记录并修复兼容点，不未经说明改成全栈自研。M4 未通过前不启动多验证者、DAO 或新合约协议。

---

## 23. 目标仓库结构

下列新增目录为交付目标；现有四个主模块保留。

```text
agentbounty/
  frontend/                   # Souq 派生页面
  plugin/                     # Souq MCP + Wallet / Storage adapters
  relay/                      # Souq Hono / Durable Objects + 本地 profile
  contracts/                  # 原核心合约、测试、自己的部署脚本
  packages/
    shared/                   # ABI、Schema、hash、scope、错误和公共配置
  services/
    indexer/                  # 链上日志与状态投影
    agent-runner/             # 模型控制器，非通用编码平台
    evaluator/                # 独立验收与受限签名调用
    executor/                 # 受控容器启动与资源策略
  fixtures/
    dedupe-stable-v1/
    merge-intervals-v1/
  deployments/                # 实际部署清单；不含私钥
  infra/                      # Compose、镜像、Wrangler 本地配置
  scripts/                    # 初始化、验证、演示、重置、证据导出
  docs/
    SPEC.md
    TASKS.md
    UPSTREAM_DIFF.md
    COMPATIBILITY.md
    CONTRIBUTIONS.md
    DEMO.md
    adr/
  evidence/                   # 实测结果，按 run ID 保存
  recovery/                   # 脱敏恢复包
  THIRD_PARTY_NOTICES.md
  LICENSE
```

不强制为了目录美观做大规模 monorepo 迁移。`packages/shared` 可以通过最小本地 package 连接已有模块，保持可理解的构建流程。

---

## 24. 开发命令与交付接口

以下命令是**必须实现的统一入口**，当前并未在上游证实存在。可用 Makefile 包装各模块原有命令；不要求重写构建工具。

| 目标命令 | 要实现的行为 |
|---|---|
| `make doctor` | 检查工具版本、Docker、端口、依赖、配置和环境权限，不修改系统 |
| `make bootstrap` | 恢复锁定依赖和必要镜像；清晰列出会下载的资源 |
| `make up PROFILE=course-local-scripted` | 启动指定本地 profile，不默认运行模型和真实网络 |
| `make deploy-local` | 部署自己的 token / escrow，核对后冻结 owner，生成部署清单 |
| `make seed-demo` | 创建模板、测试币和可用演示角色；不覆盖用户既有钱包 |
| `make demo-success MODE=live` | 运行明确标注的真实模型路径 |
| `make demo-reject` | 已知错误交付和真实退款 |
| `make demo-expiry` | 本地推进链上时间并触发实际退款；仅开发网络 |
| `make test` | 运行单元、合约和契约测试 |
| `make test-e2e` | 真实本地链上的确定性端到端用例 |
| `make verify-evidence RUN=<id>` | 核对回执、hash、资金、模式、来源和缺失项 |
| `make export-evidence RUN=<id>` | 导出脱敏证据包 |
| `make demo-detach` | 明确停止平台组件，以直接模式执行预定义退出场景 |
| `make reset-local CONFIRM=course-local` | 导出后重置指定本地环境与缓存；不得跨项目清理 |
| `make down` | 停止本项目服务，默认保留数据 |

最终 README 必须列出真实可执行入口、先决条件、故障说明及支持环境。仅把上述表格复制进 README 不算实现。

---

## 25. 交付物、来源与课设工作量

### 25.1 必须交付

源代码 Fork 与固定上游版本；本地部署配置；两种执行模式；最小 Agent 与独立验收器；真实合约回归与端到端证据；中文产品页面；演示数据与剧本；来源 / 修改说明；复现报告与环境清单。

最终材料必须清楚回答：哪里来自 Souq，哪里只是配置替换，哪里新增实现，哪些验证已经执行，哪些尚未做。

### 25.2 工作量表的写法

| 类别 | 本项目可如实写出的工作 |
|---|---|
| 复用 | 上游核心托管合约、页面基础、MCP 工具结构、Relay 架构 |
| 适配 | 本地 EOA 钱包、统一地址配置、Kubo、关闭收费与云登录依赖 |
| 新增 | 最小 Agent、容器外验收、证据页、恢复包、直接 CLI、验收矩阵 |
| 验证 | 状态、权限、余额、到期、文件篡改、缓存伪造、进程恢复与平台退出 |

这些是计划分类；最终 CONTRIBUTIONS 必须以真实提交和运行证据填写，不把本规格中的要求直接当成已完成成果。

### 25.3 许可与署名

保留 Souq Apache-2.0 LICENSE、原版权与适用声明，标明修改文件和来源，按实际依赖补齐第三方说明。参考合约、字体、图标、模板和样例数据分别记录来源及许可，不把别人的素材当作自己的原创。

对教师说明“自主选题 + 开源复现与适配”，不遮掩开源来源。是否允许这种复现程度以课程要求为准；规格本身不替教师批准使用方式。[S01]

---

## 26. 已知风险与需要在 M0 验证的事项

| 风险 / 未证实项 | 处理要求 |
|---|---|
| 当前没有运行上游构建与测试 | M0 生成真实日志；不能引用 README 当作通过证明 |
| Foundry 依赖恢复路径与版本可能不完整 | 核对 lib / submodule / 锁文件并固定，不临时拉最新依赖 |
| WDK 调用与上游交易回执逻辑耦合 | EOA adapter 明确区分 txHash 与 UserOp；完整集成测试 |
| Workers 本地运行与 Kubo 网络连接 | 验证实际进程 / 容器地址与持久化；不假设 localhost 通用 |
| `cidToBytes32` 不可逆导致元数据依赖 Relay | 强制 RecoveryTicket 和参与方工件副本 |
| 上游全局费用可变、expiry 边界差异 | 正式实例冻结 owner，按源码测试并披露限制 |
| 模型可能不稳定或不可用 | live 留档 + 明示 scripted 回归，不能暗中替换 |
| 普通 Docker 不是恶意代码托管安全保证 | 只执行受控模板，在专用开发环境运行，不公网开放 |
| 本地退出实验易被误解 | 清楚列举未停止的 RPC、存储、执行和模型依赖 |
| ERC 草案和上游会变动 | 固定版本；升级单独 ADR，不自动追踪最新主分支 |

本表不是要求用户重新决定选题或技术方向。主线已经固定；这些是实施阶段要用事实解决的验证事项。

---

## 27. v1.0 完成定义

只有同时满足以下条件，才能将项目状态改为“课设可交付”：

- [ ] Souq 上游 commit、项目 commit、全部关键依赖和镜像版本已锁定。
- [ ] 主线不依赖作者账户、原 API、原 treasury 或未知外部部署地址。
- [ ] 本地 EVM 合约为自己部署，资金使用明确无价值测试币。
- [ ] 正式演示实例 owner 已冻结，费率和地址经测试核对。
- [ ] 成功、明确失败、超时退款、越权和重复结算均有真实证据。
- [ ] 至少两个模板有真实模型成功运行记录，保留全部所展示尝试的结果。
- [ ] scripted 模式明确标识，主线连续 10 次稳定，无伪造 live 结果。
- [ ] 验收和 Agent 使用独立进程、工作区、测试来源与签名权限。
- [ ] 工件、报告和交易绑定可核查，成功 reason 通过 calldata 读取。
- [ ] Relay 自报消息不能修改链上真值；错误 jobId 不显示为真实任务。
- [ ] 恢复材料与平台退出演示通过，并注明保留的依赖。
- [ ] 密钥、恶意内容、沙箱约束和重置作用域完成检查。
- [ ] README 的命令实际可运行，来源和贡献表与真实提交一致。
- [ ] 所有 P0 验收项有 PASS / FAIL / NOT_RUN 与证据路径，没有编造结果。
- [ ] 仍存在的 FAIL / NOT_RUN 已处理或明确阻止“已交付”结论；不能静默忽略。

P1 未完成不阻塞 v1.0，但必须从演示文案中删除对应“已支持”声明。

---

## 28. 给 AI 编程助手的执行约束

开始实现时先读本文件、TASKS 与上游差异表，再定位相关源码。**先跑链上最小闭环，不先生成一个看起来像交易平台的假前端。**

每项任务遵循：读取现有实现 → 写出改动范围 → 做最小改造 → 增加或恢复测试 → 保存真实结果 → 更新任务状态。跨合约状态、费用、hash 算法或数据模型的变更必须先写 ADR。

不得实施以下行为：

- 因某个云配置缺失就推倒整个 Souq 重写。
- 把上游没有的多方仲裁、签名验收或 ERC-8004 能力写进完成说明。
- 为方便演示直接改数据库状态或用前端计时器模拟付款成功。
- 用固定产物冒充模型实时输出，或把进程数说成共识节点数。
- 删除失败测试、虚构 gas / 延迟 / 成功率、隐去基础设施依赖。
- 将私钥、模型 Key、原作者的账户配置或自动化主网交易加入交付。
- 将 hash 承诺、CID、文件内容摘要当成同一种可互换编码。
- 没有独立数据恢复路径，却声称停掉平台以后全部功能继续工作。

每次阶段交接至少输出：修改文件、测试命令、真实结果、已知限制、下一项依赖任务。不要仅写“功能已经实现”。

---

## 29. 参考来源与核对范围

本节链接用于源码溯源与规范对照。源码链接固定到实际读取的提交；官方网页于 2026-10-08 核对。项目自己的架构、范围和验收条件是本规格的设计决策，不是对上游能力的泛化背书。

| ID | 来源 | 本次用途 |
|---|---|---|
| S01 | [Souq 固定提交](https://github.com/s0nderlabs/souq/commit/6bf174a1fc45564ddc39551cb9225dd8abba0b81)；[LICENSE](https://github.com/s0nderlabs/souq/blob/6bf174a1fc45564ddc39551cb9225dd8abba0b81/LICENSE) | 上游版本、提交信息与许可证来源 |
| S02 | [ERC-8183 base-contracts 对照提交](https://github.com/erc-8183/base-contracts/tree/142e669c1fd318486a4628395b629f033654dd06) | 对照基线定位；本次未运行此仓库测试 |
| S03 | [AgenticJobEscrow.sol：结构、创建与资助](https://github.com/s0nderlabs/souq/blob/6bf174a1fc45564ddc39551cb9225dd8abba0b81/contracts/src/AgenticJobEscrow.sol#L1-L245) | 真实字段、状态、权限与参数 |
| S04 | [AgenticJobEscrow.sol：提交、结算与管理](https://github.com/s0nderlabs/souq/blob/6bf174a1fc45564ddc39551cb9225dd8abba0b81/contracts/src/AgenticJobEscrow.sol#L243-L429) | 退款、费用、期限与报告承诺差异 |
| S05 | [foundry.toml](https://github.com/s0nderlabs/souq/blob/6bf174a1fc45564ddc39551cb9225dd8abba0b81/contracts/foundry.toml) | solc、EVM 与构建设置 |
| S06 | [plugin/src/ipfs.ts](https://github.com/s0nderlabs/souq/blob/6bf174a1fc45564ddc39551cb9225dd8abba0b81/plugin/src/ipfs.ts) | content hash、CID 承诺和取回方式 |
| S07 | [plugin/src/protocol.ts](https://github.com/s0nderlabs/souq/blob/6bf174a1fc45564ddc39551cb9225dd8abba0b81/plugin/src/protocol.ts) | WDK、UserOperation、交易等待与本地 adapter 边界 |
| S08 | [frontend/package.json](https://github.com/s0nderlabs/souq/blob/6bf174a1fc45564ddc39551cb9225dd8abba0b81/frontend/package.json) | 前端真实依赖声明，而非运行验证 |
| S09 | [relay/src/index.ts](https://github.com/s0nderlabs/souq/blob/6bf174a1fc45564ddc39551cb9225dd8abba0b81/relay/src/index.ts)；[wrangler.toml](https://github.com/s0nderlabs/souq/blob/6bf174a1fc45564ddc39551cb9225dd8abba0b81/relay/wrangler.toml) | Relay 路由、收费中间件、Durable Objects 配置 |
| S10 | [plugin/src/config.ts](https://github.com/s0nderlabs/souq/blob/6bf174a1fc45564ddc39551cb9225dd8abba0b81/plugin/src/config.ts)；[create-job.ts](https://github.com/s0nderlabs/souq/blob/6bf174a1fc45564ddc39551cb9225dd8abba0b81/plugin/src/tools/create-job.ts) | 原地址默认值、钱包持久化、任务 CID 的实际上链方式 |
| S11 | [ERC-8183：Agentic Commerce](https://eips.ethereum.org/EIPS/eip-8183) | Draft 状态、角色与交易协议对照；不代替 Souq ABI |
| S12 | [ERC-8004：Trustless Agents](https://eips.ethereum.org/EIPS/eip-8004) | Draft 状态、身份 / 信誉 / 验证扩展范围 |
| S13 | [Docker Engine security](https://docs.docker.com/engine/security/) | 容器与 daemon 的信任边界 |
| S14 | [Cloudflare Durable Objects：Getting started](https://developers.cloudflare.com/durable-objects/get-started/) | 本地开发 / 运行方案依据；具体 Souq 适配仍须测试 |
| S15 | [Docker：Running containers](https://docs.docker.com/engine/containers/run/) | 资源、网络、用户和运行限制配置依据 |
| S16 | [Kubo RPC API](https://docs.ipfs.tech/reference/kubo/rpc/) | add、取回与固定 CID 导入参数 |
| S17 | [Foundry Anvil](https://www.getfoundry.sh/reference/anvil/anvil)；[Anvil RPC methods](https://www.getfoundry.sh/anvil/rpc-methods) | 本地 EVM、快照和开发测试工具 |
| S18 | [Ethereum Networks](https://ethereum.org/developers/docs/networks/)；[Nodes and clients](https://ethereum.org/developers/docs/nodes-and-clients/) | 测试网选择及链节点与业务参与者的区别 |

**审查结论边界：本文件基于指定源码的静态读取与官方文档核对，形成完整待实施规格；不构成完整安全审计，也不代表已经独立部署并验收成功。**

---

## 附录 A. 简明术语

| 术语 | 本项目中的含义 |
|---|---|
| EVM | 执行以太坊智能合约的虚拟机 |
| Anvil | 本地 EVM 开发节点，不是本项目自研区块链 |
| EOA | 由私钥控制的普通钱包账户；课设默认签名方式 |
| Escrow | 智能合约托管预算，按规则支付或退款 |
| ERC-20 | 测试任务预算所用的代币接口 |
| MCP | Agent 调用任务交易工具的接口协议；不是共识协议 |
| Evaluator | 双方预先约定的任务验收者；不是以太坊共识验证者 |
| CID | 内容寻址标识；文件仍需要有人保存和提供 |
| Relay | 任务发现、运行消息与缓存服务；不应该成为资金事实来源 |
| ABI | 合约的调用与事件编码定义，必须从实际编译产物取得 |
| Receipt | 交易执行回执，须检查成功 / 失败和相关事件 |
| Replay / scripted | 为稳定演练使用的预设执行，不等于真实模型生成 |
| ADR | 对关键技术变更的简短决策记录 |

## 附录 B. 范围一句话冻结

> **复现 Souq 的任务托管与交易体验，做一个可独立部署的本地课设版本；保留真实最小 AI Agent 和独立验收，重点交付链上机制、证据与演示，不研发新的通用协议。**
