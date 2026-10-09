# 上游基线与环境差异

本轮范围：创建项目、恢复依赖、验证构建及测试、准备本地基础设施。M1 部署、钱包、Agent 与应用本地适配尚未实施。

- 来源：`https://github.com/s0nderlabs/souq.git`
- 固定提交：`6bf174a1fc45564ddc39551cb9225dd8abba0b81`
- 本地分支：`setup/course-local`；远端命名为 `upstream`。
- 原始 SPEC 包：`docs/spec-bundle/`，SHA256SUMS 已逐项通过。
- 指定源码 blob：`evidence/m0-20261009-environment/baseline-checks.json` 已通过。
- 原始 README / AGENTS 保存在 `docs/upstream/`；Apache-2.0 LICENSE 保留。

| 模块 | 上游入口 | 环境处理 | 本地业务限制 |
|---|---|---|---|
| contracts | Foundry / solc 0.8.28 / Cancun / via-IR | 恢复缺失 lib，锁定依赖提交；项目内 Foundry 与 solc | 不执行上游 Sepolia 部署脚本 |
| plugin | package-lock.json / npm run build | Node 22.23.2，npm 10.9.8，npm ci | 保留上游配置，尚需 EOA / StorageAdapter；不要启动或注册全局 MCP |
| relay | package-lock.json / npm run typecheck / Wrangler | 同一 Node/npm；独立本地 Wrangler 配置 | x402、faucet、作者云 API 等尚待 M2 适配 |
| frontend | package-lock.json / Next 16.2.1 | 同一 Node/npm；检查 TypeScript、生产构建及 lint | 尚需本地钱包、部署清单、网络与 Relay 适配 |

## 实际结果

| 检查 | 结果 | 证据（位于 evidence/m0-20261009-environment/） |
|---|---|---|
| 原始包 SHA256 / 指定源码 blob | PASS | baseline-checks.json；原始包 SHA256SUMS |
| 核心合约编译 | PASS，64 个文件 | contracts-build.log |
| 上游合约测试 | PASS，2 套共 101 项 | contracts-test.log |
| plugin build | PASS | application-plugin-build.log |
| relay typecheck | PASS | application-relay-typecheck.log |
| frontend TypeScript / build / lint | PASS，lint 保留 4 warning | application-frontend-*-final.log / application-frontend-build.log |
| Wrangler 本地配置打包 dry-run | PASS | relay-bundle.log |
| Anvil chain ID / Kubo 内容往返 | PASS | infrastructure-smoke.log |
| Python 受限容器执行 | PASS | python-sandbox-smoke.log |
| 环境 doctor | PASS | doctor.log |

首次 npm ci 因网络 EIDLETIMEOUT 失败，后续限并发/超时重试安装通过；锁文件字节保持不变。首次前端 lint 与缺 Privy 的构建失败均保留原始日志，未删除失败测试、伪造 app ID 或关闭 lint 规则。

## 前端最小构建兼容

修改 7 个前端文件：`providers/index.tsx` 在无 Privy app ID 时只挂标准 Wagmi/Query；`components/nav.tsx` 禁用登录并提示；`app/create/page.tsx` 与 `app/faucet/page.tsx` 明示配置缺失；`app/skill.md/route.ts` 延迟远端读取到真实请求；`components/agent-picker.tsx` 和 `hooks/use-relay.ts` 修复 hooks lint 错误。完整 diff 为 `application-compatibility.patch`，理由和复核记录为 `application-summary.md`。

这些是构建兼容，不代表本地钱包、业务链配置或去作者云依赖已完成。上游 useWallets 未挂 Privy provider 的 warning、4 个 lint warning 和 Google 字体的构建网络依赖仍如实保留。

## 依赖恢复差异

上游忽略 `contracts/lib`，没有 .gitmodules / Foundry 依赖 lock。此次选用兼容稳定 tag forge-std v1.9.7 和 OpenZeppelin v5.3.0 并固定实际 commit；这是本课设的依赖选择，不能声称是原作者准确版本。Foundry、solc 下载与可执行文件 SHA256 已核对；核心合约、测试、Foundry 配置、部署脚本不改动。

安全扫描为 frontend 70（critical 1 / high 27）、plugin 21（critical 1 / high 11）、relay 11（high 5）项告警。原始报告已保留，尚未完成可达性验证或升级；npm audit 的 exit 1 是取得有告警的报告。后续安全升级独立记录，不篡改此轮基线。

本次只完成环境准备，不执行 SPEC 的 M1—M4。40 个完整 AC 状态保持 NOT_RUN，本轮局部构建与基础设施证据单列，避免把环境检查当作完整产品验收。

## 工具及基础设施

宿主默认 Node / Python 不改动。项目 wrapper 选择固定 Node 22；Foundry 与 solc 放在 `.tools/`。执行器使用 Python 3.11 镜像，Anvil/Kubo 使用固定 digest 的 Compose。它们只绑定宿主 127.0.0.1，不注册开机服务。Kubo gateway 使用 18081，避开本机已占用的 8080；离线模式无公共 IPFS 引导。

## 来源及文档

安装说明核对过 [Foundry 官方发布](https://github.com/foundry-rs/foundry/releases/tag/v1.8.5) 与 [Kubo 官方 Docker 文档](https://docs.ipfs.tech/install/run-ipfs-inside-docker/)。工具精确版本、依赖提交和镜像 digest 将写入根目录 `versions.json`，应用 / 合约安装结果由独立证据文件记录。

统一 `make bootstrap` 与 `make typecheck lint test build` 全部实际运行 exit 0；最终 doctor / Relay dry-run 通过，基础设施停启后原 CID 内容可取回。服务在交接前已停止，数据保留。汇总为 `evidence/m0-20261009-environment/environment-summary.json`。
