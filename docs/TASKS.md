# AgentBounty — 开发任务清单

版本：1.0.0 · 2026-10-08  
需求权威：[完整 SPEC](SPEC.md)  
规格初始状态（2026-10-08）：所有任务均为 `NOT_STARTED`。当前状态见文末最新阶段交接。

## 执行规则

先做 M0、M1，再推进界面与 Agent；不在 P0 完成前增加新协议或复杂可选特性。任务状态使用 `NOT_STARTED / IN_PROGRESS / BLOCKED / DONE`。只有对应验收命令已实际运行且证据保存后，才能标为 DONE。

每个任务的交接必须包含：改动文件、运行命令、真实结果、证据目录、已知限制。接口和业务语义变更更新 SPEC 或建立 ADR，不靠 README 的一句话偷偷改变要求。

## M0：固定上游并验证可构建性

| 任务 | 工作内容 | 依赖 | 交付与完成判据 |
|---|---|---|---|
| T-001 | 获取并固定 Souq 指定提交，建立可追溯 Fork | 无 | commit 与 `UPSTREAM_BASELINE.json` 一致；保留 LICENSE 和上游历史 |
| T-002 | 逐模块检查构建入口、锁文件、Foundry 依赖、外部配置 | T-001 | `docs/UPSTREAM_DIFF.md`、`versions.json`；记录恢复依赖方法，禁止猜测已通过 |
| T-003 | 运行上游构建 / 类型检查 / 已有合约测试 | T-002 | AC-01 原始日志；失败与修复单列，不能删除测试换取通过 |
| T-004 | 固定运行工具链和镜像，建立本地 profile 与来源说明 | T-003 | 版本 / digest 清单；本地操作不读取现有个人钱包或主网配置 |

M0 闸门：确认能编译核心合约，明确应用依赖和已知差异；若阻塞，修复兼容点而非直接重写项目。

## M1：最小真实链上闭环

| 任务 | 工作内容 | 依赖 | 交付与完成判据 |
|---|---|---|---|
| T-005 | Anvil、Mock BOUNTY、自己的 Escrow 部署脚本 | T-004 | 部署清单、真实地址和回执，chain / bytecode 校验通过 |
| T-006 | 核对费率和 treasury，冻结正式演示实例 owner | T-005 | AC-17；只操作本次新部署测试实例，记录 owner 为零证据 |
| T-007 | 本地 EOA WalletAdapter 和受限直接 CLI | T-005 | 不依赖 WDK / bundler；txHash / receipt 类型正确；AC-02、33 |
| T-008 | 三角色创建、授权、资助、提交、验收与分账 | T-006、T-007 | AC-03—06、20；打印真实回执和 token 余额，不依赖前端 |
| T-009 | 拒绝、退款、越权、重复结算及到期边界测试 | T-008 | AC-07—16、35、40；保留上游实际行为与应用层限制的区别 |

M1 闸门：不用 Web 和模型，也能在本地真实链上完成成功、失败与退款交易。未通过不开始“假数据演示界面”。

## M2：本地应用与数据闭环

| 任务 | 工作内容 | 依赖 | 交付与完成判据 |
|---|---|---|---|
| T-010 | 统一部署清单、ABI、scope、错误和数据 Schema | T-008 | 前端 / plugin / evaluator 使用同一契约；无散落作者地址 |
| T-011 | Kubo StorageAdapter、CID / 内容 hash 校验与恢复包 | T-010 | AC-18；对 bytes32 不可逆有正确处理，文件取回可复核 |
| T-012 | Relay 本地运行、关闭 x402 / Sigil / 作者云依赖 | T-004、T-010、T-011 | Wrangler 本地可用；接口区分链上事实与链下消息 |
| T-013 | RPC 日志索引、去重、checkpoint 和缓存重建 | T-010、T-012 | AC-19、28、29、34；成功回执才写链上事实投影 |
| T-014 | 钱包连接与创建 / 详情 / 余额页面适配 | T-011—T-013 | AC-04、39、40；拒签、网络错、未确认均有正确状态 |
| T-015 | 工件与报告核验页，成功 calldata reason 解码 | T-014 | AC-18、20；查看部署、CID、报告、回执和余额证据 |

M2 闸门：页面、CLI、合约看到同一真实状态；没有作者 API 也能跑通。无法取回工件时明确降级，不伪造内容。

## M3：最小 Agent 与独立验收

| 任务 | 工作内容 | 依赖 | 交付与完成判据 |
|---|---|---|---|
| T-016 | 两个受控 Python 模板、公开测试、冻结验收 policy | T-010、T-011 | 正确 / 错误实现、版本、输入输出规则、hash 齐全 |
| T-017 | Docker 受控执行器和资源 / 网络 / 路径限制 | T-004、T-016 | AC-23、25、26；宿主密钥和 Docker socket 不进候选容器 |
| T-018 | live / scripted Agent 控制器和工具循环 | T-007、T-016、T-017 | 真实模型日志、补丁与公开测试；脚本模式明确标注 |
| T-019 | 独立 Evaluator 与容器外输入输出判定 | T-007、T-016、T-017 | AC-24、31、36、37；不信 Provider 自报成功 |
| T-020 | 提交、报告、结算集成与运行持久化 | T-011、T-013、T-018、T-019 | AC-21、27、28、32；pending 恢复，不重复支付 |
| T-021 | Agent 执行工作台、目录、日志和代码 diff | T-014、T-020 | 真日志、真 diff；链下阶段与链上六态清楚分离 |

M3 闸门：至少两个模板形成 live 成功记录，已知失败产物能够实际退款。所有展示尝试保留记录，不把模型失败静默替换为脚本成功。

## M4：稳定性、证据与答辩

| 任务 | 工作内容 | 依赖 | 交付与完成判据 |
|---|---|---|---|
| T-022 | 全部 AC 用例与确定性端到端套件 | M1—M3 | 每个 AC 有实际状态和证据路径；修复 P0 失败 |
| T-023 | 直接模式、RecoveryTicket 和平台退出演示 | T-011、T-020 | AC-30；列清保留 RPC / 存储 / Worker / 模型依赖 |
| T-024 | 安全扫描、UI 不可信内容、部署错误和恢复测试 | T-022 | AC-02、26、33、34、38、39，明确失败处理 |
| T-025 | scoped 初始化 / 备份 / 重置 / 导出命令 | T-022、T-023 | 不跨项目删除；scripted 主路径连续 10 次稳定 |
| T-026 | 复现报告、演示剧本、贡献 / 限制 / 来源清单 | T-024、T-025 | 命令真实可运行；P0 完成定义逐项满足 |

M4 闸门：有可以独立检查的结果和一套稳定的课堂演示，而不只是一个能打开的网站。

## P1：仅在 P0 完成后启用

| 任务 | 可选功能 | 条件 |
|---|---|---|
| X-001 | 开放市场和签名报价 | 复用原工具；不得破坏先定 provider 后 fund 的规则 |
| X-002 | ERC-8004 身份和信誉 | 单独核对并部署注册表，记录兼容范围；目录表不是替代实现 |
| X-003 | 上游加密交付 | 真实加密 / 解密、密钥绑定、失败恢复与工件可用性测试 |
| X-004 | Sepolia 展示 | 专用测试钱包、自有部署，重新验证网络和源代码兼容 |
| X-005 | 第二只读前端 | 对照同一合约，无私有缓存才有意义的“假共享” |

不接受无来源的新 DAO、跨链、质押、ZK、多仲裁协议作为这些任务的隐含前置依赖。

## 任务状态记录模板

```text
任务：T-xxx
状态：NOT_STARTED / IN_PROGRESS / BLOCKED / DONE
对应 SPEC：章节与 FR / INV / AC 编号
上游读取：文件路径与固定 commit
改动范围：实际文件列表
验证命令：实际执行的命令
验证结果：PASS / FAIL / NOT_RUN；不得预填
证据位置：存在的运行目录
限制：尚未覆盖的情况
后续：一个明确的依赖任务或阻塞项
```

## 2026-10-09 首次环境准备交接（历史记录）

用户授权范围：在 CODE 新建项目并准备环境。原始任务定义保留，后续产品实施不自动推进。

| 任务 | 状态 | 本轮结果与证据 |
|---|---|---|
| T-001 | DONE | 固定上游提交、9 个指定 blob 核对、保留 Git 历史和 LICENSE；baseline-checks.json |
| T-002 | IN_PROGRESS | 四模块构建入口、锁文件、工具链和配置差异已整理；全文复核发现 SPEC §15.1 要求的 HTTP/MCP“已有 / 修改 / 新增”接口映射尚未补齐 |
| T-003 | DONE | 实际构建/类型检查、101 合约测试与前端 lint 通过；原始失败和最终日志均保留 |
| T-004 | DONE | Node/npm/Foundry/solc/依赖commits/Python/Kubo/Wrangler 已固定；准备回环本地基础设施 |
| T-005—T-026 / X-001—X-005 | NOT_STARTED | 未开展部署、钱包、业务适配或后续功能 |

证据目录：`evidence/m0-20261009-environment/`（目标仓库根目录相对路径）。

本次使用新 Git 工作树和 npm ci；未开展空白 VM / Windows 复现，完整 AC-01 及其余产品 AC 保持 NOT_RUN。前端有 4 个 lint warning、Privy 无配置时的 hook warning、Google 字体网络依赖；依赖审计告警待后续处理。构建兼容 7 个前端文件，核心合约及测试源码未改。

后续依赖任务：先完成 T-002 的接口差异映射，并将已有构建日志按 AC-01 定义归档到验收记录；再从 T-005 自己的 Anvil token / Escrow 部署开始，不直接启动作者部署/钱包脚本。

### 2026-10-09 全文复核修正（收尾前历史记录）

原始规格 `docs/spec-bundle/AgentBounty_SPEC_v1.0.md` 共 1337 行，已通读并与当前实现、状态记录和推进建议对照。`docs/SPEC.md` 与原文逐字节相同；原始包各项 SHA256 校验仍通过。

本次将 T-002 从 DONE 修正为 IN_PROGRESS，是补记规格收尾缺口，未撤销已运行的构建和 101 项上游合约测试结果。T-003 的 DONE 仅表示该行定义的上游构建/类型检查/已有测试已执行，不能解释为完整产品验收通过。当前 AC-01 在验收表中仍为 NOT_RUN，需要根据已存的真实命令与日志明确其证据范围，不能把空白 VM 或跨平台复现擅自增加为规格未要求的前置条件。

M0 的构建与依赖基础已通过；完整 M0 收尾尚未完成。M1—M4 顺序来自 SPEC §22，保持不变。M2 必须覆盖统一部署清单/ABI、StorageAdapter、RPC Indexer、Relay、浏览器 injected wallet、MCP 和恢复材料，不能概括后遗漏成仅接通网页。

## 2026-10-09 M0 收尾交接（历史状态）

用户授权范围：完成 M0 收尾。需求依据为 SPEC §2、§15.1—15.4、§19.2 AC-01、§22、§26；本轮没有实施 M1—M4 的业务能力。

| 任务 | 当前状态 | 实际交付与证据 |
|---|---|---|
| T-001 | DONE | 固定 Souq commit、保留历史及 LICENSE；9 个指定 blob 再核对一致，核心合约、原测试和 npm 锁文件未改 |
| T-002 | DONE | `docs/INTERFACE_MAP.md` 补齐 14 个目标 HTTP 接口、22 个已有 MCP 工具（含全部 13 个必需工具）、直接 CLI 的已有/修改/新增映射；结构化清单归档 |
| T-003 | DONE | 原始构建、类型检查、lint、101 项合约测试及失败日志完整保留；按 AC-01 原文正式归档 PASS，哈希复核通过 |
| T-004 | DONE | 固定工具链、镜像和依赖复查 doctor PASS；停止入口改为项目 Compose stop，`make down` 保留为兼容别名 |
| T-005—T-026 / X-001—X-005 | NOT_STARTED | 未开展本地合约部署、钱包、Agent、Evaluator 或后续产品适配 |

改动文件：`Makefile`、`README.md`、`docs/TASKS.md`、`docs/UPSTREAM_DIFF.md`、`docs/ACCEPTANCE_STATUS.json`，新增 `docs/INTERFACE_MAP.md`、`docs/M0_CLOSEOUT.md` 与 `evidence/m0-20261009-closure/`。原 SPEC、原始包、历史日志和业务源码不改。

真实构建命令及结果：此前 `make bootstrap`、`make typecheck lint test build` 均 exit 0；`make relay-bundle`、`make doctor` 通过。原始命令 metadata、退出码和日志在 `evidence/m0-20261009-environment/`，由本次 `SOURCE_SHA256SUMS` 绑定，未重复运行已通过的耗时构建。

本次验证：`make doctor`、`make down`（实际为 Compose stop）、`./scripts/with-env.sh python evidence/m0-20261009-closure/verify-closure.py`。原始规格校验、版本/日志哈希、源码与注册清单、验收状态和停止入口一致性均 PASS，实际输出和退出码在 `evidence/m0-20261009-closure/`。

验收状态：AC-01 **PASS**，AC-02—AC-40 **NOT_RUN**。M0 构建闸门已通过；HTTP/MCP 的本地修改和新增接口仅完成映射，尚未实施，不将静态盘点计为业务验收。

限制：只验证此 Linux x86_64 开发机中的新仓库和依赖恢复，未做空白 VM/Windows 复现；字体网络依赖、4 个 lint warning、Privy hook warning 与已有依赖审计告警保留。完整运行限制和来源见 `docs/M0_CLOSEOUT.md`。

后续依赖任务：T-005——仅在自己的 Anvil 31337 中部署 Mock BOUNTY 和 Escrow，再推进角色钱包及三角色链上闭环。

## 2026-10-10 M1 演示交接（历史状态）

用户本轮要求“推进”，并明确“就是个演示系统，不用做得太完整”。范围记录在 `docs/adr/0001-course-local-demo.md`；本轮交付最小真实链上演示，完整 P0 与生产化能力不作为本轮完成条件。

| 任务 | 当前状态 | 实际交付 |
|---|---|---|
| T-001—T-004 | DONE | 保留 M0 构建与环境证据 |
| T-005 | DONE | 自己的 6 位 Mock BOUNTY、Escrow，编译 ABI 与真实部署清单；仅本项目 Anvil 31337 |
| T-006 | DONE | 500/500 BP、独立 Treasury；开始任务前核对并冻结本次新实例 owner，成功回执与 owner 为零证据 |
| T-007 | DONE | plugin 新增本地 EOA adapter / CLI、回执检查、配置和写入白名单；5 组真实部署上的负向测试通过 |
| T-008 | DONE | 三角色独立 CLI 创建、设置预算、approve、fund、submit、complete；真实 100 BOUNTY → 90/5/5，成功 calldata 绑定合成报告 |
| T-009 | DONE | 拒绝及任意地址触发到期退款、越权、重复、预算、舍入与上游迟到行为回归；非法 jobId 不返回默认 Open |
| T-010—T-026 / X-001—X-005 | NOT_STARTED | 本轮未实施后续应用、真实 Agent、独立验收或完整产品验收 |

实际运行：`make local-build`、`make test-e2e`（包括部署、初始化、5 组钱包检查与三种资金分支）、固定工具链的完整 Foundry 套件（120 项 PASS，原 101 + 新 19）。原核心合约、原测试与锁文件保持上游 / M0 一致。证据在 `evidence/m1-20261010-chain/`；命令、退出码、部署、余额与限制见 `docs/M1_DEMO.md`。

边界：合成任务 / 交付 / 报告、没有模型或 Python 验收执行、工件本地保存而非上传 IPFS；没有完整 pending 恢复与多进程 nonce 锁。Web 与默认上游 MCP 仍未适配，不能作为本轮本地产品入口。下一步只按演示需要接入中文页面和最小受控任务 / Agent，不展开完整平台工程。

## 2026-10-10 scripted 中文工作台交接（历史状态）

延续用户的演示范围，依据 [ADR-0002](adr/0002-scripted-python-demo.md) 接入两个受控 Python 模板、Kubo 工件、独立容器验收与中文只读工作台。用户确认模型暂缓，后续接本机 agy；本轮所有运行均为 `mode=scripted`、`modelCalls=0`。以上 M1 交接保留为该轮历史，不将当前演示子集计为完整 M2、M3 或 P0 完成。

| 任务 | 当前状态 | 已交付范围与剩余工作 |
|---|---|---|
| T-001—T-009 | DONE | M0 / M1 的部署、三角色 CLI、资金与权限证据保留；核心合约、原测试和依赖锁文件未改 |
| T-010 | IN_PROGRESS | 演示使用部署清单、编译 ABI 和可校验 Task / Delivery / Verification / Run 数据；完整跨模块统一契约仍未完成 |
| T-011 | IN_PROGRESS | 小于 256 KiB 的工件真实上传、取回、CID / 内容 hash 校验，保存原始副本与恢复票据；完整恢复流程未验收 |
| T-014—T-015 | IN_PROGRESS | `/local` 展示真实链上状态、余额、代码差异、报告与 calldata 绑定；Web 只读，浏览器钱包写入流程未实现 |
| T-016 | DONE | 两个冻结模板均具备错误 / 正确实现、公开与私有案例、policy、版本与内容哈希，并实际执行验证 |
| T-017 | DONE | 新容器、无网络、非 root、只读文件、无宿主密钥或 Docker socket；超时和输出上限实际测试。RAM / pids 配置经容器实查，压力测试仍为 NOT_RUN |
| T-018—T-019 | IN_PROGRESS | scripted Provider 与独立 Evaluator 进程可真实执行容器测试、判定及结算；live 模型和完整 Agent 工具循环未做 |
| T-020—T-021 | IN_PROGRESS | 三场景提交 / 报告 / 结算与中文轨迹、日志、差异和恢复票据已接通；pending 恢复及完整运行管理未做 |
| T-012—T-013、T-022—T-026 / X-001—X-005 | NOT_STARTED | Relay / RPC Indexer、完整验收与恢复、连续十次稳定性及 P1 尚未开展 |

三次真实运行分别为 job 4 稳定去重成功、job 5 区间合并成功、job 6 已知错误交付拒绝；每次包含 6 笔已确认交易和 6 个工件引用，共 18 笔交易、18 个引用（重复内容可共用 CID）。两个成功任务各以 100 BOUNTY 分账 90 / 5 / 5；失败任务的独立验收为 2 / 6 通过、4 / 6 失败，真实 reject 将 100 BOUNTY 全额退 Client。恢复票据按环境与 job 保存，所有工件都经 Kubo 取回核验。

实际证据位于 `evidence/m2-20261010-demo/`：

| 实际验证 | 结果与证据 |
|---|---|
| 固定工具链 plugin 编译、前端类型 / lint / build | PASS；`plugin-build-final.json` / `.log`、`frontend-checks.json`、`frontend-build.json` / `.log`，保留原 4 个 lint warning |
| `make test-scripted` | 最终 exit 0，Storage 9 项 PASS / 0 skip，三场景与独立证据复核 PASS；`scripted-e2e-final.json` / `.log`、`runs/*/evidence.json` |
| 实际容器执行器复跑 | 11 项 PASS / 0 skip；`executor-entry-final.json` / `.log`，包括网络 / 挂载 / 配置实查、stdout 伪造、超时、输出上限与基础设施错误分类 |
| 浏览器和只读 API | 19 项 PASS，1366×768 与 1920×1080 真实场景截图；`browser-checks.json` 与 `screenshots/`，钱包拒绝 / 错网络 / 恶意文本 / HTTP 故障负向项明确标为客户端测试 fixture |
| 基线 / 已知开发密钥扫描及停止 | `delivery-check-2026-10-10T13-31-43-201Z.json` 记录基线一致及指定扫描无匹配；`make stop` exit 0，`final-stop.json` / `.log`，保留链与 Kubo 数据卷 |

历史失败和验证范围保留：首次 `scripted-e2e.log` 在 Storage fixture 缺失新增余额区块字段时失败，尚未进入新 Python / 链上场景；修正后 `scripted-e2e-final.log` 中的 Python 测试当时仍有 6 项 Docker skip。随后 Makefile 显式设置 `RUN_EXECUTOR_DOCKER_TESTS=1`，按 `executor-entry-final.json` 中实际命令单独复跑，11 项全部 PASS / 0 skip，没有改写前述日志。首次 TypeScript、执行器与浏览器失败日志也均保留；`frontend-checks.json` 中尚未运行的历史 build / browser 行，由后续独立文件记录实际结果。

限制：执行日志复核绑定的是本地可信驱动器记录、候选字节及冻结规则，不是 CPU 执行的密码学证明；JSON 二次哈希比较覆盖当前两个整数数组模板。上游静态路由的 Privy 构建 warning、Google 字体构建网络依赖与既有依赖告警仍在。无 live 模型、pending 恢复、RPC Indexer、Relay / MCP 本地适配或连续十次稳定性；未运行的完整验收项继续保持 NOT_RUN。下一步按演示需要接本机 agy，保留 scripted 备用路径。

## 2026-10-10 真实本机 agy CLI 接入（本轮演示子集完成）

用户本轮要求的真实 CLI 演示子集已完成；完整平台与课设报告不作为本轮实施前置条件。复用现有三角色、受控 Python 模板、Kubo、独立 Evaluator 和资金语义，保留原 scripted 备用路径；具体命令、实测与限制见 [LIVE_DEMO.md](LIVE_DEMO.md)。完整 M3 / P0 仍未完成。

| 任务 / 范围 | 当前状态 | 已知结果与未运行项 |
|---|---|---|
| T-018 live 演示子集 | 子集完成，完整任务 IN_PROGRESS | 两个模板各一轮真实 agy 生成成功，原始请求/响应、usage、候选和公开测试已保存；完整原规格工具面仍不概括为完成 |
| T-019—T-021 live 集成子集 | 子集完成，完整任务 IN_PROGRESS | job 7 / 8 各公开 4/4、独立私有 6/6 通过；各六笔交易、90/5/5 分账，经独立 RPC/Kubo 复核；25 项浏览器检查通过 |
| 命令和证据入口 | 本轮子集完成 | `MODE=live`、`test-live`、`verify-live` 与独立 m3 目录已接入；首次 test-live 最后 verifier 参数失败、整体 exit 2 保留；修复后 `make verify-live` PASS，不重复模型或交易 |
| AC-21 真实 Agent 成功 | PASS | 两个完整真实任务、实际候选来源与独立复核齐备；验收表现为 27 PASS / 0 FAIL / 13 NOT_RUN |
| 完整 M3 / M4 / P0 与 P1 | 保持原状态 | 不将单次 CLI 或演示子集概括为原规格全部完成 |

真实 CLI 探测记录在 `evidence/m3-20261010-agy/cli-probe/` 与 `cli-probe-stream/`。公开帮助显示 plan / sandbox 不能禁止全部工具；实际任务响应没有工具 step，未返回模型身份时 `reportedModel=null`，请求标签与实际身份分开。内部 CLI 原日志已保存到 gitignored `.runtime/agy-probe-private/` 且权限 0600，当前适配器的 raw stderr 私下保存到 `.runtime/agy-diagnostics/`；公开记录只含脱敏副本或状态/计数。未读取、复制或修改宿主认证、token、MCP 凭据，不升级 CLI 或修改全局工具配置，不覆盖历史日志。

最终证据在 `evidence/m3-20261010-agy/`：`plugin-build-final` PASS，`adapter-tests-final` 24 PASS / 0 skip，最终前端类型/lint/生产 build PASS，`live-verify-final` PASS，`browser-live-final` 25 PASS / 0 console error，六张真实截图；`delivery-scan-final` 七个冻结基线与指定已知开发密钥扫描 PASS。真实任务 run 为 `c20d5816-fef4-46e1-9547-aedf44c6604b`（job 7）和 `d9bf0c2d-71d6-4b88-89db-005cca987d87`（job 8），各 CLI 生成一次，共十二笔交易/十二个工件引用。`historical-and-live-verify` 复核 scripted jobs 4 / 5 / 6 / 9 与 live jobs 7 / 8 全部通过。

scripted 退款回归新建 job 9、run `d0830c6e-f2ab-4441-ab73-c258757eff93`，独立验收失败并真实全额退回 100 BOUNTY；原件保存在既有 m2 runs 根目录，不混入 live 统计。首次入口 `live-e2e-first` exit 2、首次浏览器筛选失败及 plugin 初次 TypeScript 失败日志均保留；本轮各次前端类型检查均 PASS。修复后独立分步验证，没有为修复末尾入口重发模型或已确认交易。Web 最终 Ctrl+C exit 130，`final-stop` 的 `make stop` exit 0，保留链、Kubo 卷、恢复材料及全部历史证据，源码与公开证据按 SOURCE/EVIDENCE 哈希清单归档。完整 Relay/Indexer/MCP、pending 恢复、连续十次稳定性、平台退出及重置/导出仍未完成，本轮不启动完整课设报告或其它未授权范围。

## 2026-10-11 M4 完整轻量本地原型（最终收尾）

用户随后明确要求补齐待实现功能并实测，同时限定“完整原型即可，不用太复杂”。本轮按 [ADR-0004](adr/0004-complete-local-prototype.md) 完成本地 Node Relay、RPC 索引、角色 MCP、浏览器钱包创建资助、独立执行验收、原任务恢复及证据导出；使用项目内文件原子保存状态，不引入 SQL、云平台或生产账户体系。核心合约、状态、权限和资金规则保持上游语义。上文各阶段状态是历史快照；下表为最新状态，DONE 指本轮授权的本地原型交付范围，原规格的未完成验收另列。

| 任务 | 当前状态 | M4 已交付范围与边界 |
| --- | --- | --- |
| T-001—T-009 | DONE | 保留 M0/M1 部署与角色证据；本轮完整合约测试复跑 120 项通过，冻结上游基线核对通过 |
| T-010—T-011 | DONE | 公共部署清单、编译 ABI 与工件 Schema 共用；实际 Kubo 上传取回校验，离线后按原工件恢复验收 |
| T-012—T-013 | DONE | ADR-0004 以 Node 本地协调服务承接原型 Relay 职责；RPC 规范日志去重、checkpoint、回退重建和游标续读已实测。未声称新增了 Wrangler/Durable Objects 生产业务实现；完整跨环境重置仍见 AC-34 |
| T-014—T-016 | DONE | 浏览器真实 create/budget/approve/fund、任务详情、报告与证据下载；两个冻结模板保持，CID 与内容哈希分别核对 |
| T-017 | IN_PROGRESS | 原型 Docker 隔离与 RAM/pids/tmpfs 压力已验证；原规格完整路径/测试篡改与密钥泄漏验收 AC-23/26 尚未运行，历史演示 DONE 不等于这些完整验收完成 |
| T-018—T-021 | DONE | 受控 scripted/live Provider、独立 Evaluator、按角色 MCP、市场/目录/运行页、取消与原 run 恢复完成；生成失败保持原候选/attempt 档案，取消只停止计算，不自动退款 |
| T-022 | IN_PROGRESS | 原规格验收表为 37 PASS / 0 FAIL / 3 NOT_RUN；不得概括为全部验收完成 |
| T-023 | DONE | Web/Relay 真实退出后，独立 CLI 仍以 RPC/Kubo 完成原已提交任务 |
| T-024—T-026 | IN_PROGRESS | 原型负向控制、六交易恢复、证据导出、十次 scripted 与复现文档已交付；AC-23/26/34 及完整 P0 完成定义仍有缺口，没有执行删卷或完整新环境 reset |
| X-001—X-005 | NOT_STARTED | P1 开放竞价、注册表、加密、公网等扩展不在本轮轻量原型范围 |

最终入口为 [`final-summary.json`](../evidence/m4-20261011-prototype/final-summary.json)，启动与检查命令见 [PROTOTYPE.md](PROTOTYPE.md)。下表的路径均相对 `evidence/m4-20261011-prototype/`；不同检查入口可能覆盖同一行为，不相加为独立业务任务数。

| 实际验证 | 最终结果 | 证据路径 |
| --- | --- | --- |
| 模块与控制单测、adapter/wallet、UI 控制 | 分别 34、29、7 项 PASS | `commands/modules-controls-final-102911116921.json`、`commands/adapter-wallet-controls-102636375572.json`、`commands/frontend-control-state-102224814493.json` |
| 合约与实际 Docker 执行器 | 120、11 项 PASS；Docker 0 skip | `contracts-test.log`、`executor-test.log` |
| HTTP 功能、运行控制 | 14、10 项 PASS | `http-controls-final/summary.json`、`runtime-control-concurrent-final/control-summary.json` |
| RPC 索引与资源压力 | 4 项实际索引检查、3 项 RAM/pids/tmpfs 压力 PASS | `indexer/summary.json`、`pressure/summary.json` |
| 六个广播中断点恢复 | create/budget/approve/fund/submit/complete 共 6 项 PASS；真实 SIGKILL 后核对原 hash/nonce | `recovery-final/recovery-summary.json` |
| 连续 scripted 与真实 CLI | scripted jobs20—29：10/10；live jobs30—49：19/20，成功率 95% | `scripted-repetitions/summary.json`、`live-repetitions/summary.json` |
| 浏览器实际闭环 | 10 项 PASS；沿用原 job19 恢复，不重新创建替代任务 | `browser/2026-10-11T09-39-30-439Z/browser-report.json` |
| 工件离线恢复、平台退出 | 原候选恢复与独立 CLI 结算 PASS | `storage-recovery-final/summary.json`、`platform-exit/2026-10-11T10-08-17-128Z/summary.json` |
| 交错任务资金、重复通知与拒绝退款 | jobs52/53 按本任务 Transfer 归因；job54 重复通知不启动验收，原 run 一次私验后全退 100；伪造 job36 完成消息不改变 Funded | `fund-attribution/summary.json`、`relay-refund-2026-10-11T10-21-46-357Z/summary.json` |
| 最终 HTTP 响应样本 | 800/800 成功、0 错误，另 40 次预热；8 组中 7 组 P95 小于 1 秒，运行查询 5 并发 P95=1078.089740 ms，目标未全部达到 | `performance-final/summary.json`；前轮 `performance/summary.json` 另存，不合并择优 |
| 构建与交付核对 | plugin build、前端 type/lint/build exit 0；基线与指定已知开发密钥扫描通过 | `commands/plugin-build-final-controls-102558650672.json`、`commands/frontend-typecheck-final-101412421497.json`、`commands/frontend-lint-controls-102223658518.json`、`commands/frontend-build-final-controls-101946869624.json`、`delivery-check-2026-10-11T10-33-21-190Z.json` |

live 失败样本 job36 / run `819a7ac7-6d03-4d7c-9f40-1c227ba34715` 因实际 CLI 90 秒 watchdog 超时而未得到有效候选，保留原 FAIL、`usage=null`、链上 Funded 和 100 BOUNTY 托管，未结算。该样本不得为本批统计再恢复、重新生成或用新任务替换。`modelCalls` 是 CLI 生成次数；没有返回的模型身份、底层请求数与费用不补造。job54 首次检查遇到暂未取得回执而 FAIL，原件 `relay-refund-2026-10-11T10-18-29-634Z/summary.json` 保留，续检确认原交易后完成同一任务。

完整原规格仍保留 AC-23（全面测试篡改/越界负向验收）、AC-26（完整角色及模型密钥泄漏验收）、AC-34（新环境 reset 后旧缓存/nonce/run/恢复材料隔离）为 NOT_RUN。当前路径限制、容器环境、已知开发密钥扫描和真实索引回退是各自已运行的检查，不能代替上述完整验收。以 [ACCEPTANCE_STATUS.json](ACCEPTANCE_STATUS.json) 为逐项状态来源；完整轻量原型完成不等于生产完成或原 SPEC 全部通过。

本任务 Web/Relay 已分别退出，监听停止记录见 `application-stop.json`；`commands/final-stop-103406321855.json` 记录 `make stop` exit 0，只停止 Anvil/Kubo。未删容器数据卷、备份、认证或历史证据；部署清单、job36 未结算余额与恢复材料继续保留。
