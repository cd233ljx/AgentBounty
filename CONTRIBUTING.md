# 参与开发

从 [README](README.md#本地运行) 准备工具链。开发分支只使用本机回环地址、Anvil 31337 和测试资产。请保留上游出处和许可证，修改源自 Souq 的文件时保留或添加醒目的修改声明。

## 提交前验证

在仓库根目录运行以下命令。请在独立的开发副本中执行构建，以免覆盖运行中的服务依赖。

```sh
make doctor
make check
git diff --check
```

`make check` 包含三个模块的类型检查、前端 lint、合约测试、插件编译、Node 测试和前端生产构建。钱包和 MCP 的部分测试需要实际部署，查看输出中的跳过项。涉及执行器、工件或结算时，在独立环境中追加本地集成验证。

```sh
make up
make test-scripted
RUN_PROTOTYPE_MCP_READONLY=1 ./scripts/with-env.sh node --test plugin/dist/local/wallet.test.js plugin/dist/local/prototype/mcp.stdio.test.js
make stop
```

集成验证会写入本地链和 Kubo。失败时也请执行 `make stop`，保留数据卷。不要在其他写入任务运行期间操作同一开发账户。

## 提交变更

- 聚焦一个问题，说明复现方式、改动和测试结果。明确列出跳过或未执行的检查，原始证据留在本机。
- 核心协议、角色、合约或资金语义变更先在 [docs/adr](docs/adr/) 记录决策。前端修改遵循 [frontend/AGENTS.md](frontend/AGENTS.md)。
- 用简体中文写提交说明。检查暂存区的文件清单，避免提交部署数据、凭据、运行证据或真实用户截图。
- 安全问题按 [SECURITY.md](SECURITY.md) 私下报告。
