# M0 接口差异映射

核对日期：2026-10-09。依据 SPEC §15.1—15.4，逐项区分上游已经存在的接口、本地适配需要修改的接口及新增接口。**静态盘点已完成；下表本地业务适配均未实施，运行验收均为 NOT_RUN。**

分类含义：已有是源码事实；修改（MODIFY）保留已有路径或工具名但调整行为；新增（NEW）表示冻结上游没有该接口。保留、关闭或延期 P1 同样只描述后续范围，不代表已经修改注册或服务。

| 盘点对象 | 已有事实 | 目标修改 | 目标新增 |
|---|---|---|---|
| HTTP（含 WS 入口与 frontend handler） | Relay 18、frontend 1 | SPEC 14 个目标中的 7 个已有路径 | SPEC 14 个目标中的 7 个 |
| MCP | 22 个已注册工具 | 13 个必需工具全部保留原名并适配；setup_wallet 另列 | 无新增必需 MCP 工具 |
| 受限直接 CLI | 只有 MCP stdio 可执行入口 | 复用交易与读取能力 | CLI 入口及恢复操作待 T-007/T-023 |

源码行号来自当前工作树；Relay/plugin 源码与固定上游一致，前端 handler 的 M0 差异已另记。结构化清单：`http-interface-inventory.json`（本地归档 `evidence/m0-20261009-closure/http-interface-inventory.json`）、`mcp-interface-inventory.json`（本地归档 `evidence/m0-20261009-closure/mcp-interface-inventory.json`）。

## HTTP 接口（SPEC §15.2）

固定上游：`6bf174a1fc45564ddc39551cb9225dd8abba0b81`。本次只读核对，不调用作者 API、钱包或部署脚本。Relay 18 个显式 HTTP/WS 路由，frontend 1 个 route handler。目标接口共 14 个：7 个路径已有且需修改、7 个新增；下表所有适配均为计划，实施 `NOT_STARTED`，运行验收 `NOT_RUN`。

### 目标接口

| 目标接口 | 分类 | 当前源码与行为 | course-local 计划 | 后续任务 |
|---|---|---|---|---|
| `GET /health` | 新增 | 当前只有 GET / 静态 liveness。（`relay/src/index.ts:21`） | 区分进程存活与链/存储就绪，不泄密。 | T-012 |
| `GET /config` | 新增 | 没有公共部署清单接口；/pricing 不等价。（`无`） | 公开 environment/deployment/ABI 引用，过滤私钥、Key 与管理 Token。 | T-010、T-012 |
| `GET /relay/jobs` | 修改 | 路径已有，自报事件聚合。（`relay/src/index.ts:74; relay/src/relay/ws.ts:69`） | cursor/limit/状态过滤、真实六态、同步块、scope。 | T-010、T-012、T-013 |
| `GET /relay/jobs/:id` | 修改 | 路径已有；事件不存在时 404，未校验链上 ID。（`relay/src/index.ts:78; relay/src/relay/ws.ts:163`） | RPC 投影/工件引用；以 jobCount 校验未知 ID 返回 404。 | T-010、T-011、T-013 |
| `GET /relay/agents` | 修改 | 路径已有，agent:ready 自报目录。（`relay/src/index.ts:88; relay/src/relay/ws.ts:224`） | 声明与验证分离；服务目录不能假称 ERC-8004。 | T-010、T-012、T-021 |
| `GET /relay/events` | 修改 | wallet/since/jobId，最多 100 条；非 afterCursor。（`relay/src/index.ts:70; relay/src/relay/ws.ts:41`） | afterCursor、有序恢复、scope、链上/链下分类。 | T-010、T-012、T-013 |
| `POST /relay/events` | 修改 | 仅 type/from 检查、保存并广播，未认证/RPC 验真。（`relay/src/index.ts:94; relay/src/relay/ws.ts:257`） | 身份/权限、线索 RPC 验真、不直接改链上状态、可靠持久化与去重。 | T-010、T-012、T-013 |
| `POST /pin` | 修改 | Pinata JSON pin，bootstrap/x402。（`relay/src/routes/ipfs.ts:15`） | 本地认证、Kubo、文件/体积/类型/配额校验。 | T-010、T-011、T-012 |
| `GET /ipfs/:cid` | 修改 | KV+Pinata/公共网关，CID 正则，无体积上限。（`relay/src/routes/ipfs.ts:77`） | 本地 Kubo/CID 校验/体积上限/内容核验，不代理任意 URL。 | T-011、T-012 |
| `GET /runs/:runId` | 新增 | 无 runs 服务或 HTTP 路由。（`无`） | 公开教学详情、mode 标记、脱敏且不泄露隐藏验收案例。 | T-018、T-020、T-021 |
| `GET /runs/:runId/events` | 新增 | 无运行序列/断点恢复接口。（`无`） | 有序 seq、断点恢复、实时日志及脱敏。 | T-018、T-020、T-021 |
| `POST /runs` | 新增 | 无 Agent 运行控制入口。（`无`） | 运营者本地凭据/短期会话；RPC 验证已分配且当前钱包是 Provider。 | T-018、T-020 |
| `POST /runs/:runId/cancel` | 新增 | 无取消计算入口。（`无`） | 认证且仅停链下计算；不撤销资金、不新增链上 Cancelled。 | T-018、T-020 |
| `GET /evidence/jobs/:id` | 新增 | 无公共证据导出接口。（`无`） | 导出 CID/报告/回执/源码版本/mode；完成 reason 从 calldata 解码。 | T-015、T-023、T-026 |

### 上游额外路径与前端 handler

| 现有接口 | 认证 / 依赖 / 当前行为 | course-local 去向 | 源码 / 任务 |
|---|---|---|---|
| `GET /` | 公开；无外部依赖。只返回静态进程状态。 | 保留为兼容入口；新增 /health 提供 readiness，服务名调整为 AgentBounty。 | `relay/src/index.ts:21`；T-012 |
| `GET /pricing` | 公开；读取收费规则和 treasury 配置。 | P0 禁用 x402；兼容保留须清楚返回本地免费模式，避免宣称作者收费仍启用。 | `relay/src/index.ts:30`；T-012 |
| `GET /facilitator/supported` | 无调用者认证，但初始化 facilitator 需要私钥；固定 Sepolia/EIP-3009 与 RPC。 | P0 关闭该收费发现入口，不初始化作者 facilitator；可选收费恢复不在当前 P0 范围。 | `relay/src/facilitator/routes.ts:13`；T-012 |
| `POST /faucet` | 地址格式+KV 一次领取；无钱包证明。服务端私钥转账；固定 Sepolia，依赖 RPC 和 USDT 地址。只取得广播 hash 后记录领取。 | P0 关闭上游水龙头，T-005 自有 Anvil 初始测试资产准备；未来保留 UI 时必须改自有测试部署、限额与真实回执，禁止调用原部署。 | `relay/src/routes/faucet.ts:26`；T-005、T-012、T-014 |
| `POST /rpc` | bootstrap 的 X-SOUQ-WALLET 字符串额度或 x402 支付；代理配置 RPC，无方法白名单。 | 保留路径供兼容；取消支付，配置限定 Anvil 31337，按需限制代理方法；浏览器/CLI 仍可直连 RPC，Relay 不代用户签名。 | `relay/src/routes/rpc.ts:11`；T-010、T-012 |
| `POST /bundler` | bootstrap/x402；只读与 Safe 部署请求免收费；Pimlico key 和固定 Sepolia；部分方法转配置 RPC。 | course-local EOA 路径不依赖 bundler/Pimlico；P0 默认关闭，不能冒充 EOA 交易代理。 | `relay/src/routes/bundler.ts:29`；T-007、T-012 |
| `POST /sigil/inscribe` | 无本地调用者认证；转发 X-SOUQ-WALLET 字符串并注入 Sigil API key；依赖作者 Sigil server。 | P0 关闭 Sigil 代理；冻结验收 policy 在 T-016/T-019 实现，不把此代理写成独立验收器。 | `relay/src/routes/sigil.ts:11`；T-012、T-016、T-019 |
| `POST /sigil/assess` | 本地不验证签名；原样转发正文（注释称 EIP-191）到 Sigil trigger-assessment。 | P0 关闭；独立验收和自己的 evaluator 签名交易另在 T-019/T-020 实现。 | `relay/src/routes/sigil.ts:39`；T-012、T-019、T-020 |
| `GET /sigil/assessments` | 公开；wallet/agentId 参数转 Sigil server。 | P0 关闭；本地可核验报告读取归 T-015/T-020。 | `relay/src/routes/sigil.ts:57`；T-012、T-015、T-020 |
| `GET/WS /relay` | wallet 查询参数或 anonymous 标签，无挑战签名；Durable Object 广播、定向消息、SQLite 持久化。 | 保留路径；引入受认证会话/可信本地运行消息、scope 与去重；WS 自报消息不能成为链上事实。 | `relay/src/index.ts:66`；T-010、T-012、T-013 |
| `GET /relay/bids` | 公开；jobId+100 条自报 job:bid/job:counter 消息，无签名校验。 | 保留源码/路径兼容边界；P0 直接指派不启用开放报价；签名报价实施归 X-001。 | `relay/src/index.ts:84`；T-012、X-001 |
| `GET /skill.md` | 公开；唯一 frontend route handler；请求时读取 GitHub upstream main 的 SKILL.md，仍是不固定的外部来源。 | 已有→修改：保留路径提供固定本地 fork 的技能说明，指向本地 MCP/配置；当前 M0 仅 force-dynamic 避免构建时请求，尚未去云依赖。 | `frontend/src/app/skill.md/route.ts:6`；T-007、T-010、T-014 |

注意：全局 CORS（`relay/src/index.ts:18`）不是认证；`X-SOUQ-WALLET`、WS `wallet` 和事件 `from` 只是字符串。`GET /ipfs/:cid` 注释称 gateway JWT，但 `tryGateway` 未附认证头。`relay/wrangler.local.toml` 只支持本地打包，`relay/src/config.ts:3` 仍硬编码 Sepolia。前端 `/skill` 页面也在 `frontend/src/app/skill/page.tsx:7,24` 直接读取上游 `main`，T-014 需与 `/skill.md` 一起更新。

本次未发现新的 M0 构建阻塞；认证、真实投影、运行控制与证据导出属于后续任务。HTTP 层没有代用户创建 / 资助 / 结算入口，保持钱包 / MCP / CLI 自行签名边界。

## MCP 接口：固定上游事实与 course-local 计划

只读核对固定上游 `6bf174a1fc45564ddc39551cb9225dd8abba0b81`；`plugin/src` 与 `plugin/package.json` 相对此提交无 diff。注册入口 `plugin/src/tools/index.ts:25` 共 **22 个工具**。SPEC §15.4 的 **13 个必需工具全部已存在**，应 `MODIFY` 并保留原名；无新增必需 MCP 工具、无工具重命名。本节“修改 / 禁用 / P1”均为 **NOT_IMPLEMENTED**，不代表 M0 已经完成本地业务适配。

每个上游 schema 的逐字源码及行号保存在静态盘点 JSON。`?` 表示 optional，`=…` 表示默认值；此处忠实记录上游，不能把描述里的地址/正整数约束误报为已有 Zod 校验。

| 工具 / 分类 | 上游输入 schema；源码 schema / 注册行 | 当前行为 | course-local 计划（全部待实现） | 后续任务 |
|---|---|---|---|---|
| `setup_wallet` / `MODIFY` | name="Souq Agent"；description="AI agent on Souq Protocol"；capabilities="commerce"；`plugin/src/tools/setup-wallet.ts:16` / `:46` | 初始化 WDK、作者 faucet、自动注册 ERC-8004、导出加密公钥 | 使用项目独立 data dir 和本地测试 EOA；关闭作者 faucet、WDK/x402、默认身份注册与 ~/.souq/seed 访问 | T-007、T-010、T-012 |
| `get_wallet_info` / `MODIFY` | 无参数；`plugin/src/tools/get-wallet-info.ts:13` / `:33` | WDK 地址、固定 Sepolia/USDT 与 ETH 余额 | 保留原名；读取部署清单、EOA、Anvil 31337 与 BOUNTY 6 位精度，校验真实网络 | T-007、T-010 |
| `create_job` / `MODIFY` | description；evaluator；title?；provider=""；expiresInHours=24；useHook=false；三角色 AgentId=0；providerPolicies=[]；evaluatorPolicies=[]；`plugin/src/tools/create-job.ts:21` / `:91` | pin job_description；CID 承诺；createJob；广播 JobCreated 线索 | 保留原名；TaskManifest/模板版本与 scope、Kubo/EOA/编译 ABI、有效地址/期限校验；主线 hook=0；成功回执地址与事件校验、保存 CID/恢复材料 | T-007、T-010、T-011、T-013 |
| `set_provider` / `MODIFY` | jobId；provider；providerAgentId=0；`plugin/src/tools/set-provider.ts:9` / `:34` | setProvider；按 providerAgentId 编码 hook optParams | 保留原名；EOA/部署/角色/状态校验、空 hook 参数、真实成功回执 | T-007、T-008、T-010 |
| `set_budget` / `MODIFY` | jobId；amount（人类可读 USDT 字符串）；`plugin/src/tools/set-budget.ts:9` / `:31` | Open 中 Client 或 Provider 定价；6 位 parseUnits；setBudget | 保留原名与 Client/Provider 权限；BOUNTY 标签/固定精度、金额/ID 校验及真实回执 | T-007、T-008、T-010 |
| `fund_job` / `MODIFY` | jobId；`plugin/src/tools/fund-job.ts:18` / `:37` | 读取最新预算；单个 UserOperation 原子批 approve+fund(expectedBudget) | 保留原名；本地 EOA 的 approve、fund 两笔独立交易及中断恢复；最新 provider/预算/allowance/链上时间校验、pending 和回执 | T-007、T-008、T-010、T-020 |
| `get_job` / `MODIFY` | jobId；`plugin/src/tools/get-job.ts:13` / `:43` | RPC getJob；已有 client==zeroAddress 不存在判断；Relay 解析标题/描述 | 保留原名；必须补 1<=jobId<=jobCount、scope；最新 RPC 为准；Task/CID 从恢复材料核验，Relay 文本只作待核验元数据 | T-007、T-010、T-011、T-013 |
| `list_jobs` / `MODIFY` | filter="all"（all/my_client/my_provider/my_evaluator/open/needs_provider）；limit=20；`plugin/src/tools/list-jobs.ts:13` / `:52` | RPC jobCount/getJob 由新到旧扫描；Relay 批量取描述；角色过滤会初始化 WDK | 保留原名；本地 RPC/EOA/部署 scope、输入上限与可恢复分页、链上状态及同步位置；直接模式无 Relay 仍读链上字段 | T-007、T-010、T-013 |
| `submit_work` / `MODIFY` | jobId；deliverable；evaluatorPublicKey?；`plugin/src/tools/submit-work.ts:15` / `:44` | Funded/Provider 校验；强制加密；pin；submit；广播 CID | 保留原名；P0 显式明文 DeliveryManifest/文件引用，CID 承诺与 contentHash 校验，Kubo/恢复副本；受控编排器调用，过期停止自动提交 | T-007、T-011、T-018、T-020 |
| `complete_job` / `MODIFY` | jobId；reason；clientPublicKey?；deliverableCid?；`plugin/src/tools/complete-job.ts:25` / `:64` | Submitted/Evaluator 校验；解密、pin evaluation_evidence、重加密给 Client、complete | 保留原名；Evaluator 进程独占注册；VerificationReport/报告 CID 承诺，经独立验收才结算；P0 无强制重加密；真实 txHash/回执/资金变化及 calldata reason | T-007、T-010、T-011、T-015、T-019、T-020 |
| `reject_job` / `MODIFY` | jobId；reason；`plugin/src/tools/reject-job.ts:14` / `:36` | Open 仅 Client；Funded/Submitted 仅 Evaluator；pin rejection_reason；reject | 保留原名与原权限区别；Provider 工具列表不暴露拒绝权限；VerificationReport/失败分类、报告承诺及真实退款回执；基础设施故障不自动拒绝 | T-007、T-009、T-011、T-019、T-020 |
| `claim_refund` / `MODIFY` | jobId；`plugin/src/tools/claim-refund.ts:8` / `:29` | Funded/Submitted 预检；claimRefund；任意地址可触发 | 保留原名与任意触发者语义；链上时间边界、成功回执、读取终局 Expired 与 Client 真实余额；直接 RPC 可用 | T-007、T-009、T-023 |
| `read_deliverable` / `MODIFY` | jobId；deliverableCid?；clientDeliverableCid?；`plugin/src/tools/read-deliverable.ts:16` / `:43` | Evaluator 读 Submitted/Completed 原包；Client 仅 Completed 重加密包；CID 来自参数/Relay | 保留原名；P0 明文演示、Kubo 读取、RecoveryTicket 显式 CID；校验链上 CID 承诺/原始字节 contentHash、大小/类型；不得依赖 Relay 唯一副本 | T-010、T-011、T-015、T-023 |
| `get_notifications` / `MODIFY` | since?（毫秒时间戳）；limit=20；`plugin/src/tools/get-notifications.ts:5` / `:18` | 内存缓冲最多 100 条；冷启动 HTTP since 回退（工具描述仍称 current session） | 保留原名；增加 scope/cursor 与 afterCursor 恢复、持久化顺序/去重、链上事实与运行事件区分；接口扩展待 T-010 定义，现有 since 不应伪称 cursor | T-010、T-012、T-013 |
| `apply_for_job` / `DEFER_P1` | jobId；proposedBudget；pitch；`plugin/src/tools/apply-for-job.ts:13` / `:37` | Open 且 provider=0 校验；向 Client 发 job:bid 链下消息 | 保留源码/名字；本地 P0 不注册；P1 加签名报价、身份/权限验证，不把报价当 provider 分配 | X-001；本地禁用入口归 T-012 |
| `list_bids` / `DEFER_P1` | jobId；`plugin/src/tools/list-bids.ts:9` / `:31` | HTTP GET /relay/bids?jobId=… | 保留源码/名字；P0 不注册；P1 返回经认证的报价与来源，独立于链上状态 | X-001；本地禁用入口归 T-012 |
| `send_counter_offer` / `DEFER_P1` | jobId；to；proposedBudget；message；`plugin/src/tools/send-counter-offer.ts:11` / `:35` | Client/Open 校验；发送 job:counter 链下消息 | 保留源码/名字；P0 不注册；P1 签名/权限验证，不产生链上分配或付款事实 | X-001；本地禁用入口归 T-012 |
| `register_identity` / `DEFER_P1` | name；description；capabilities（逗号分隔）；`plugin/src/tools/register-identity.ts:11` / `:37` | 固定 ERC-8004 注册表；缓存；pin agent-card；register | 保留源码/名字；P0 不注册/不自动调用；P1 单独核对并部署自有 registry、配置 scope；不能用目录表冒充 | X-002；本地禁用入口归 T-012 |
| `give_feedback` / `DEFER_P1` | agentId；score（0—100）；tag；feedback；jobId；`plugin/src/tools/give-feedback.ts:9` / `:37` | pin feedback；固定 ReputationRegistry.giveFeedback | 保留源码/名字；P0 不注册；P1 自有注册表/真实兼容核对、内容绑定与权限 | X-002；本地禁用入口归 T-012 |
| `create_policy` / `DISABLE_LOCAL` | name（max100）；description（max500）；rules；visibility="public"（public/private）；`plugin/src/tools/create-policy.ts:6` / `:42` | POST /sigil/inscribe；X-SOUQ-WALLET 声明 | 保留源码/名字；本地关闭 Sigil/作者云路径，不作为 P0 独立验收的 policy 创建工具；重启此能力需显式扩展范围 | T-012；无默认 P1 实施任务 |
| `trigger_assessment` / `DISABLE_LOCAL` | agentId?；policyId；`plugin/src/tools/trigger-assessment.ts:6` / `:27` | WDK personal_sign 后 POST /sigil/assess | 保留源码/名字；本地关闭 Sigil/作者云路径；不得冒称运行冻结测试或独立 Evaluator | T-012；无默认 P1 实施任务 |
| `check_compliance` / `DISABLE_LOCAL` | wallet；policyId；`plugin/src/tools/check-compliance.ts:9` / `:39` | 固定 Sigil.getComplianceStatus/getPolicy；/sigil/assessments 取证据 | 保留源码/名字；本地关闭 Sigil/作者云路径；不得冒称本课设任务验收结果 | T-012；无默认 P1 实施任务 |

### 共用适配边界（待实现）

- npm 运行依赖来自 `plugin/package.json:39`：MCP SDK、WDK/WDK ERC-4337、x402 core/evm、dotenv、viem、ws、zod；本地继续使用 MCP SDK/viem/schema 与通知能力，WDK 适配器保留为非默认，x402 本地关闭。不通过 M0 静态盘点提前删除包或重写锁文件。
- schema 边界：多数 `jobId` 仅 `z.number()`，地址/CID 仅 `z.string()`；limit 无正整数/上限校验，create_job 的 title 描述写 1—80 但未添加长度限制。T-010 统一输入校验与错误；此前端/CLI 自动转换不能被误记为已有 schema 保障。
- 固定配置依赖：`plugin/src/config.ts:8` 起为 Sepolia 合约，`:18` 固定 chain ID，`:24` 默认作者 API，`:64`/`:120` 读取或创建 `~/.souq/seed`。本地须统一部署清单、独立 data dir、BOUNTY 标签与编译 ABI，默认 Anvil 31337；chain ID 1 禁止自动交易。归 T-007 / T-010。
- 钱包与网络依赖：`plugin/src/protocol.ts:31` WDK ERC-4337；`:174` 只读客户端仍固定 Sepolia/x402。`plugin/src/index.ts:6` 启动即 patch fetch，`:40` 后台 initWdk / Relay，因此盘点不能启动插件。T-007 引入 EOA / 直接 RPC，T-012 关闭本地 WDK/x402/Sigil 云入口。
- 交易语义：`plugin/src/protocol.ts:141` 的 waitForUserOp 返回 bundler 的真实 transactionHash，但各写工具通常仍返回原 UserOp hash 为 txHash（例如 `create-job.ts:218`、`fund-job.ts:157`）。`protocol.ts:158` 只判断 receipt.transactionHash 存在，未检查成功状态。T-007 / T-020 必须区分提交类型、真实交易 hash / receipt.status、pending 恢复、nonce 串行和日志地址校验；不改核心合约语义。
- 工件：`plugin/src/ipfs.ts:8`/`:31` 已分别计算原始字节 keccak256，`:93` 已实现 CID UTF-8 承诺；并非完全没有 hash。但写工具多丢弃返回的 contentHash，读工具未绑定链上承诺，存储仍走 `/pin` x402 和作者 API `/ipfs`。T-011 补 Kubo StorageAdapter、Task/Delivery/Verification 数据契约、原始字节核验与恢复副本。此外 `pinFile`（`plugin/src/ipfs.ts:31`）发送 octet-stream，而现有 `/pin` 只读取 JSON（`relay/src/routes/ipfs.ts:15,16`），文件上传形态尚未匹配，同归 T-011。P0 明文演示依据 SPEC §4.2；真实加解密留 X-003。
- 错误：多数工具把 `{success:false,message,error:string}` JSON 放在 MCP text 内容中（例如 `get-job.ts:148`、`complete-job.ts:255`），尚无 SPEC §15.3 的 code / retryable / requestId 结构。T-010 定义跨 HTTP/MCP/CLI 的统一错误；不能把上游 success/message 视为已符合目标错误结构。
- 权限：当前所有 22 工具在一个 server 无条件注册（`tools/index.ts:25`）；没有 Provider / Evaluator 的工具面隔离。T-007 / T-019 按角色提供工具列表，Provider 不暴露 complete/reject；链上原有权限仍为最终约束。reject 的 Open/Client 分支与 Funded/Submitted/Evaluator 分支必须保留；claim_refund 任意触发者也必须保留。
- 通知：`plugin/src/relay.ts:10` 为链上样式事件和 agent:ready 混合 union；`:148` 按自报事件发送；`:200`/`:208` 是 timestamp since 恢复，非 cursor 协议。T-012 / T-013 校验身份、链上回执/日志，建立带 environmentId 的顺序与去重；元数据和通知不能成为付款事实。
- stdio：当前 `plugin/src/index.ts:22` 使用 StdioServerTransport，常规应用日志写 console.error；本地保持 stdout 仅协议消息。静态符合不代替后续实际 stdio/依赖日志验证。

### 受限直接 CLI 目标（NEW，全部未实现）

当前唯一包级可执行入口是 `souq-mcp → dist/index.js`（`plugin/package.json:7`）；它是 MCP stdio server，**不是直接交易 CLI**。本地直接 CLI 是 SPEC §6.3 / §7.3 / §14.4 / §15.4 所要求的新接口，T-007 建立，T-023 验证平台退出。下表动作名仅用于映射，不强行新增未经规格指定的命令命名。

| 计划动作 | 受限输入 / 行为 | 保留依赖与任务归属 |
|---|---|---|
| 公共配置 / 钱包 / 链上只读 | 固定部署清单、scope；角色地址与 BOUNTY/ETH 余额；jobCount/getJob、已验证 ID 的列表、部署起历史日志；只读无需创建钱包 | RPC + 清单/编译 ABI；T-007 / T-010 / T-013 |
| 创建 / 服务方 / 预算 | createJob、setProvider、setBudget 对应受支持 schema；受清单约束的角色签名器；无自由 to/value/data；CID 来自已验证 manifest/恢复材料 | RPC + 角色签名器；需要上传时加 Kubo；T-007 / T-008 / T-010 / T-011 |
| approve / fund | Client；预算范围内 approve，再按 expectedBudget fund；EOA 两笔独立交易，保存步骤/nonce/hash，恢复先查 allowance / job / pending | RPC + Client 签名器；T-007 / T-008 / T-020 |
| 提交 / 工件读取 | Provider 受控提交；RecoveryTicket 提供 CID/contentHash，核验 scope、链上承诺、原始字节后 submit；通过 Kubo 读取有体积限制的工件 | RPC + Provider 签名器 + Kubo/恢复包；T-007 / T-011 / T-020 |
| 完成 / 拒绝 / 超时退款 | complete/reject 按链上角色/状态/链上时间与 VerificationReport；claimRefund 任意地址触发但退款仅 Client；不依赖 Relay 事件 | RPC + 相应角色签名器 + 已验证报告/RecoveryTicket；T-007 / T-009 / T-019 / T-020 / T-023 |
| 恢复 / 证据核验 | 按 scope/action/nonce/hash 恢复未知交易；成功回执才更新事实；解码 complete calldata reason 并核对 CID；导出实际依赖与证据 | RPC + 本地 pending/恢复材料；工件读取保留 Kubo；T-011 / T-015 / T-020 / T-023 |

所有直接动作默认禁止清单以外 chain/contract/method 与主网自动签名。CLI 绕过 Relay，不表示不依赖 RPC、Kubo、独立 Worker/Evaluator 或真实模型；平台退出实验须逐项列出保留依赖。

### M0 审查结论与后续风险

- 本次只审查现有入口/schema/实现依赖、建立已有→修改/裁剪→新增 CLI 的映射；未运行 MCP 会话、钱包初始化、作者 API、链上交易或业务 E2E。不得据此把 AC-02 / AC-18 / AC-30 / AC-33 / AC-40 标 PASS。
- 已有 get_job 的 zero client 防护需如实保留，同时明确 SPEC 要求的 jobCount 范围检查未实现；M0 文档若只写“无 ID 检查”则与源码不符。
- 13 必需 MCP 工具覆盖并不表示 course-local 就绪；关键剩余依赖为 EOA/直接 RPC、部署 scope/编译 ABI、StorageAdapter/恢复材料、角色隔离、回执状态、统一错误与 cursor。它们分别归 M1—M4，不能反向升级为 M0 阻塞。
- P0 不把上游 Sigil 自然语言合规评估改名为本课设独立验收；报价/身份/信誉等保留上游来源并按范围延期，不隐式访问原作者服务。
