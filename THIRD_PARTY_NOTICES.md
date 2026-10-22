# 来源与许可证记录

AgentBounty 基于 [s0nderlabs/souq](https://github.com/s0nderlabs/souq/tree/6bf174a1fc45564ddc39551cb9225dd8abba0b81) 提交 `6bf174a1fc45564ddc39551cb9225dd8abba0b81`。根目录保留原 Apache-2.0 LICENSE 和原 Git 历史；原 README / 开发说明保存在 `docs/upstream/`。本项目的环境、文档与构建兼容改动记录在 `docs/UPSTREAM_DIFF.md`。

| 合约依赖 | 固定来源 | 许可证 |
|---|---|---|
| forge-std 1.9.7 | foundry-rs/forge-std，`77041d2ce690e692d6e03cc812b57d1ddaa4d505` | MIT / Apache-2.0；保留仓库原许可证 |
| OpenZeppelin Contracts 5.3.0 | OpenZeppelin/openzeppelin-contracts，`e4f70216d759d8e6a64144a9e1f7bbeed78e7079` | MIT；保留仓库原许可证 |

三个 npm package-lock.json 保留上游原字节；实际直接依赖版本与安装来源见 `evidence/m0-20261009-environment/node-dependencies.json`，对应包的许可证随 node_modules 安装保留。工具与镜像来源、版本及摘要见 `versions.json` 和 `infra/images.json`。本轮未开展完整传递依赖许可证审计，不将本来源记录视为审计报告。

用户提供的规格交接包单独保存在 `docs/spec-bundle/`，原文件未修改并已核对 SHA256SUMS；开发入口采用整理后的 `docs/SPEC.md` 与 `docs/TASKS.md`。当前按用户确认的本地课设原型范围交付，原完整规格未运行的验收项仍在验收表中明列。

界面本地提供 Google Sans、Noto Sans SC 和 Google Sans Code，保留官方字体文件与 SIL Open Font License 1.1 原文。来源、下载地址、Unicode 分片和文件摘要见 [字体说明](frontend/public/fonts/google/README.md) 与 `frontend/public/fonts/google/sources.json`；三份 OFL 文本随字体入库。未修改字体内容。
