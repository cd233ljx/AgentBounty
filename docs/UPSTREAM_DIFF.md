# 上游基线与环境差异

当前范围（2026-10-22）：按用户确认的本地课设原型完成仓库交付。已有本地 Relay、RPC 索引、角色 MCP、浏览器创建资助与持久恢复，并增加自定义题目、交互式工作区、Provider 钱包提交、常驻自动验收和精简中文界面。协调服务采用 Node 与项目内文件，无需云端服务或 SQL；取舍记录在 ADR-0004 / ADR-0005。当前操作见 [INTERACTIVE_DEMO.md](INTERACTIVE_DEMO.md)，本次复核见 [`repository-sync-20261022`](../evidence/repository-sync-20261022/summary.json)，课程设计论文见 [`thesis/course-design`](thesis/course-design/README.md)。下文保留各阶段范围和首次失败；原完整 SPEC 的未运行项仍在验收表中明列。

- 来源：`https://github.com/s0nderlabs/souq.git`
- 固定提交：`6bf174a1fc45564ddc39551cb9225dd8abba0b81`
- 环境基线分支：`setup/course-local`；M0 收尾分支：`codex/m0-closure`；上游远端命名为 `upstream`。
- 原始 SPEC 包：`docs/spec-bundle/`，SHA256SUMS 已逐项通过。
- 指定源码 blob：`evidence/m0-20261009-environment/baseline-checks.json` 已通过。
- 原始 README / AGENTS 保存在 `docs/upstream/`；Apache-2.0 LICENSE 保留。

以下模块表和紧随其后的检查结果记录 M0 环境阶段，当前业务实现以本文末尾 M4 节为准。

| 模块 | 上游入口 | 环境处理 | 本地业务限制 |
|---|---|---|---|
| contracts | Foundry / solc 0.8.28 / Cancun / via-IR | 恢复缺失 lib，锁定依赖提交；项目内 Foundry 与 solc | 不执行上游 Sepolia 部署脚本 |
| plugin | package-lock.json / npm run build | Node 22.23.2，npm 10.9.8，npm ci | 本地 EOA / Kubo Storage 已增加；默认上游 MCP 尚未适配，不启动或注册全局 MCP |
| relay | package-lock.json / npm run typecheck / Wrangler | 同一 Node/npm；独立本地 Wrangler 配置 | x402、faucet、作者云 API 等尚待 M2 适配 |
| frontend | package-lock.json / Next 16.2.1 | 同一 Node/npm；检查 TypeScript、生产构建及 lint | `/local` 只读接入本地部署 / RPC；浏览器钱包写入与 Relay 适配未实现 |

## 实际结果

| 检查 | 结果 | 证据（位于 evidence/m0-20261009-environment/） |
|---|---|---|
| 原始包 SHA256 / 指定源码 blob | PASS | baseline-checks.json；原始包 SHA256SUMS |
| 核心合约编译 | PASS，64 个文件 | contracts-build.log |
| 上游合约测试 | PASS，2 套共 101 项 | contracts-test.log |
| plugin build | PASS | application-plugin-build.log |
| relay typecheck | PASS | application-relay-typecheck.log |
| frontend TypeScript / build / lint | PASS，lint 保留 4 warning | application-frontend-*-final.log / application-frontend-build.log |
| Wrangler 本地配置打包 dry-run | PASS | relay-bundle.log |
| Anvil chain ID / Kubo 内容往返 | PASS | infrastructure-smoke.log |
| Python 受限容器执行 | PASS | python-sandbox-smoke.log |
| 环境 doctor | PASS | doctor.log |

首次 npm ci 因网络 EIDLETIMEOUT 失败，后续限并发/超时重试安装通过；锁文件字节保持不变。首次前端 lint 与缺 Privy 的构建失败均保留原始日志，未删除失败测试、伪造 app ID 或关闭 lint 规则。

## 前端最小构建兼容

修改 7 个前端文件：`providers/index.tsx` 在无 Privy app ID 时只挂标准 Wagmi/Query；`components/nav.tsx` 禁用登录并提示；`app/create/page.tsx` 与 `app/faucet/page.tsx` 明示配置缺失；`app/skill.md/route.ts` 延迟远端读取到真实请求；`components/agent-picker.tsx` 和 `hooks/use-relay.ts` 修复 hooks lint 错误。完整 diff 为 `application-compatibility.patch`，理由和复核记录为 `application-summary.md`。

这些是构建兼容，不代表本地钱包、业务链配置或去作者云依赖已完成。上游 useWallets 未挂 Privy provider 的 warning、4 个 lint warning 和 Google 字体的构建网络依赖仍如实保留。

## 依赖恢复差异

上游忽略 `contracts/lib`，没有 .gitmodules / Foundry 依赖 lock。此次选用兼容稳定 tag forge-std v1.9.7 和 OpenZeppelin v5.3.0 并固定实际 commit；这是本课设的依赖选择，不能声称是原作者准确版本。Foundry、solc 下载与可执行文件 SHA256 已核对；核心合约、测试、Foundry 配置、部署脚本不改动。

安全扫描为 frontend 70（critical 1 / high 27）、plugin 21（critical 1 / high 11）、relay 11（high 5）项告警。原始报告已保留，尚未完成可达性验证或升级；npm audit 的 exit 1 是取得有告警的报告。后续安全升级独立记录，不篡改此轮基线。

首次环境准备时 40 个 AC 均保持 NOT_RUN。本次 M0 收尾依据 SPEC §19.2 将已有真实构建证据正式归档为 AC-01 PASS，其余 39 项保持 NOT_RUN；基础设施探针仍单列，不计为后续业务验收。

## 工具及基础设施

宿主默认 Node / Python 不改动。项目 wrapper 选择固定 Node 22；Foundry 与 solc 放在 `.tools/`。执行器使用 Python 3.11 镜像，Anvil/Kubo 使用固定 digest 的 Compose。它们只绑定宿主 127.0.0.1，不注册开机服务。Kubo gateway 使用 18081，避开本机已占用的 8080；离线模式无公共 IPFS 引导。

## 来源及文档

安装说明核对过 [Foundry 官方发布](https://github.com/foundry-rs/foundry/releases/tag/v1.8.5) 与 [Kubo 官方 Docker 文档](https://docs.ipfs.tech/install/run-ipfs-inside-docker/)。工具精确版本、依赖提交和镜像 digest 已写入根目录 `versions.json`，应用 / 合约安装结果由独立证据文件记录。

统一 `make bootstrap` 与 `make typecheck lint test build` 全部实际运行 exit 0；最终 doctor / Relay dry-run 通过，基础设施停启后原 CID 内容可取回。服务在交接前已停止，数据保留。汇总为 `evidence/m0-20261009-environment/environment-summary.json`。

## 2026-10-09 原始 SPEC 全文对照复核（收尾前历史记录）

核对对象：`docs/spec-bundle/AgentBounty_SPEC_v1.0.md` 全部 1337 行，以及当前任务状态、构建证据和相对 Souq 固定提交的代码差异。原文 SHA256 为 `8d2723d872e27806de93e960e1859c6607aa81a95f4e7a89b431e8aa50c00408`；与 `docs/SPEC.md` 逐字节相同，原始包校验项全部通过。

### 方向和顺序

| 原规格要求 | 核对结果 |
|---|---|
| §2.3 / §7.1：Souq Fork + course-local，保留四模块与核心合约 | Git 历史、固定源码和四模块保留；核心合约及测试源码未改。符合当前环境准备范围 |
| §1.2 / §5.2：受控 Python 函数修复，至少两个模板 | 上次建议的去重/区间合并与规格一致；实际模板和 Agent 尚未实现 |
| §12：独立确定性验收，容器外比较输入输出 | 属于 P0 必做；不能降为相信 Provider 的 pytest 日志，尚未实现 |
| §22：先 M1 链上闭环，后 M2/M3/M4 | 上次阶段顺序与原文一致；应先补齐本节记录的 M0 收尾 |
| §16 / §21：复用 Souq 页面，中文工作台、真实日志/diff/报告/余额与异常演示 | 属于完整交付目标；上次建议没有新增前端重写或假业务要求，现有 7 文件修改只解决构建兼容 |
| §4.2：报价、ERC-8004、加密、Sepolia、第二前端为 P1 | 仍为 P0 完成后的可选增强；用户要求更好的演示效果不自动改变本规格范围 |

### 已确认的表述和交接缺口

1. **M0 状态写得过满。** §15.1 明确要求 M0 建立 HTTP/MCP 接口“已有 / 修改 / 新增”映射；当前差异表只有模块级说明，没有逐接口映射。本次将 T-002 改为 IN_PROGRESS。AC-01 虽有本机新仓库依赖恢复及真实构建日志，验收表仍为 NOT_RUN，需按 §19.2 定义明确归档。规格没有要求先完成空白 VM 或跨平台验收，不增加该前置条件。
2. **M2 概括过简。** 完整要求包括统一部署清单与编译 ABI、数据 Schema、Kubo StorageAdapter、内容与 CID 承诺校验、RPC 日志索引与重建、Relay 适配、浏览器钱包、MCP 与独立恢复材料。不能把“接通网页”当作全部完成条件。
3. **Privy 临时构建兼容不是本地钱包实现。** §6.3 最终要求使用 injected wallet；当前仍保留上游 Privy/Sepolia 配置，仅在无 app ID 时允许构建。这符合 M0 可构建性调查，但尚未满足 FR-02 或本地业务适配。
4. **基础设施检查不是应用验收。** doctor 的 PASS 只覆盖工具/依赖；Kubo 往返日志中的 SHA256 只核对合成检查文件，不代表 §9.2 规定的 `contentHash=keccak256(原始字节)` / `cidCommitment=keccak256(UTF8(cid))` 已实现；Python 容器探针不代表 §12 的独立验收器或 §17 的完整执行约束已交付。

### 后续必须保留的 P0 要求

| 原文 | 必须覆盖的实现与验证 |
|---|---|
| §7—8 | 唯一部署清单、自动生成 ABI、BOUNTY 6 位精度、独立 Treasury、业务开始前 owner 为零、真实六态与原始到期边界 |
| §9—10 | 三种内容标识分离、Task/Delivery/Verification/Run/Settlement/Recovery 数据契约、工件副本和恢复校验 |
| §11—12 | 白名单工具循环、最多三轮、两个模板 live 记录、显式 scripted 模式、冻结 policy、容器外可信判定、基础设施故障不自动 reject |
| §13—15 | 三角色与 Treasury 隔离、受限交易器、主网阻断、pending 恢复、nonce/通知去重、RPC 事实投影、必需 MCP 工具与直接 CLI |
| §16—17 | 三栏任务工作台、链上/链下状态分开、钱包/RPC/工件/模型异常、只显示真实数据、不可信内容处理和受控执行环境 |
| §19—20 / §24—27 | 40 项 AC 真实证据、scripted 连续 10 次、恢复与平台退出、作用域重置、证据核验/导出、来源贡献和演示材料 |

本次仅复核和修正文档，未启动 M1 交易、模型或候选代码执行，未改变原始规格、源代码、原始日志或验收通过数。

## 2026-10-09 M0 收尾（历史状态）

SPEC §15.1 的逐接口映射已补齐：[INTERFACE_MAP.md](INTERFACE_MAP.md) 与 `evidence/m0-20261009-closure/` 内的 HTTP/MCP 结构化源码盘点。HTTP 14 个目标中 7 个路径已有但需修改、7 个新增；上游 22 个 MCP 工具中 13 个必需工具全部已有，保留原名适配。直接 CLI 尚不存在，明确归 T-007/T-023。接口现状、认证和外部依赖、计划改动与后续任务均单列；业务适配仍未实施。

AC-01 按原规格归档为 PASS，保留首次依赖安装、Privy 构建及 lint 的真实失败记录。原始构建源码归档提交为 `b3d7bee9c431281c6d334bca1373a66e8fb426a8`；本次核对核心合约、测试、锁文件与日志哈希，未改变其已验证内容。AC-02—AC-40 仍为 NOT_RUN。空白 VM/跨平台复现尚未运行，但不是规格列出的 AC-01 前置门槛。

停止入口遵守当前 AGENTS.md：新增 `make stop`，`make down` 兼容别名执行项目 Compose stop，保留容器、网络和数据。首次环境准备中的 Compose down、持久化重启日志及 `environment-summary.json` 保持原样，属于历史快照；当前验收与停止行为以 [M0_CLOSEOUT.md](M0_CLOSEOUT.md) 和新收尾证据为准。

本次只修改文档、验收记录与停止入口，没有部署或修改核心合约、协议、角色、资金语义，没有运行作者钱包/API/部署脚本。T-001—T-004 均 DONE，M0 闸门通过，后续从 T-005 开始。

## 2026-10-10 M1 链上演示（历史状态）

先写 ADR-0001 记录用户的演示范围，保留 Souq 核心 Escrow、单 evaluator、六态、手续费舍入与 CID 承诺语义。仅新增 `contracts/src/MockBounty.sol`（6 位、公开 mint、无价值测试币）与 `contracts/test/CourseLocal.t.sol`。自己的部署使用第五个 Anvil 开发地址，四个业务地址不同，500/500 BP，在业务前核对并冻结本次新实例 owner。

`plugin/src/local/` 新增 EOA、受限 CLI、部署与合成链上演示，不改默认上游 MCP / WDK。复用已锁定的 viem / zod，没有改依赖锁文件。部署清单 `deployments/course-local.json` 及 `packages/shared/abi/` 来自实际部署和编译产物；包含 genesis、部署块 hash、运行代码 hash 与 ABI hash，写前核对网络 / 代码 / 配置。approve 与 fund 分开；应用层阻止迟到 fund / submit，合约层原始允许行为在回归中保留。

Anvil Compose 新增 `--preserve-historical-states`，用于重启后仍能复核历史余额；宿主端口仍只发布到 127.0.0.1，停止仍为 Compose stop，不删数据。新增真实 Makefile 部署、初始化、演示和链上端到端入口；不运行作者部署脚本、云 API 或钱包。

完整 Foundry 120 项通过，钱包负向检查 5 组通过，Anvil 的成功、拒绝、到期演示全部通过。记录真实回执 / calldata / 状态 / 余额，越权等失败使用明确标识的 RPC 合约模拟，没有伪造失败交易回执。合成报告按原始字节计算 CIDv1/raw/sha2-256 并与 Kubo only-hash 比对；没有上传 / pin，没有真实模型或独立验收执行。首次 TypeScript 构建失败与证据复核失败保留，修复后的结果独立记录。完整 AC 状态和当前已知限制见验收表及 M1 交接。

## 2026-10-10 scripted Python 与中文工作台（历史阶段）

[ADR-0002](adr/0002-scripted-python-demo.md) 延续演示范围：复用 M1 的自有部署、冻结配置和本地 EOA / CLI，不改 Souq 核心合约、六态、角色、手续费或 CID 字符串承诺。`AgenticJobEscrow.sol`、`SigilGateHook.sol`、两份原测试与三份 package-lock 保持基线一致，真实核对见 `evidence/m2-20261010-demo/delivery-check-2026-10-10T13-31-43-201Z.json`。

| 改动位置 | 本轮适配与复用边界 |
|---|---|
| `plugin/src/local/` | 新增演示 Schema、Kubo Storage、scripted 编排、独立 Evaluator、只读 dashboard 与证据复核；复用已锁定的 viem / zod 和 M1 受限 CLI，不改默认上游 MCP / WDK |
| `fixtures/python-function-repair/` | 新增稳定去重和区间合并两个冻结模板，含初始错误、参考实现、公开 / 私有案例和 policy；scripted 直接应用预设修复，模型调用为零 |
| `services/executor/` | 新增容器外可信 JSON 判定器；逐案例新建固定镜像、无网络、非 root、只读候选容器，期望结果与签名器不进入容器；基础设施错误不自动 reject |
| `frontend/src/` | 复用现有 Next.js 工程新增 `/local`、固定只读 API 和中文工作台；本地根路径跳转，避开云登录 / Relay hooks；浏览器不签交易，写入仍由不同角色 CLI 进程完成 |
| `Makefile`、`scripts/`、`recovery/` | 增加演练 / 复核 / 本地 Web 入口、命令证据记录、真实浏览器检查及按环境 / job 保存的恢复票据；不新增作者服务或宿主工具链配置 |

工件小于 256 KiB，固定使用 Kubo CIDv1、sha2-256、raw leaves、256 KiB 分块、无额外目录和 pin；JSON 保存一次序列化的原始字节。上传后真实取回，独立校验 CID、`keccak256(bytes)` 内容哈希与 `keccak256(UTF8(cid))` 承诺，并保存原始副本。Evaluator 先确认链上 Submitted、角色和任务 / 交付承诺，再从 Kubo 取回交付并执行冻结案例；成功与拒绝报告均通过真实结算 calldata 绑定。

`make test-scripted` 的三个场景为 job 4 / 5 成功、job 6 拒绝，共 18 笔已确认交易、18 个工件引用。两个正确模板各收到真实 90 / 5 / 5 BOUNTY 分账；已知错误实现实际验收失败，100 BOUNTY 全额退款。所有记录与页面明确展示 `mode=scripted`、`modelCalls=0`。只读复核对照规范回执、交易输入、固定区块历史余额、归档 / Kubo 字节、候选 / policy / 镜像和独立执行日志；它绑定本地可信驱动器记录，不声称密码学证明 CPU 执行，二次 JSON 哈希覆盖当前整数数组模板。

真实证据在 `evidence/m2-20261010-demo/`：Storage 9 项 PASS / 0 skip；执行器最终独立复跑 11 项 PASS / 0 skip；浏览器 19 项 PASS，附 1366×768 与 1920×1080 的真实成功差异和拒绝报告截图。浏览器负向钱包、危险文本与 HTTP 故障使用明确标注的客户端 fixture，未伪造存储工件或链上交易。plugin 编译、前端 TypeScript / lint / 生产构建通过；初次失败及修复后的记录分开保存。

`scripted-e2e.log` 首次失败于 Storage 测试 fixture，未产生本轮新 job；`scripted-e2e-final.log` 成功时 Python 中仍有 6 个 Docker 测试 skip。随后将 Makefile 入口固定为 `RUN_EXECUTOR_DOCKER_TESTS=1`，按 `executor-entry-final.json` / `.log` 的实际命令单独复跑 11 项，全数通过，没有改写历史日志。容器 RAM / pids 限值已经 inspect 实查；RAM / pids 压力测试保持 NOT_RUN。

T-001—T-009 保持 DONE；T-016 / T-017 为 DONE；T-010 / 011 / 014 / 015 / 018 / 019 / 020 / 021 仅完成演示子集，保持 IN_PROGRESS。Relay、RPC Indexer、MCP 本地适配、pending 恢复、完整产品验收与连续十次稳定性尚未开展，其余后续任务和 P1 保持 NOT_STARTED，相关未运行 AC 仍为 NOT_RUN。上游静态路由的 Privy 构建 warning、4 个既有 lint warning、Google 字体构建网络依赖及依赖审计告警仍保留。最后 `make stop` 成功，链数据、Kubo 卷、恢复材料、失败日志和历史证据均保留。

## 2026-10-10 真实 agy CLI 接入（本轮演示子集完成）

用户本轮授权接入已有本机 agy CLI，沿用受控 Python、Kubo、独立验收与本地真实链结算，不展开完整平台或课设报告。原 scripted 文件和失败历史保留；新的模型请求与运行证据使用 `evidence/m3-20261010-agy/`，live run 使用独立 `runs/<UUID>/` 根目录。核心 Escrow、六态、角色、费率及 CID 字符串承诺没有范围变更。

当前已实际运行公开 CLI 帮助、模型/Agent 列举和两次最小纯文本请求，版本为 1.3.3。JSON + schema 探测产生嵌套 JSON，且禁用 slash command expansion 后 plan 无效；第二次 plan + sandbox 的 stream-json 请求返回严格 solution JSON，仅出现 user_input / agent_response step，未观察到工具调用，工作目录为空。真实 CLI 输出 usage，默认模型 id 未返回时标 unknown。help 没有禁止全部工具的配置参数，实际 init.permission_mode 仍为 always-proceed；plan / sandbox 不等同于宿主文件强隔离。公开原件与身份哈希在 `cli-probe/`、`cli-probe-stream/`，内部 CLI 日志原件移至 gitignored `.runtime/agy-probe-private/`，公开保留脱敏副本，不读写认证文件。

Makefile 新增显式 `MODE=live`、`test-live`、`verify-live`，两个 local profile 共用 Anvil/Kubo 且 `make up` 不调用模型。检查记录与交付扫描支持仅指向项目 `evidence/` 子目录的 `AGENTBOUNTY_EVIDENCE_DIR`，默认历史 m2 目录不变，同名记录不得覆盖；交付扫描增加 m3 公开 CLI 和运行证据。AC-21 根据两个完整真实任务与独立复核正式 PASS；完整验收表为 27 PASS / 0 FAIL / 13 NOT_RUN，不将演示子集提升为完整 M3 或 P0。

实跑已取得 job 7 稳定去重、job 8 区间合并两个 live 结果，各一次 CLI 生成、公开 4/4 和私有 6/6 通过，每项六笔真实交易、100 BOUNTY 实际分账 90/5/5，工件上传取回并以 calldata 绑定报告。运行 UUID 分别 `c20d5816-fef4-46e1-9547-aedf44c6604b`、`d9bf0c2d-71d6-4b88-89db-005cca987d87`，原件位于本轮 `runs/`；历史余额区块 45→51、51→57。最终 plugin build、24 项 adapter/证据/Storage 测试（0 skip）、前端类型/lint/生产 build 均有 exit 0 原件；plugin 初次 TypeScript 失败保留，本轮各次前端类型检查均 PASS。`live-e2e-first.json/.log` 记录 `make test-live` 整体 exit 2，失败位于末尾 verifier 尚未接纳 `--mode live`，不改写为 PASS。修复后 `make verify-live` 独立复核 jobs 7 / 8 PASS，calls 2、交易 12、工件引用 12，没有重发模型或已确认交易。

`scripted-refund-regression` 实际创建 job 9、run `d0830c6e-f2ab-4441-ab73-c258757eff93`，独立 fail 后全额退款 100 BOUNTY，mode=scripted / modelCalls=0，原件仍在 m2 runs 根目录。`historical-and-live-verify` 对 scripted jobs 4 / 5 / 6 / 9 及 live jobs 7 / 8 共同复核 PASS。浏览器最终 25 项 PASS、无 console error、六张两种屏幕尺寸的真实时间线/diff/拒绝报告截图；首轮并行 Open job 9 导致的历史场景筛选失败原件保留。`delivery-scan-final` 七个冻结基线与已知开发密钥扫描 PASS。最终 Web Ctrl+C exit 130、`make stop` exit 0，保留链/Kubo 数据、恢复材料、失败历史，源码与公开证据按 SOURCE/EVIDENCE 哈希清单归档。

正式适配器默认 `requestedModel=gemini-3.8-flash-low`，支持 `AGENTBOUNTY_AGY_MODEL` 覆盖，`reportedModel=null` 保留未报告身份；`modelCalls` 为 CLI 生成次数，不能冒充底层 API 请求数。`binarySha256` 是执行入口 wrapper 的 digest，原生二进制身份另见 `cli-probe-stream/cli-identity.json`。原始 stderr 私下保留于 `.runtime/agy-diagnostics/<run>/<attempt>/`，0600；公开 invocation 仅含状态/错误分类/计数，未读写认证。完整平台与未运行项仍按历史状态保留。

## 2026-10-11 M4 完整轻量本地原型（最终范围）

本轮依据用户追加授权与 [ADR-0004](adr/0004-complete-local-prototype.md)，在 M1—M3 的本地链、Kubo、冻结模板、真实 CLI 和独立验收上补齐产品闭环。Souq 固定提交仍是托管协议与核心合约的来源，本项目贡献是本地适配、业务编排、查询与恢复，未将原协议宣称为自行发明。采用 Node HTTP 和本地文件代替原型对云协调服务的依赖，没有把上游 `relay/` 的 Wrangler/Durable Objects、x402 或作者 API 改造成新的生产后端；原文件与历史说明保留，当前入口使用本项目新增实现。

| 模块 | 复用与新增位置 | 当前实现及边界 |
| --- | --- | --- |
| 部署与合约 | 复用 Souq 合约、M1 自有部署、`packages/shared/abi/` | GET config 共用编译 ABI、manifestHash 与公共角色地址；核心六态、角色权限、预算和 90/5/5 资金规则不改 |
| 本地 API 与认证 | 新增 `plugin/src/local/prototype/server.ts`、`auth.ts` | 仅监听 127.0.0.1:8787；EIP-191 绑定 address/environment/chain/escrow/job/action/requestId/bodyHash/nonce/expires，持久一次性 nonce 与请求幂等；不以平台账户替浏览器发送资金交易 |
| RPC 查询投影 | 新增 `plugin/src/local/prototype/indexer.ts` | 从部署块按规范 RPC 日志建投影，交易/日志去重、checkpoint/hash 校验、回退重建；游标包含重建边界。签名通知不能把无效回执变成链上完成状态 |
| 运行与交易恢复 | 新增 `plugin/src/local/prototype/runtime.ts`、`journal.ts`、`execution-cache.ts`；改造已有 `scripted.ts`、`wallet.ts` | 独立 Provider/Evaluator，scope/账户及控制锁，同 requestId 指向原 run；广播前持久化原签名交易与意图，恢复优先查询原 hash/nonce。取消停止计算，不自动退款；未知交易结果阻止重新支付 |
| CLI 生成与验收 | 复用 agy 适配器、两个冻结模板、`services/executor/` | scripted 零模型调用；live 请求/响应与 attempt 哈希保存，恢复保留公开反馈和已有候选；基础设施失败与代码验收失败分开。容器外可信驱动器验收，不声称 CPU 执行的密码学证明 |
| 角色 MCP | 新增 `plugin/src/local/prototype/mcp.ts`，复用现有 MCP SDK/viem/zod | 标准 stdio；四个角色工具合计覆盖 13 个必需工具，Provider 不注册 complete/reject；可直接使用 RPC/Kubo 与 Runtime，不要求 Web/Relay 在线 |
| 浏览器产品页 | 新增 `frontend/src/components/prototype-app.tsx`、`frontend/src/lib/prototype-api.ts`、`prototype-wallet.ts` 与固定本地 API 代理 | 市场、创建、详情、目录、运行、证据与演示页；EIP-1193 浏览器签名、四笔资金交易、回执/nonce 恢复。原 `/local` 保留历史对照 |
| 资金归属与导出 | 改造 `plugin/src/local/verify-scripted.ts` 和本地 evidence API | 用本任务规范 fund/settlement 回执的 Token Transfer 与 Job 事件核对归属；保留真实历史快照，输出 jobAttributedDelta/windowDelta/otherActivityDelta，核对本任务剩余负债，不要求全 Escrow 为零 |
| 复现与交付 | 新增 `scripts/prototype-*.mjs`、`prototype-record.py`、`prototype-measure.py` 与 [PROTOTYPE.md](PROTOTYPE.md) | 命令、退出码、原日志和摘要分别留存；产品图为真实本地页面截图，首次失败与续检保留；不修改宿主认证、默认工具链或其他项目 |

持久化采用本机 JSON 文件及原子替换，不新增 SQL 数据库、多租户账户、生产集群或公网部署。公开 config/health/run/evidence 不返回角色私钥、已签原交易或 CLI 原始诊断；这些私有恢复材料留在项目 gitignored 路径。浏览器自动化的 EIP-1193 fixture 由 Node 侧公开开发账户签名，是真实本地交易测试，但不是已安装钱包扩展的兼容性认证。

最终证据总入口为 [`evidence/m4-20261011-prototype/final-summary.json`](../evidence/m4-20261011-prototype/final-summary.json)。模块 34、adapter/wallet 29、UI 控制 7、HTTP 功能 14、运行控制 10、合约 120、实际 Docker 11、资源压力 3、索引 4、真实交易中断恢复 6、浏览器闭环 10 项均通过；入口可能重叠，不求和为独立业务样本。连续 scripted 10/10，真实 CLI 20 次中 19 次完成，原失败 job36 因 90 秒超时保持 Funded、托管 100、无结算，不恢复或替换该统计样本。两个交错任务 jobs52/53 的归属校验通过；job54 重复签名提交消息不启动验收，原 run 显式恢复后只验收一次并全额退款；对 job36 的伪造完成消息被拒绝。

对应原件为 `commands/modules-controls-final-102911116921.json`、`commands/adapter-wallet-controls-102636375572.json`、`commands/frontend-control-state-102224814493.json`、`http-controls-final/summary.json`、`runtime-control-concurrent-final/control-summary.json`、`contracts-test.log`、`executor-test.log`、`pressure/summary.json`、`indexer/summary.json`、`recovery-final/recovery-summary.json`、`browser/2026-10-11T09-39-30-439Z/browser-report.json`、`scripted-repetitions/summary.json`、`live-repetitions/summary.json`、`fund-attribution/summary.json` 与 `relay-refund-2026-10-11T10-21-46-357Z/summary.json`，路径均相对本轮证据根目录。工件离线恢复与平台退出分别在 `storage-recovery-final/summary.json`、`platform-exit/2026-10-11T10-08-17-128Z/summary.json`。各 command JSON 保存真实命令、cwd、时间、退出码及日志哈希；最终 plugin、前端类型/lint/build 均有独立成功记录。

最终 HTTP 测量 `performance-final/summary.json` 共 800 个采样请求全部成功，另 40 次预热不计入；8 组中 7 组达到 P95 小于 1000 ms，运行查询 5 并发组为 1078.089740 ms，未全部满足响应目标。前轮 `performance/summary.json` 保留，不合并、不择优。单机、两模板和本地链结果不能推广为生产承载能力或任意代码安全保证。

当前完整原规格为 37 PASS / 0 FAIL / 3 NOT_RUN：AC-23 全面测试篡改/路径越界、AC-26 完整角色及模型密钥泄漏、AC-34 新环境重置隔离仍待验收。已知开发密钥扫描和上游冻结基线检查在 `delivery-check-2026-10-11T10-33-21-190Z.json` 通过，不能代替全面凭据泄漏检查。P1 与生产扩展未实施，既有依赖告警和构建限制不宣称全部解决。最新逐项状态见 [ACCEPTANCE_STATUS.json](ACCEPTANCE_STATUS.json)，操作说明见 [PROTOTYPE.md](PROTOTYPE.md)。

收尾已停止本任务 Web/Relay 监听，`application-stop.json` 记录前后状态；`commands/final-stop-103406321855.json` 记录 `make stop` exit 0，停止 Anvil/Kubo 并保留数据。未使用 Compose down，未删卷、历史记录、备份或认证；M0—M3 以及 M4 首次失败原件均保留。

## 2026-10-19 产品视觉与交互

在本项目已有中文原型上改造，保留 Souq 原组件与核心协议。新增 `prototype-home.tsx` 及本地根路由首页；`prototype.css` 建立纸色/陶土/深绿设计变量、响应式布局与减少动态效果支持；`prototype-app.tsx` 增加原创导航标记、任务信息层级、地址复制、键盘 tab 操作、空状态和配置重试。页脚继续标注基于 Souq 的课程复现，所有任务与证据仍读取本地真实数据。没有新增图片服务、UI 库、远端 API 或业务依赖。

`next.config.ts` 增加可选 `AGENTBOUNTY_BUILD_DIR`，配套 TypeScript include 与 lint/Git 忽略使独立预览不覆盖正在运行的默认构建；默认 `.next` 行为不变。路由 metadata 与 favicon 统一为 AgentBounty 品牌。新增 `scripts/design-browser-check.mjs` 只读验证交互与布局。

前端构建/类型/lint、状态控制 7 项、合约 120 项和生产浏览器检查均通过；记录在 `evidence/design-20261019/`。浏览器配置断连测试明确使用故障注入，不将其记录冒充真实任务数据。没有新增模型调用或交易、没有更改原验收状态；剩余限制及截图见 [PROTOTYPE.md](PROTOTYPE.md#2026-10-19-视觉与交互改版)。

## 2026-10-19 Claude 风格修订（当前）

本节更新上一节的视觉说明。`prototype-home.tsx` 改为读取最近真实任务及所选任务的交付记录，支持原始/候选代码切换、验收结果和结算入口；`prototype-resource.ts` 从已有组件提取共享请求状态，保留取消请求与过期响应保护。`prototype-app.tsx` 的市场改为行式列表，精简宣传文案和装饰标签；`prototype.css` 使用暖白、衬线标题、陶土链接、轻边框及移动任务选择。移除上一版首页插画和导航几何标记，保留项目字标与来源标注。没有引入外部品牌资产或新依赖。

最终生产浏览器 10 项检查、40 组页面与宽度检查、构建、类型检查、lint 和 7 项状态控制通过；4 条原 lint warning 与原 PrivyProvider 提示保留。证据在 [design-20261019-revision/summary.json](../evidence/design-20261019-revision/summary.json)，包含真实截图、命令、日志和过程失败记录。零用例报告与网络失败场景是明确的浏览器注入测试，未改变业务数据。合约、后端、协议角色和资金规则没有修改，原 120 项合约测试不冒充本次重跑，原验收 NOT_RUN 状态不变。

## 2026-10-19 交互式交付

新增 interactive 运行来源、Provider MCP 准备/提交工具和终端入口；复用现有工件、冻结测试、交易恢复与独立验收。交互提交不嵌套调用 agy，确认提交后等待操作者启动 evaluator。模型用量未采集，页面显示未知。修复 MCP 创建时以陈旧链头计算到期时间的问题。核心合约、资金与角色语义不变；宿主交互式 Agent 不声称强隔离。

## 2026-10-20 OI 式自定义出题与钱包提交

按 ADR-0005 增加出题方自定义有界JSON输入/期望输出，任务专属冻结策略与隐藏测试目录；核心合约、三角色与90/5/5分账不变。复用原Docker执行器与证据核验，保留历史模板兼容。

前端提供精简题目表单、示例、候选文件轮询、自测与正式提交。正式submit由Provider浏览器钱包签名，服务器仅固定工件；Evaluator常驻扫描规范提交，独立测试、自动结算和故障重试。agy不再自动提交。新前端构建目录为 `.next-oi-final`，服务仍仅127.0.0.1。当前操作见 `INTERACTIVE_DEMO.md` 的最新节。

## 2026-10-20 Google 风格精简（当前）

改造现有前端主题与排版，使用白色、浅灰和蓝色主要操作；精简首页文案，统一表单、列表、状态、代码区与短时过渡。移除上轮衬线字体，新增本地 Google Sans / Noto Sans SC / Google Sans Code WOFF2、Unicode 范围、下载哈希及 SIL OFL 许可。没有增加 UI 库或外部运行服务。市场补全 interactive 交付标识，键盘标签切换与减少动态效果保留。

根布局加载本地字体 CSS，中文按实际字符请求对应分片，不向 Google 请求字体。新构建目录 `.next-google` 及其 TypeScript/Git/lint 忽略已加入，`make prototype-oi-web` 继续使用 3000；旧构建保留。API、协议、合约和资金语义未改动。

真实构建、类型、lint、界面状态及浏览器检查证据见 `evidence/design-google-20261020/summary.json`；最终生产浏览器验证包含 36 组页面/宽度检查及字体和交互检查。初次浏览器探针序列化失败、lint 误扫描新构建目录后中止的过程记录保留。合约本轮未重跑，原验收 NOT_RUN 状态不变。


## 2026-10-20 演示工作台精简（当前）

本节取代上一节作为当前视觉说明。主要导航缩减为任务与发布，去掉双重首页/市场预览、装饰箭头、重复状态与永久技术说明。`prototype-home.tsx` 统一任务清单；新增 `task-code.tsx` 复用代码切换与行号；`prototype-app.tsx` 集中工作台、真实交易归因的分账/退款、折叠凭据，并使发布恢复显示冻结题目与实际截止时间；`custom-task-form.tsx` 改为分组编辑、公开/隐藏用例切换。`prototype.css` 重新组织字体层级、留白、短过渡与响应式。保持本地 Google 字体。

钱包交易、签名、防重复发送、自动评测和资金协议未修改。旧运行状态控制仅在存在可执行动作时展示，Fault 复核入口保留。新增 `.next-demo` 独立构建与忽略配置，Makefile 的原启动入口改为该构建目录。旧 `.next-google` 保留。实际验证与过程失败见 `evidence/design-demo-20261020/summary.json`，完整浏览器检查和最终发布状态补查均通过；不把只读 UI 夹具当作真实新业务闭环。
