# 完整本地原型

本轮按“完整原型即可，不用太复杂”实现，范围依据 [ADR-0004](adr/0004-complete-local-prototype.md)。保留 Souq 托管合约、角色及资金语义，使用项目内文件原子保存查询投影、一次性签名挑战、运行事件和交易恢复日志。无需云 Relay、SQL 数据库或作者服务。新记录位于 `evidence/m4-20261011-prototype/`，已有 M0—M3 材料保留。

截至 2026-10-11，完整轻量本地原型已交付，所有本任务服务已停止且数据保留。最终结果见 [final-summary.json](../evidence/m4-20261011-prototype/final-summary.json)。原 SPEC 为 37 PASS / 0 FAIL / 3 NOT_RUN，剩余 AC-23/26/34 明列于文末；本地原型完成不代表生产交付或全部验收通过。

## 启动与操作

以下命令从项目根目录运行，仅面向已有本项目部署和保留数据。先启动 Anvil/Kubo，再使用固定工具链编译，最后检查实际服务：

```bash
make up PROFILE=course-local-scripted
make local-build
cd frontend
../scripts/with-env.sh npm run build
cd ..
make check-services
```

分别在两个终端执行：

```bash
make prototype-relay
make prototype-web
```

打开 `http://127.0.0.1:3000/jobs`。API 为 `http://127.0.0.1:8787`，RPC 为 `http://127.0.0.1:8545`，Kubo 管理 API/gateway 为本机 5001/18081。Web 代理 `/api/prototype/*` 只转发固定本地 API，管理 API 不直接提供给浏览器。

浏览器钱包需连接本地 Anvil 31337；默认观察者可以查询数据。需求方账户按 `/api/prototype/config` 公共部署清单中的 Client 地址使用，在创建页依次准备材料、创建任务、设置预算、授权及资助。准备不发送资金交易，create/budget/approve/fund 四个交易步骤分别显示，页面刷新后先查询原交易。已保存 nonce/意图但未取得 hash 时，先扫描原账户及原 nonce 的交易并解码核对，不以新任务替代。服务方连接 Provider 地址后在任务页启动 scripted 或 live 运行。仅点击 live 或使用显式 live 命令会调用已有本机 agy；启动基础设施、Web、Relay 或只读查询均不调用模型。

市场、任务详情、Agent 目录、运行管理、证据导出及演示入口均已接入本地 API。原 `/local` 工作台继续提供历史对照；已确认的历史任务不会被页面访问重新执行。

独立业务入口不依赖 Web/Relay，仍需 RPC/Kubo 和执行镜像可用。前两条实际创建新任务，必须在无其他钱包写入测试时执行；live 还会调用模型：

```bash
make prototype-scripted TEMPLATE=dedupe-stable-v1
make prototype-live TEMPLATE=merge-intervals-v1
make prototype-mcp ROLE=provider
```

原任务检查和恢复使用 `node plugin/dist/local/prototype/runtime.js inspect <runId>` / `resume <runId>`，均通过 `./scripts/with-env.sh` 启动，并把 `<runId>` 换为本次授权操作的真实记录。恢复复用原 run、候选、attempt 档案及交易日志；取消只停止计算，不自动退款。未知回执或尚存 Worker 时应先解决冲突，不能并行重新支付。M4 live 统计的原失败 job36/run `819a7ac7-6d03-4d7c-9f40-1c227ba34715` 保留，禁止为了修饰该批统计再次恢复、生成或替换它。

`prototype-mcp` 使用标准输入输出协议，应由 MCP 客户端启动。`ROLE` 可为 client/provider/evaluator/treasury，进程只注册对应角色工具；Provider 没有 complete/reject 工具。13 个必需工具的完整名称由四个角色共同覆盖。协议输出不夹入普通诊断文本，运行信息由工具返回或另存。

运行中不要覆盖 `plugin/dist` 或同时启动使用同一个本地角色的钱包写入测试。原型按本机受控、少量任务运行；当前演示预算固定为 100 无价值 BOUNTY（6 位小数，100000000 base units），成功后分配 90/5/5。已有部署 manifest 与链不匹配时先排查环境，保留历史材料，不通过删卷或重新部署掩盖不匹配。

## 模块及记录

| 模块 | 实现入口 | 关键行为 |
| --- | --- | --- |
| 本地 API | `plugin/src/local/prototype/server.ts` | 127.0.0.1:8787；固定部署、有限参数、查询与控制分离 |
| 业务身份 | `plugin/src/local/prototype/auth.ts` | EIP-191 绑定 address/environment/chain/escrow/job/action/requestId/bodyHash/nonce/expires；持久 nonce、拒绝错误角色、重复请求返回原结果 |
| RPC 索引 | `plugin/src/local/prototype/indexer.ts` | 部署块开始、交易/日志去重、规范区块检查、重启 checkpoint、回退重建与游标重建边界 |
| 运行管理 | `plugin/src/local/prototype/runtime.ts` | 独立 Provider/Evaluator、scope/账户及控制锁、事件续读、取消和原 run 恢复；公开 workerActive/cancelled，不公开 PID |
| 交易日志 | `plugin/src/local/prototype/journal.ts`、`plugin/src/local/wallet.ts` | 私下保存已签原交易；广播前持久化 hash/nonce/意图；恢复核对原交易与参数 |
| MCP | `plugin/src/local/prototype/mcp.ts` | 本地 stdio 协议与角色受限工具；直接 RPC/Kubo，无云 Relay 前置依赖 |
| 浏览器 | `frontend/src/components/prototype-app.tsx`、`frontend/src/lib/prototype-wallet.ts` | 多页面、四步资金写入、拒签/错链提示、hash/nonce 查询恢复；终态不重复启动 |
| 证据 | `GET /evidence/jobs/:id`、`plugin/src/local/verify-scripted.ts` | 工件、规范回执、calldata、报告、历史余额与本任务资金归属校验，缺失逐项列明 |

公开接口不返回私钥、认证文件、已签交易字节或生成器原始诊断。私有交易日志位于 gitignored `.runtime/prototype/transactions/`；请保留其文件，删除会失去中断定位线索。公开证据的 `verified` 表示对应材料已按本地核验规则核对；缺失或不匹配时明确列出 `missing`。签名通知仅记录经检查的链上事实，不自动启动验收；完成/拒绝必须依据本任务真实结算回执，不能用消息文字代替。

资金导出 `balances.before/after` 保留真实历史区块快照。`jobAttributedDelta` 按本任务 fund 与 settlement 回执中的 Token Transfer 归因；`windowDelta=after-before`，`otherActivityDelta=windowDelta-jobAttributedDelta`，各字段均为十进制 base-unit 字符串。存在其他任务时窗口变化不等于本任务收益；按 `balances.attribution.verified` 判断归因可用，未取得归因时为 null。校验本任务剩余负债，不要求全 Escrow 余额为零。

## 验证与停止

完成启动后，可按最终命令元数据复跑下列不发送链上交易的检查。模块 stdio 握手需要本地 RPC/Kubo，HTTP 检查会持久化本地挑战/通知；浏览器默认检查不点击业务写入。HTTP 新输出目录避免覆盖旧摘要：

```bash
prototype_check_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
AGENTBOUNTY_HTTP_CHECK_OUTPUT="evidence/m4-20261011-prototype/http-recheck-${prototype_check_stamp}" \
  ./scripts/with-env.sh python scripts/prototype-record.py --label http-recheck -- \
  ./scripts/with-env.sh node scripts/prototype-http-check.mjs
./scripts/with-env.sh env RUN_PROTOTYPE_MCP_READONLY=1 node --test \
  plugin/dist/local/prototype/auth.test.js \
  plugin/dist/local/prototype/execution-cache.test.js \
  plugin/dist/local/prototype/indexer.test.js \
  plugin/dist/local/prototype/journal.test.js \
  plugin/dist/local/prototype/mcp.stdio.test.js \
  plugin/dist/local/prototype/runtime-control.test.js \
  plugin/dist/local/prototype/server.test.js \
  plugin/dist/local/fund-attribution.test.js
./scripts/with-env.sh node --test plugin/dist/local/agy.test.js \
  plugin/dist/local/live-evidence.test.js plugin/dist/local/storage.test.js \
  plugin/dist/local/wallet.test.js
./scripts/with-env.sh node scripts/prototype-view-state-check.mjs
./scripts/with-env.sh node scripts/prototype-browser-check.mjs
```

`prototype-record.py` 保存真实命令、cwd、时间、exitCode、日志和 SHA-256，默认新增带时间的记录，不改写旧 command 文件。其他复跑也可使用该 wrapper，例如 `./scripts/with-env.sh python scripts/prototype-record.py --label ui-recheck -- ./scripts/with-env.sh node scripts/prototype-view-state-check.mjs`。原最终命令在 `evidence/m4-20261011-prototype/commands/`，本次操作没有重跑任何已结束的实验。

以下检查实际创建新 scripted 任务，可能真实终止其自建 Worker，需串行执行、确认无活动钱包写入并保留输出；两项脚本默认使用新的时间目录：

```bash
make prototype-recovery
./scripts/with-env.sh node scripts/prototype-runtime-control-check.mjs
```

浏览器实际写入需显式 `PROTOTYPE_BROWSER_TRANSACTIONS=1`；中断续检应指定该轮保存的 `PROTOTYPE_BROWSER_RECOVERY_FILE`，沿用原 job，不重复创建。自动化使用 Node 侧签名的公开开发账户 EIP-1193 fixture，私钥不进入页面；它验证真实本地交易及界面恢复，未宣称安装或验证真实钱包扩展。实际 CLI、资源压力、恢复、浏览器与 HTTP 样本分别留存，不合并成一个成功率。

## 最终验证证据

下表路径相对 `evidence/m4-20261011-prototype/`。检查入口可能重叠，不把数量相加为独立业务任务。

| 检查 | 结果 | 原件 |
| --- | --- | --- |
| 模块、adapter/wallet、UI 控制 | 34、29、7 项 PASS | `commands/modules-controls-final-102911116921.json`、`commands/adapter-wallet-controls-102636375572.json`、`commands/frontend-control-state-102224814493.json` |
| HTTP 功能、运行控制 | 14、10 项 PASS | `http-controls-final/summary.json`、`runtime-control-concurrent-final/control-summary.json` |
| 合约、实际 Docker | 120、11 项 PASS，Docker 0 skip | `contracts-test.log`、`executor-test.log` |
| 索引、资源压力 | 4、3 项 PASS；索引包含真实 Anvil snapshot/revert 回退 | `indexer/summary.json`、`pressure/summary.json` |
| 真实六交易恢复 | 6 个广播中断点 PASS | `recovery-final/recovery-summary.json` |
| scripted 重复、live 批次 | 10/10、19/20；live 原失败保留 | `scripted-repetitions/summary.json`、`live-repetitions/summary.json` |
| 实际浏览器闭环 | 10 项 PASS，同原 job19 续检 | `browser/2026-10-11T09-39-30-439Z/browser-report.json` |
| 工件离线恢复、平台退出 | 原已提交任务恢复及独立 CLI 完成 PASS | `storage-recovery-final/summary.json`、`platform-exit/2026-10-11T10-08-17-128Z/summary.json` |
| 资金交错、通知与退款 | jobs52/53 逐任务归因 PASS；job54 重复通知不启动验收，原 run 一次验收后退 100 | `fund-attribution/summary.json`、`relay-refund-2026-10-11T10-21-46-357Z/summary.json` |
| HTTP 响应 | 800/800 成功、0 错误；8 组中 7 组达 P95<1 秒，运行查询 5 并发 P95=1078.089740 ms 未达标 | `performance-final/summary.json` |
| 构建与基线核对 | plugin 与前端 type/lint/build exit 0；指定已知开发密钥扫描及冻结基线通过 | `commands/plugin-build-final-controls-102558650672.json`、`commands/frontend-typecheck-final-101412421497.json`、`commands/frontend-lint-controls-102223658518.json`、`commands/frontend-build-final-controls-101946869624.json`、`delivery-check-2026-10-11T10-33-21-190Z.json` |

live 原失败为 job36，90 秒 CLI watchdog 超时，未得到有效候选；保留 FAIL、usage=null、Funded、100 BOUNTY 托管及无结算状态。伪造其完成通知分别因错任务 hash（409）或不存在 hash（503）被拒绝，浏览器也保持未结算；对应只读检查为 `browser/2026-10-11T10-27-58-407Z/fault-browser-report.json`。原 job54 检查首次暂未取得回执的 FAIL 在 `relay-refund-2026-10-11T10-18-29-634Z/summary.json`，后续只接续同一 run，没有替换原失败记录。

最终性能样本另有 40 次预热，不计入 800 次。前轮 800 请求在 `performance/summary.json` 单独保存，不合并、不择优；命令 exit 0 不等于所有延迟目标达到。两模板、单机本地链的结果不能推导生产容量或任意代码安全性。

## 停止及保留

停止 Web/Relay 用各自终端 Ctrl+C；停止基础设施使用 `make stop`，保留 Anvil/Kubo 数据。`make stop` 只停止 Compose 中的 Anvil/Kubo，不负责 Node/Next 进程。最终 Web/Relay 已退出且监听消失，证据为 `application-stop.json`；基础设施停止 exit 0，证据为 `commands/final-stop-103406321855.json`。数据卷、部署 manifest、job36 未结算余额、私有交易日志、恢复材料与历史证据均保留。不要执行 Compose down、删除卷或清空记录。

## 范围

原型运行于已有本地 Anvil 31337，使用两个冻结 Python 模板、普通 Docker 与本机文件。CLI 生成使用原有认证环境，请求模型标签与实际返回模型分别记录；`modelCalls` 是 CLI 生成次数，未报告的底层 API 次数、费用和模型身份不补造。独立验收依赖本机可信驱动器、冻结案例与容器执行记录，不是链共识或 CPU 执行证明。

最新正式验收来源为 [ACCEPTANCE_STATUS.json](ACCEPTANCE_STATUS.json)，37 PASS / 0 FAIL / 3 NOT_RUN：AC-23 全面测试篡改/路径越界，AC-26 完整角色及模型密钥泄漏，AC-34 新环境 reset 与旧缓存/nonce/run/恢复材料隔离。当前路径检查、无密钥候选容器、指定已知开发密钥扫描和索引回退属于已测子项，不能代替这三项完整验收。本轮没有执行删卷重置，没有实施 P1、公开测试网、多机调度、生产账户体系或争议仲裁；这些界限与完整轻量原型的本地闭环同时成立。
