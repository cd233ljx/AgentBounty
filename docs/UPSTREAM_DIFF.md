# 上游基线与环境差异

当前范围：M0 收尾保留；2026-10-10 新增 M1 最小真实链上演示。用户已收窄为演示系统，本轮没有实施完整 P0、Web 本地适配、真实模型或独立验收器。详细结果见 `M1_DEMO.md`。

- 来源：`https://github.com/s0nderlabs/souq.git`
- 固定提交：`6bf174a1fc45564ddc39551cb9225dd8abba0b81`
- 环境基线分支：`setup/course-local`；M0 收尾分支：`codex/m0-closure`；上游远端命名为 `upstream`。
- 原始 SPEC 包：`docs/spec-bundle/`，SHA256SUMS 已逐项通过。
- 指定源码 blob：`evidence/m0-20261009-environment/baseline-checks.json` 已通过。
- 原始 README / AGENTS 保存在 `docs/upstream/`；Apache-2.0 LICENSE 保留。

| 模块 | 上游入口 | 环境处理 | 本地业务限制 |
|---|---|---|---|
| contracts | Foundry / solc 0.8.28 / Cancun / via-IR | 恢复缺失 lib，锁定依赖提交；项目内 Foundry 与 solc | 不执行上游 Sepolia 部署脚本 |
| plugin | package-lock.json / npm run build | Node 22.23.2，npm 10.9.8，npm ci | 保留上游配置，尚需 EOA / StorageAdapter；不要启动或注册全局 MCP |
| relay | package-lock.json / npm run typecheck / Wrangler | 同一 Node/npm；独立本地 Wrangler 配置 | x402、faucet、作者云 API 等尚待 M2 适配 |
| frontend | package-lock.json / Next 16.2.1 | 同一 Node/npm；检查 TypeScript、生产构建及 lint | 尚需本地钱包、部署清单、网络与 Relay 适配 |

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

## 2026-10-10 M1 链上演示（当前状态）

先写 ADR-0001 记录用户的演示范围，保留 Souq 核心 Escrow、单 evaluator、六态、手续费舍入与 CID 承诺语义。仅新增 `contracts/src/MockBounty.sol`（6 位、公开 mint、无价值测试币）与 `contracts/test/CourseLocal.t.sol`。自己的部署使用第五个 Anvil 开发地址，四个业务地址不同，500/500 BP，在业务前核对并冻结本次新实例 owner。

`plugin/src/local/` 新增 EOA、受限 CLI、部署与合成链上演示，不改默认上游 MCP / WDK。复用已锁定的 viem / zod，没有改依赖锁文件。部署清单 `deployments/course-local.json` 及 `packages/shared/abi/` 来自实际部署和编译产物；包含 genesis、部署块 hash、运行代码 hash 与 ABI hash，写前核对网络 / 代码 / 配置。approve 与 fund 分开；应用层阻止迟到 fund / submit，合约层原始允许行为在回归中保留。

Anvil Compose 新增 `--preserve-historical-states`，用于重启后仍能复核历史余额；宿主端口仍只发布到 127.0.0.1，停止仍为 Compose stop，不删数据。新增真实 Makefile 部署、初始化、演示和链上端到端入口；不运行作者部署脚本、云 API 或钱包。

完整 Foundry 120 项通过，钱包负向检查 5 组通过，Anvil 的成功、拒绝、到期演示全部通过。记录真实回执 / calldata / 状态 / 余额，越权等失败使用明确标识的 RPC 合约模拟，没有伪造失败交易回执。合成报告按原始字节计算 CIDv1/raw/sha2-256 并与 Kubo only-hash 比对；没有上传 / pin，没有真实模型或独立验收执行。首次 TypeScript 构建失败与证据复核失败保留，修复后的结果独立记录。完整 AC 状态和当前已知限制见验收表及 M1 交接。
