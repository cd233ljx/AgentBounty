# 第三方来源与许可

AgentBounty 基于 [s0nderlabs/souq](https://github.com/s0nderlabs/souq/tree/6bf174a1fc45564ddc39551cb9225dd8abba0b81) 的固定提交 `6bf174a1fc45564ddc39551cb9225dd8abba0b81`。保留原 [Apache-2.0 许可证](LICENSE)、原 Git 历史、[README](docs/upstream/README.md) 与开发说明。变更范围见[上游差异](docs/UPSTREAM_DIFF.md)。上游仓库内的名称、图标和展示素材沿用原出处，作者未参与本地适配的维护。

## 合约与工具

[合约依赖清单](contracts-dependencies.json)固定版本和提交，安装时保留各自的许可证。运行工具与容器版本见 [versions.json](versions.json) 和 [镜像清单](infra/images.json)。

| 依赖 | 版本 | 许可证 |
| --- | --- | --- |
| [forge-std](https://github.com/foundry-rs/forge-std/tree/77041d2ce690e692d6e03cc812b57d1ddaa4d505) | 1.9.7 | MIT 或 Apache-2.0 |
| [OpenZeppelin Contracts](https://github.com/OpenZeppelin/openzeppelin-contracts/tree/e4f70216d759d8e6a64144a9e1f7bbeed78e7079) | 5.3.0 | MIT |

## 应用依赖

源码分发不包含 node_modules。依赖树由 [frontend](frontend/package-lock.json)、[plugin](plugin/package-lock.json) 和 [relay](relay/package-lock.json) 的锁文件记录。安装后查看具体版本随附的许可文本。

前端锁定的 `@reown/appkit` 1.8.9 采用 Reown Community License Agreement，`@walletconnect/core` 2.22.4 采用 WalletConnect Community License Agreement。两者条款分别位于 `frontend/node_modules/@reown/appkit/LICENSE.md` 与 `frontend/node_modules/@walletconnect/core/LICENSE.md`。相关子依赖可能采用其他版本。商业使用或分发构建产物前，请逐项核对实际打包的依赖及适用条款。本清单未覆盖全部传递依赖。

## 字体与样例

- Google Sans、Noto Sans SC、Google Sans Code 按 SIL OFL 1.1 随附，见[字体来源与许可](frontend/public/fonts/google/README.md)。
- 上游保留的 [Ioskeley Mono](https://github.com/ahatem/IoskeleyMono) 字体附有 [SIL OFL 1.1](frontend/src/fonts/IoskeleyMono-OFL.txt)。
- Python 教学样例位于 [fixtures](fixtures/python-function-repair/)。README 截图由本地工作台使用示例数据生成。
- [原始规格交接包](docs/spec-bundle/)保留原文和 SHA256SUMS。工程规格和当前任务索引见 [SPEC](docs/SPEC.md) 与 [TASKS](docs/TASKS.md)。
