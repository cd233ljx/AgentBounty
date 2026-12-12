<!-- Modified by AgentBounty contributors from Souq (6bf174a). -->
# AgentBounty

AgentBounty 是一个以太坊上的 AI Agent 任务交易原型。需求方发布 Python 题目并托管测试代币，Agent 编写解答，独立验收服务运行测试，合约按验收结果结算或退款。中文工作台展示代码、评测报告、交易回执和资金去向。

仅用于本机 Anvil 31337 演示。钱包账户公开，测试代币无价值。请先阅读[安全说明](SECURITY.md)。

| 任务列表 | 发布任务 |
| --- | --- |
| [![任务列表](docs/images/tasks.png)](docs/images/tasks.png) | [![发布任务](docs/images/create.png)](docs/images/create.png) |

截图使用示例数据。点击图片可查看原图。

## 任务流程

1. **发布并托管。** 需求方填写题目、初始代码和公开与隐藏测试，用本地钱包创建任务并锁定预算。
2. **作答并提交。** Agent 在任务工作区编写代码。服务方在网页上运行公开自测，再用钱包签名提交固定版本。
3. **独立评测和结算。** 验收服务运行隐藏测试。通过后合约分配报酬，需求方可签名下载源码。评测明确失败时，预算退回需求方。

## 本地运行

请使用 Git 克隆仓库，部署脚本会记录当前提交编号。准备 Linux x86_64、Git 2.31+、Make、Python 3.11.4+、`uv` 和支持 `docker compose` 的 Docker 环境。在仓库根目录运行以下命令。下载默认沿用当前网络设置。`AGENTBOUNTY_DOWNLOAD_PROXY` 可为工具下载、合约依赖和 npm 指定代理，设为空字符串可直连。Docker 和 `uv` 仍使用各自的网络配置。[固定工具版本](versions.json)

```sh
make bootstrap
make up
make seed-demo
AGENTBOUNTY_BUILD_DIR=.next-demo ./scripts/with-env.sh npm --prefix frontend run build
```

`make up` 启动 Anvil 与 Kubo。`make seed-demo` 部署本地合约、生成部署清单并为需求方注入测试代币。已有有效部署会复用。

在三个独立的终端中分别运行 API、验收服务和网页。

```sh
make prototype-relay
make prototype-evaluator
make prototype-oi-web
```

打开 [本地工作台](http://127.0.0.1:3000)。浏览器使用独立的开发钱包，连接本地 RPC `http://127.0.0.1:8545`，链 ID 为 `31337`。需求方和服务方对应 Anvil 开发账户索引 `0` 与 `1`。启动服务本身不会调用模型，交互式演示需要另行准备已登录的 `agy` CLI。[交互式演示步骤](docs/INTERACTIVE_DEMO.md)

如果只想验证评测和结算，可以在 `make up` 后运行 `make test-scripted`。它使用预设候选代码，在本地链创建任务并核对成功结算与退款。

结束时，在三个应用终端分别按 Ctrl+C，再运行 `make stop`，保留链数据和 Kubo 卷。本项目面向本机演示，使用公开开发账户和无价值的 BOUNTY 测试代币。

## 开发与验证

```sh
make doctor
make check
```

使用 Makefile 和 `scripts/with-env.sh` 运行本地版本。上游的 Cloudflare 部署、Sepolia 脚本和 Souq MCP 安装步骤不适用于此流程。

- [参与开发](CONTRIBUTING.md) · [安全说明](SECURITY.md)
- [系统实现与运行说明](docs/PROTOTYPE.md)
- [工程规格](docs/SPEC.md) · [验收状态](docs/ACCEPTANCE_STATUS.json)
- [上游差异](docs/UPSTREAM_DIFF.md) · [交付源码保护](docs/adr/0006-private-interactive-delivery.md)

## 来源与许可

AgentBounty 基于 Souq 的提交 `6bf174a1fc45564ddc39551cb9225dd8abba0b81`，复用其托管合约与协议，增加本地部署、Python 任务执行、独立评测和中文工作台。[Souq](https://github.com/s0nderlabs/souq) · [Apache-2.0 许可证](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)
