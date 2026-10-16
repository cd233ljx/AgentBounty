# 真实 agy CLI 课程演示交接

日期：2026-10-10。范围：在现有受控 Python、Kubo、独立 Evaluator 和真实本地链结算之上接入本机 agy CLI。用户本轮只要求真实 CLI 接入，不扩展完整平台工程或课设报告；历史 [SCRIPTED_DEMO.md](SCRIPTED_DEMO.md) 与原 SPEC 保留。核心合约、六态、角色、手续费和 CID 字符串承诺沿用原语义。

本轮真实 agy 演示子集完成：两个模板的实际生成、公开测试、Kubo 交付、独立私有验收、链上结算和独立证据复核均通过；24 项 adapter/证据/Storage 测试、前端类型/lint/生产构建、25 项浏览器检查和 scripted 退款回归均有真实证据。AC-21 已按两个完整 live 结果归档 PASS，完整验收表 27 PASS / 13 NOT_RUN；完整 M3 / P0 仍未完成。首次 `make test-live` 的最后 verifier 参数错误导致整体 exit 2，原件保留；修复后只独立复核已有结果，没有为修复入口重复模型或交易。

## 入口与先决条件

```bash
cd /home/cd233/CODE/AgentBounty
make up PROFILE=course-local-live
make test-live
make web
```

只运行一个模板：`make demo-success MODE=live TEMPLATE=dedupe-stable-v1` 或 `TEMPLATE=merge-intervals-v1`。复核已有 live 运行：`make verify-live`，或 `make verify-live RUN=<实际 UUID>`。浏览器仍打开 `http://127.0.0.1:3000/local`，交易由独立角色 CLI 签署；网页保持只读。结束时 Web 终端 Ctrl+C，再 `make stop`，保留链和 Kubo 数据。

本轮交接时服务已停止。查看已有结果使用 `make up PROFILE=course-local-live`、`make verify-live`、`make web`，不必再次调用模型；`test-live` 会创建新的任务并请求模型。

`PROFILE=course-local-live` 仅复用本项目基础设施，不自动请求模型、不重置已有链。只有 `test-live` 或显式 `MODE=live` 请求真实模型。每次新建任务并保存 `evidence/m3-20261010-agy/runs/<UUID>/`；scripted 原件与 `evidence/m2-20261010-demo/runs/` 保留。稳定备用使用 `make test-scripted`，模式持续明确标记，不能将模型失败暗中替换成 scripted 成功。

本机命令入口 `/home/cd233/.local/bin/agy` 是已有代理 wrapper，执行 `/home/cd233/.local/lib/antigravity/agy`。实际探测版本 1.3.3；服务器历史运行文档仍写 1.1.14。使用已有 CLI 正常环境和登录状态，未读取、复制、修改认证文件，不改变代理、宿主工具链或 CLI 配置。live 适配器默认请求 `gemini-3.8-flash-low`，可用 `AGENTBOUNTY_AGY_MODEL` 显式覆盖；记录 `requestedModel`，而未在 CLI 返回值中取得的实际身份 `reportedModel` 保持 null。页面的请求模型标签不作为供应商实际返回身份的证明。第二次纯文本 smoke 使用 CLI 默认选择，与正式 live 适配器的请求配置分开记录。

## 已验证的 CLI 行为

公开入口 `agy --help`、`agy models`、`agy agents`、`agy help agents` 已实际运行，原始 stdout/stderr 位于 `evidence/m3-20261010-agy/cli-probe/`。当前 agents 列表为空，公开子命令仅支持列举，没有 tools=[] 的配置参数。

| 探测 | 实际结果 | 证据 |
|---|---|---|
| `--output-format json --json-schema` 纯文本请求 | exit 0、status SUCCESS；structured_output.solution 返回嵌套 JSON 字符串；usage 已提供 | `cli-probe/request.json`、`stdout.raw`、`stderr.raw`、`metadata.json`、`probe-analysis.json` |
| `--mode plan --sandbox --output-format stream-json`，无 schema | exit 0；单份最终 JSON 包含 Python solution；仅 user_input / agent_response step，未出现工具 step；空工作目录保持为空 | `cli-probe-stream/` 同名原件与 `event-shapes.json` |
| wrapper 与实际二进制身份 | 实际 SHA256 已保存，命令路径未改动 | `cli-probe-stream/cli-identity.json` |
| 去重 live 修复 / 公开测试 / 独立验收 / 结算 | job 7，CLI 生成 1 次，公开 4/4、私有 6/6；Completed，90/5/5 分账 | `runs/c20d5816-fef4-46e1-9547-aedf44c6604b/evidence.json` 及原始请求/响应/执行记录 |
| 区间 live 修复 / 公开测试 / 独立验收 / 结算 | job 8，CLI 生成 1 次，公开 4/4、私有 6/6；Completed，90/5/5 分账 | `runs/d9bf0c2d-71d6-4b88-89db-005cca987d87/evidence.json` 及原始请求/响应/执行记录 |
| live adapter / live 证据 / Storage 最终测试 | 24 PASS、0 fail、0 skip；首次 22 项原件保留 | `adapter-tests-final.json/.log`；历史 `adapter-tests-first.json/.log` |
| 最终 plugin build | PASS，exit 0；保留首次 TypeScript 失败原件 | `plugin-build-final.json/.log`、`plugin-build-initial-failure.log` |
| 最终前端类型 / lint / 生产 build | PASS，均 exit 0；本轮各次前端类型检查均通过 | `frontend-types-unverified-model.json/.log`、`frontend-lint-unverified-model.json/.log`、`frontend-build-verified-model-final.json/.log`；早期 PASS 见 `frontend-types-ui.json/.log` |
| 首次 `make test-live PROFILE=course-local-live` | FAIL，整体 exit 2；模型运行成功，最后 verifier 尚不识别 `--mode live` | `live-e2e-first.json`、`live-e2e-first.log`，不改写历史结果 |
| 修复参数后的 `make verify-live` | PASS，exit 0；仅 jobs 7 / 8，两次 CLI 生成、十二笔交易、十二个工件引用 | `live-verify-final.json/.log`，不重复模型或已确认交易 |
| 既有 scripted 与新 live 一起复核 | PASS，jobs 4 / 5 / 6 / 9 为 scripted，7 / 8 为 live | `historical-and-live-verify.json/.log` |
| scripted 错误交付退款回归 | PASS；新 job 9 私有验收失败、100 BOUNTY 全额退 Client | `scripted-refund-regression.json/.log`，run 原件留在 m2 根目录 |
| live 工作台浏览器验证 | 25 PASS，0 console error，六张真实截图 | `browser-live-final.json/.log`、`browser-checks.json`、`screenshots/` |
| 最终交付扫描 | PASS，exit 0；七个冻结基线与指定已知开发密钥/助记词扫描通过 | `delivery-scan-final.json/.log`，扫描限制见报告 |
| 最终停止 | Web Ctrl+C exit 130，`make stop` exit 0；数据保留 | 终端实际记录、`final-stop.json/.log` |

同一环境 `70f21e0b-5fec-42d0-bd3e-75cbf96a03b3`、本地 chain ID 31337，两个新 job 各产生六笔已确认交易和六个工件引用，共十二笔交易、十二个引用。各任务 100 BOUNTY 的真实历史余额变化为 Client −100、Provider +90、Evaluator +5、Treasury +5、Escrow 0；历史区块分别 45→51、51→57。报告 CID 字符串承诺与实际结算 calldata reason 一致。

退款回归 job 9 的 run 为 `d0830c6e-f2ab-4441-ab73-c258757eff93`，`mode=scripted`、模型调用 0 次，原件位于 `evidence/m2-20261010-demo/runs/`，不混入十二笔 live 交易的统计。独立失败报告触发真实 reject、Client 收回全部预算。最终浏览器截图覆盖 1366×768 和 1920×1080 的 live 时间线、成功 diff 和拒绝报告；首次浏览器检查碰到并行刚创建的 Open job 9，历史场景筛选修正后通过，失败原件 `browser-live.json/.log` 保留。

stream-json 每行独立解析，事件字段为 `event`：`init`、`step_update`、`result`。终局为 `result.status=SUCCESS`，代码来自严格解析的 `result.response` JSON。usage 实际含 input_tokens、output_tokens、thinking_tokens、cache_read_tokens 和 total_tokens；不公开模型隐藏推理内容。失败字段和未经观察的 step 类型不能假定其语义。首次 schema 探测发现嵌套格式问题，属于能力调查记录，不计为正式 live 任务失败。

运行中的 `modelCalls` 表示受控编排器实际启动的 CLI 生成次数，`invocationSemantics=cli-generations`；不将其解释为 CLI 内部向供应商发出的 API 请求数。最多三轮受控修复，每轮源码只写入候选白名单文件并通过新容器执行公开测试；每次真实请求及失败结果单独归档。这次两个任务均首轮公开测试通过，未产生第二轮候选。

运行记录中的 `binarySha256` 绑定实际执行入口 wrapper 文件；它不代表 wrapper 内 exec 的原生二进制。两者的路径、大小和 SHA256 分别保存在 `cli-probe-stream/cli-identity.json`，没有把脚本 digest 当成模型本体或原生程序身份。

## 权限、模型和失败边界

实际 CLI stderr 说明：禁用 slash command expansion 时 `--mode plan` 无效。未禁用 expansion 的第二次探测中 plan 被记录为 system command，但 `init.permission_mode` 仍为 always-proceed，工具目录包含文件、终端、MCP 等工具。`--mode plan --sandbox` 不能证明工具被禁用或宿主文件完全隔离。适配器收到工具/未知事件即停止并拒绝结果；本轮两个实际 live 响应仅出现 user_input / agent_response。事件检查不能证明未来工具动作绝不会在停止前发生，CLI 不作为敌对输入的强隔离环境。

模型只处理合成样例和公开测试，不提供参考实现、私有验收案例、角色私钥、模型凭据或宿主认证。模型输出代码不在可信进程 import/exec/eval，继续通过既有受限容器执行，由容器外驱动器比较输出。Provider 自报公开测试结果不能决定付款，Evaluator 使用独立进程、工作目录、冻结规则和钱包。模型请求/响应、每轮失败与最后退出原因需完整保存；基础设施故障不自动 reject。

纯文本探测的首次内部 CLI 日志含用户标识模式，原件保留在 gitignored `.runtime/agy-probe-private/` 且权限 0600，公开证据仅保留 `agy-cli.redacted.log`。探测请求、原始 stdout/stderr 和元数据未改写。当前适配器将原始 stderr 按 run/attempt 保存到 ignored `.runtime/agy-diagnostics/`、文件权限 0600，公开 invocation 只记录结束状态、错误分类和字节计数；请求和响应原件保存在本轮 run 目录。交付扫描覆盖 m3 公开证据和 CLI 探测文件，只检查指定公开 Anvil 开发密钥/助记词，不是通用秘密检测器。

## 证据记录

新增检查保存在本轮目录，历史默认目录和同名覆盖保护继续保留：

```bash
AGENTBOUNTY_EVIDENCE_DIR=evidence/m3-20261010-agy \
  ./scripts/with-env.sh python scripts/record-demo-check.py live-validation -- make test-live
AGENTBOUNTY_EVIDENCE_DIR=evidence/m3-20261010-agy \
  ./scripts/with-env.sh node scripts/check-demo-delivery.mjs
```

`AGENTBOUNTY_EVIDENCE_DIR` 只能指向本项目 `evidence/` 下的子目录；label 已存在时拒绝覆盖。当前没有自动 pending 恢复，结果不确定时先按已有 txHash 查询，不能直接重复资助或结算。完整 Relay/Indexer/MCP、连续十次稳定性、平台退出与重置/导出仍按原任务状态保留 NOT_RUN，不作为本轮真实 CLI 接入的完成前置条件。首次失败日志、原 scripted 证据、链/Kubo 数据和恢复材料保留，源码与公开证据分别按 `SOURCE_SHA256SUMS`、`EVIDENCE_SHA256SUMS` 归档。
