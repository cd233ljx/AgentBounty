# AgentBounty

基于以太坊的 AI Agent 任务交易课程设计，派生自 [Souq](https://github.com/s0nderlabs/souq) 固定提交 `6bf174a1fc45564ddc39551cb9225dd8abba0b81`，保留上游 Git 历史和 Apache-2.0 许可证。

**当前状态（2026-10-22）：按用户确认的本地课设原型范围，仓库开发与交付材料已完成，进入收尾归档。** 代码、中文界面、演示流程、实测证据和课程设计论文一并交付。原始完整规格的验收状态仍为 **37 PASS / 0 FAIL / 3 NOT_RUN**，逐项见 [验收表](docs/ACCEPTANCE_STATUS.json)。

## 当前演示主线

需求方自定义题目、初始 Python 函数以及公开/隐藏 JSON 测试，连接 Client 钱包逐步创建任务、设置预算、授权和托管。交互式 agy 在工作目录生成代码；Provider 签名预览、自测并提交固定版本。新交互任务的候选代码加密存入 Kubo。Evaluator 独立测试，通过并结算后，Client 在任务页签名下载 solution.py；明确失败则退款。请私下备份 .runtime/source-keys 和私有运行记录，详见 [源码交付说明](docs/adr/0006-private-interactive-delivery.md)。

- 核心托管合约保留 Souq 六态与角色权限；预算为无价值的 100 BOUNTY，通过后 Provider / Evaluator / Treasury 分账 90 / 5 / 5。
- 任务、交付和报告使用 Kubo CID、内容哈希及链上承诺绑定；回执、交易输入和资金归属可以核对并导出。
- 本地 API、RPC 索引、按角色 MCP、运行与交易恢复复用已有原型实现。协调状态通过项目内文件持久化。
- 页面以任务清单、发布、任务工作台为主要入口，使用本地字体；历史任务和失败样本保留。

当前操作以 [交互式演示指南](docs/INTERACTIVE_DEMO.md#2026-10-20-oi-式出题与自动评测当前主线) 为准；系统实现、恢复和历史原型检查见 [PROTOTYPE.md](docs/PROTOTYPE.md)。自定义题目及钱包提交的取舍见 [ADR-0005](docs/adr/0005-custom-oi-evaluation.md)。

## 本机启动

支持环境为已验证的 Linux x86_64 开发机。工具版本锁定在 [versions.json](versions.json)；命令通过 `scripts/with-env.sh` 选择项目工具链，不修改宿主默认 Node/Python。缺失依赖时使用 `make bootstrap`。

以下针对**已有部署与保留数据的课程环境**。所有应用和基础设施均停止时，先构建，再启动：

```bash
make local-build
AGENTBOUNTY_BUILD_DIR=.next-demo ./scripts/with-env.sh npm --prefix frontend run build
make up PROFILE=course-local-scripted
make check-services
```

分别在三个前台终端运行：

```bash
# 终端一：本地 API 与查询索引
make prototype-relay
# 终端二：独立自动验收
make prototype-evaluator
# 终端三：中文界面
make prototype-oi-web
```

浏览器打开 [本地界面](http://127.0.0.1:3000)，钱包连接 Anvil 31337。服务运行时不要覆盖 `plugin/dist`；启动基础设施、Web、API 和 Evaluator 不会自动请求模型。

| 服务 | 本机地址 |
| --- | --- |
| Web | `http://127.0.0.1:3000` |
| 本地 API | `http://127.0.0.1:8787` |
| Anvil RPC | `http://127.0.0.1:8545` |
| Kubo 管理 API / gateway | `http://127.0.0.1:5001` / `http://127.0.0.1:18081` |

本地链、Kubo 卷、私有交易恢复日志、模型登录态及 `.runtime/custom-tasks/` 隐藏测试快照不进入 Git。远程仓库不包含现有运行环境的完整备份；历史自定义任务重新验收依赖私下保留的冻结测试。新部署必须生成自己的清单并核对环境，空白 VM / Windows 的完整重建尚未验收。

结束时在三个应用终端分别按 Ctrl+C，再运行 `make stop`。`make down` 是同一安全停止入口的兼容别名；保留容器、链数据、Kubo 卷、备份和历史证据。

## 验证与证据

本次同步的检查、真实退出码和原始日志见 [收尾复核](evidence/repository-sync-20261022/summary.json)。常规检查入口：

```bash
make typecheck
make lint
make test
```

| 已有实测 | 证据入口 |
| --- | --- |
| 自定义题目成功、失败退款、浏览器 Provider 提交与自动结算 | [OI 集成记录](evidence/oi-20261020/summary.json)，任务 #60 / #61 / #62 |
| 最终界面 14 项浏览器检查、36 组页面宽度检查及 4 项发布状态补查 | [界面收尾](evidence/design-demo-20261020/summary.json) |
| 连续 scripted 10/10，历史真实 CLI 19/20，恢复与平台退出 | [M4 最终记录](evidence/m4-20261011-prototype/final-summary.json) |
| 课程设计论文排版与来源核对 | [质量报告](docs/thesis/course-design/review/quality-report.json) |

不同检查可能覆盖同一行为，数量不合并为独立任务数。任务 #60—#62 使用确定性候选与自动化开发钱包；真实 MetaMask 和新交互式 agy 全流程录制仍未验收。历史 live、scripted、interactive 来源分别标记；交互式会话的模型用量未知，不将其写成零调用。

原规格 AC-23（全面测试篡改/路径越界）、AC-26（完整角色及模型密钥泄漏）、AC-34（新环境重置隔离）继续为 NOT_RUN。保留历史超时、失败及性能未达标结果；当前课设范围收尾不改变这些结果，也不表示生产安全或全部原规格通过。

## 课程设计论文与文档

当前提交稿为 2026-10-21 的课程设计规范重写版：45 页，正文约 2 万汉字，15 幅图、20 张表、16 条参考文献。

- [Word 提交稿](docs/thesis/output/AgentBounty_课程设计论文_规范重写版.docx)
- [PDF 固定版面预览](docs/thesis/output/AgentBounty_课程设计论文_规范重写版.pdf)
- [章节、图源、证据与重建方法](docs/thesis/course-design/README.md)

封面个人信息留空，由作者填写。历史系统设计长稿及其源文件保留在 [论文历史说明](docs/thesis/README.md)。

| 文档 | 用途 |
| --- | --- |
| [TASKS.md](docs/TASKS.md) | 各阶段交接与本次收尾范围 |
| [UPSTREAM_DIFF.md](docs/UPSTREAM_DIFF.md) | 上游复用、适配与新增实现 |
| [SPEC.md](docs/SPEC.md)、[原始交接包](docs/spec-bundle/) | 冻结的原始完整规格，保留初始表述 |
| [ADR](docs/adr/) | 演示范围、本地原型及自定义题目决策 |
| [M1](docs/M1_DEMO.md)、[scripted](docs/SCRIPTED_DEMO.md)、[live](docs/LIVE_DEMO.md) | 历史独立链上、脚本与真实模型演示 |
| [上游原说明](docs/upstream/README.md)、[第三方说明](THIRD_PARTY_NOTICES.md) | 来源、许可与署名 |

## 仓库边界

`origin` 为本项目 [cd233ljx/AgentBounty](https://github.com/cd233ljx/AgentBounty)，`upstream` 仅作 Souq 来源对照。最终交付同步到 `main` 与 `codex/agy-live-demo`；既有阶段分支和上游历史保留。

本项目仅运行在 127.0.0.1、本地 Anvil 与无价值测试资产上。P1 开放竞价、ERC-8004 注册表、加密交付、公开测试网和生产部署不属于本次课设仓库交付范围。依赖告警及 Privy 构建提示按历史记录保留，未做批量升级；宿主交互式 Agent 不具备操作系统级文件隔离。
