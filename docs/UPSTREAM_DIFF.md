# AgentBounty 与 Souq 的差异

基线为 [Souq 6bf174a](https://github.com/s0nderlabs/souq/tree/6bf174a1fc45564ddc39551cb9225dd8abba0b81)。保留原始 Git 历史、[Apache-2.0](../LICENSE)、[上游 README](upstream/README.md) 与开发说明。当前演示从[仓库首页](../README.md)启动。

## 主要改动

| 模块 | 复用与改动 |
| --- | --- |
| 合约 | 保留上游托管合约、角色、状态、费用和原测试。新增 MockBounty、Anvil 部署与本地交易测试。合约依赖由本项目选定并锁定到提交。 |
| 钱包与运行 | 新增 `plugin/src/local/`。本地部署使用公开开发账户，交互式任务由需求方和服务方用浏览器钱包确认。区分脚本演练、后台模型和交互式作答。 |
| 同步与服务 | 本地 Node API 提供任务查询、签名挑战、角色工具、链上日志索引和恢复。磁盘保存状态，Kubo 离线保存工件。上游 Cloudflare Relay 不参与本地演示。 |
| 验收 | 增加两个 Python 模板、自定义题目、容器执行器、独立验收和交付承诺校验。新交互任务加密存储源码，结算后由需求方签名领取。 |
| 前端 | 增加中文任务列表、发布与评测工作台、本地字体和同源 API 代理。上游页面拆分到 `upstream-*` 组件，修正无 Privy 配置时的构建和 Hooks 问题。 |
| 工程 | 新增固定工具链、镜像摘要、Make 命令、CI 和本地运行文档。三个 npm 锁文件保留基线内容。 |

## 入口与限制

本地运行使用 `scripts/with-env.sh` 和 Makefile。前端默认使用本地页面。上游页面需显式选择 `souq-upstream`，其外部服务、Sepolia 地址与钱包配置均不属于本项目演示。上游的 `plugin/src/index.ts`、`relay/`、`contracts/script/Deploy.s.sol` 和 Souq 技能仅供对照。

合约部署、执行器和网络依赖的固定版本见 [versions.json](../versions.json)。历史 M0 依赖扫描曾报告高危及严重告警，本次未完成依赖升级和可达性审计。只在受信本机使用。

## 设计与验证

- [本地链](adr/0001-course-local-demo.md) · [脚本演练](adr/0002-scripted-python-demo.md) · [模型适配](adr/0003-agy-cli-live-demo.md)
- [本地协调服务](adr/0004-complete-local-prototype.md) · [自定义评测](adr/0005-custom-oi-evaluation.md) · [源码交付](adr/0006-private-interactive-delivery.md)
- [实现入口](PROTOTYPE.md) · [任务清单](TASKS.md) · [历史验收表](ACCEPTANCE_STATUS.json) · [第三方声明](../THIRD_PARTY_NOTICES.md)

完整克隆可从仓库根目录核对逐文件修改。

```sh
git diff --find-copies-harder --stat 6bf174a1fc45564ddc39551cb9225dd8abba0b81 HEAD
```
