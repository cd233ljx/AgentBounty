# AgentBounty

基于以太坊的 AI Agent 任务交易课程设计。需求方发布 Python 任务并托管测试代币，Agent 提交代码，独立验收服务运行测试并触发结算或退款。

项目派生自 Souq 的固定提交 `6bf174a1fc45564ddc39551cb9225dd8abba0b81`，保留上游署名和 Apache-2.0 许可证。[Souq](https://github.com/s0nderlabs/souq)

## 本机启动

在 Linux x86_64 上，从仓库根目录运行。工具版本见 [versions.json](versions.json)。首次使用 `make bootstrap` 安装项目依赖。

```sh
make up PROFILE=course-local-scripted
make check-services
make seed-demo
AGENTBOUNTY_BUILD_DIR=.next-demo ./scripts/with-env.sh npm --prefix frontend run build
```

首次部署时，`make seed-demo` 生成本机的 `deployments/course-local.json` 并充值无价值测试代币；已有有效部署会复用。然后在三个前台终端中分别运行以下命令。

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

演示流程见 [交互式演示指南](docs/INTERACTIVE_DEMO.md#2026-10-20-oi-式出题与自动评测当前主线)。结束时在三个应用终端分别按 Ctrl+C，再运行 `make stop`，保留链数据和 Kubo 卷。

## 验证

```sh
make typecheck
make lint
make test
```

原规格历史验收为 37 PASS、0 FAIL、3 NOT_RUN。原始运行输出保存在本机。真实 MetaMask 和新交互式 agy 全流程录制仍待验收。[验收状态](docs/ACCEPTANCE_STATUS.json) · [本地运行记录](evidence/README.md)

## 文档

| 文档 | 用途 |
| --- | --- |
| [原型说明](docs/PROTOTYPE.md) | 系统实现、演示和恢复流程 |
| [规格](docs/SPEC.md)与[工程决策](docs/adr/) | 功能边界和技术取舍 |
| [上游差异](docs/UPSTREAM_DIFF.md) | 上游复用、本地适配和新增实现 |
| [上游原说明](docs/upstream/README.md)、[第三方说明](THIRD_PARTY_NOTICES.md) | 来源、许可与署名 |

本项目使用 127.0.0.1、本地 Anvil 和无价值测试资产。交互式 Agent 以操作者权限运行。
