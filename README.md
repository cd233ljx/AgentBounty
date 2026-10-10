# AgentBounty

基于 Souq 的 AI Agent 任务交易课设项目。上游固定为 `6bf174a1fc45564ddc39551cb9225dd8abba0b81`，保留 Git 历史和 Apache-2.0 许可证。原说明在 [docs/upstream/README.md](docs/upstream/README.md)，完整需求在 [docs/SPEC.md](docs/SPEC.md)，任务在 [docs/TASKS.md](docs/TASKS.md)。

**当前目标：可运行的课程演示系统。** 用户于 2026-10-10 明确收窄范围。本轮在 M0 基础上新增 M1 本地链上演示：自己的 BOUNTY / Escrow、三个独立角色 CLI、成功分账、拒绝退款和到期退款。结果和限制见 [M1 演示记录](docs/M1_DEMO.md)；界面、真实模型和独立验收器尚未接入。

2026-10-09 的 [M0 收尾报告](docs/M0_CLOSEOUT.md)保留构建与依赖历史；[验收表](docs/ACCEPTANCE_STATUS.json)持续区分已验证项与 NOT_RUN。原完整 [SPEC](docs/SPEC.md)保持原样，本轮演示范围以 [ADR-0001](docs/adr/0001-course-local-demo.md) 和用户当前要求为准。

## 运行链上演示

```bash
cd /home/cd233/CODE/AgentBounty
make up
make test-e2e
make stop
```

`test-e2e` 编译自己的测试币、从真实产物导出 ABI、首次部署并冻结本次新 Escrow 的 owner、初始化测试币，随后运行钱包负向检查和三种资金分支。已有部署通过核对后复用，重复演示创建新 job，不重置链、不删除数据。每次生成独立证据目录，保存真实交易回执、余额、状态、交易输入与本地合成报告。

单独运行：`make demo-success MODE=chain`、`make demo-reject`、`make demo-expiry`；可用 `make deploy-local` 和 `make seed-demo` 分步准备。演示预算 100 BOUNTY，完成后 Provider / Evaluator / Treasury 分别收到 90 / 5 / 5；拒绝和到期全额退 Client。`demo-expiry` 只在明确的本地环境中推进 Anvil 时间。BOUNTY 为 6 位无价值测试币，账户使用公开 Anvil 开发账户，仅限 31337。

```bash
# 独立查询真实状态或余额；原上游 MCP 不作为本轮运行入口。
./scripts/with-env.sh node plugin/dist/local/cli.js status
./scripts/with-env.sh node plugin/dist/local/cli.js balances
./scripts/with-env.sh node plugin/dist/local/cli.js job 1
# 替换为演示输出的实际 evidence.json 路径；需要本地 Anvil 运行。
./scripts/with-env.sh node plugin/dist/local/verify-evidence.js /absolute/run/evidence.json
```

这是合成数据的真实链上演示，**没有执行 AI 或独立 Python 验收器**。CID 根据保存的原始字节计算，报告 reason 用成功交易 calldata 核对；本轮工件保存在本地证据目录，没有上传 IPFS。`MODE=live` 尚未实现，会直接报错。

## 开始开发

项目位置：`/home/cd233/CODE/AgentBounty`；主分支：`main`；M0 环境分支保留为 `setup/course-local`。

```bash
cd /home/cd233/CODE/AgentBounty
make doctor
make typecheck
make build
make test
make lint
make relay-bundle
```

当前机器已安装依赖；重新恢复时运行 `make bootstrap`。它下载或复用固定 Node、Foundry、solc、合约依赖、npm 锁定依赖与镜像，只操作项目目录及本项目镜像，不部署合约、不注册全局 MCP、不修改认证或全局代理。

构建命令通过 `scripts/with-env.sh` 选择项目工具链。直接进入模块时也使用 wrapper，例如在 plugin 目录执行 `../scripts/with-env.sh npm run build`。Python 工具环境在 `.venv/`，无额外 Python 包依赖。`.env.example` 提供后续配置占位，不包含私钥或模型 Key；构建工具不自动执行根目录 `.env`。根环境模板不代表上游四模块已经实现统一配置。

## 本地基础设施

```bash
cd /home/cd233/CODE/AgentBounty
make up PROFILE=course-local-scripted
make check-services
make status
make stop
```

`make up` 当前只启动 Anvil 和 Kubo，并等待它们健康；不启动 Web、Relay、模型、Agent 或 Evaluator。验证结束后默认停止服务，后续按需运行 `make up`。

| 基础设施 | 本机地址 | 数据 |
|---|---|---|
| Anvil，chain ID 31337 | `http://127.0.0.1:8545` | `.local-data/anvil/anvil.json` |
| Kubo 管理 API | `http://127.0.0.1:5001` | `agentbounty-course-local_kubo-data` Docker volume |
| Kubo gateway | `http://127.0.0.1:18081` | 同上；8080 已被其他服务占用 |
| Web / Relay | 预留 `3000` / `8787` | M2 后再启动 |

Compose 名为 `agentbounty-course-local`，配置在 `infra/compose.local.yaml`，所有发布端口仅绑定 127.0.0.1。Kubo 以离线模式运行，不加入公共 IPFS 网络，不发布 P2P 端口。普通 Docker bridge 用于本机端口映射；本机 Docker 29 的 internal bridge 在实际验证中没有发布映射，首次失败日志已保留。Anvil 使用默认无价值开发账户，日志关闭账户信息输出。

`make check-services` 先确认服务、健康状态和端口归属，再校验真实 chain ID，按固定 CIDv1 / sha2-256 / raw leaves / 256 KiB chunk 参数上传合成文件并取回比对。这是基础设施检查，不能代替合约、StorageAdapter 或业务验收。

Python 候选执行镜像已固定摘要并实际检查 `--network none`、只读根目录、无 capabilities、限制 PID / 内存 / CPU 的运行；完整受控执行器属于 M3。

## 工具链与复现

完整版本、来源和锁文件哈希见 [versions.json](versions.json)，合约恢复元数据见 [contracts-dependencies.json](contracts-dependencies.json)，应用依赖记录见 [node-dependencies.json](evidence/m0-20261009-environment/node-dependencies.json)。

| 工具 | 版本 |
|---|---|
| Node / npm | 22.23.2 / 10.9.8 |
| Foundry / solc | 1.8.5 / 0.8.28；Cancun、via-IR |
| forge-std / OpenZeppelin | 1.9.7 / 5.3.0，固定 commit |
| Python 工具 / 执行镜像 | 3.11.15 / 3.11.16，分别固定 |
| Kubo / Wrangler | 0.43.1 / 4.73.0 |

宿主先决条件：Linux x86_64、Git、Python 3、uv、curl、可访问的 Docker Engine 和 Docker Compose。本机无需额外安装这些工具。当前 Node 复用已安装的精确版本，bootstrap 在缺失时安装到项目内；宿主默认 Node/Python 不改变。支持范围仅为此 Linux 开发机，尚未用空白 VM 或 Windows 复现。

下载默认通过本机 `http://127.0.0.1:7890`；可以给 bootstrap 设置 `AGENTBOUNTY_DOWNLOAD_PROXY`，空值表示直接下载，不更改系统代理。Docker pull 复用已有 daemon 网络配置。

npm ci 禁用生命周期脚本，已检查所需原生依赖；不运行上游测试网钱包 E2E。前端仍用 Google 字体，首次构建需要访问 Google 的字体服务及可能的 Next 原生构建依赖下载，尚不是完全离线构建。缺少 Privy app ID 时允许构建并明确禁用相关登录体验，未伪造云凭据；Privy hooks 在未挂 provider 时的上游 warning 已保留，钱包适配属于 M2。

## 验证记录与限制

原始日志、失败尝试与实际结果保存在 [evidence/m0-20261009-environment](evidence/m0-20261009-environment)。构建/依赖差异及后续边界见 [docs/UPSTREAM_DIFF.md](docs/UPSTREAM_DIFF.md)。

M0 合约 2 套、101 项上游测试通过，核心合约与原测试源码未修改。M1 新增 19 项课设回归，共 120 项通过。M0 插件 build、Relay typecheck、前端 typecheck/build/lint 均通过，lint 保留 4 个上游 warning；M1 修改范围的合约和插件重新构建，具体证据见 M1 演示记录。

依赖扫描记录了上游锁文件中的现有漏洞告警：frontend 70（critical 1、high 27）、plugin 21（critical 1、high 11）、relay 11（high 5）。本轮为基线复现，没有批量升级依赖。后续发布需要另行处理；项目只允许本地/测试资产。

验收表区分完整 AC 与本轮演示证据；未实际完成的业务验收不得标为通过。当前已实现部署、测试币、链上演示和直接 CLI；完整 Agent、恢复/重置/导出及 Web 入口尚未实现。

## 停止与回滚

使用 `make stop` 停止本项目容器，保留容器、网络、链状态、Kubo volume、依赖及证据。规格入口 `make down` 是 `make stop` 的兼容别名，也只执行 Compose stop；遵守当前项目 AGENTS.md 的停止约束。首次环境准备日志中的 Compose down 是历史记录，原样保留。

没有创建 systemd、公开域名或开机服务。源码改动可通过本项目 Git 分支和差异回退；不要覆盖 `docs/spec-bundle` 原始包或删除验证证据。不执行 Docker 全局 prune、删除数据卷或跨项目数据清理。

## Git 开发与里程碑

- 私有项目仓库：`https://github.com/cd233ljx/AgentBounty`，对应 `origin`。
- 原始 Souq 远端保持 `upstream`；不向原作者仓库推送。
- `main` 保存已验证阶段；后续各阶段使用独立功能分支，按部署、CLI、界面、Agent、验收分组提交。
- M0 环境基线标签：`m0-environment`，对应提交 `b3d7bee`。
- 阶段通过真实验收后合入 `main`、推送项目仓库并打里程碑标签，代码、文档与脱敏证据同步更新。
- 私钥、实际 `.env`、本地链数据、模型凭据、node_modules、工具下载目录和容器卷不入库。
- M0 收尾在 `codex/m0-closure` 分支实施，完成后归档为 `m0-complete`；`m0-environment` 仍保留首次环境准备历史。
- M0 的 T-001—T-004 已 DONE；M1 演示范围见本轮交接。后续按演示需要接入中文界面、受控任务与最小真实模型，不把完整平台工程或 P1 增强作为演示前置条件。
