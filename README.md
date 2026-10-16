# AgentBounty

基于 Souq 的 AI Agent 任务交易课设项目。上游固定为 `6bf174a1fc45564ddc39551cb9225dd8abba0b81`，保留 Git 历史和 Apache-2.0 许可证。原说明在 [docs/upstream/README.md](docs/upstream/README.md)，完整需求在 [docs/SPEC.md](docs/SPEC.md)，任务在 [docs/TASKS.md](docs/TASKS.md)。

**当前入口是完整本地原型。** 任务市场、创建资助、Agent 目录、运行管理、证据页、本地 Relay/RPC 索引和按角色 MCP 已接入；运行记录及交易日志用项目内文件保存。启动和操作见 [完整原型](docs/PROTOTYPE.md)，设计取舍见 [ADR-0004](docs/adr/0004-complete-local-prototype.md)。

本轮真实结果见 [M4 收尾](evidence/m4-20261011-prototype/SUMMARY.md)：10次 scripted 全部完成、20次 live 中19次完成及1次超时，六种交易广播中断恢复通过。最后800次HTTP请求正确返回，八组P95有一组为1.078秒，未达到1秒目标。[系统设计论文与Word](docs/thesis/README.md)包含分模块设计、架构图、真实页面与统计图。本轮组件已停止，链及内容存储数据保留。

下方保留 M2/M3 历史演示入口，其记录对应当时只读工作台和有限运行范围。真实 CLI 两模板的原始材料见 [真实 CLI 演示](docs/LIVE_DEMO.md)，历史 [Python 演练交接](docs/SCRIPTED_DEMO.md)和 [M1 链上记录](docs/M1_DEMO.md)继续保留。

2026-10-09 的 [M0 收尾报告](docs/M0_CLOSEOUT.md)保留构建与依赖历史；[验收表](docs/ACCEPTANCE_STATUS.json)持续区分已验证项与 NOT_RUN。原完整 [SPEC](docs/SPEC.md)保持原样，演示范围以 [ADR-0001](docs/adr/0001-course-local-demo.md)、[ADR-0002](docs/adr/0002-scripted-python-demo.md) 和用户当前要求为准。

## 历史 Python 演练与中文工作台

```bash
cd /home/cd233/CODE/AgentBounty
make up
make test-scripted
make web
```

浏览器打开 [中文工作台](http://127.0.0.1:3000/local)。`test-scripted` 验证存储与执行器，实际运行去重、区间合并两个成功场景和一个错误交付退款场景，再独立复核 Kubo 原始内容、真实回执、calldata 和历史余额。预算仍为无价值的 100 BOUNTY，成功分账 90 / 5 / 5，验收失败全额退款。

`/local` 显示任务状态、代码 diff、公开测试、独立验收报告、交易与资金变化；点击“刷新链上证据”读取最新状态。该历史工作台仍为只读；当前资金写入使用 `/create` 的逐步钱包流程，完整页面入口见原型说明。

单独演示：`make demo-success MODE=scripted TEMPLATE=dedupe-stable-v1`、`make demo-success MODE=scripted TEMPLATE=merge-intervals-v1`、`make demo-reject MODE=scripted`。复核已有结果使用 `make verify-scripted`，或加 `RUN=<输出的 run UUID>`。初次开发页面编译可能较慢；错误时显示中文提示并清除旧快照。

旧入口每次演练新建 job，保留 `evidence/m2-20261010-demo/runs/<UUID>/` 原始工件与执行记录，以及 `recovery/<environmentId>/job-<id>.json`；确认未确定时先查询原交易。新原型使用独立 M4 记录及原 hash/nonce 恢复。结束时在 Web/Relay 终端按 Ctrl+C，再运行 `make stop`，保留链与 Kubo 数据。

## 运行真实 agy CLI 演示

以下入口已接入本机现有 agy 登录态和命令 wrapper，实际验收状态见 [LIVE_DEMO.md](docs/LIVE_DEMO.md)。不读取或复制认证文件、不安装或升级 CLI。模型请求只提供公开课程样例，候选代码仍交由既有容器和独立 Evaluator 检查。首次 `test-live` 的最后复核参数错误及修复后的结果单独保留，不为修复入口重复模型或已确认交易。

查看已验证结果只需 `make up PROFILE=course-local-live`、`make verify-live`、`make web`。下方 `make test-live` 会创建两个新任务并实际请求模型；首次整体命令曾 exit 2，修复后已有结果的 `make verify-live` 已独立通过，未为修复末尾入口重跑模型。

```bash
cd /home/cd233/CODE/AgentBounty
make up PROFILE=course-local-live
make test-live
# 或只运行一个真实模型任务：
make demo-success MODE=live TEMPLATE=dedupe-stable-v1
make verify-live
make web
```

`PROFILE=course-local-live` 与 scripted 共用本项目 Anvil/Kubo，只启动基础设施；只有 `test-live` 或显式 `MODE=live` 才请求模型。新运行保存到 `evidence/m3-20261010-agy/runs/<UUID>/`，旧 scripted 原件不覆盖。默认请求 `gemini-3.8-flash-low`，可用 `AGENTBOUNTY_AGY_MODEL` 覆盖；请求标签与 CLI 返回的实际身份分开，未返回的 `reportedModel` 记录 null。真实模型失败保留失败证据，不静默改用 scripted。稳定备用入口仍是上方的 `make test-scripted`。

M3历史收尾停止了Web、Anvil和Kubo，并保留数据。该轮冻结验收为27 PASS / 13 NOT_RUN；当前原型新增实测记录保存在M4目录，验收表按实际证据更新。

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

`MODE=chain` 是 M1 合成数据的真实链上演示，**没有执行 AI 或独立 Python 验收器**，工件只保存在本地；`MODE=scripted` 实际执行 Python、独立验收与 Kubo 上传，两者均不请求模型。`MODE=live` 显式接入本机 agy，模型和链上结果按实际证据标注，见 [LIVE_DEMO.md](docs/LIVE_DEMO.md)。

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

`make up` 支持 `PROFILE=course-local-scripted` 和 `PROFILE=course-local-live`，共用原有 Anvil/Kubo 并等待健康；不启动 Web、Relay、模型、Agent 或 Evaluator。验证结束后默认停止服务，后续按需运行 `make up`。

| 基础设施 | 本机地址 | 数据 |
|---|---|---|
| Anvil，chain ID 31337 | `http://127.0.0.1:8545` | `.local-data/anvil/anvil.json` |
| Kubo 管理 API | `http://127.0.0.1:5001` | `agentbounty-course-local_kubo-data` Docker volume |
| Kubo gateway | `http://127.0.0.1:18081` | 同上；8080 已被其他服务占用 |
| 中文 Web | `http://127.0.0.1:3000/jobs` | `make prototype-web` 单独启动完整产品页；历史`/local`只读 |
| Relay | `http://127.0.0.1:8787` | `make prototype-relay`启动；本地文件持久运行与索引 |

Compose 名为 `agentbounty-course-local`，配置在 `infra/compose.local.yaml`，所有发布端口仅绑定 127.0.0.1。Kubo 以离线模式运行，不加入公共 IPFS 网络，不发布 P2P 端口。普通 Docker bridge 用于本机端口映射；本机 Docker 29 的 internal bridge 在实际验证中没有发布映射，首次失败日志已保留。Anvil 使用默认无价值开发账户，日志关闭账户信息输出。

`make check-services` 先确认服务、健康状态和端口归属，再校验真实 chain ID，按固定 CIDv1 / sha2-256 / raw leaves / 256 KiB chunk 参数上传合成文件并取回比对。这是基础设施检查，不能代替合约、StorageAdapter 或业务验收。

Python 候选执行镜像已固定摘要。当前执行器逐案例新建受限容器，只挂载候选文件；期望结果留在容器外比较。实际验证了无网络、非 root、只读根目录、无 capabilities、时间与输出上限及资源配置；内存/PID 压力实验尚未运行。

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

验收表区分完整 AC 与演示证据；未实际完成的业务验收不得标为通过。已有部署、直接 CLI、中文工作台、受控 scripted 执行与独立验收；真实 CLI 的最新状态见 [LIVE_DEMO.md](docs/LIVE_DEMO.md)。完整 Relay/Indexer/MCP、pending 恢复和重置/导出仍未完成。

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
- M0 / M1 已完成，中文工作台和受控 scripted 演练保留；本轮接入本机 agy CLI，不把完整平台工程、完整课设报告或 P1 增强作为本轮前置条件。
