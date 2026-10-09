# M0 收尾报告

日期：2026-10-09。范围：SPEC 的 M0、T-001—T-004、§15.1 接口盘点及 §19.2 AC-01 证据归档。M0 构建闸门通过；尚未进入 M1 产品实施。

## 实际结果与来源

| 交付 | 结果 | 证据 |
|---|---|---|
| 固定 Souq、保留 Git 历史与 Apache-2.0 LICENSE | 完成 | `docs/UPSTREAM_BASELINE.json`、`baseline-checks.json`；固定 commit `6bf174a1fc45564ddc39551cb9225dd8abba0b81` |
| 四模块入口、锁文件、合约依赖和配置差异 | 完成 | `versions.json`、`contracts-dependencies.json`、`node-dependencies.json`、`UPSTREAM_DIFF.md` |
| 核心合约编译与上游测试 | PASS | 编译 64 个文件；2 套共 101 项通过、0 失败、0 跳过；源码及原测试未改 |
| plugin build、relay typecheck、frontend typecheck/build/lint | PASS | 原始命令、退出码与日志保留；lint 0 error / 4 warning |
| HTTP/MCP/直接 CLI 差异映射 | 完成静态盘点 | [INTERFACE_MAP.md](INTERFACE_MAP.md)；HTTP 14 目标、MCP 22 上游工具及全部 13 必需工具 |
| 工具链、依赖 commit、镜像 digest 和停止入口 | 已复查 | 本次 `make doctor`、`make down` 均 exit 0；后者实际执行 Compose stop |
| AC-01 | PASS | [ACCEPTANCE_STATUS.json](ACCEPTANCE_STATUS.json) 与本次 `acceptance-results.json`，其余 39 项 NOT_RUN |

原始构建源码归档提交：`b3d7bee9c431281c6d334bca1373a66e8fb426a8`（`m0-environment`）。收尾开始时项目提交：`6345efac9a4477d90724b29ec1e3bdc070728d61`。二者间仅文档变化；本轮也没有修改业务源码、锁文件、核心合约、角色或资金语义。

`docs/UPSTREAM_BASELINE.json` 的 `verification` 是 2026-10-08 规格静态审查时的历史观察；首次 `environment-summary.json` 是准备时的快照。它们与原始包、原始日志保持原样。当前构建和验收状态由本报告、验收表及本次收尾证据补充，不回写历史记录。

## 运行命令与证据范围

以下命令已在首次环境准备中实际运行；本次复核现有退出码、日志、固定文件和哈希，不重复运行已通过的构建：

```bash
make bootstrap
make typecheck lint test build
make relay-bundle
make doctor
```

原始证据目录：[`evidence/m0-20261009-environment/`](../evidence/m0-20261009-environment/)。合约的 `contracts-build-result.json` / `contracts-test-result.json` 与应用的 `application-*.command.json` 记录精确 argv、cwd、时间和退出码；统一命令另见 `bootstrap.log` / `make-checks.log` 及相应 `.exit-code`。

首次三个 npm 安装均发生 EIDLETIMEOUT，首次前端 Privy 预渲染与 lint 失败；重试安装和 7 个前端构建兼容修改后检查通过。原始失败、兼容补丁和最终成功均保留，见 `application-summary.md` 与 `application-results.json`。没有删除测试、关闭 lint 规则或伪造云凭据。

本次收尾实际运行命令与结果保存在 [`evidence/m0-20261009-closure/`](../evidence/m0-20261009-closure/)。可重新执行只读复核：

```bash
cd /home/cd233/CODE/AgentBounty
make doctor
./scripts/with-env.sh python evidence/m0-20261009-closure/verify-closure.py
sha256sum -c evidence/m0-20261009-closure/SOURCE_SHA256SUMS
sha256sum -c evidence/m0-20261009-closure/SHA256SUMS
```

`SOURCE_SHA256SUMS` 绑定首次证据与固定清单，`SHA256SUMS` 绑定本次文档/记录快照。`verify-closure.py` 核对原始包、Git 祖先/源码、版本及日志哈希、HTTP/MCP 声明与 SPEC 目标、验收计数及停止入口；它不运行交易、HTTP 服务、MCP 会话或模型。复核的实际输出、退出码和分项结果见 `closure-check.log`、`closure-check.command.json`、`closure-check-results.json`。

复核脚本首次运行有两处格式假设错误：应用汇总比 command metadata 多出派生的 status/log 字段，工具注册行号指向名字所在行。修正读取逻辑后重新验证；首次 FAIL 输出保存在 `closure-check-initial.*`，原始构建证据未变。

## 本轮改动与尚未实施的范围

新增接口映射和结构化源码清单，更新 README、TASKS、UPSTREAM_DIFF 与验收表。Makefile 新增 `stop`，规格要求的 `down` 入口兼容转为 `stop`，仅停止本项目容器，保留网络和数据。当前服务保持停止；没有删除容器、数据卷或备份。历史 Compose down/重启持久化日志不改。

HTTP 目标 7 个需修改、7 个新增；全部 13 个必需 MCP 工具已有，但仍需 EOA、部署清单、Kubo、错误/回执、权限和恢复适配。直接 CLI 尚未实现。上游 x402/WDK/Sigil、硬编码 Sepolia/作者地址、依赖 Relay 自报事件与上游技能下载等事实已经登记，解决它们属于后续里程碑，不把静态映射描述为实现完成。

AC-01 的“干净环境构建”证据范围是此 Linux x86_64 开发机中新建仓库、恢复锁定依赖并实际构建；没有执行空白 VM 或 Windows 复现。SPEC 没有把上述额外平台验证作为 AC-01 前置条件。未部署自己的合约或准备业务钱包，没有 live Agent、独立 Evaluator 或链上结算记录；不填部署地址、回执、资金或模型数据。

保留限制：Google 字体构建网络依赖、缺 Privy provider 的 hook warning、4 个 lint warning、已有依赖审计告警；尚未完成漏洞可达性分析或升级。原始 Anvil/Kubo 往返和 Python 容器探针仅是基础设施检查，不等于 StorageAdapter、完整执行器或后续 AC 通过。

## 下一阶段与回滚

下一任务是 T-005：在自己的 Anvil 31337 部署 Mock BOUNTY / Escrow，记录真实地址、回执及 bytecode；随后按 M1 顺序推进权限冻结、本地 EOA、三角色成功/失败/退款。只使用 127.0.0.1 和无价值测试资产，不能启动作者部署/钱包脚本。

本轮使用 `codex/m0-closure` 分支。文档与停止入口可以通过本项目 Git 提交逐项回退，保留 `docs/spec-bundle/`、历史证据及容器数据；恢复 `make down` 时仍须遵守当前 AGENTS.md。`m0-environment` 继续标识首次准备阶段，`m0-complete` 用于本次完成归档。
