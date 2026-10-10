# 受控 Python 演练与中文工作台交接

日期：2026-10-10。实施分支：`codex/scripted-demo-workbench`。范围依据为 [ADR-0001](adr/0001-course-local-demo.md)、[ADR-0002](adr/0002-scripted-python-demo.md) 和用户当前的课设演示要求。用户确认模型接入暂缓，后续通过本机 agy 演示。

本轮已形成真实本地闭环：发布固定 Python 任务 → scripted 预设修复 → 公开测试 → Kubo 交付 → 独立 Evaluator 私有案例验收 → 链上分账或退款 → 中文页面查看经复核的证据。所有运行标注 `mode=scripted`、`modelCalls=0`，不将预设修复描述为模型生成。完整 M2 / M3 / P0 尚未完成。

## 运行

```bash
cd /home/cd233/CODE/AgentBounty
make up
make test-scripted
make web
```

打开 `http://127.0.0.1:3000/local`；本地 profile 下 `/` 自动跳转到该入口。`test-scripted` 编译并核对已有部署、补足测试资产，运行存储与执行器检查，再创建三个新任务并复核结果；不会重置已有链或 Kubo 数据。只查看现有记录可运行 `make up`、`make local-build`、`make web`，无需重复创建任务。

```bash
make demo-success MODE=scripted TEMPLATE=dedupe-stable-v1
make demo-success MODE=scripted TEMPLATE=merge-intervals-v1
make demo-reject MODE=scripted
make verify-scripted
# 单项复核：make verify-scripted RUN=<运行输出的 UUID>
```

页面只读，点击“刷新链上证据”重新查询；交易由不同角色的本地 CLI 进程签名。浏览器钱包仅请求账户及 chain ID，没有代签、切链或发送交易。其它保留的上游页面尚未完成本地业务适配。本轮结束已停止 Web、Anvil 和 Kubo，保留容器、链状态、卷和全部证据；结束后使用 Web 终端 Ctrl+C 和 `make stop`。

## 实际结果

同一部署环境 `70f21e0b-5fec-42d0-bd3e-75cbf96a03b3`，chain ID 31337，6 位无价值 BOUNTY。每项预算 100 BOUNTY，各产生六笔成功交易：create、set-budget、approve、fund、submit、complete/reject。

| job | 模板 / 场景 | 公开案例 | 独立私有案例 | 链上结果 | 实际资金变化 |
|---|---|---|---|---|---|
| 4 | dedupe-stable-v1 / success | 4/4 通过 | 6/6 通过 | Completed | Client −100，Provider +90，Evaluator +5，Treasury +5 |
| 5 | merge-intervals-v1 / success | 4/4 通过 | 6/6 通过 | Completed | 同上 |
| 6 | dedupe-stable-v1 / reject | 2/4 通过 | 2/6 通过、4 个 mismatch | Rejected | 资助的 100 全额退还，四角色净变化为 0 |

三项共 18 笔真实交易、18 个工件引用（重复字节可共用 CID）。每项 Escrow 净余额变化为 0，结算 reason 与原始报告 CID 字符串的 keccak256 一致。余额复核使用各项实际历史区块：26→32、32→38、38→44；页面最终同一 RPC 区块 44 查询 jobCount=6 和余额。旧 M1 的 job 1—3 保留，页面明确其没有 Python 运行记录。

原始运行目录均位于 `evidence/m2-20261010-demo/runs/`：

- job 4：`6782f362-a64d-4cf6-9a35-4fe17a2eaa76/`
- job 5：`c7e3fef0-4835-4b21-a188-056ed0a7d5fa/`
- job 6：`a6ce4f5b-f3df-49dd-b402-f25ace103f2e/`

各目录包含 `evidence.json`、CID 命名的原始工件、Provider 源码、`public-execution.json`、独立 Evaluator 源码和执行记录；恢复材料在 `recovery/<environmentId>/job-4.json` 至 `job-6.json`。逐阶段原子保存已知承诺和确认回执；这些恢复材料不代表已实现自动 pending 恢复。

## 实施与复用

| 文件 / 模块 | 实际变化 |
|---|---|
| `fixtures/python-function-repair/` | 两个固定 `solve(payload)` 模板、错误/正确实现、各四个公开与六个私有案例、冻结 policy 和 SHA256；区间仅合并重叠或端点接触，正间隔不合并 |
| `services/executor/` | 宿主可信 JSON 比较器，逐案例新容器，严格输出格式；执行器 CLI stdout 单份 JSON，业务 pass/fail exit 0、基础设施故障 exit 2 |
| `plugin/src/local/demo-schema.ts`、`storage.ts` | Manifest / Report / scope 校验；真实 Kubo 上传后取回，绑定 CID、原始字节、keccak256 和长度，拒绝篡改与重定向 |
| `scripted.ts`、`evaluate.ts` | 预设修复与已知错误交付；独立进程、工作目录和容器验收；通过后 complete，业务失败 reject，基础设施故障不自动 reject |
| `verify-scripted.ts`、`dashboard.ts` | 再核对工件、冻结案例、公开/私有执行记录、RPC 回执和 calldata、角色、历史余额；证据未通过时隐藏代码/报告/结算内容 |
| `frontend/src/app/local/`、`api/local-demo/`、本地组件 | 中文三栏任务工作台、六态、真实日志、代码 diff、测试报告、CID/交易/资金详情；本地路由绕开云登录和 Relay hooks |
| `Makefile`、`scripts/` | scripted 演练、固定入口只读 API、实际命令归档、浏览器检查和已知开发密钥扫描 |

复用 M1 部署清单、真实 ABI、本地 WalletAdapter、写入白名单、角色检查和 CLI。核心合约、原合约测试与三个 npm 锁文件保持固定 Souq 字节；没有新角色、协议、费用或资金语义。

Kubo 离线且仅使用回环 API，固定 CIDv1 / sha2-256 / raw leaves / 256 KiB 分块 / 不包目录。当前单个工件最多 262143 字节，只支持单 raw leaf；原始 JSON 只序列化一次。CID 内容摘要、协议 keccak256 与执行器的 `sha256:<hex>` 分别校验，链上存 CID 字符串承诺，不能从 bytes32 反推出 CID。

候选容器仅挂载只读候选快照，不挂期望结果、测试包、钱包、宿主环境或 Docker socket；UID/GID 65534、无网络、只读根目录、cap-drop ALL、no-new-privileges、默认 seccomp、1 CPU、512 MiB、64 pids、32 MiB tmpfs、1 MiB 文件限制、3 秒外部 watchdog、64 KiB stdout / 32 KiB stderr 上限。限制由实际 Docker inspect 和执行检查记录。内存/PID 压力实验为 **NOT_RUN**。普通 Docker 和本地驱动依赖可信宿主管理员；日志、内容承诺和 Evaluator 签名不能密码学证明 CPU 执行，也不是生产级任意代码托管。

## 验证与失败历史

以下路径均相对 `evidence/m2-20261010-demo/`。`final-summary.json` 汇总最终状态，源码与证据分别由 `SOURCE_SHA256SUMS`、`EVIDENCE_SHA256SUMS` 绑定。

| 实际命令 / 检查 | 结果 | 原始证据 |
|---|---|---|
| `make test-scripted` | 存储 9 项通过；三场景执行和独立 RPC/Kubo 复核通过 | `scripted-e2e-final.json/.log`、三个 run 目录 |
| `RUN_EXECUTOR_DOCKER_TESTS=1 ./scripts/with-env.sh python -m unittest discover -s services/executor/tests -p 'test_*.py' -v` | 11 项通过、0 skip，包括真实 Docker 检查 | `executor-entry-final.json/.log`；更早独立运行见 `executor-validation-metadata.json` |
| 固定工具链 plugin build | PASS | `plugin-build-final.json/.log`，最终 verifier 修改后的再次编译在 `scripted-e2e-final.log` |
| frontend `tsc --noEmit` / `npm run lint` | PASS，保留四个上游 lint warning | `frontend-typecheck.log/.exit`、`frontend-lint.log/.exit` |
| `./scripts/with-env.sh npm --prefix frontend run build` | PASS | `frontend-build.json/.log` |
| 实际本地浏览器检查 | 19 项 PASS，四张真实截图 | `browser-checks.json`、最终时间戳原件与 `screenshots/` |
| 实际停止基础设施后 HTTP 请求 | 503 中文错误、no-store、无占位任务数据 | `api-offline.json`、`web-final-terminal.log` |
| `make stop` | PASS，保留卷 | `final-stop.json/.log` |
| 固定核心/锁文件与已知开发私钥扫描 | PASS；具体扫描范围见报告 | `delivery-check-*.json` |

首次 TypeScript 检查、plugin 编译和存储集成失败均保留日志。存储失败是测试样例缺新增历史余额区块字段，修正后九项通过。首次集成入口遗漏 Docker 测试开关，因此 `scripted-e2e-final.log` 中仍真实记录六项 skip；随后修正 Makefile 设置 `RUN_EXECUTOR_DOCKER_TESTS=1`，独立补跑全部十一项且无 skip，没有改写历史日志，也没有为此重复链上三场景。

浏览器前三次完整 Chromium 启动尝试未完成页面渲染，第四次因测试点击与滚动时序失败，四份 FAIL 原件保留；改用机器已有 Headless Shell 和明确测试滚动时序后通过。没有安装新浏览器或修改宿主代理。19 项检查区分真实 HTTP/RPC 内容和明确标记的客户端负向 fixture：钱包连接拒绝/chain 1、HTML 纯文本、未核验证据隐藏、503 后清旧快照。没有将这些 fixture 描述为真实钱包扩展签名或主网操作；另有实际停止 Anvil 后的 503 HTTP 证据。最终浏览器没有异常或 console error；一次快速刷新取消 fetch 被如实保留。

本轮未修改合约，不重复已通过的 120 项 M1 Foundry 套件；其历史日志仍在 `evidence/m1-20261010-chain/`。本轮 seed/deploy 复用检查也在该目录新增独立记录。前端构建仍保留上游 Privy 静态页面 warning、Google 字体下载依赖和已有依赖审计告警；早期 `frontend-checks.json` 中 build/browser 的 NOT_RUN 是当时快照，最终状态由后续实际证据补充。

## 当前边界与后续

本轮只验证三个场景各一次，没有完成连续十次稳定性、完整展示时效统计或 NFR 性能验收。完整 Relay / RPC Indexer / MCP、本地浏览器创建与签名交易、自动接单、pending 崩溃恢复、重置/导出、验收者离线恢复、资助后注入基础设施故障的链上恢复实验仍未完成；相关 AC 保留 NOT_RUN。执行器虽已实际区分基础设施故障，未把单元层结果提升为完整 AC-36。

scripted 成功只复制冻结 reference，故障路径保留错误实现；没有 LLM 工具循环、重试或模型成本。后续接本机 agy 时需先核对其本地调用方式、模型和受控补丁接口，再保留实际模型请求/补丁/公开测试/独立验收证据，继续沿用现有资金与验收语义。模型接入完成之前 AC-21 保持 NOT_RUN；不会静默用 scripted 成功替代模型失败。

API 固定执行项目内 Node 与 dashboard 程序，不接受请求提供的命令/路径，15 秒超时、2 MiB 输出上限、no-store。当前恢复/执行记录可人工核查，但进程异常后应先按已知 txHash 查询状态；不要直接重复资助或结算。演练锁遗留需先检查已有进程和交易。密钥扫描只覆盖五个公开 Anvil 开发私钥及助记词，不是通用秘密检测器；本轮未接入模型凭据、未读取宿主认证。
